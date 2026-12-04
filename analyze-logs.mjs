#!/usr/bin/env node
// GEO Log Analyzer | builds log-stats.csv + log-urls.csv for log-visualizer-de.html / -en.html
// Usage: node analyze-logs.mjs <log-folder> [output-folder] [max-url-rows]
//
// - Reads daily files named YYYYMMDD-access.log or YYYYMMDD-access.log.gz.
//   If a day exists twice (.log and .log.gz), it is counted once.
// - log-stats.csv is complete (date, hour, bot, status).
// - log-urls.csv is capped (default 150,000 rows) so the dashboard loads without crashing the browser.
//   AI fetches triggered by a person (ChatGPT-User, Claude-User, Perplexity-User, ...) are always complete.
//   Every other bot gets an equal share of the remaining rows, its most-hit URLs first.
// - Raises Node's memory limit by itself (half of the machine's RAM, at least 4 GB).

import { createReadStream, createWriteStream, readdirSync, statSync, mkdirSync, writeFileSync } from 'fs';
import { createGunzip } from 'zlib';
import { createInterface } from 'readline';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { totalmem } from 'os';

if (!process.execArgv.some(a => a.startsWith('--max-old-space-size'))) {
  const mb = Math.max(4096, Math.floor(totalmem() / 1024 / 1024 / 2));
  const r = spawnSync(process.execPath, ['--max-old-space-size=' + mb, ...process.argv.slice(1)], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

const LOG_DIR = process.argv[2];
const OUT_DIR = process.argv[3] || '.';
const MAX_URL_ROWS = parseInt(process.argv[4] || '150000', 10);
if (!LOG_DIR) {
  console.error('Aufruf: node analyze-logs.mjs <log-ordner> [ausgabe-ordner] [max-url-zeilen]');
  process.exit(1);
}

const categorizeUA = (ua) => {
  if (!ua || ua === '-') return 'Unknown';
  const u = ua.toLowerCase();
  if (u.includes('oai-searchbot')) return 'OAI-SearchBot | OpenAI';
  if (u.includes('chatgpt-user')) return 'ChatGPT-User | OpenAI';
  if (u.includes('oai-adsbot')) return 'OAI-AdsBot | OpenAI';
  if (u.includes('gptbot')) return 'GPTBot | OpenAI';
  if (u.includes('chatgpt')) return 'ChatGPT App | OpenAI';
  if (u.includes('claude-user')) return 'Claude-User | Anthropic';
  if (u.includes('claude-searchbot')) return 'Claude-SearchBot | Anthropic';
  if (u.includes('claudebot')) return 'ClaudeBot | Anthropic';
  if (/claude\/\d/.test(u)) return 'Claude App | Anthropic';
  if (u.includes('anthropic') || u.includes('claude')) return 'ClaudeBot | Anthropic';
  if (u.includes('perplexity-user')) return 'Perplexity-User';
  if (u.includes('perplexity')) return 'PerplexityBot';
  if (u.includes('mistralai-user')) return 'MistralAI-User | Mistral';
  if (u.includes('deepseekbot')) return 'DeepSeekBot';
  if (u.includes('kimi-searchbot')) return 'Kimi-SearchBot | Moonshot';
  if (u.includes('exasearchbot') || u.includes('crawler.exa.ai')) return 'ExaSearchBot | Exa';
  if (u.includes('duckassistbot')) return 'DuckAssistBot | DuckDuckGo';
  if (u.includes('youbot')) return 'YouBot | You.com';
  if (u.includes('ccbot')) return 'CCBot | Common Crawl';
  if (u.includes('cohere')) return 'CohereBot';
  if (u.includes('gemini-deep-research')) return 'Gemini-Deep-Research | Google';
  if (u.includes('google-cloudvertexbot')) return 'Google-CloudVertexBot | Google';
  if (u.includes('googleother')) return 'GoogleOther | Google';
  if (u.includes('meta-externalagent')) return 'MetaBot';
  if (u.includes('meta-externalfetcher')) return 'Meta-ExternalFetcher | Meta';
  if (u.includes('meta-webindexer')) return 'Meta-WebIndexer | Meta';
  if (u.includes('meta-externalads')) return 'Meta Ads Bot';
  if (u.includes('googlebot')) return 'Googlebot';
  if (u.includes('bingbot')) return 'Bingbot';
  if (u.includes('applebot')) return 'Applebot';
  if (u.includes('amazonbot')) return 'Amazonbot';
  if (u.includes('baiduspider')) return 'Baiduspider';
  if (u.includes('petalbot')) return 'PetalBot | Huawei';
  if (u.includes('yandex')) return 'YandexBot';
  if (u.includes('duckduckbot')) return 'DuckDuckBot';
  if (u.includes('bytespider')) return 'ByteSpider | TikTok';
  if (u.includes('tiktokspider')) return 'TikTokSpider | TikTok';
  if (u.includes('ahrefsbot')) return 'AhrefsBot';
  if (u.includes('semrushbot')) return 'SemrushBot';
  if (u.includes('mj12bot')) return 'MajesticBot';
  if (u.includes('dotbot') || u.includes('moz.com')) return 'MozBot';
  if (u.includes('blexbot') || u.includes('seranking')) return 'SE Ranking Bot';
  if (u.includes('serpstatbot')) return 'SerpstatBot';
  if (u.includes('dataforseobot')) return 'DataForSeoBot';
  if (u.includes('barkrowler') || u.includes('babbar')) return 'BabbarBot';
  if (u.includes('sistrix')) return 'SistrixBot';
  if (u.includes('screaming frog')) return 'Screaming Frog';
  if (u.includes('adsbot') || u.includes('mediapartners')) return 'Google Ads Bot';
  if (u.includes('facebookexternalhit') || u.includes('facebot')) return 'Facebook Bot';
  if (u.includes('twitterbot')) return 'Twitter Bot';
  if (u.includes('linkedinbot')) return 'LinkedIn Bot';
  if (u.includes('chrome') && !u.includes('bot')) return 'Chrome Browser';
  if (u.includes('firefox') && !u.includes('bot')) return 'Firefox Browser';
  if (u.includes('safari') && !u.includes('chrome') && !u.includes('bot')) return 'Safari Browser';
  if (u.includes('edge') || u.includes('edg/')) return 'Edge Browser';
  if (u.includes('opera') || u.includes('opr/')) return 'Opera Browser';
  if (u.includes('bot') || u.includes('crawler') || u.includes('spider')) return 'Other Bot';
  return 'Other';
};

// Bots, deren URLs in log-urls.csv landen (wie analyze-logs.mjs)
const URL_BOTS = new Set([
  'GPTBot | OpenAI', 'OAI-SearchBot | OpenAI', 'ChatGPT-User | OpenAI', 'ChatGPT App | OpenAI', 'OAI-AdsBot | OpenAI',
  'ClaudeBot | Anthropic', 'Claude-User | Anthropic', 'Claude-SearchBot | Anthropic', 'Claude App | Anthropic',
  'PerplexityBot', 'Perplexity-User', 'CohereBot', 'MetaBot',
  'Meta-ExternalFetcher | Meta', 'Meta-WebIndexer | Meta',
  'MistralAI-User | Mistral', 'DeepSeekBot', 'Kimi-SearchBot | Moonshot', 'ExaSearchBot | Exa',
  'DuckAssistBot | DuckDuckGo', 'YouBot | You.com', 'CCBot | Common Crawl',
  'Gemini-Deep-Research | Google', 'Google-CloudVertexBot | Google', 'GoogleOther | Google',
  'Googlebot', 'Bingbot', 'Applebot', 'Amazonbot', 'Baiduspider', 'YandexBot', 'DuckDuckBot',
  'AhrefsBot', 'SemrushBot', 'Other Bot',
]);

const MONTHS = { Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11 };
const REGEX = /^(\S+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([^"]*)"\s+(\d+)\s+(?:\d+|-)\s+"[^"]*"\s+"([^"]*)"/;

// Tagesdateien einsammeln, Doppel (.log neben .log.gz) nur einmal
const byDay = new Map();
for (const f of readdirSync(LOG_DIR)) {
  const m = f.match(/^(\d{8})-access\.log(\.gz)?$/);
  if (!m) continue;
  const p = join(LOG_DIR, f);
  if (!statSync(p).isFile()) continue;
  const prev = byDay.get(m[1]);
  if (!prev || (m[2] && !prev.endsWith('.gz'))) byDay.set(m[1], p);
}
const files = [...byDay.keys()].sort().map(d => byDay.get(d));
if (files.length === 0) { console.error('Keine Tagesdateien gefunden in ' + LOG_DIR); process.exit(1); }

// New keys are copied: a key built from parts of the log line would otherwise keep the whole line in memory
// (a year of logs then needs 15+ GB instead of under 2 GB).
const own = (s) => Buffer.from(s, 'utf8').toString('utf8');
const statsMap = new Map();
const urlMap = new Map();
let total = 0, unparsed = 0;

const processFile = (filePath) => new Promise((resolve, reject) => {
  const fileStream = createReadStream(filePath);
  const stream = filePath.endsWith('.gz') ? fileStream.pipe(createGunzip()) : fileStream;
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  let n = 0;
  rl.on('line', (line) => {
    if (line.length < 10) return;
    const m = line.match(REGEX);
    if (!m) { unparsed++; return; }
    const [,, ts, req, status, ua] = m;
    const dm = ts.match(/^(\d+)\/(\w+)\/(\d+):(\d+)/);
    if (!dm || MONTHS[dm[2]] === undefined) { unparsed++; return; }
    const date = dm[3] + '-' + String(MONTHS[dm[2]] + 1).padStart(2, '0') + '-' + dm[1].padStart(2, '0');
    const botType = categorizeUA(ua);
    const sk = date + '\x00' + dm[4] + '\x00' + botType + '\x00' + status;
    const sc = statsMap.get(sk);
    if (sc) statsMap.set(sk, sc + 1); else statsMap.set(own(sk), 1);
    if (URL_BOTS.has(botType)) {
      const url = (req.split(' ')[1] || '').split('?')[0];
      const uk = url + '\x00' + botType + '\x00' + status;
      const uc = urlMap.get(uk);
      if (uc) urlMap.set(uk, uc + 1); else urlMap.set(own(uk), 1);
    }
    n++;
  });
  rl.on('close', () => resolve(n));
  rl.on('error', reject);
  stream.on('error', reject);
  fileStream.on('error', reject);
});

const log = [];
const say = (s) => { console.log(s); log.push(s); };
say('Log-Ordner: ' + LOG_DIR);
say('Tagesdateien: ' + files.length + ' (' + files[0].split('/').pop() + ' bis ' + files[files.length - 1].split('/').pop() + ')');

for (let i = 0; i < files.length; i++) {
  const name = files[i].split('/').pop();
  try {
    const n = await processFile(files[i]);
    total += n;
    process.stdout.write('[' + (i + 1) + '/' + files.length + '] ' + name + ' ' + n + ' Zeilen\n');
  } catch (e) {
    say('FEHLER in ' + name + ': ' + e.message);
  }
}
say('Ausgewertete Zeilen: ' + total + ' | nicht lesbare Zeilen: ' + unparsed);

mkdirSync(OUT_DIR, { recursive: true });
const q = (s) => '"' + s.replace(/"/g, '""') + '"';
const writeAll = (path, header, rows) => new Promise((resolve) => {
  const w = createWriteStream(path);
  w.write(header + '\n');
  for (const r of rows) w.write(r + '\n');
  w.end(resolve);
});

// log-stats.csv vollstaendig
const statsRows = [];
for (const [k, v] of statsMap) {
  const [date, hour, botType, status] = k.split('\x00');
  statsRows.push(date + ',' + hour + ',' + q(botType) + ',' + status + ',' + v);
}
statsRows.sort();
await writeAll(join(OUT_DIR, 'log-stats.csv'), 'date,hour,botType,status,count', statsRows);
say('log-stats.csv: ' + statsRows.length + ' Zeilen (vollstaendig)');

// log-urls.csv begrenzt
const all = [];
for (const [k, v] of urlMap) {
  const i2 = k.lastIndexOf('\x00'), i1 = k.lastIndexOf('\x00', i2 - 1);
  all.push({ url: k.slice(0, i1), bot: k.slice(i1 + 1, i2), status: k.slice(i2 + 1), count: v });
}
all.sort((a, b) => b.count - a.count);
// Jeder Bot bekommt einen gleichen Anteil an Zeilen (seine meistbesuchten URLs zuerst).
// Braucht ein Bot weniger, geht der freie Platz an die anderen. So fehlt kein Bot im URL-Reiter.
const perBot = new Map();
for (const r of all) { if (!perBot.has(r.bot)) perBot.set(r.bot, []); perBot.get(r.bot).push(r); }
// KI-Abrufe, die ein Mensch mit einer Frage ausloest: immer vollstaendig, vor allen anderen
const USER_AI = ['ChatGPT-User | OpenAI', 'Claude-User | Anthropic', 'Perplexity-User', 'MistralAI-User | Mistral',
  'DuckAssistBot | DuckDuckGo', 'Meta-ExternalFetcher | Meta', 'Gemini-Deep-Research | Google', 'Claude App | Anthropic', 'ChatGPT App | OpenAI'];
const quota = new Map([...perBot.keys()].map(b => [b, 0]));
let left = Math.min(MAX_URL_ROWS, all.length);
for (const b of USER_AI) if (perBot.has(b)) { const n = Math.min(perBot.get(b).length, left); quota.set(b, n); left -= n; }
let open = [...perBot.keys()].sort().filter(b => quota.get(b) < perBot.get(b).length);
while (left > 0 && open.length) {
  const share = Math.max(1, Math.floor(left / open.length));
  const next = [];
  for (const b of open) {
    if (left <= 0) break;
    const add = Math.min(share, perBot.get(b).length - quota.get(b), left);
    quota.set(b, quota.get(b) + add); left -= add;
    if (quota.get(b) < perBot.get(b).length) next.push(b);
  }
  open = next;
}
const out = [];
const botLines = [];
for (const [b, rows] of perBot) {
  const k = quota.get(b);
  out.push(...rows.slice(0, k));
  const hb = rows.reduce((s, r) => s + r.count, 0), hk = rows.slice(0, k).reduce((s, r) => s + r.count, 0);
  botLines.push({ b, k, n: rows.length, hb, hk });
}
out.sort((a, b) => b.count - a.count);
await writeAll(join(OUT_DIR, 'log-urls.csv'), 'url,botType,status,count',
  out.map(r => q(r.url) + ',' + q(r.bot) + ',' + r.status + ',' + r.count));
const hitsAll = all.reduce((s, r) => s + r.count, 0), hitsOut = out.reduce((s, r) => s + r.count, 0);
say('log-urls.csv: ' + out.length + ' von ' + all.length + ' URL-Zeilen (Grenze ' + MAX_URL_ROWS + ')');
say('  enthaltene Zugriffe: ' + hitsOut + ' von ' + hitsAll + ' (' + (hitsOut / hitsAll * 100).toFixed(1) + ' Prozent)');
say('  je Bot: Zeilen drin / Zeilen gesamt | Zugriffe drin / Zugriffe gesamt');
botLines.sort((a, b) => b.hb - a.hb).forEach(x => say('  ' + x.b + ': ' + x.k + ' / ' + x.n + ' | ' + x.hk + ' / ' + x.hb + (x.k === x.n ? ' (vollstaendig)' : '')));
writeFileSync(join(OUT_DIR, 'lauf.txt'), log.join('\n') + '\n');
say('Fertig: ' + OUT_DIR);
