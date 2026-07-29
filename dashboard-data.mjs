import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtimeDir = path.join(here, '.runtime');
const articlesPath = path.join(runtimeDir, 'articles.json');
const configPath = path.join(here, 'sources.json');
const statusPath = path.join(here, '\u76d1\u6d4b\u72b6\u6001.md');
const vaultRoot = path.resolve(here, '..', '..', '..');
const POLICY = '\u653f\u7b56';
const YANGFAN = '\u6d0b\u5e06\u4e2d\u5fc3';
const NO = '\u5426';
const legacyInboxes = [
  process.env.WAM_LEGACY_INBOX,
  path.join(vaultRoot, '05_\u5916\u90e8\u8d44\u6599', '\u6536\u4ef6\u7bb1', '\u516c\u4f17\u53f7\u76d1\u6d4b'),
  path.join(vaultRoot, '01_\u6536\u4ef6\u7bb1', '\u5185\u5bb9', '\u516c\u4f17\u53f7\u76d1\u6d4b'),
].filter(Boolean);

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch { return fallback; }
};

const saveJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};

const field = (markdown, key) => {
  const match = markdown.match(new RegExp(`^${key}:\\s*\"?([^\"\\n]*)\"?`, 'm'));
  return match ? match[1].trim() : '';
};

const bodyOf = (markdown) => markdown
  .split('---').slice(2).join('---')
  .replace(/^## \u6765\u6e90[\s\S]*$/m, '')
  .replace(/^# .+$/gm, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const tagsOf = (markdown, fallback) => {
  const match = markdown.match(/^\u547d\u4e2d\u8bcd:\s*\[(.*)\]/m);
  const tags = match ? [...match[1].matchAll(/\"([^\"]+)\"/g)].map(item => item[1]) : [];
  return tags.length ? tags.slice(0, 8) : [fallback];
};

function primaryTag(type, title, tags) {
  const corpus = `${title}\n${tags.join('\n')}`;
  if (type === POLICY) {
    if (/\u516c\u793a|\u516c\u544a|\u540d\u5355|\u7ed3\u679c/.test(corpus)) return '\u516c\u793a\u516c\u544a';
    if (/\u7533\u62a5|\u5f81\u96c6|\u7533\u8bf7|\u62a5\u540d|\u622a\u6b62|\u901a\u77e5/.test(corpus)) return '\u7533\u62a5\u901a\u77e5';
    return POLICY;
  }
  if (/\u667a\u80fd\u4f53|Agent/i.test(corpus)) return '\u667a\u80fd\u4f53';
  if (/\u5927\u6a21\u578b|\u6a21\u578b|LLM/i.test(corpus)) return '\u5927\u6a21\u578b';
  return 'AI \u8d8b\u52bf';
}

function legacyArticles(type) {
  const folder = legacyInboxes.map(inbox => path.join(inbox, type)).find(fs.existsSync);
  if (!folder) return [];
  return fs.readdirSync(folder)
    .filter(file => file.endsWith('.md'))
    .map(file => {
      const markdown = fs.readFileSync(path.join(folder, file), 'utf8');
      const title = field(markdown, 'title') || path.basename(file, '.md');
      const tags = tagsOf(markdown, type);
      const mainTag = primaryTag(type, title, tags);
      const body = bodyOf(markdown);
      return {
        id: field(markdown, '\u6587\u7ae0ID') || path.basename(file, '.md').slice(-12),
        type,
        title,
        source: field(markdown, '\u516c\u4f17\u53f7') || '\u672a\u77e5\u6765\u6e90',
        published: field(markdown, '\u53d1\u5e03\u65e5\u671f') || '',
        captured: field(markdown, '\u6293\u53d6\u65f6\u95f4') || '',
        category: field(markdown, '\u7c7b\u522b') || type,
        primaryTag: mainTag,
        secondaryTags: tags.filter(tag => tag !== type && tag !== mainTag),
        tags,
        url: field(markdown, '\u539f\u59cb\u94fe\u63a5') || '',
        aiSummary: field(markdown, 'AI\u6458\u8981') || field(markdown, '\u6458\u8981') || body.replace(/\s+/g, ' ').slice(0, 220),
        body,
        read: field(markdown, '\u5df2\u8bfb') || NO,
        transferred: field(markdown, '\u5df2\u8f6c') || NO,
      };
    });
}

export function articleStore() {
  const store = fs.existsSync(articlesPath) ? readJson(articlesPath, { version: 1, articles: [] }) : { version: 1, articles: [] };
  if (!store.legacyMigrationComplete || store.migrationFormat !== 2) {
    const preservedActions = new Map(store.articles.map(article => [article.url || article.id, { read: article.read, transferred: article.transferred }]));
    const imported = ['AI', POLICY, YANGFAN].flatMap(legacyArticles).map(article => ({
      ...article,
      ...(preservedActions.get(article.url || article.id) || {}),
    }));
    const importedKeys = new Set(imported.map(article => article.url || article.id));
    const fresh = store.articles.filter(article => !importedKeys.has(article.url || article.id) && ![POLICY, YANGFAN].includes(article.type));
    store.articles = [...imported, ...fresh];
    store.migratedFromObsidianAt = new Date().toISOString();
    store.legacyMigrationComplete = true;
    store.migrationFormat = 2;
    saveJson(articlesPath, store);
  }
  return store;
}

export function saveArticleStore(store) {
  store.updatedAt = new Date().toISOString();
  saveJson(articlesPath, store);
}

export function capturedArticle({ id, type, source, article, body, decision, published, captured }) {
  const tags = [...new Set(decision?.hits || [])];
  const mainTag = primaryTag(type, article.title, tags);
  return {
    id,
    type,
    title: String(article.title || '\u672a\u547d\u540d\u6587\u7ae0'),
    source,
    published,
    captured,
    category: type,
    primaryTag: mainTag,
    secondaryTags: tags.filter(tag => tag !== type && tag !== mainTag),
    tags: tags.length ? tags : [type],
    url: String(article.link || ''),
    aiSummary: String(article.digest || body || '').replace(/\s+/g, ' ').slice(0, 220),
    body,
    read: NO,
    transferred: NO,
  };
}

export function upsertArticle(store, article) {
  const index = store.articles.findIndex(item => item.id === article.id || (article.url && item.url === article.url));
  if (index >= 0) return false;
  store.articles.push(article);
  return true;
}

function readStatus() {
  const text = fs.existsSync(statusPath) ? fs.readFileSync(statusPath, 'utf8') : '';
  const value = label => (text.match(new RegExp(`- ${label}\uff1a([^\\n]+)`)) || [, ''])[1].trim();
  return {
    checkedAt: value('\u6700\u8fd1\u68c0\u67e5'), status: value('\u72b6\u6001') || '\u672a\u77e5',
    aiNew: Number((value('\u65b0\u589e AI \u6587\u7ae0').match(/\d+/) || ['0'])[0]),
    policyNew: Number((value('\u65b0\u589e\u653f\u7b56\u6587\u7ae0').match(/\d+/) || ['0'])[0]),
    filtered: Number((value('\u5df2\u8fc7\u6ee4').match(/\d+/) || ['0'])[0]),
    failed: Number((value('\u5931\u8d25').match(/\d+/) || ['0'])[0]),
  };
}

function sources() {
  const config = readJson(configPath, {});
  return {
    ai: (config.ai_accounts || []).map(item => item.name || item).filter(Boolean),
    policy: (config.policy_accounts || []).map(item => item.name || item).filter(Boolean),
  };
}

function rawLogLines() {
  const folder = path.join(runtimeDir, 'logs');
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).filter(file => file.endsWith('.log')).sort()
    .flatMap(file => fs.readFileSync(path.join(folder, file), 'utf8').split(/\r?\n/).filter(Boolean));
}

function parseLogLine(line, index) {
  const match = line.match(/^\[([^\]]+)\]\s*(.+)$/);
  if (!match) return null;
  const [, time, message] = match;
  if (/\u672c\u8f6e\u5b8c\u6210|\u5df2\u66f4\u65b0\u7f51\u7ad9\u6570\u636e/.test(message)) return { index, time, result: '\u6210\u529f', reason: '', message };
  const failed = message.match(/(?:\u8d26\u53f7\u68c0\u67e5\u5931\u8d25|\u5931\u8d25)\s+([^\uff5c\uff1a]+)(?:[\uff5c\uff1a](.+))?/);
  const succeeded = message.match(/\u68c0\u67e5\u5b8c\u6210\s+([^\uff1a]+)\uff1a\u53d1\u73b0\s+(\d+)\s+\u7bc7\u672a\u5904\u7406\u6587\u7ae0/);
  if (failed) return { index, time, account: failed[1].trim(), result: '\u5931\u8d25', reason: (failed[2] || '\u672a\u8bb0\u5f55').trim(), message };
  if (succeeded) return { index, time, account: succeeded[1].trim(), result: '\u6210\u529f', reason: '', message };
  return null;
}

function taskLogs(limit = 200) {
  return rawLogLines().map(parseLogLine).filter(Boolean).slice(-limit).reverse()
    .map((item, index) => ({ ...item, index: index + 1, id: `${item.time}-${index}` }));
}

function taskRuns(limit = 80) {
  const runs = [], records = [];
  rawLogLines().forEach((line, index) => {
    const parsed = parseLogLine(line, index + 1);
    if (parsed?.account) records.push(parsed);
    if (!/\u672c\u8f6e\u5b8c\u6210/.test(line)) return;
    const success = records.filter(item => item.result === '\u6210\u529f').length;
    const failed = records.filter(item => item.result === '\u5931\u8d25').length;
    const time = (line.match(/^\[([^\]]+)\]/) || [, ''])[1];
    runs.push({
      id: `run-${time.replace(/\D/g, '')}-${runs.length + 1}`, index: runs.length + 1, startedAt: records[0]?.time || time,
      finishedAt: time, result: failed ? (success ? '\u90e8\u5206\u5f02\u5e38' : '\u5168\u90e8\u5f02\u5e38') : '\u5168\u90e8\u6b63\u5e38', success, failed, total: success + failed,
      reason: records.filter(item => item.result === '\u5931\u8d25').map(item => `${item.account || '\u672a\u77e5\u6765\u6e90'}\uff1a${item.reason || '\u672a\u8bb0\u5f55'}`).join('\uff1b'),
      records: records.splice(0).map((item, itemIndex) => ({ ...item, index: itemIndex + 1, id: `${item.time}-${itemIndex}` })),
    });
  });
  return runs.slice(-limit).reverse().map((run, index) => ({ ...run, index: index + 1 }));
}

const newestFirst = (items) => [...items].sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0));

export function generateYangfanData() {
  return { account: YANGFAN, articles: newestFirst(articleStore().articles.filter(article => article.type === YANGFAN)) };
}

export function generateDashboardData() {
  const store = articleStore();
  const sourceGroups = sources();
  const ai = newestFirst(store.articles.filter(article => article.type === 'AI'));
  const policy = newestFirst(store.articles.filter(article => article.type === POLICY));
  return {
    status: readStatus(),
    totals: { ai: ai.length, policy: policy.length, sources: sourceGroups.ai.length + sourceGroups.policy.length },
    sources: sourceGroups,
    latest: { ai, policy },
    taskLogs: taskLogs(),
    taskRuns: taskRuns(),
    rules: {
      strategy: '\u5148\u5168\u91cf\u6536\u96c6\uff0c\u540e\u7eed\u9010\u6b65\u4f18\u5316\u7b5b\u9009\u6761\u4ef6',
      fields: ['\u6807\u9898', '\u53d1\u5e03\u65f6\u95f4', '\u6765\u6e90', '\u4e3b\u6807\u7b7e', '\u526f\u6807\u7b7e', 'AI\u6458\u8981', '\u6b63\u6587'],
      primaryTags: { ai: ['AI \u8d8b\u52bf', '\u5927\u6a21\u578b', '\u667a\u80fd\u4f53'], policy: [POLICY, '\u516c\u793a\u516c\u544a', '\u7533\u62a5\u901a\u77e5'] },
      secondaryTags: ['\u7533\u62a5', '\u8865\u8d34', '\u8ba4\u5b9a', '\u4f59\u676d', '\u826f\u6e1a\u65b0\u57ce', '\u4eba\u5de5\u667a\u80fd', '\u4f01\u4e1a\u670d\u52a1'],
    },
  };
}
