document.documentElement.classList.add('js-ready');

const menuButton = document.querySelector('[data-menu-button]');
const mainNav = document.querySelector('[data-main-nav]');
const toast = document.querySelector('[data-toast]');
let toastTimer;

function showToast(message) {
  if (!toast) return;
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('show');
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2600);
}

menuButton?.addEventListener('click', () => {
  const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
  menuButton.setAttribute('aria-expanded', String(!isOpen));
  menuButton.setAttribute('aria-label', isOpen ? '打开导航' : '关闭导航');
  mainNav?.classList.toggle('open', !isOpen);
});

async function readPolicies(query = '') {
  const response = await fetch(`/api/policies${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  if (!response.ok) throw new Error('无法读取政策数据');
  return response.json();
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatDate(value) {
  const text = String(value || '').trim();
  const matched = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return matched ? `${matched[1]}.${matched[2].padStart(2, '0')}.${matched[3].padStart(2, '0')}` : (text || '未标注日期');
}

function tagMarkup(article, limit = 2) {
  return [article.primaryTag, ...(article.secondaryTags || [])].filter(Boolean).slice(0, limit)
    .map(tag => `<span>${escapeHtml(tag)}</span>`).join('');
}

function policyHref(article) {
  return `policy-detail.html?id=${encodeURIComponent(article.id)}`;
}

function applyTotals(data) {
  document.querySelectorAll('[data-policy-total]').forEach(element => { element.textContent = String(data.totalPolicies || 0); });
  document.querySelectorAll('[data-policy-source-total]').forEach(element => { element.textContent = String(data.sourceCount || 0); });
}

function renderHomePolicyCards(articles) {
  const featured = document.querySelector('[data-featured-policy-list]');
  if (featured) {
    featured.innerHTML = articles.slice(0, 3).map((article, index) => `<article class="policy-card${index === 0 ? ' featured-policy' : ''}"><div class="card-topline"><span class="tag ${index === 0 ? 'tag-amber' : 'tag-blue'}">${escapeHtml(article.primaryTag || '政策')}</span><span class="policy-level">${escapeHtml(article.source || '政策来源')}</span></div><h3><a href="${policyHref(article)}">${escapeHtml(article.title)}</a></h3><p>${escapeHtml(article.summary || '暂未获取摘要')}</p><div class="policy-tags">${tagMarkup(article)}</div><footer><span>${escapeHtml(article.source || '政策来源')}</span><time>${formatDate(article.published)}</time></footer></article>`).join('') || '<p class="loading-copy">暂未收录政策文章。</p>';
  }

  const latest = document.querySelector('[data-home-latest]');
  if (latest) {
    latest.innerHTML = articles.slice(0, 3).map(article => `<article><span class="policy-icon blue" aria-hidden="true">政</span><div><strong><a href="${policyHref(article)}">${escapeHtml(article.title)}</a></strong><small>${escapeHtml(article.source || '政策来源')} · ${formatDate(article.published)}</small></div></article>`).join('') || '<p class="loading-copy">暂未收录政策文章。</p>';
  }
}

const searchForm = document.querySelector('[data-hero-search]');
const keywordInput = searchForm?.querySelector('input[name="keyword"]');
searchForm?.addEventListener('submit', event => {
  event.preventDefault();
  const keyword = keywordInput?.value.trim() || '';
  window.location.href = `policy-center.html${keyword ? `?q=${encodeURIComponent(keyword)}` : ''}`;
});

if (document.querySelector('[data-home]')) {
  readPolicies().then(data => {
    applyTotals(data);
    renderHomePolicyCards(data.articles || []);
  }).catch(() => {
    document.querySelectorAll('.loading-copy').forEach(element => { element.textContent = '政策数据暂时无法读取，请稍后刷新。'; });
  });
}
