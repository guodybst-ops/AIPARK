import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtimeDir = path.join(here, '.runtime');
const legacyArticlesPath = path.join(runtimeDir, 'articles.json');
const configPath = path.join(here, 'sources.json');
const statusPath = path.join(here, '\u76d1\u6d4b\u72b6\u6001.md');
const POLICY = '\u653f\u7b56';
const YANGFAN = '\u6d0b\u5e06\u4e2d\u5fc3';
const NO = '\u5426';
const mysqlConfigPath = process.env.AIPARK_MYSQL_CONFIG || path.join(process.env.ProgramData || 'C:\\ProgramData', 'AIPARK', 'mysql.json');
let pool;
let initialized;

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch { return fallback; }
};

function databaseConfig() {
  const config = readJson(mysqlConfigPath, null);
  if (!config?.host || !config?.database || !config?.user || !config?.password) {
    throw new Error(`MySQL \u8fde\u63a5\u914d\u7f6e\u7f3a\u5931\uff1a${mysqlConfigPath}`);
  }
  return config;
}

function database() {
  if (!pool) {
    const config = databaseConfig();
    pool = mysql.createPool({
      host: config.host,
      port: Number(config.port || 3306),
      database: config.database,
      user: config.user,
      password: config.password,
      waitForConnections: true,
      connectionLimit: 5,
      charset: 'utf8mb4',
    });
  }
  return pool;
}

const parseJson = (value, fallback = []) => {
  try { return typeof value === 'string' ? JSON.parse(value) : value || fallback; }
  catch { return fallback; }
};

function normalizeRow(row) {
  return {
    id: row.article_id,
    type: row.article_type,
    title: row.title,
    source: row.source,
    published: row.published || '',
    captured: row.captured || '',
    category: row.category || row.article_type,
    primaryTag: row.primary_tag || '',
    secondaryTags: parseJson(row.secondary_tags),
    tags: parseJson(row.tags),
    url: row.url || '',
    aiSummary: row.ai_summary || '',
    body: row.body || '',
    read: row.is_read || NO,
    transferred: row.is_transferred || NO,
  };
}

function values(article) {
  const url = String(article.url || '');
  const recordKey = crypto.createHash('sha256').update(`${article.id}\n${url}\n${article.source || ''}`).digest('hex');
  return [
    recordKey, String(article.id), String(article.type), String(article.title || ''), String(article.source || ''),
    String(article.published || ''), String(article.captured || ''), String(article.category || article.type),
    String(article.primaryTag || ''), JSON.stringify(article.secondaryTags || []), JSON.stringify(article.tags || []),
    url, crypto.createHash('sha256').update(url || String(article.id)).digest('hex'), String(article.aiSummary || ''),
    String(article.body || ''), String(article.read || NO), String(article.transferred || NO),
  ];
}

async function migrateLegacyJson() {
  const db = database();
  const [marker] = await db.execute("SELECT value FROM aipark_meta WHERE `key` = 'articles_json_migrated'");
  if (marker.length) return;
  const legacy = readJson(legacyArticlesPath, { articles: [] });
  const articles = Array.isArray(legacy.articles) ? legacy.articles : [];
  const sql = `INSERT IGNORE INTO articles
    (record_key, article_id, article_type, title, source, published, captured, category, primary_tag, secondary_tags, tags, url, url_hash, ai_summary, body, is_read, is_transferred)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), CAST(? AS JSON), ?, ?, ?, ?, ?, ?)`;
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    for (const article of articles) await connection.execute(sql, values(article));
    await connection.execute("INSERT INTO aipark_meta (`key`, value) VALUES ('articles_json_migrated', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)", [JSON.stringify({ count: articles.length, migratedAt: new Date().toISOString() })]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function initializeArticleStorage() {
  if (!initialized) {
    initialized = (async () => {
      const db = database();
      await db.query(`CREATE TABLE IF NOT EXISTS articles (
        record_key CHAR(64) NOT NULL,
        article_id VARCHAR(128) NOT NULL,
        article_type VARCHAR(32) NOT NULL,
        title TEXT NOT NULL,
        source VARCHAR(255) NOT NULL,
        published VARCHAR(64) NOT NULL DEFAULT '',
        captured VARCHAR(64) NOT NULL DEFAULT '',
        category VARCHAR(64) NOT NULL DEFAULT '',
        primary_tag VARCHAR(128) NOT NULL DEFAULT '',
        secondary_tags JSON NOT NULL,
        tags JSON NOT NULL,
        url TEXT NOT NULL,
        url_hash CHAR(64) NOT NULL,
        ai_summary TEXT NOT NULL,
        body MEDIUMTEXT NOT NULL,
        is_read VARCHAR(8) NOT NULL DEFAULT '${NO}',
        is_transferred VARCHAR(8) NOT NULL DEFAULT '${NO}',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (record_key),
        UNIQUE KEY articles_url_hash_unique (url_hash),
        KEY articles_type_published_idx (article_type, published),
        KEY articles_source_idx (source)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      await db.query(`CREATE TABLE IF NOT EXISTS aipark_meta (
        \`key\` VARCHAR(128) NOT NULL PRIMARY KEY,
        value JSON NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      await migrateLegacyJson();
    })();
  }
  await initialized;
}

export async function closeArticleStorage() {
  if (!pool) return;
  const current = pool;
  pool = undefined;
  initialized = undefined;
  await current.end();
}

export async function articleTotals() {
  await initializeArticleStorage();
  const [rows] = await database().query('SELECT article_type AS type, COUNT(*) AS total FROM articles GROUP BY article_type');
  return new Map(rows.map(row => [row.type, Number(row.total)]));
}

export async function upsertArticle(article) {
  await initializeArticleStorage();
  const [result] = await database().execute(`INSERT IGNORE INTO articles
    (record_key, article_id, article_type, title, source, published, captured, category, primary_tag, secondary_tags, tags, url, url_hash, ai_summary, body, is_read, is_transferred)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), CAST(? AS JSON), ?, ?, ?, ?, ?, ?)`, values(article));
  return result.affectedRows > 0;
}

export function capturedArticle({ id, type, source, article, body, decision, published, captured }) {
  const tags = [...new Set(decision?.hits || [])];
  const corpus = `${article.title || ''}\n${tags.join('\n')}`;
  const primaryTag = type === POLICY
    ? (/\u516c\u793a|\u516c\u544a|\u540d\u5355|\u7ed3\u679c/.test(corpus) ? '\u516c\u793a\u516c\u544a' : /\u7533\u62a5|\u5f81\u96c6|\u7533\u8bf7|\u62a5\u540d|\u622a\u6b62|\u901a\u77e5/.test(corpus) ? '\u7533\u62a5\u901a\u77e5' : POLICY)
    : (/\u667a\u80fd\u4f53|Agent/i.test(corpus) ? '\u667a\u80fd\u4f53' : /\u5927\u6a21\u578b|\u6a21\u578b|LLM/i.test(corpus) ? '\u5927\u6a21\u578b' : 'AI \u8d8b\u52bf');
  return {
    id,
    type,
    title: String(article.title || '\u672a\u547d\u540d\u6587\u7ae0'),
    source,
    published,
    captured,
    category: type,
    primaryTag,
    secondaryTags: tags.filter(tag => tag !== type && tag !== primaryTag),
    tags: tags.length ? tags : [type],
    url: String(article.link || ''),
    aiSummary: String(article.digest || body || '').replace(/\s+/g, ' ').slice(0, 220),
    body,
    read: NO,
    transferred: NO,
  };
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

async function articlesOf(type) {
  await initializeArticleStorage();
  const [rows] = await database().execute('SELECT * FROM articles WHERE article_type = ? ORDER BY published DESC, created_at DESC', [type]);
  return rows.map(normalizeRow);
}

export async function generateYangfanData() {
  return { account: YANGFAN, articles: await articlesOf(YANGFAN) };
}

export async function generateDashboardData() {
  const [ai, policy] = await Promise.all([articlesOf('AI'), articlesOf(POLICY)]);
  const sourceGroups = sources();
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
