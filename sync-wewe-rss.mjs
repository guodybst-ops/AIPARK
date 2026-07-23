import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(here, 'sources.json'), 'utf8').replace(/^\uFEFF/, ''));
const dashboardUrl = String(process.env.WAM_DASHBOARD_BRIDGE_URL || 'http://127.0.0.1:3031').replace(/\/$/, '');
const weweUrl = String(process.env.WAM_WEWE_RSS_URL || config.wewe_rss_url || 'http://127.0.0.1:4000').replace(/\/$/, '');
const authCode = String(process.env.WAM_WEWE_AUTH_CODE || '');
const intervalMs = Number(process.env.WAM_WEWE_IMPORT_INTERVAL_MS || 60_000);

if (!authCode) throw new Error('Missing WAM_WEWE_AUTH_CODE.');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const accountName = (item) => typeof item === 'string' ? item : item?.name || '';

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.json();
}

async function trpc(name, input) {
  const response = await requestJson(`${weweUrl}/trpc/${name}`, {
    method: 'POST',
    headers: { authorization: authCode, 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  return response?.result?.data;
}

async function refreshFeed(id) {
  await trpc('feed.refreshArticles', { mpId: id });
}

const dashboard = (await requestJson(`${dashboardUrl}/dashboard`)).data;
const sources = [
  ...(config.ai_accounts || []).map((item) => ({ name: accountName(item), track: 'AI' })),
  ...(config.policy_accounts || []).map((item) => ({ name: accountName(item), track: 'policy' })),
].filter((item) => item.name);
const articleUrlBySource = new Map();
for (const article of [...dashboard.latest.ai, ...dashboard.latest.policy]) {
  if (article.source && /^https:\/\/mp\.weixin\.qq\.com\/s\//.test(article.url || '') && !articleUrlBySource.has(article.source)) {
    articleUrlBySource.set(article.source, article.url);
  }
}

const feeds = await requestJson(`${weweUrl}/feeds/`);
const existing = new Set(feeds.map((feed) => feed.name));
const pending = sources.filter((source) => !existing.has(source.name));
console.log(`WeWe RSS sync: ${sources.length} configured, ${existing.size} subscribed, ${pending.length} pending.`);

for (let index = 0; index < pending.length; index += 1) {
  const source = pending[index];
  const articleUrl = articleUrlBySource.get(source.name);
  if (!articleUrl) {
    console.log(`SKIP ${source.name}: no known article link.`);
    continue;
  }

  try {
    const matches = await trpc('platform.getMpInfo', { wxsLink: articleUrl });
    const feed = matches?.find((item) => item.name === source.name);
    if (!feed) throw new Error('shared article did not resolve to the configured account');
    await trpc('feed.add', {
      id: feed.id,
      mpName: feed.name,
      mpCover: feed.cover,
      mpIntro: feed.intro,
      updateTime: Number(feed.updateTime),
      status: 1,
    });
    await refreshFeed(feed.id);
    console.log(`ADDED_AND_REFRESHED ${source.name} (${index + 1}/${pending.length})`);
  } catch (error) {
    console.log(`FAILED ${source.name}: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (index < pending.length - 1) await sleep(intervalMs);
}
