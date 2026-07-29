import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.WAM_BRIDGE_PORT || 3031);
const allowedOrigins = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://aipark-wechat-monitor.guodybst.workers.dev',
  ...String(process.env.WAM_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean),
]);
const generatorUrl = new URL('./wechat-dashboard-site/scripts/generate-dashboard-data.mjs', import.meta.url);
let activeRun = null;
let latestRun = null;

function send(response, status, data, origin) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    ...(origin && allowedOrigins.has(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}),
  });
  response.end(JSON.stringify(data));
}

function runView(run) {
  if (!run) return null;
  const { process: child, ...view } = run;
  return view;
}

function startMonitor(command = 'check') {
  if (activeRun?.status === 'running') return null;
  const run = {
    id: crypto.randomUUID(),
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    exitCode: null,
    output: '',
    command,
    process: null,
  };
  const child = spawn(process.execPath, [path.join(here, 'monitor.mjs'), command], {
    cwd: here,
    windowsHide: true,
    env: process.env,
  });
  run.process = child;
  const append = (chunk) => { run.output = `${run.output}${chunk}`.slice(-12000); };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  child.on('error', (error) => {
    run.status = 'failed';
    run.output = `${run.output}\n${error.message}`.slice(-12000);
    run.finishedAt = new Date().toISOString();
    latestRun = run;
    activeRun = null;
  });
  child.on('close', (exitCode) => {
    run.status = exitCode === 0 ? 'succeeded' : 'completed_with_issues';
    run.exitCode = exitCode;
    run.finishedAt = new Date().toISOString();
    latestRun = run;
    activeRun = null;
  });
  activeRun = run;
  latestRun = run;
  return run;
}

async function currentDashboardData() {
  const { generateDashboardData } = await import(generatorUrl.href);
  return generateDashboardData();
}

async function currentYangfanData() {
  const { generateYangfanData } = await import(generatorUrl.href);
  return generateYangfanData();
}

const server = http.createServer(async (request, response) => {
  const origin = String(request.headers.origin || '');
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      ...(origin && allowedOrigins.has(origin) ? {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
        vary: 'Origin',
      } : {}),
    });
    response.end();
    return;
  }
  if (request.method === 'GET' && request.url === '/health') return send(response, 200, { ok: true, active: runView(activeRun) }, origin);
  if (request.method === 'GET' && request.url === '/dashboard') {
    try { return send(response, 200, { data: await currentDashboardData() }, origin); }
    catch (error) { return send(response, 500, { error: error instanceof Error ? error.message : 'Unable to load dashboard data' }, origin); }
  }
  if (request.method === 'GET' && request.url === '/yangfan') {
    try { return send(response, 200, { data: await currentYangfanData() }, origin); }
    catch (error) { return send(response, 500, { error: error instanceof Error ? error.message : 'Unable to load Yangfan articles' }, origin); }
  }
  if (request.method === 'POST' && request.url === '/runs') {
    const run = startMonitor('refresh-and-check');
    return run ? send(response, 202, { run: runView(run) }, origin) : send(response, 409, { error: '已有数据获取任务正在运行，请等待完成后再试。' }, origin);
  }
  if (request.method === 'POST' && request.url === '/sync-sources') {
    const run = startMonitor('sync-sources');
    return run ? send(response, 202, { run: runView(run) }, origin) : send(response, 409, { error: '已有数据获取任务正在运行，请等待完成后再试。' }, origin);
  }
  if (request.method === 'POST' && request.url === '/yangfan-history') {
    const run = startMonitor('yangfan-history');
    return run ? send(response, 202, { run: runView(run) }, origin) : send(response, 409, { error: '已有数据获取任务正在运行，请等待完成后再试。' }, origin);
  }
  if (request.method === 'GET' && request.url?.startsWith('/runs/')) {
    const id = request.url.slice('/runs/'.length);
    const run = activeRun?.id === id ? activeRun : latestRun?.id === id ? latestRun : null;
    return run ? send(response, 200, { run: runView(run) }, origin) : send(response, 404, { error: 'Task not found' }, origin);
  }
  return send(response, 404, { error: 'Not found' }, origin);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Wechat monitor bridge listening on http://127.0.0.1:${port}`);
});
