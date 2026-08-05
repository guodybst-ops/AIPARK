const kanban = document.querySelector('[data-kanban]');
const cards = () => Array.from(document.querySelectorAll('.application-card'));
const drawer = document.querySelector('[data-application-drawer]');
const drawerBackdrop = document.querySelector('[data-drawer-backdrop]');
const drawerStage = document.querySelector('[data-drawer-stage]');
let activeCard = null;

try {
  const savedBoard = JSON.parse(localStorage.getItem('foxpolicy:board')) || [];
  savedBoard.forEach(({ id, stage }) => {
    const card = document.querySelector(`[data-application-id="${id}"]`);
    const zone = document.querySelector(`.kanban-column[data-stage="${stage}"] .kanban-dropzone`);
    if (card && zone) zone.appendChild(card);
  });
} catch (error) {
  localStorage.removeItem('foxpolicy:board');
}

function updateCounts() {
  document.querySelectorAll('.kanban-column').forEach((column) => {
    const stage = column.dataset.stage;
    const count = column.querySelectorAll('.application-card').length;
    column.querySelector('header b').textContent = count;
    document.querySelector(`[data-stage-count="${stage}"]`).textContent = count;
  });
}

function persistBoard() {
  const state = cards().map((card) => ({ id: card.dataset.applicationId, stage: card.closest('.kanban-column').dataset.stage }));
  localStorage.setItem('foxpolicy:board', JSON.stringify(state));
}

function openDrawer(card) {
  activeCard = card;
  document.querySelector('[data-drawer-title]').textContent = card.querySelector('h3').textContent;
  document.querySelector('[data-drawer-deadline]').textContent = card.dataset.deadline === '2099-12-31' ? '长期有效' : card.dataset.deadline;
  drawerStage.value = card.closest('.kanban-column').dataset.stage;
  document.querySelector('[data-application-note]').value = localStorage.getItem(`foxpolicy:note:${card.dataset.applicationId}`) || '';
  drawer?.setAttribute('aria-hidden', 'false');
  if (drawerBackdrop) drawerBackdrop.hidden = false;
}

function closeDrawer() { drawer?.setAttribute('aria-hidden', 'true'); if (drawerBackdrop) drawerBackdrop.hidden = true; activeCard = null; }

cards().forEach((card) => {
  card.addEventListener('click', (event) => { if (!event.target.closest('button')) openDrawer(card); });
  card.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDrawer(card); } });
  card.addEventListener('dragstart', () => { card.classList.add('dragging'); activeCard = card; });
  card.addEventListener('dragend', () => { card.classList.remove('dragging'); document.querySelectorAll('.kanban-column').forEach((col) => col.classList.remove('drag-over')); activeCard = null; });
});

document.querySelectorAll('.kanban-column').forEach((column) => {
  column.addEventListener('dragover', (event) => { event.preventDefault(); column.classList.add('drag-over'); });
  column.addEventListener('dragleave', () => column.classList.remove('drag-over'));
  column.addEventListener('drop', (event) => {
    event.preventDefault();
    const dragging = document.querySelector('.application-card.dragging');
    if (dragging) column.querySelector('.kanban-dropzone').appendChild(dragging);
    column.classList.remove('drag-over'); updateCounts(); persistBoard(); showToast(`申报阶段已更新为“${column.dataset.stage}”`);
  });
});

drawerStage?.addEventListener('change', () => {
  if (!activeCard) return;
  const destination = document.querySelector(`.kanban-column[data-stage="${drawerStage.value}"] .kanban-dropzone`);
  destination?.appendChild(activeCard);
  const timeline = document.querySelector('.status-timeline');
  if (timeline) {
    const item = document.createElement('li');
    item.innerHTML = `<b></b><div><strong>状态更新为“${drawerStage.value}”</strong><small>刚刚</small></div>`;
    timeline.prepend(item);
  }
  updateCounts(); persistBoard(); showToast('申报状态已更新');
});
document.querySelector('[data-save-note]')?.addEventListener('click', () => { if (!activeCard) return; localStorage.setItem(`foxpolicy:note:${activeCard.dataset.applicationId}`, document.querySelector('[data-application-note]').value); showToast('备注已保存'); });
document.querySelector('[data-close-drawer]')?.addEventListener('click', closeDrawer); drawerBackdrop?.addEventListener('click', closeDrawer); document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeDrawer(); });
document.querySelector('[data-board-filter]')?.addEventListener('change', (event) => { const urgentOnly = event.target.value === 'urgent'; cards().forEach((card) => { card.hidden = urgentOnly && !card.querySelector('time')?.classList.contains('urgent'); }); });
updateCounts();
