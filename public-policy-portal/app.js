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

document.addEventListener('click', (event) => {
  if (!mainNav?.classList.contains('open')) return;
  if (mainNav.contains(event.target) || menuButton?.contains(event.target)) return;
  mainNav.classList.remove('open');
  menuButton?.setAttribute('aria-expanded', 'false');
  menuButton?.setAttribute('aria-label', '打开导航');
});

const searchForm = document.querySelector('[data-hero-search]');
const keywordInput = searchForm?.querySelector('input[name="keyword"]');

searchForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const keyword = keywordInput?.value.trim();
  if (!keyword) {
    keywordInput?.focus();
    showToast('请输入想查找的政策关键词');
    return;
  }
  sessionStorage.setItem('foxpolicy:keyword', keyword);
  window.location.href = 'policy-center.html';
});

document.querySelectorAll('[data-keyword]').forEach((button) => {
  button.addEventListener('click', () => {
    if (!keywordInput) return;
    keywordInput.value = button.dataset.keyword || '';
    keywordInput.focus();
  });
});

document.querySelectorAll('[data-coming-soon]').forEach((element) => {
  element.addEventListener('click', () => {
    if (element.textContent.includes('园区管理端')) {
      window.location.href = 'admin-console.html';
      return;
    }
    if (element.textContent.includes('企业工作台')) {
      window.location.href = 'enterprise-dashboard.html';
      return;
    }
    showToast('本期先完成前台业务原型，账号与权限将在下一期接入');
  });
});

document.querySelectorAll('[data-future-page]').forEach((link) => {
  link.addEventListener('click', (event) => {
    if (!link.hasAttribute('data-future-page')) return;
    const target = link.getAttribute('href');
    const readyPages = ['policy-center.html', 'policy-detail.html', 'enterprise-service.html', 'enterprise-dashboard.html', 'application-tracker.html', 'about.html', 'admin-console.html'];
    if (target && readyPages.some((page) => target.startsWith(page))) return;
    if (target && !target.startsWith('#')) {
      event.preventDefault();
      showToast('该页面将在后续步骤中接入，当前先验收首页');
    }
  });
});

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function animateCount(element) {
  const target = Number(element.dataset.count || 0);
  if (!target || element.dataset.animated === 'true') return;
  element.dataset.animated = 'true';

  if (reducedMotion) {
    element.textContent = target.toLocaleString('zh-CN');
    return;
  }

  const startTime = performance.now();
  const duration = 1050;
  const tick = (now) => {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = Math.floor(target * eased).toLocaleString('zh-CN');
    if (progress < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const countObserver = new IntersectionObserver((entries, observer) => {
  entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    animateCount(entry.target);
    observer.unobserve(entry.target);
  });
}, { threshold: 0.35 });

document.querySelectorAll('[data-count]').forEach((element) => countObserver.observe(element));

if (document.querySelector('[data-home]')) {
  const escapePolicyHtml = (value = '') => String(value)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');

  const policyDate = (value = '') => {
    const matched = String(value).match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    return matched ? `${matched[1]}.${matched[2].padStart(2, '0')}.${matched[3].padStart(2, '0')}` : (value || '未标注日期');
  };

  const policyLink = (article) => `policy-detail.html?id=${encodeURIComponent(article.id)}`;

  const policyTags = (article) => [article.primaryTag, ...(article.secondaryTags || [])]
    .filter(Boolean).slice(0, 3).map((tag) => `<span>${escapePolicyHtml(tag)}</span>`).join('');

  const renderHomepagePolicies = (data) => {
    const articles = data.articles || [];
    const heroPolicyCount = document.querySelector('.hero-stats strong[data-count]');
    if (heroPolicyCount) {
      heroPolicyCount.textContent = String(data.totalPolicies || 0);
      heroPolicyCount.dataset.count = String(data.totalPolicies || 0);
      heroPolicyCount.dataset.animated = 'true';
    }
    const trustCounts = document.querySelectorAll('.trust-stats strong[data-count]');
    if (trustCounts[0]) {
      trustCounts[0].textContent = String(data.sourceCount || 0);
      trustCounts[0].dataset.count = String(data.sourceCount || 0);
      trustCounts[0].dataset.animated = 'true';
    }
    if (trustCounts[1]) {
      trustCounts[1].textContent = String(data.totalPolicies || 0);
      trustCounts[1].dataset.count = String(data.totalPolicies || 0);
      trustCounts[1].dataset.animated = 'true';
    }

    const cards = document.querySelector('.policy-grid');
    if (cards) {
      cards.innerHTML = articles.slice(0, 3).map((article, index) => `<article class="policy-card${index === 0 ? ' featured-policy' : ''}"><div class="card-topline"><span class="tag ${index === 0 ? 'tag-amber' : index === 1 ? 'tag-blue' : 'tag-cyan'}">${escapePolicyHtml(article.primaryTag || '政策')}</span><span class="policy-level">${escapePolicyHtml(article.source || '政策来源')}</span></div><h3><a href="${policyLink(article)}">${escapePolicyHtml(article.title)}</a></h3><p>${escapePolicyHtml(article.summary || '暂未获取摘要')}</p><div class="policy-tags">${policyTags(article)}</div><footer><span>${escapePolicyHtml(article.source || '政策来源')}</span><time>${policyDate(article.published)}</time></footer></article>`).join('');
    }

    const latest = document.querySelector('.mini-policy-list');
    if (latest) {
      latest.innerHTML = articles.slice(0, 3).map((article, index) => `<article><span class="policy-icon ${index === 0 ? 'amber' : index === 1 ? 'blue' : 'cyan'}" aria-hidden="true">政</span><div><strong><a href="${policyLink(article)}">${escapePolicyHtml(article.title)}</a></strong><small>${escapePolicyHtml(article.source || '政策来源')} · ${policyDate(article.published)}</small></div></article>`).join('');
    }
  };

  fetch('/api/policies')
    .then((response) => {
      if (!response.ok) throw new Error('Policy data unavailable');
      return response.json();
    })
    .then(renderHomepagePolicies)
    .catch(() => showToast('政策数据暂时无法读取，请稍后刷新'));
}
