import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { generateDashboardData } from './dashboard-data.mjs';

const port = Number(process.env.AIPARK_PUBLIC_POLICY_PORT || 3003);
const host = '127.0.0.1';

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function articleExcerpt(article) {
  const text = String(article.aiSummary || article.body || '').replace(/\s+/g, ' ').trim();
  return text.length > 190 ? `${text.slice(0, 190)}...` : text;
}

function policyArticles(snapshot) {
  return [...(snapshot.latest?.policy || [])]
    .filter(article => article && article.id && article.title)
    .sort((left, right) => String(right.published || '').localeCompare(String(left.published || '')));
}

function layout(title, content) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} | AIPARK 政策中心</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f7fb;color:#13213a;font-family:"Microsoft YaHei",Arial,sans-serif}a{color:inherit;text-decoration:none}.site-header{background:#101a2d;color:#fff;border-bottom:3px solid #2563eb}.header-inner,.page{max-width:1120px;margin:0 auto;padding-left:28px;padding-right:28px}.header-inner{min-height:76px;display:flex;align-items:center;gap:14px}.mark{display:grid;place-items:center;width:38px;height:38px;background:#fff;border-radius:7px;color:#111c30;font-weight:900;font-size:19px}.brand strong{display:block;font-size:17px}.brand span{display:block;margin-top:3px;color:#b7c5dd;font-size:12px}.page{padding-top:46px;padding-bottom:64px}.eyebrow{margin:0 0 9px;color:#2563eb;font-size:12px;font-weight:800;letter-spacing:0}.title-row{display:flex;align-items:end;justify-content:space-between;gap:20px}.title-row h1{margin:0;font-size:34px;font-weight:800;letter-spacing:0}.title-row p{margin:0;color:#61718b;font-size:14px}.search{display:flex;gap:10px;margin:30px 0 18px}.search input{min-width:0;flex:1;height:46px;padding:0 14px;border:1px solid #d7e0eb;border-radius:7px;background:#fff;color:#13213a;font-size:14px}.search button{height:46px;padding:0 19px;border:1px solid #1d4ed8;border-radius:7px;background:#2563eb;color:#fff;font-size:14px;font-weight:700;cursor:pointer}.notice{margin:0 0 16px;color:#71809a;font-size:13px}.list{display:grid;gap:12px}.article-card{display:block;border:1px solid #d7e0eb;border-radius:7px;background:#fff;padding:22px;transition:border-color .15s ease,background .15s ease}.article-card:hover{border-color:#94b2e8;background:#f9fbfe}.article-meta{display:flex;gap:9px;color:#697991;font-size:13px}.article-source{color:#2563eb;font-weight:700}.article-card h2{margin:12px 0 10px;font-size:20px;line-height:1.45;font-weight:750}.article-card p{margin:0;color:#54647d;font-size:14px;line-height:1.8}.tags{display:flex;flex-wrap:wrap;gap:7px;margin-top:15px}.tag{border:1px solid #8db6ef;border-radius:999px;padding:3px 9px;color:#1d4ed8;font-size:12px;font-weight:700}.empty,.error{border:1px solid #d7e0eb;border-radius:7px;background:#fff;padding:36px;color:#61718b;text-align:center}.article{border:1px solid #d7e0eb;border-radius:7px;background:#fff;padding:34px}.back{display:inline-flex;align-items:center;gap:7px;border:1px solid #c8d5e6;border-radius:6px;padding:8px 11px;color:#1d4ed8;font-size:14px;font-weight:700}.article h1{margin:25px 0 15px;font-size:31px;line-height:1.35}.article-body{margin-top:28px;padding-top:24px;border-top:1px solid #d7e0eb;color:#263854;font-size:16px;line-height:2;white-space:pre-wrap;word-break:break-word}@media(max-width:640px){.header-inner,.page{padding-left:16px;padding-right:16px}.page{padding-top:30px}.title-row{display:block}.title-row h1{font-size:28px}.title-row p{margin-top:9px}.article{padding:20px}.article h1{font-size:25px}.article-card{padding:18px}.article-card h2{font-size:18px}}
</style></head><body><header class="site-header"><div class="header-inner"><div class="mark">W</div><div class="brand"><strong>AIPARK 政策中心</strong><span>园区政策公开查询</span></div></div></header><main class="page">${content}</main></body></html>`;
}

function listPage(articles, query) {
  const normalizedQuery = String(query || '').trim().toLowerCase();
  const filtered = normalizedQuery
    ? articles.filter(article => `${article.title}\n${article.body}`.toLowerCase().includes(normalizedQuery))
    : articles;
  const cards = filtered.map(article => {
    const tags = [article.primaryTag, ...(article.secondaryTags || []), ...(article.tags || [])]
      .filter(Boolean).slice(0, 3).map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
    return `<a class="article-card" href="/articles/${encodeURIComponent(article.id)}"><div class="article-meta"><span class="article-source">${escapeHtml(article.source || '政策资讯')}</span><span>${escapeHtml(article.published || '')}</span></div><h2>${escapeHtml(article.title)}</h2><p>${escapeHtml(articleExcerpt(article))}</p>${tags ? `<div class="tags">${tags}</div>` : ''}</a>`;
  }).join('');
  return layout('政策文章', `<p class="eyebrow">POLICY INTELLIGENCE</p><div class="title-row"><h1>政策文章</h1><p>已收录 ${articles.length} 篇政策资讯</p></div><form class="search" method="get"><input name="q" value="${escapeHtml(query)}" placeholder="搜索标题或正文"><button type="submit">搜索</button></form><p class="notice">内容由 AIPARK 监测系统更新，仅提供政策资讯阅读。</p><section class="list">${cards || '<div class="empty">没有找到符合条件的政策文章</div>'}</section>`);
}

function articlePage(article) {
  const tags = [article.primaryTag, ...(article.secondaryTags || []), ...(article.tags || [])]
    .filter(Boolean).slice(0, 4).map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
  return layout(article.title, `<article class="article"><a class="back" href="/">&lt; 返回政策文章</a><div class="article-meta" style="margin-top:23px"><span class="article-source">${escapeHtml(article.source || '政策资讯')}</span><span>${escapeHtml(article.published || '')}</span></div><h1>${escapeHtml(article.title)}</h1>${tags ? `<div class="tags">${tags}</div>` : ''}<div class="article-body">${escapeHtml(article.body || '暂未获取到正文内容。')}</div></article>`);
}

function send(response, status, html) {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'cache-control': 'no-store',
  });
  response.end(html);
}

const server = http.createServer(async (request, response) => {
  if (request.method !== 'GET') return send(response, 405, layout('不支持的请求', '<div class="error">仅支持读取政策文章。</div>'));
  try {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const articles = policyArticles(await generateDashboardData());
    if (url.pathname === '/' || url.pathname === '/policy-articles') return send(response, 200, listPage(articles, url.searchParams.get('q') || ''));
    const match = url.pathname.match(/^\/articles\/([^/]+)$/);
    if (match) {
      const article = articles.find(item => item.id === decodeURIComponent(match[1]));
      return article
        ? send(response, 200, articlePage(article))
        : send(response, 404, layout('文章不存在', '<div class="error">文章不存在或暂未公开。</div>'));
    }
    return send(response, 404, layout('页面不存在', '<div class="error">页面不存在。</div>'));
  } catch (error) {
    return send(response, 500, layout('暂时无法加载', '<div class="error">政策数据暂时无法读取，请稍后刷新。</div>'));
  }
});

server.listen(port, host, () => {
  console.log(`AIPARK public policy site listening on http://${host}:${port}`);
});

