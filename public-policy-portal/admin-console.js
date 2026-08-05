const adminTabs = Array.from(document.querySelectorAll('[data-admin-tab]'));
const adminPanels = Array.from(document.querySelectorAll('[data-admin-panel]'));
const entryForm = document.querySelector('[data-policy-entry-form]');

function showAdminPanel(name) {
  adminTabs.forEach((tab) => tab.classList.toggle('active', tab.dataset.adminTab === name));
  adminPanels.forEach((panel) => { panel.hidden = panel.dataset.adminPanel !== name; });
}

adminTabs.forEach((tab) => tab.addEventListener('click', () => showAdminPanel(tab.dataset.adminTab)));

entryForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const policy = Object.fromEntries(new FormData(entryForm));
  const drafts = JSON.parse(localStorage.getItem('foxpolicy:policy-drafts') || '[]');
  drafts.unshift({ ...policy, id: `draft-${Date.now()}`, savedAt: new Date().toISOString() });
  localStorage.setItem('foxpolicy:policy-drafts', JSON.stringify(drafts));
  showToast('政策草稿已保存在当前浏览器');
  entryForm.reset();
});

document.querySelector('[data-rss-form]')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const rssUrl = new FormData(event.currentTarget).get('rssUrl');
  showAdminPanel('manual');
  entryForm.elements.title.value = '关于开展2026年度科技型企业创新能力提升项目申报的通知';
  entryForm.elements.source.value = '杭州市科学技术局';
  entryForm.elements.level.value = '市级';
  entryForm.elements.type.value = '资金扶持';
  entryForm.elements.publishDate.value = '2026-08-05';
  entryForm.elements.industry.value = '数字经济、科技服务';
  entryForm.elements.summary.value = `已从 ${rssUrl} 模拟解析：支持科技型企业开展创新能力提升项目。请运营人员核对并补充申报条件。`;
  entryForm.elements.content.value = '【模拟解析内容】\n一、申报对象\n在杭州市依法登记注册的科技型企业。\n\n二、支持内容\n对符合条件的项目给予分类支持。';
  showToast('已模拟解析 RSS 内容，请核对并补充字段');
});
