import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const monitor = path.resolve(here, '..', 'monitor.mjs');
const rules = path.resolve(here, '..', 'filter_rules.json');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-monitor-test-'));

const articles = {
  ai: { aid: 'ai-1', title: 'AI 教育产品更新', digest: '学习报告', link: '', create_time: Math.floor(Date.now() / 1000) },
  policy: { aid: 'p-1', title: '科技企业研发补贴申报通知', digest: '面向园区企业', link: '', create_time: Math.floor(Date.now() / 1000) },
  noise: { aid: 'p-2', title: '周末活动回顾', digest: '活动圆满结束', link: '', create_time: Math.floor(Date.now() / 1000) },
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (url.pathname === '/api/public/v1/authkey') return response.end(JSON.stringify({ code: 0 }));
  if (url.pathname === '/api/public/v1/account') {
    const name = url.searchParams.get('keyword');
    return response.end(JSON.stringify({ base_resp: { ret: 0 }, list: [{ nickname: name, fakeid: name === 'AI测试号' ? 'ai' : 'policy' }] }));
  }
  if (url.pathname === '/api/public/v1/article') {
    const result = url.searchParams.get('fakeid') === 'ai' ? [articles.ai] : [articles.policy, articles.noise];
    return response.end(JSON.stringify({ base_resp: { ret: 0 }, articles: result }));
  }
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (url.pathname === '/body/ai') return response.end('<div id="js_content"><p>AI 大模型帮助学生形成错题闭环，并自动生成个性化学习报告。</p></div>');
  if (url.pathname === '/body/policy') return response.end('<div id="js_content"><section><p>园区科技企业可申报研发补贴，截止日期为本月底。</p></section></div>');
  if (url.pathname === '/body/noise') return response.end('<div id="js_content"><p>本次周末交流活动圆满结束，参与人员进行了合影并分享现场感受。</p></div>');
  response.statusCode = 404; response.end('not found');
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
articles.ai.link = `${baseUrl}/body/ai`;
articles.policy.link = `${baseUrl}/body/policy`;
articles.noise.link = `${baseUrl}/body/noise`;

const config = path.join(temp, 'sources.json'), auth = path.join(temp, 'auth.json');
fs.writeFileSync(config, JSON.stringify({ base_url: baseUrl, backfill_days: 7, ai_accounts: [{ name: 'AI测试号' }], policy_accounts: [{ name: '政策测试号' }] }), 'utf8');
fs.writeFileSync(auth, JSON.stringify({ auth_key: 'test-key' }), 'utf8');

function runMonitor() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [monitor, 'check'], {
      env: { ...process.env, WAM_CONFIG: config, WAM_RULES: rules, WAM_RUNTIME_DIR: path.join(temp, 'runtime'), WAM_AUTH_FILE: auth, WAM_INBOX: path.join(temp, 'inbox'), WAM_STATUS_FILE: path.join(temp, 'status.md') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => output += chunk);
    child.stderr.on('data', chunk => output += chunk);
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(output) : reject(new Error(`monitor exited ${code}\n${output}`)));
  });
}

await runMonitor();
assert.equal(fs.readdirSync(path.join(temp, 'inbox', 'AI')).length, 1, 'AI 文章应入库');
assert.equal(fs.readdirSync(path.join(temp, 'inbox', '政策')).length, 1, '相关政策文章应入库');
assert.match(fs.readFileSync(path.join(temp, 'status.md'), 'utf8'), /已过滤：1 篇/, '无关政策文章应过滤');
await runMonitor();
assert.equal(fs.readdirSync(path.join(temp, 'inbox', 'AI')).length, 1, '第二次检查不应重复写入 AI 文章');
assert.equal(fs.readdirSync(path.join(temp, 'inbox', '政策')).length, 1, '第二次检查不应重复写入政策文章');

server.close();
console.log(`monitor integration test passed: ${temp}`);
