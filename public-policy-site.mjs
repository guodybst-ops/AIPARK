import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDashboardData } from './dashboard-data.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const portalDir = path.join(here, 'public-policy-portal');
const port = Number(process.env.AIPARK_PUBLIC_POLICY_PORT || 3003);
const host = '127.0.0.1';

const staticFiles = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/policy-center.html', 'policy-center.html'],
  ['/policy-detail.html', 'policy-detail.html'],
  ['/enterprise-service.html', 'enterprise-service.html'],
  ['/enterprise-dashboard.html', 'enterprise-dashboard.html'],
  ['/application-tracker.html', 'application-tracker.html'],
  ['/admin-console.html', 'admin-console.html'],
  ['/about.html', 'about.html'],
  ['/styles.css', 'styles.css'],
  ['/app.js', 'app.js'],
  ['/policy-center.js', 'policy-center.js'],
  ['/policy-detail.js', 'policy-detail.js'],
  ['/enterprise-dashboard.js', 'enterprise-dashboard.js'],
  ['/application-tracker.js', 'application-tracker.js'],
  ['/admin-console.js', 'admin-console.js'],
]);

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
};

function policyArticles(snapshot) {
  return [...(snapshot.latest?.policy || [])]
    .filter(article => article && article.id && article.title)
    .sort((left, right) => String(right.published || '').localeCompare(String(left.published || '')));
}

function excerpt(value, limit = 220) {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  return normalized.length > limit ? `${normalized.slice(0, limit)}...` : normalized;
}

function policySummary(article) {
  return {
    id: article.id,
    title: article.title,
    source: article.source,
    published: article.published,
    primaryTag: article.primaryTag,
    secondaryTags: article.secondaryTags || [],
    tags: article.tags || [],
    summary: excerpt(article.aiSummary || article.body),
    sourceUrl: article.url || '',
  };
}

function publicPolicy(article) {
  return { ...policySummary(article), body: article.body || '' };
}

function matchesQuery(article, query) {
  if (!query) return true;
  const corpus = [
    article.title,
    article.source,
    article.primaryTag,
    ...(article.secondaryTags || []),
    ...(article.tags || []),
    article.aiSummary,
    article.body,
  ].join('\n').toLocaleLowerCase('zh-CN');
  return corpus.includes(query.toLocaleLowerCase('zh-CN'));
}

function baseHeaders(contentType) {
  return {
    'content-type': contentType,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-frame-options': 'DENY',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  };
}

function sendJson(response, status, payload) {
  response.writeHead(status, baseHeaders('application/json; charset=utf-8'));
  response.end(JSON.stringify(payload));
}

function sendError(response, status, message) {
  response.writeHead(status, baseHeaders('text/plain; charset=utf-8'));
  response.end(message);
}

async function sendStatic(response, fileName) {
  const filePath = path.join(portalDir, fileName);
  try {
    const content = await fs.readFile(filePath);
    response.writeHead(200, baseHeaders(contentTypes[path.extname(fileName)] || 'application/octet-stream'));
    response.end(content);
  } catch {
    sendError(response, 404, 'Page not found');
  }
}

const server = http.createServer(async (request, response) => {
  if (request.method !== 'GET') {
    sendError(response, 405, 'Only read-only policy pages are available.');
    return;
  }

  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  const staticFile = staticFiles.get(url.pathname);
  if (staticFile) {
    await sendStatic(response, staticFile);
    return;
  }

  try {
    const articles = policyArticles(await generateDashboardData());
    if (url.pathname === '/api/policies') {
      const query = String(url.searchParams.get('q') || '').trim();
      const filtered = articles.filter(article => matchesQuery(article, query));
      const sources = [...new Set(articles.map(article => article.source).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
      const tags = [...new Set(articles.map(article => article.primaryTag).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
      sendJson(response, 200, {
        total: filtered.length,
        totalPolicies: articles.length,
        sourceCount: sources.length,
        sources,
        tags,
        articles: filtered.map(policySummary),
      });
      return;
    }

    const detailMatch = url.pathname.match(/^\/api\/policies\/([^/]+)$/);
    if (detailMatch) {
      const id = decodeURIComponent(detailMatch[1]);
      const article = articles.find(item => item.id === id);
      if (!article) {
        sendJson(response, 404, { error: 'Policy article not found.' });
        return;
      }
      sendJson(response, 200, publicPolicy(article));
      return;
    }
  } catch (error) {
    console.error('Unable to read public policy data:', error);
    sendJson(response, 503, { error: 'Policy data is temporarily unavailable.' });
    return;
  }

  sendError(response, 404, 'Page not found');
});

server.listen(port, host, () => {
  console.log(`AIPARK public policy site listening on http://${host}:${port}`);
});
