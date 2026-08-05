const profileModal = document.querySelector('[data-profile-modal]');
const profileForm = document.querySelector('[data-profile-form]');

function openProfileModal() { if (profileModal) profileModal.hidden = false; }
function closeProfileModal() { if (profileModal) profileModal.hidden = true; }

function recalculateRecommendations(data) {
  const revenue = Number(data.revenue || 0);
  const patents = Number(data.patents || 0);
  const digital = data.industry === '数字经济' || data.industry === '科技服务';
  const certified = ['高新技术企业', '专精特新企业', '科技型中小企业'].includes(data.type);
  const scores = [
    Math.min(98, 50 + (digital ? 20 : 5) + (revenue >= 1000 ? 15 : 4) + (patents >= 1 ? 11 : 0)),
    Math.min(96, 45 + (revenue >= 2000 ? 20 : 8) + (patents >= 5 ? 20 : 5) + (certified ? 6 : 0)),
    Math.min(95, 48 + (certified ? 25 : 6) + (revenue >= 1000 ? 12 : 4) + (patents >= 3 ? 3 : 0)),
    Math.min(93, 50 + (digital ? 20 : 6) + (patents >= 3 ? 10 : 3) + (revenue >= 1000 ? 6 : 2))
  ];
  document.querySelectorAll('.recommend-row:not(.recommend-head) > b').forEach((element, index) => {
    element.textContent = `${scores[index]}%`;
  });
}

function renderCompany(data) {
  if (!data) return;
  document.querySelector('[data-company-name]').textContent = data.name;
  document.querySelector('[data-company-type]').textContent = data.type;
  document.querySelector('[data-company-industry]').textContent = data.industry;
  document.querySelector('[data-revenue]').innerHTML = `${Number(data.revenue || 0).toLocaleString('zh-CN')}<em>万元</em>`;
  document.querySelector('[data-patents]').innerHTML = `${Number(data.patents || 0).toLocaleString('zh-CN')}<em>项</em>`;
  document.querySelector('[data-type-metric]').textContent = data.type;
  document.querySelector('[data-industry-metric]').textContent = data.industry;
  const filled = Object.values(data).filter(Boolean).length;
  const completion = Math.round((filled / Object.keys(data).length) * 100);
  document.querySelector('[data-completion]').textContent = `${completion}%`;
  document.querySelector('[data-completion-progress]').value = completion;
  Object.entries(data).forEach(([name, value]) => {
    const field = profileForm?.elements.namedItem(name);
    if (field) field.value = value;
  });
  recalculateRecommendations(data);
}

document.querySelectorAll('[data-open-profile]').forEach((button) => button.addEventListener('click', openProfileModal));
document.querySelectorAll('[data-close-profile]').forEach((button) => button.addEventListener('click', closeProfileModal));
profileModal?.addEventListener('click', (event) => { if (event.target === profileModal) closeProfileModal(); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeProfileModal(); });

profileForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(profileForm));
  localStorage.setItem('foxpolicy:company', JSON.stringify(data));
  renderCompany(data);
  closeProfileModal();
  showToast('企业数据已更新，推荐结果已重新计算');
});

try {
  const savedCompany = JSON.parse(localStorage.getItem('foxpolicy:company'));
  if (savedCompany) renderCompany(savedCompany);
} catch (error) {
  localStorage.removeItem('foxpolicy:company');
}
