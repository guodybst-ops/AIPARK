import fs from 'node:fs';
import path from 'node:path';

const vaultRoot = path.resolve(process.cwd(), '..', '..', '..', '..');
const monitorRoot = path.join(vaultRoot, '01_收件箱', '内容', '公众号监测');

function field(markdown, key) {
  const match = markdown.match(new RegExp(`^${key}:\\s*"?([^"\\n]*)"?`, 'm'));
  return match ? match[1].trim() : '';
}

function hits(markdown) {
  const match = markdown.match(/^命中词:\s*\[(.*)\]/m);
  if (!match) return [];
  return [...match[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
}

function cleanBody(markdown) {
  const body = markdown.split('---').slice(2).join('---');
  return body
    .replace(/!\[[^\]]*]\([^)]+\)/g, '')
    .replace(/\[[^\]]+]\([^)]+\)/g, '')
    .replace(/^# .+$/gm, '')
    .replace(/^## 来源[\s\S]*$/m, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseArticle(file) {
  const markdown = fs.readFileSync(file, 'utf8');
  const body = cleanBody(markdown);
  const title = field(markdown, 'title') || path.basename(file, '.md');
  return {
    title,
    source: field(markdown, '公众号'),
    published: field(markdown, '发布日期'),
    captured: field(markdown, '抓取时间'),
    category: field(markdown, '类别'),
    grade: field(markdown, '自动检查结果'),
    score: Number(field(markdown, '相关度评分') || 0),
    tags: hits(markdown),
    url: field(markdown, '原始链接'),
    summary: body.slice(0, 160).replace(/\s+/g, ' '),
    body: body.slice(0, 900),
  };
}

function latest(type, limit = 8) {
  const dir = path.join(monitorRoot, type);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(file => file.endsWith('.md'))
    .map(file => path.join(dir, file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    .slice(0, limit)
    .map(parseArticle);
}

function count(type) {
  const dir = path.join(monitorRoot, type);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(file => file.endsWith('.md')).length : 0;
}

const data = {
  generatedAt: new Date().toISOString(),
  totals: {
    ai: count('AI'),
    policy: count('政策'),
  },
  latest: {
    ai: latest('AI'),
    policy: latest('政策'),
  },
};

console.log(JSON.stringify(data, null, 2));
