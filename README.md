# GEO Log Analyzer

Analyze server logs for AI bot traffic and cross-reference with Bing AI Performance data.

Built for SEO/GEO practitioners who want to understand how AI systems interact with their content — and where the gaps are between being cited and actually receiving traffic.

## What it does

**1. Log Analysis** (in the dashboard, or `analyze-logs.mjs`)
Parses Apache/Nginx access logs and categorizes every request by bot type. Separates AI bots (ChatGPT-User, GPTBot, ClaudeBot, PerplexityBot, etc.) from search engines, SEO tools, and browsers. Outputs two CSVs: aggregated stats by date/hour/bot/status, and URL-level hit counts per bot.

**2. Visual Dashboard** (`log-visualizer-de.html` / `log-visualizer-en.html`)
Client-side HTML dashboard, available in German and English. Drop in your raw server logs (or a whole log folder) or the CSVs, get interactive charts: bot distribution, AI bot timeline, hourly patterns, response codes, and a filterable URL table with per-URL status breakdown and export.

**3. Bing AI Merge** (built into the dashboard)
Upload Bing Webmaster Tools AI Performance exports (AIPageStatsReport.csv + AISearchQueriesReport.csv) alongside your log data. The dashboard merges both sources at URL level and shows:
- Which pages Copilot cites vs. which pages ChatGPT actually fetches
- Engine divergence: where each AI system focuses
- Visibility gaps: pages with high citations but zero real traffic
- Grounding queries: what Copilot searches for when it retrieves your content

## Why this exists

Bing AI Performance shows citations but no clicks. Server logs show fetches but not citations. Neither source alone tells the full story.

When I combined both for a client, the divergence was striking: Copilot concentrated 69% of all citations on a single blog article. ChatGPT ignored that article and instead fetched the homepage, shop pages, and company info — the commercially relevant content. Without the merge, the Bing data alone would have suggested the blog article was the most important page for AI visibility. The logs told a different story.

## Requirements

- A current browser (Chrome, Edge, Firefox or Safari)
- Server access logs in Apache Combined Log Format (plain text or .gz)
- Only for the optional script: Node.js 18+

No dependencies. No npm install. Every file runs standalone.

## Usage

### Step 1: Load your logs into the dashboard

Open `log-visualizer-de.html` (German) or `log-visualizer-en.html` (English) in your browser and drag your log files onto the dropzone, or click "Choose folder" and pick the folder with your logs.

- Accepts `.log`, `.gz` and `.txt` files, also whole folders. Unpack `.rar` or `.zip` archives first.
- **Your logs never leave your computer.** The browser reads and counts them locally; nothing is uploaded.
- One month of logs (2 million lines) loads in about 4 seconds, a full year (138 million lines) in about 3 minutes (measured on a MacBook; about 2 GB of memory). A progress bar shows how far it is.
- Daily files named `YYYYMMDD-access.log` or `YYYYMMDD-access.log.gz`: if the same day exists twice (`.log` next to `.log.gz`), it is counted once.
- Click **"Save as CSV"** afterwards to keep the result. Next time, drag in the two CSV files instead of the logs; that loads in seconds.

**Why the URL table is capped:** a year of logs produces several million URL rows, which crashes the browser. The URL table keeps 150,000 rows:
- AI fetches triggered by a person (ChatGPT-User, Claude-User, Perplexity-User, MistralAI-User, DuckAssistBot, Meta-ExternalFetcher, Gemini-Deep-Research, Claude App, ChatGPT App) are always complete.
- Every other bot gets an equal share of the remaining rows, its most-hit URLs first, so every bot shows up in the URL tab.

The overview, timeline and bot charts always count all requests.

### Alternative: analyze logs with the script

For very large log sets or automated runs:

```bash
node analyze-logs.mjs /path/to/your/logfiles/ [output-folder] [max-url-rows]
```

It counts exactly like the dashboard and writes:
- `log-stats.csv` — complete: date, hour, bot type, status code, count
- `log-urls.csv` — per URL: url, bot type, status code, count (capped as above, default 150,000 rows)
- `lauf.txt` — run summary: lines read, rows kept per bot

Output goes to the current folder unless you pass an output folder. A full year (130+ million lines) needs about 2 GB of RAM; the script raises Node's memory limit by itself. Raise the URL cap with the third argument if your browser has room; above about 250,000 rows the browser tab uses more than 1.5 GB of memory. Then drag both CSV files onto the dashboard.

### Step 2: Explore

The URL tab carries its own filter bar (bot group, company, status code) synced with the sidebar, and shows a per-URL HTTP status breakdown — useful for spotting URLs that a bot hits repeatedly but only receives errors or connection drops on.

### Step 3: Bing AI Merge (optional)

1. Go to [Bing Webmaster Tools → AI Performance](https://www.bing.com/webmasters/aiperformance)
2. Export the two CSV reports (Pages + Queries)
3. In the dashboard, click the "Bing AI Merge" tab
4. Drag both Bing CSVs onto the two boxes (or click a box to pick the file). You can also drop them together with your logs; the dashboard recognizes Bing exports by their columns.

The merge view shows URL-level comparison with signal badges: "Beide Engines" (both), "Nur Bing/Copilot" (Bing only), "Nur ChatGPT" (ChatGPT only), or "Visibility Gap" (high citations, zero traffic).

## Bot detection

The analyzer identifies 50+ bot types across these categories:

| Category | Bots |
|---|---|
| AI Bots | ChatGPT-User, ChatGPT App, OAI-SearchBot, GPTBot, Claude-User, Claude-SearchBot, ClaudeBot, Perplexity-User, PerplexityBot, Gemini-Deep-Research, Google-CloudVertexBot, GoogleOther, Meta-ExternalAgent, Meta-ExternalFetcher, Meta-WebIndexer, MistralAI-User, DeepSeekBot, Kimi-SearchBot, ExaSearchBot, DuckAssistBot, YouBot, CCBot, CohereBot |
| Search Engines | Googlebot, Bingbot, Applebot, Amazonbot, Baiduspider, YandexBot, DuckDuckBot |
| Ads | Google AdsBot, OAI-AdsBot (OpenAI checks pages submitted as ChatGPT ads), Meta Ads |
| SEO Tools | AhrefsBot, SemrushBot, MajesticBot, MozBot, SistrixBot, Screaming Frog, and more |
| Browsers | Chrome, Firefox, Safari, Edge, Opera |

ChatGPT-User is the most relevant for GEO analysis: it represents real-time fetches when a human asks ChatGPT a question and the model retrieves a page to answer it. Claude-User, Perplexity-User and MistralAI-User work the same way for their assistants.

### What changed at OpenAI (as of December 2026)

- **OAI-SearchBot builds ChatGPT's search index.** It decides whether your pages can appear in ChatGPT search answers and respects robots.txt. In a Botify analysis of about 7 billion log events (published April 2026), OAI-SearchBot requests rose about 3.5x after August 2025, while ChatGPT-User requests fell 28% between December 2025 and March 2026. One reading: ChatGPT answers more often from its own index and fetches fewer pages live. Compare both bots over time in the dashboard instead of looking at ChatGPT-User alone.
- **ChatGPT-User no longer follows robots.txt.** Since December 2025 OpenAI's documentation says robots.txt rules may not apply, because a person triggers the request. It also covers Custom GPTs and GPT Actions.
- **ChatGPT App** (user agent `ChatGPT/1.x (iOS …)`, Android, Windows) loads your images when ChatGPT shows your site to someone in the app. Older versions of this tool counted it as GPTBot (training).
- **OAI-AdsBot** only visits pages submitted as ChatGPT ads. Older versions counted it as Google Ads Bot.
- **Not visible in access logs:** ChatGPT agent and the ChatGPT Atlas browser send a normal Chrome user agent. Agent requests can only be identified by the `Signature-Agent: "https://chatgpt.com"` header, which standard access logs do not record.
- **Version numbers in user agents change** (for example `OAI-SearchBot/1.4`). The tool matches bot names, not versions.

## Noise filtering

The Bing Merge tab automatically filters out widget URLs, AJAX endpoints, static assets, and other noise from the log data before merging. This prevents internal requests from inflating the ChatGPT hit counts.

## Limitations

- Server logs only show live fetches. ChatGPT and Copilot also serve answers from cached/training data without fetching. The real AI usage of your content is higher than what logs show.
- Bing AI Performance data is sampled and may be refined retroactively by Microsoft.
- Grounding queries are Copilot's internal retrieval phrases, not the original user prompts.
- The merge shows correlation, not causation. Use it for directional insights, not exact metrics.

## License

MIT

## Author

[Sigrid Holzner](https://sigrid-holzner.com) — GEO and SEO strategy.
