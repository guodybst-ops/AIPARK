const detailRoot = document.querySelector('[data-policy-detail]');
const detailHeading = document.querySelector('.detail-heading');

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function formatDate(value) {
  const text = String(value || '').trim();
  const matched = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return matched ? `${matched[1]}年${matched[2].padStart(2, '0')}月${matched[3].padStart(2, '0')}日` : (text || '未标注日期');
}

function articleTags(article) {
  return [article.primaryTag, ...(article.secondaryTags || [])].filter(Boolean)
    .map(tag => `<span class="tag tag-blue">${escapeHtml(tag)}</span>`).join('');
}

function renderArticle(article) {
  document.title = `${article.title}｜FoxPolicy`;
  detailHeading.innerHTML = `<div class="detail-heading-main"><div class="detail-tags">${articleTags(article)}</div><h1 id="policy-title">${escapeHtml(article.title)}</h1><dl class="policy-meta"><div><dt>发布来源</dt><dd>${escapeHtml(article.source || '政策来源')}</dd></div><div><dt>发布时间</dt><dd>${formatDate(article.published)}</dd></div></dl></div>${article.sourceUrl ? `<a class="outline-button" href="${escapeHtml(article.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>` : ''}`;
  const articleElement = document.createElement('article');
  articleElement.className = 'policy-article';
  articleElement.innerHTML = `<section><h2>政策摘要</h2><p>${escapeHtml(article.summary || '暂无摘要')}</p></section><section><h2>正文</h2><div class="article-body" style="white-space:pre-wrap">${escapeHtml(article.body || '暂未获取到正文内容。')}</div></section>`;
  const content = document.createElement('div');
  content.className = 'container detail-content';
  content.appendChild(articleElement);
  detailRoot.appendChild(content);
}

async function loadDetail() {
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id) throw new Error('缺少政策文章编号');
  const response = await fetch(`/api/policies/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error('政策文章不存在');
  return response.json();
}

loadDetail().then(renderArticle).catch(() => {
  detailHeading.innerHTML = '<div class="detail-heading-main"><h1>政策文章暂时无法打开</h1><p>该文章可能不存在，或政策数据暂时不可用。</p><a class="outline-button" href="policy-center.html">返回政策中心</a></div>';
});
