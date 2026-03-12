#!/usr/bin/env node
// Log Analyzer — Node.js | Streaming Edition (kein OOM)
// Aufruf: node analyze-logs.mjs /pfad/zu/logs/
// Output: log-stats.csv + log-urls.csv

import { createReadStream, createWriteStream, readdirSync, statSync, unlinkSync, existsSync } from 'fs';
import { createGunzip } from 'zlib';
import { createInterface } from 'readline';
import { join, extname } from 'path';
import { execSync } from 'child_process';
import { performance } from 'perf_hooks';

const LOG_DIR = process.argv[2] || '.';
const BATCH_SIZE = 10;

const categorizeUA = (ua) => {
  if (!ua || ua === '-') return 'Unknown';
  const u = ua.toLowerCase();
  // — AI Bots (order matters: specific before generic) —
  if (u.includes('oai-searchbot')) return 'OAI-SearchBot | OpenAI';
  if (u.includes('chatgpt-user')) return 'ChatGPT-User | OpenAI';
  if (u.includes('gptbot') || u.includes('chatgpt')) return 'GPTBot | OpenAI';
  if (u.includes('anthropic') || u.includes('claude')) return 'ClaudeBot | Anthropic';
  if (u.includes('perplexity')) return 'PerplexityBot';
  if (u.includes('cohere')) return 'CohereBot';
  if (u.includes('gemini-deep-research')) return 'Gemini-Deep-Research | Google';
  if (u.includes('google-extended')) return 'Google-Extended | Google';
  // — Meta (ads vs. agent are different bots) —
  if (u.includes('meta-externalagent')) return 'MetaBot';
  if (u.includes('meta-externalads')) return 'Meta Ads Bot';
  // — Search Engines —
  if (u.includes('googlebot')) return 'Googlebot';
  if (u.includes('bingbot')) return 'Bingbot';
  if (u.includes('applebot')) return 'Applebot';
  if (u.includes('amazonbot')) return 'Amazonbot';
  if (u.includes('baiduspider')) return 'Baiduspider';
  if (u.includes('petalbot')) return 'PetalBot | Huawei';
  if (u.includes('yandex')) return 'YandexBot';
  if (u.includes('duckduckbot')) return 'DuckDuckBot';
  if (u.includes('tiktokspider')) return 'TikTokSpider | TikTok';
  if (u.includes('bytespider')) return 'ByteSpider | TikTok';
  // — SEO Tools —
  if (u.includes('ahrefsbot')) return 'AhrefsBot';
  if (u.includes('semrushbot')) return 'SemrushBot';
  if (u.includes('mj12bot')) return 'MajesticBot';
  if (u.includes('dotbot') || u.includes('moz.com')) return 'MozBot';
  if (u.includes('blexbot') || u.includes('seranking')) return 'SE Ranking Bot';
  if (u.includes('serpstatbot')) return 'SerpstatBot';
  if (u.includes('dataforseo')) return 'DataForSeoBot';
  if (u.includes('barkrowler') || u.includes('babbar')) return 'BabbarBot';
  if (u.includes('sistrix')) return 'SistrixBot';
  if (u.includes('screaming frog')) return 'Screaming Frog';
  // — Ads & Social —
  if (u.includes('adsbot') || u.includes('mediapartners')) return 'Google Ads Bot';
  if (u.includes('facebookexternalhit') || u.includes('facebot')) return 'Facebook Bot';
  if (u.includes('twitterbot')) return 'Twitter Bot';
  if (u.includes('linkedinbot')) return 'LinkedIn Bot';
  // — Browsers —
  if (u.includes('chrome') && !u.includes('bot')) return 'Chrome Browser';
  if (u.includes('firefox') && !u.includes('bot')) return 'Firefox Browser';
  if (u.includes('safari') && !u.includes('chrome') && !u.includes('bot')) return 'Safari Browser';
  if (u.includes('edge') || u.includes('edg/')) return 'Edge Browser';
  if (u.includes('opera') || u.includes('opr/')) return 'Opera Browser';
  if (u.includes('bot') || u.includes('crawler') || u.includes('spider')) return 'Other Bot';
  return 'Other';
};

const URL_BOTS = new Set([
  'GPTBot | OpenAI', 'OAI-SearchBot | OpenAI', 'ChatGPT-User | OpenAI',
  'ClaudeBot | Anthropic', 'PerplexityBot', 'CohereBot', 'MetaBot',
  'Gemini-Deep-Research | Google', 'Google-Extended | Google',
  'Googlebot', 'Bingbot', 'Baiduspider', 'YandexBot', 'DuckDuckBot',
  'AhrefsBot', 'SemrushBot', 'SerpstatBot', 'DataForSeoBot', 'Other Bot',
]);

const MONTHS = { Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11 };
const REGEX = /^(\S+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([^"]+)"\s+(\d+)\s+(?:\d+|-)\s+"[^"]*"\s+"([^"]*)"/;

const processFile = (filePath, urlMap, statsMap) => new Promise((resolve, reject) => {
  const isGz = extname(filePath) === '.gz';
  const fileStream = createReadStream(filePath);
  const stream = isGz ? fileStream.pipe(createGunzip()) : fileStream;
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  let count = 0;
  rl.on('line', (line) => {
    if (line.length < 10) return;
    const m = line.match(REGEX);
    if (!m) return;
    const [,, ts, req, status, ua] = m;
    const url = (req.split(' ')[1] || '').split('?')[0];
    const dm = ts.match(/(\d+)\/(\w+)\/(\d+):(\d+)/);
    if (!dm) return;
    const [, day, monthStr, year, hour] = dm;
    const month = MONTHS[monthStr];
    if (month === undefined) return;
    const date = year + '-' + String(month + 1).padStart(2, '0') + '-' + day.padStart(2, '0');
    const botType = categorizeUA(ua);
    const sk = date + '\x00' + hour + '\x00' + botType + '\x00' + status;
    statsMap.set(sk, (statsMap.get(sk) || 0) + 1);
    if (URL_BOTS.has(botType)) {
      const uk = url + '\x00' + botType;
      urlMap.set(uk, (urlMap.get(uk) || 0) + 1);
    }
    count++;
  });
  rl.on('close', () => resolve(count));
  rl.on('error', reject);
  fileStream.on('error', reject);
});

const flushUrlMap = (urlMap, writer) => {
  for (const [k, v] of urlMap) {
    const idx = k.lastIndexOf('\x00');
    const url = k.slice(0, idx);
    const botType = k.slice(idx + 1);
    writer.write('"' + url.replace(/"/g, '""') + '","' + botType + '",' + v + '\n');
  }
  urlMap.clear();
};

const files = readdirSync(LOG_DIR)
  .filter(f => f.endsWith('.gz') || f.endsWith('.log'))
  .map(f => join(LOG_DIR, f))
  .filter(f => statSync(f).isFile())
  .sort();

if (files.length === 0) {
  console.error('Keine Log-Dateien gefunden in: ' + LOG_DIR);
  process.exit(1);
}

console.log('Log Analyzer — Streaming Edition');
console.log('Ordner: ' + LOG_DIR);
console.log('Dateien: ' + files.length);
console.log('---');

const start = performance.now();
const statsMap = new Map();
const urlMap = new Map();
let totalLines = 0;

const rawUrlPath = '/tmp/log-urls-raw.csv';
const urlWriter = createWriteStream(rawUrlPath);

for (let i = 0; i < files.length; i++) {
  const name = files[i].split('/').pop();
  process.stdout.write('[' + (i + 1) + '/' + files.length + '] ' + name + ' ... ');
  try {
    const n = await processFile(files[i], urlMap, statsMap);
    totalLines += n;
    process.stdout.write(n.toLocaleString('de') + ' | urlMap: ' + urlMap.size.toLocaleString('de') + '\n');
  } catch (e) {
    process.stdout.write('FEHLER: ' + e.message + '\n');
  }
  if ((i + 1) % BATCH_SIZE === 0 || i === files.length - 1) {
    process.stdout.write('  → Flush ' + urlMap.size.toLocaleString('de') + ' URL-Einträge...\n');
    flushUrlMap(urlMap, urlWriter);
  }
}

await new Promise(r => urlWriter.end(r));

const elapsed = ((performance.now() - start) / 1000).toFixed(1);
console.log('---');
console.log('Gesamt: ' + totalLines.toLocaleString('de') + ' Zeilen in ' + elapsed + 's');
console.log('---');

console.log('Schreibe log-stats.csv...');
const statsOut = createWriteStream('log-stats.csv');
statsOut.write('date,hour,botType,status,count\n');
for (const [k, v] of statsMap) {
  const [date, hour, botType, status] = k.split('\x00');
  statsOut.write(date + ',' + hour + ',"' + botType + '",' + status + ',' + v + '\n');
}
await new Promise(r => statsOut.end(r));
console.log('log-stats.csv — fertig');

console.log('Aggregiere URLs (sort + awk)...');
try {
  execSync(
    'sort ' + rawUrlPath + ' | ' +
    "awk -F',' 'BEGIN{OFS=\",\"} {" +
    "  key=$1\",\"$2;" +
    "  n=split($0,a,\",\"); c=a[n];" +
    "  counts[key]+=c" +
    "} END{for(k in counts) print k\",\"counts[k]}' | " +
    'sort -t, -k3 -rn > /tmp/log-urls-sorted.csv && ' +
    'echo "url,botType,count" > log-urls.csv && ' +
    'cat /tmp/log-urls-sorted.csv >> log-urls.csv',
    { stdio: 'inherit' }
  );
  if (existsSync(rawUrlPath)) unlinkSync(rawUrlPath);
  if (existsSync('/tmp/log-urls-sorted.csv')) unlinkSync('/tmp/log-urls-sorted.csv');
  console.log('log-urls.csv — fertig');
} catch (e) {
  console.error('Fehler beim Sortieren: ' + e.message);
}

console.log('');
console.log('Fertig. Dateien in: ' + process.cwd());
console.log('  log-stats.csv');
console.log('  log-urls.csv');
console.log('');
console.log('ChatGPT-User Top-URLs:');
console.log('  grep "ChatGPT-User" log-urls.csv | head -30');
