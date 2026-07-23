import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const inbox = path.join(root, '01_收件箱', '内容', '公众号监测');
const dryRun = process.argv.includes('--dry-run');
const input = process.argv.slice(2).find(value => value !== '--dry-run');

if (!input) {
  console.error('用法：node import_articles.mjs <JSON 文件或目录> [--dry-run]');
  process.exit(1);
}
if (!fs.existsSync(input)) {
  console.error(`找不到输入路径：${input}`);
  process.exit(1);
}

const loadJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const stripHtml = value => String(value ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const pick = (item, names) => names.map(name => item[name]).find(Boolean) ? stripHtml(names.map(name => item[name]).find(Boolean)) : '';
const hits = (corpus, terms) => terms.filter(term => term && !term.startsWith('请替换') && corpus.toLowerCase().includes(term.toLowerCase()));
const safeName = name => (name.replace(/[\\/:*?"<>|]/g, '-').replace(/[ .]+$/g, '').slice(0, 100) || '未命名文章');

function findJsonFiles(target) {
  if (fs.statSync(target).isFile()) return [target];
  const files = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) files.push(...findJsonFiles(full));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) files.push(full);
  }
  return files;
}

function recordsFrom(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const key of ['articles', 'data', 'items', 'list', 'results']) if (Array.isArray(data[key])) return data[key];
  return [data];
}

function render(article, track, score, matched, sourceFile) {
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'short' }).format(new Date()).replace(' ', ' ');
  const quote = value => String(value).replaceAll('"', "'");
  const frontmatter = [
    '---', `title: "${quote(article.title)}"`, `公众号: "${quote(article.account || '未知')}"`,
    `发布日期: ${article.published || '未知'}`, `抓取时间: ${now}`, `类别: ${track}`,
    `相关度评分: ${score}`, `命中词: [${matched.map(term => `"${term}"`).join(', ')}]`,
    `原始链接: "${article.url}"`, `导入来源: "${path.basename(sourceFile)}"`, '---'
  ];
  return `${frontmatter.join('\n')}\n\n# ${article.title}\n\n${article.content || '（导出内容未包含正文，请通过原始链接查看。）'}\n`;
}

const sources = loadJson(path.join(here, 'sources.json'));
const rules = loadJson(path.join(here, 'filter_rules.json'));
const accountName = x => typeof x === 'string' ? x : x?.name || '';
const aiAccounts = new Set((sources.ai_accounts || []).map(accountName).filter(x => !x.startsWith('请替换')).map(x => x.toLowerCase()));
const policyAccounts = new Set((sources.policy_accounts || []).map(accountName).filter(x => !x.startsWith('请替换')).map(x => x.toLowerCase()));
let written = 0, skipped = 0, duplicates = 0;

for (const jsonFile of findJsonFiles(input)) {
  let records;
  try { records = recordsFrom(loadJson(jsonFile)); }
  catch (error) { console.log(`跳过 ${path.basename(jsonFile)}：${error.message}`); continue; }
  for (const raw of records) {
    if (!raw || typeof raw !== 'object') continue;
    const article = {
      title: pick(raw, ['title', 'article_title', 'name']), content: pick(raw, ['content', 'html', 'body', 'digest', 'description']),
      account: pick(raw, ['account', 'author', 'source', 'biz_name', 'nickname']), published: pick(raw, ['publish_time', 'published_at', 'date', 'create_time', 'time']),
      url: pick(raw, ['url', 'link', 'article_url', 'content_url'])
    };
    if (!article.title) { skipped++; continue; }
    const corpus = Object.values(article).join(' '), account = article.account.toLowerCase();
    const policyHits = hits(corpus, rules.policy_terms), businessHits = hits(corpus, rules.business_terms), parkHits = hits(corpus, rules.park_terms), excluded = hits(corpus, rules.exclude_terms);
    let track, score, matched;
    if (aiAccounts.has(account)) { track = 'AI'; score = 10; matched = []; }
    else if (policyAccounts.has(account) || policyHits.length) {
      score = policyHits.length + businessHits.length + parkHits.length * 2 - excluded.length * 2;
      if (!policyHits.length || !(businessHits.length || parkHits.length) || score < rules.minimum_policy_score) { skipped++; continue; }
      track = '政策'; matched = [...policyHits, ...businessHits, ...parkHits];
    } else { skipped++; continue; }
    const id = crypto.createHash('sha256').update(article.url || article.title + article.account).digest('hex').slice(0, 12);
    const destination = path.join(inbox, track, `${safeName(article.title)}--${id}.md`);
    if (fs.existsSync(destination)) { duplicates++; continue; }
    console.log(`[${track}] ${article.title}（评分 ${score}）`);
    if (!dryRun) { fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.writeFileSync(destination, render(article, track, score, matched, jsonFile), 'utf8'); written++; }
  }
}
console.log(`完成：写入 ${written} 篇，跳过 ${skipped} 篇，去重 ${duplicates} 篇。`);
