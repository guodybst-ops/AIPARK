import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteRoot = path.resolve(here, '..');
const monitorDir = path.resolve(siteRoot, '..');
const runtimeDir = path.join(monitorDir, '.runtime');
const vaultRoot = path.resolve(monitorDir, '..', '..', '..');
const inboxRoot = path.join(vaultRoot, '01_收件箱', '内容', '公众号监测');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch { return fallback; }
}

function readStatus() {
  const file = path.join(monitorDir, '监测状态.md');
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, 'utf8');
  const get = label => {
    const match = text.match(new RegExp(`- ${label}：([^\\n]+)`));
    return match ? match[1].trim() : '';
  };
  return {
    checkedAt: get('最近检查'),
    status: get('状态') || '未知',
    aiNew: Number((get('新增 AI 文章').match(/\d+/) || ['0'])[0]),
    policyNew: Number((get('新增政策文章').match(/\d+/) || ['0'])[0]),
    filtered: Number((get('已过滤').match(/\d+/) || ['0'])[0]),
    failed: Number((get('失败').match(/\d+/) || ['0'])[0]),
  };
}

function field(markdown, key) {
  const match = markdown.match(new RegExp(`^${key}:\\s*"?([^"\\n]*)"?`, 'm'));
  return match ? match[1].trim() : '';
}

function hitTags(markdown, fallback) {
  const match = markdown.match(/^命中词:\s*\[(.*)\]/m);
  const values = match ? [...match[1].matchAll(/"([^"]+)"/g)].map(item => item[1]) : [];
  return values.length ? values.slice(0, 8) : [fallback];
}

function classifyPrimaryTag(type, title, tags) {
  const corpus = `${title}\n${tags.join('\n')}`;
  if (type === '政策') {
    if (/公示|公告|名单|结果/.test(corpus)) return '公示公告';
    if (/申报|征集|申请|报名|截止|通知/.test(corpus)) return '申报通知';
    return '政策';
  }
  if (/智能体|Agent/i.test(corpus)) return '智能体';
  if (/大模型|模型|LLM/i.test(corpus)) return '大模型';
  return 'AI 趋势';
}

function bodyOf(markdown) {
  return markdown
    .split('---').slice(2).join('---')
    .replace(/!\[[^\]]*]\([^)]+\)/g, '')
    .replace(/^## 来源[\s\S]*$/m, '')
    .replace(/^# .+$/gm, '')
    .replace(/\[[^\]]+]\([^)]+\)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseArticle(file, type) {
  const markdown = fs.readFileSync(file, 'utf8');
  const body = bodyOf(markdown);
  const title = field(markdown, 'title') || path.basename(file, '.md');
  const tags = hitTags(markdown, type);
  const primaryTag = classifyPrimaryTag(type, title, tags);
  const secondaryTags = tags.filter(tag => tag !== type && tag !== primaryTag);
  const summary = field(markdown, 'AI摘要') || field(markdown, '摘要') || body.replace(/\s+/g, ' ').slice(0, 220);
  return {
    id: path.basename(file, '.md').slice(-12), type, status: '待整理', title,
    source: field(markdown, '公众号') || '未知来源',
    published: field(markdown, '发布日期') || '',
    captured: field(markdown, '抓取时间') || '',
    category: field(markdown, '类别') || type,
    grade: field(markdown, '自动检查结果') || (type === 'AI' ? 'B 存参考资料' : '待判断'),
    score: Number(field(markdown, '相关度评分') || 0),
    primaryTag, secondaryTags, tags,
    url: field(markdown, '原始链接') || '',
    aiSummary: summary || '暂无摘要，已保留标题与原文链接。',
    body: body || '正文暂时无法自动抓取，请点击原文查看。',
    read: field(markdown, '已读') || '否',
    transferred: field(markdown, '已转') || '否',
  };
}

function allFiles(type) {
  const dir = path.join(inboxRoot, type);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(file => file.endsWith('.md')).map(file => path.join(dir, file));
}

function latest(type, limit = Number.POSITIVE_INFINITY) {
  return allFiles(type)
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    .slice(0, limit)
    .map(file => parseArticle(file, type));
}

export function generateYangfanData() {
  const articles = latest('洋帆中心').map(article => ({
    id: article.id,
    title: article.title,
    source: article.source,
    published: article.published,
    captured: article.captured,
    url: article.url,
    body: article.body,
  })).sort((a, b) => Date.parse(b.published || '1970-01-01') - Date.parse(a.published || '1970-01-01'));
  return { account: '洋帆中心', articles };
}

function parseLogLine(line, fallbackIndex) {
  const match = line.match(/^\[([^\]]+)\]\s*(.+)$/);
  if (!match) return null;
  const [, time, message] = match;
  if (/本轮完成|已更新网站数据/.test(message)) return { index: fallbackIndex, time, result: '成功', reason: '', message };
  const failure = message.match(/(?:账号检查失败|失败)\s+([^｜：]+)(?:[｜：](.+))?/);
  const success = message.match(/检查完成\s+([^：]+)：发现\s+(\d+)\s+篇未处理文章/);
  if (failure) return { index: fallbackIndex, time, account: failure[1].trim(), result: '失败', reason: (failure[2] || '未记录').trim(), message };
  if (success) return { index: fallbackIndex, time, account: success[1].trim(), result: '成功', reason: '', message };
  return null;
}

function rawLogLines() {
  const dir = path.join(runtimeDir, 'logs');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(file => file.endsWith('.log'))
    .sort()
    .flatMap(file => fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/).filter(Boolean));
}

function taskLogs(limit = 200) {
  const lines = rawLogLines();
  return lines
    .map((line, index) => parseLogLine(line, index + 1))
    .filter(Boolean)
    .slice(-limit)
    .reverse()
    .map((item, index) => ({ ...item, index: index + 1, id: `${item.time}-${index}` }));
}

function runResult(success, failed) {
  if (failed === 0) return '全部正常';
  if (success === 0) return '全部异常';
  return '部分异常';
}

function pushRun(runs, records, finishedAt) {
  const success = records.filter(item => item.result === '成功').length;
  const failed = records.filter(item => item.result === '失败').length;
  const timeKey = (finishedAt || records[0]?.time || String(runs.length + 1)).replace(/\D/g, '');
  const reason = records.filter(item => item.result === '失败').map(item => `${item.account || '未知来源'}：${item.reason || '未记录'}`).join('；');
  runs.push({
    id: `run-${timeKey}-${runs.length + 1}`,
    startedAt: records[0]?.time || finishedAt || '',
    finishedAt: finishedAt || records.at(-1)?.time || '',
    result: runResult(success, failed),
    success,
    failed,
    total: success + failed,
    reason,
    records: records.map((item, index) => ({ ...item, index: index + 1, id: `${item.time}-${index}` })),
  });
}

function taskRuns(limit = 80) {
  const runs = [];
  let records = [];
  rawLogLines().forEach((line, index) => {
    const match = line.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (!match) return;
    const [, time, message] = match;
    const parsed = parseLogLine(line, index + 1);
    if (parsed?.account) records.push(parsed);
    if (/本轮完成/.test(message)) {
      pushRun(runs, records, time);
      records = [];
    }
  });
  if (records.length) pushRun(runs, records, records.at(-1)?.time || '');
  return runs.slice(-limit).reverse().map((run, index) => ({ ...run, index: index + 1 }));
}

function sources() {
  const config = readJson(path.join(monitorDir, 'sources.json'), {});
  return {
    ai: (config.ai_accounts || []).map(item => item.name),
    policy: (config.policy_accounts || []).map(item => item.name),
  };
}

export function generateDashboardData({ writeModule = false } = {}) {
  const status = readStatus();
  const sourceGroups = sources();
  const data = {
    status,
    totals: { ai: allFiles('AI').length, policy: allFiles('政策').length, sources: sourceGroups.ai.length + sourceGroups.policy.length },
    sources: sourceGroups,
    latest: { ai: latest('AI'), policy: latest('政策') },
    taskLogs: taskLogs(),
    taskRuns: taskRuns(),
    rules: {
      strategy: '先全量收集，后续逐步优化筛选条件',
      fields: ['标题', '发布时间', '来源', '主标签', '副标签', 'AI摘要', '正文'],
      primaryTags: { ai: ['AI 趋势', '大模型', '智能体'], policy: ['政策', '公示公告', '申报通知'] },
      secondaryTags: ['申报', '补贴', '认定', '余杭', '良渚新城', '人工智能', '企业服务'],
    },
  };
  if (writeModule) {
    fs.writeFileSync(path.join(siteRoot, 'app', 'dashboardData.ts'), `export const dashboardData = ${JSON.stringify(data, null, 2)} as const;\n`, 'utf8');
  }
  return data;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = generateDashboardData({ writeModule: true });
  console.log(`generated dashboard data: AI ${data.totals.ai}, policy ${data.totals.policy}`);
}
