(() => {
const searchForm = document.querySelector('[data-policy-search]');
const keywordInput = document.querySelector('#policy-keyword');
const list = document.querySelector('[data-policy-list]');
const filterOptions = document.querySelector('[data-filter-options]');
const resultCount = document.querySelector('[data-result-count]');
const activeFilters = document.querySelector('[data-active-filters]');
const emptyState = document.querySelector('[data-empty-state]');
const pagination = document.querySelector('[data-pagination]');
const sortSelect = document.querySelector('[data-sort]');
const pageSize = 12;
let allArticles = [];
let visibleCount = pageSize;
let selectedTags = new Set();
let selectedSources = new Set();

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function formatDate(value) {
  const text = String(value || '').trim();
  const matched = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return matched ? `${matched[1]}.${matched[2].padStart(2, '0')}.${matched[3].padStart(2, '0')}` : (text || '未标注日期');
}

function policyHref(article) {
  return `policy-detail.html?id=${encodeURIComponent(article.id)}`;
}

function tags(article) {
  return [article.primaryTag, ...(article.secondaryTags || [])].filter(Boolean).slice(0, 3)
    .map(tag => `<span class="industry-chip">${escapeHtml(tag)}</span>`).join('');
}

function renderFilterOptions(data) {
  const buildGroup = (title, name, values) => values.length ? `<fieldset><legend>${title}</legend>${values.map(value => `<label><input type="checkbox" name="${name}" value="${escapeHtml(value)}">${escapeHtml(value)}</label>`).join('')}</fieldset>` : '';
  filterOptions.innerHTML = buildGroup('政策类型', 'tag', data.tags || []) + buildGroup('发布来源', 'source', data.sources || []);
  filterOptions.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
    const target = input.name === 'tag' ? selectedTags : selectedSources;
    input.checked ? target.add(input.value) : target.delete(input.value);
    visibleCount = pageSize;
    render();
  }));
}

function filteredArticles() {
  const sorted = [...allArticles].filter(article => {
    const tagOk = !selectedTags.size || selectedTags.has(article.primaryTag);
    const sourceOk = !selectedSources.size || selectedSources.has(article.source);
    return tagOk && sourceOk;
  });
  if (sortSelect?.value === 'source') sorted.sort((a, b) => String(a.source).localeCompare(String(b.source), 'zh-CN'));
  return sorted;
}

function renderActiveFilters() {
  const values = [...selectedTags, ...selectedSources];
  activeFilters.innerHTML = values.map(value => `<button type="button" data-remove-filter="${escapeHtml(value)}">${escapeHtml(value)} <span aria-hidden="true">×</span></button>`).join('');
  activeFilters.hidden = values.length === 0;
  activeFilters.querySelectorAll('[data-remove-filter]').forEach(button => button.addEventListener('click', () => {
    const value = button.dataset.removeFilter;
    selectedTags.delete(value);
    selectedSources.delete(value);
    filterOptions.querySelectorAll('input').forEach(input => { if (input.value === value) input.checked = false; });
    visibleCount = pageSize;
    render();
  }));
}

function render() {
  const filtered = filteredArticles();
  const visible = filtered.slice(0, visibleCount);
  resultCount.textContent = String(filtered.length);
  emptyState.hidden = filtered.length !== 0;
  list.innerHTML = visible.map(article => `<article class="center-policy-card"><div class="policy-status-line"><span class="tag tag-blue">${escapeHtml(article.primaryTag || '政策')}</span><time>发布于 ${formatDate(article.published)}</time></div><h2><a href="${policyHref(article)}">${escapeHtml(article.title)}</a></h2><p>${escapeHtml(article.summary || '暂未获取摘要')}</p><div class="policy-card-bottom"><div><span>${escapeHtml(article.source || '政策来源')}</span>${tags(article)}</div></div></article>`).join('');
  pagination.hidden = visible.length >= filtered.length || filtered.length === 0;
  pagination.innerHTML = pagination.hidden ? '' : '<button type="button" data-load-more>加载更多</button>';
  pagination.querySelector('[data-load-more]')?.addEventListener('click', () => { visibleCount += pageSize; render(); });
  renderActiveFilters();
}

function resetFilters() {
  selectedTags = new Set();
  selectedSources = new Set();
  filterOptions.querySelectorAll('input').forEach(input => { input.checked = false; });
  visibleCount = pageSize;
  render();
}

async function loadPolicies(query = '') {
  list.innerHTML = '<p class="loading-copy">正在读取政策文章…</p>';
  const response = await fetch(`/api/policies${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  if (!response.ok) throw new Error('无法读取政策数据');
  const data = await response.json();
  allArticles = data.articles || [];
  document.querySelectorAll('[data-policy-total]').forEach(element => { element.textContent = String(data.totalPolicies || 0); });
  renderFilterOptions(data);
  render();
}

const initialQuery = new URLSearchParams(window.location.search).get('q') || '';
keywordInput.value = initialQuery;
searchForm?.addEventListener('submit', event => {
  event.preventDefault();
  const query = keywordInput.value.trim();
  history.replaceState(null, '', `policy-center.html${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  selectedTags = new Set();
  selectedSources = new Set();
  visibleCount = pageSize;
  loadPolicies(query).catch(() => { list.innerHTML = '<p class="loading-copy">政策数据暂时无法读取，请稍后刷新。</p>'; });
});
sortSelect?.addEventListener('change', render);
document.querySelector('[data-clear-filters]')?.addEventListener('click', resetFilters);
document.querySelector('[data-reset-empty]')?.addEventListener('click', resetFilters);

loadPolicies(initialQuery).catch(() => { list.innerHTML = '<p class="loading-copy">政策数据暂时无法读取，请稍后刷新。</p>'; });
})();
