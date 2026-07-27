import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(here, 'sources.json'), 'utf8').replace(/^\uFEFF/, ''));
const weweUrl = String(process.env.WAM_WEWE_RSS_URL || config.wewe_rss_url || 'http://127.0.0.1:4000').replace(/\/$/, '');
const authCode = String(process.env.WAM_WEWE_AUTH_CODE || '');
const intervalMs = Number(process.env.WAM_WEWE_REFRESH_INTERVAL_MS || 60_000);
const force = process.env.WAM_WEWE_REFRESH_ALL === '1';
const maxAgeSeconds = Number(process.env.WAM_WEWE_MAX_AGE_SECONDS || (Number(config.poll_interval_hours || 2) * 3600));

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

async function hasAvailableAccount() {
  const response = await requestJson(`${weweUrl}/trpc/account.list?input=${encodeURIComponent(JSON.stringify({ json: null }))}`, {
    headers: { authorization: authCode },
  });
  return (response?.result?.data?.items || []).some((account) => Number(account.status) === 1);
}

const feeds = await requestJson(`${weweUrl}/feeds/`);
if (!(await hasAvailableAccount())) {
  throw new Error('WeWe RSS 没有可用的微信读书账号，请先重新扫码登录。');
}
const staleBefore = Math.floor(Date.now() / 1000) - maxAgeSeconds;
const pending = feeds.filter((feed) => force || Number(feed.syncTime || 0) < staleBefore);

console.log(`WeWe RSS refresh: ${feeds.length} subscribed, ${pending.length} stale (before ${new Date(staleBefore * 1000).toISOString()}).`);
for (let index = 0; index < pending.length; index += 1) {
  const feed = pending[index];
  let refreshed = false;
  try {
    await refreshFeed(feed.id);
    refreshed = true;
    console.log(`REFRESHED ${feed.name} (${index + 1}/${pending.length})`);
  } catch (error) {
    console.log(`FAILED ${feed.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (refreshed && index < pending.length - 1) await sleep(intervalMs);
}
