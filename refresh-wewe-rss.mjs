import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(here, 'sources.json'), 'utf8').replace(/^\uFEFF/, ''));
const weweUrl = String(process.env.WAM_WEWE_RSS_URL || config.wewe_rss_url || 'http://127.0.0.1:4000').replace(/\/$/, '');
const authCode = String(process.env.WAM_WEWE_AUTH_CODE || '');
const intervalMs = Number(process.env.WAM_WEWE_REFRESH_INTERVAL_MS || 60_000);
const force = process.env.WAM_WEWE_REFRESH_ALL === '1';

if (!authCode) throw new Error('Missing WAM_WEWE_AUTH_CODE.');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 240)}`);
  return text ? JSON.parse(text) : null;
}

async function refreshFeed(id) {
  const response = await requestJson(`${weweUrl}/trpc/feed.refreshArticles`, {
    method: 'POST',
    headers: { authorization: authCode, 'content-type': 'application/json' },
    body: JSON.stringify({ mpId: id }),
  });
  if (response?.error) throw new Error(response.error.message || 'WeWe refresh failed');
}

async function hasArticles(id) {
  const feed = await requestJson(`${weweUrl}/feeds/${encodeURIComponent(id)}.json?limit=1&page=1`);
  return Array.isArray(feed?.items) && feed.items.length > 0;
}

const feeds = await requestJson(`${weweUrl}/feeds/`);
const pending = [];
for (const feed of feeds) {
  if (force || !(await hasArticles(feed.id))) pending.push(feed);
}

console.log(`WeWe RSS refresh: ${feeds.length} subscribed, ${pending.length} pending.`);
for (let index = 0; index < pending.length; index += 1) {
  const feed = pending[index];
  try {
    await refreshFeed(feed.id);
    console.log(`REFRESHED ${feed.name} (${index + 1}/${pending.length})`);
  } catch (error) {
    console.log(`FAILED ${feed.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (index < pending.length - 1) await sleep(intervalMs);
}
