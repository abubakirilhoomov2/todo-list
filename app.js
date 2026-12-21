/* Patrick — beginner-friendly task manager. */
const STORAGE_KEY = 'patrick-tasks-v1';
const CATEGORY_KEY = 'patrick-categories-v1';
const XP_KEY = 'patrick-xp-v1';
const PRIORITIES = { high: { label: 'Срочно', order: 0 }, medium: { label: 'Обычно', order: 1 }, low: { label: 'Спокойно', order: 2 } };
const INITIAL_CATEGORIES = [
  { id: 'work', name: 'Работа', color: 'violet' },
  { id: 'personal', name: 'Личное', color: 'peach' },
  { id: 'health', name: 'Здоровье', color: 'mint' },
  { id: 'ideas', name: 'Идеи', color: 'blue' }
];
const safeRead = (key, fallback) => { try { const value = JSON.parse(localStorage.getItem(key)); return value ?? fallback; } catch { return fallback; } };
let tasks = safeRead(STORAGE_KEY, []);
if (!Array.isArray(tasks)) tasks = [];
let categories = safeRead(CATEGORY_KEY, INITIAL_CATEGORIES);
if (!Array.isArray(categories) || categories.length === 0) categories = [...INITIAL_CATEGORIES];
let xp = Math.max(0, Number(safeRead(XP_KEY, 0)) || 0);
let currentView = 'all';
let currentFilter = 'all';
let sortByPriority = true;
let editingId = null;
let timerRemaining = 25 * 60;
let timerTotal = 25 * 60;
let timerInterval = null;
let timerOnBreak = false;
const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => Array.from(parent.querySelectorAll(selector));
const saveTasks = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); } catch { showToast('Браузер не смог сохранить задачи.'); } };
const saveCategories = () => { try { localStorage.setItem(CATEGORY_KEY, JSON.stringify(categories)); } catch { showToast('Браузер не смог сохранить категории.'); } };
const saveXp = () => { try { localStorage.setItem(XP_KEY, String(xp)); } catch { /* Progress stays available for this visit. */ } };
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dateOffset = (offset) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const formatDate = (value) => { if (!value) return ''; const [year, month, day] = value.split('-').map(Number); const date = new Date(year, month - 1, day); if (value === todayKey()) return 'Сегодня'; if (value === dateOffset(1)) return 'Завтра'; return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(date).replace('.', ''); };
const formatLongDate = (date = new Date()) => new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(date).replace(/^./, char => char.toLocaleUpperCase('ru-RU'));

function showToast(message, reminder = false) {
  const toast = document.createElement('div');
  toast.className = `toast${reminder ? ' reminder-toast' : ''}`;
  toast.innerHTML = `<span class="toast-mark">${reminder ? '♧' : '✳'}</span><span>${escapeHtml(message)}</span><button class="toast-dismiss" aria-label="Закрыть">×</button>`;
  const remove = () => toast.remove();
  $('.toast-dismiss', toast).addEventListener('click', remove);
  $('#toast-stack').append(toast);
  window.setTimeout(remove, reminder ? 12000 : 3500);
}

function renderCategories() {
  const list = $('#category-list');
  list.replaceChildren();
  categories.forEach(category => {
    const row = document.createElement('div');
    row.className = `nav-item${currentView === `category:${category.id}` ? ' active' : ''}`;
    row.innerHTML = `<button class="category-select" data-category-view="${escapeHtml(category.id)}" aria-label="Категория ${escapeHtml(category.name)}"><span class="category-dot ${escapeHtml(category.color)}"></span>${escapeHtml(category.name)}</button><span class="nav-count">${tasks.filter(task => task.category === category.id && !task.completed).length}</span><button class="category-delete" data-delete-category="${escapeHtml(category.id)}" aria-label="Удалить категорию ${escapeHtml(category.name)}" title="Удалить категорию">×</button>`;
    Object.assign($('.category-select', row).style, { width: '100%', display: 'flex', alignItems: 'center', gap: '8px', padding: '0', border: '0', background: 'transparent', color: 'inherit', textAlign: 'left', cursor: 'pointer', font: 'inherit' });
    $('.category-select', row).addEventListener('click', () => setView(`category:${category.id}`));
    $('.category-delete', row).addEventListener('click', () => deleteCategory(category.id));
    list.append(row);
  });
  const select = $('#task-category');
  const current = select.value;
  select.replaceChildren(new Option('Без категории', ''));
  categories.forEach(category => select.add(new Option(category.name, category.id)));
  if ([...select.options].some(option => option.value === current)) select.value = current;
}

function getViewTasks() {
  const query = $('#search-input').value.trim().toLocaleLowerCase('ru-RU');
  let visible = tasks.filter(task => {
    if (currentView === 'today' && task.date !== todayKey()) return false;
    if (currentView === 'upcoming' && (!task.date || task.date <= todayKey())) return false;
    if (currentView === 'completed' && !task.completed) return false;
    if (currentView.startsWith('category:') && task.category !== currentView.slice(9)) return false;
    if (currentFilter === 'active' && task.completed) return false;
    if (currentFilter === 'completed' && !task.completed) return false;
    if (query) {
      const category = categories.find(item => item.id === task.category)?.name ?? '';
      if (!`${task.title} ${task.description ?? ''} ${category}`.toLocaleLowerCase('ru-RU').includes(query)) return false;
    }
    return true;
  });
  return visible.sort((a, b) => {
    if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
    if (sortByPriority) {
      const difference = (PRIORITIES[a.priority]?.order ?? 1) - (PRIORITIES[b.priority]?.order ?? 1);
      if (difference) return difference;
    }
    return (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99:99').localeCompare(b.time || '99:99') || b.createdAt - a.createdAt;
  });
}

function renderTask(task) {
  const category = categories.find(item => item.id === task.category);
  const card = document.createElement('article');
  card.className = `task-card${task.completed ? ' completed' : ''}`;
  const overdue = !task.completed && task.date && task.date < todayKey();
  const priority = PRIORITIES[task.priority] ?? PRIORITIES.medium;
  const when = task.date ? `${formatDate(task.date)}${task.time ? ` · ${escapeHtml(task.time)}` : ''}` : '';
  card.innerHTML = `<button class="check-button" data-check="${escapeHtml(task.id)}" aria-label="${task.completed ? 'Отметить невыполненной' : 'Отметить выполненной'}: ${escapeHtml(task.title)}">✓</button><div class="task-main"><p class="task-title">${escapeHtml(task.title)}</p>${task.description ? `<p class="task-description">${escapeHtml(task.description)}</p>` : ''}<div class="task-meta">${category ? `<span class="task-tag ${escapeHtml(category.color)}"><span>●</span>${escapeHtml(category.name)}</span>` : ''}<span class="priority-tag ${escapeHtml(task.priority)}">● ${escapeHtml(priority.label)}</span>${when ? `<span class="task-when${overdue ? ' overdue' : ''}">◷ ${when}${overdue ? ' · просрочено' : ''}</span>` : ''}${task.reminder && task.date && task.time ? '<span class="reminder-indicator" title="Напоминание включено">♧</span>' : ''}</div></div><div class="task-actions"><button class="task-action" data-edit="${escapeHtml(task.id)}" aria-label="Редактировать задачу" title="Редактировать">✎</button><button class="task-action delete" data-delete="${escapeHtml(task.id)}" aria-label="Удалить задачу" title="Удалить">×</button></div>`;
  $('.check-button', card).addEventListener('click', () => toggleTask(task.id));
  $('[data-edit]', card).addEventListener('click', () => openTaskDialog(task.id));
  $('[data-delete]', card).addEventListener('click', () => deleteTask(task.id));
  return card;
}

function renderAchievements() {
  const done = tasks.filter(task => task.completed).length;
  const items = [
    { icon: '✳', title: 'Первый шаг', note: 'Выполните свою первую задачу', earned: done >= 1 },
    { icon: '◈', title: 'Маленький ритм', note: 'Выполните 5 задач', earned: done >= 5 },
    { icon: '✦', title: 'Своя высота', note: 'Наберите 100 XP', earned: xp >= 100 }
  ];
  $('#achievement-list').innerHTML = items.map(item => `<div class="achievement-item${item.earned ? ' earned' : ''}"><span class="achievement-emblem">${item.icon}</span><span class="achievement-copy"><strong>${item.title}</strong><small>${item.note}</small></span><span class="achievement-state">${item.earned ? '✓' : '○'}</span></div>`).join('');
}

function updateCalendar() {
  const now = new Date();
  $('#calendar-month').textContent = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(now).replace(/^./, char => char.toLocaleUpperCase('ru-RU'));
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  $('#calendar-week').innerHTML = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((name, index) => {
    const day = new Date(start); day.setDate(start.getDate() + index);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    return `<span class="calendar-day${key === todayKey() ? ' today' : ''}">${name}<strong>${day.getDate()}</strong></span>`;
  }).join('');
  const todays = tasks.filter(task => task.date === todayKey() && !task.completed).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  $('#calendar-agenda').textContent = todays.length ? `${todays.length} ${pluralize(todays.length, 'задача', 'задачи', 'задач')}${todays[0].time ? ` · ${todays[0].time}` : ''}` : 'Ничего не запланировано';
}

function pluralize(number, one, few, many) {
  const n = Math.abs(number) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return many;
  if (last > 1 && last < 5) return few;
  return last === 1 ? one : many;
}

function render() {
  const today = todayKey();
  const visible = getViewTasks();
  const active = tasks.filter(task => !task.completed);
  const completedToday = tasks.filter(task => task.completed && task.completedAt?.slice(0, 10) === today).length;
  const todays = tasks.filter(task => task.date === today);
  const todaysDone = todays.filter(task => task.completed).length;
  const percent = todays.length ? Math.round(todaysDone / todays.length * 100) : 0;
  $('#all-count').textContent = active.length;
  $('#today-count').textContent = tasks.filter(task => task.date === today && !task.completed).length;
  $('#remaining-count').textContent = active.length;
  $('#done-count').textContent = completedToday;
  $('#user-xp').textContent = xp;
  $('#user-level').textContent = Math.floor(xp / 100) + 1;
  $('#progress-percent').innerHTML = `${percent}<span>%</span>`;
  $('#progress-detail').textContent = `${todaysDone} из ${todays.length} ${pluralize(todays.length, 'задачи', 'задач', 'задач')}`;
  $('#progress-fill').style.width = `${percent}%`;
  $('#progress-tag').textContent = percent === 100 && todays.length ? 'Готово!' : todays.length ? 'В пути' : 'Новый день';
  $('#streak-text').textContent = completedToday ? 'отлично справляетесь' : 'хорошее начало';
  const titles = { all: 'Все задачи', today: 'Сегодня', upcoming: 'Предстоящие', completed: 'Выполнено' };
  const label = currentView.startsWith('category:') ? categories.find(item => item.id === currentView.slice(9))?.name ?? 'Категория' : titles[currentView];
  $('#breadcrumb-label').textContent = label;
  $('#list-heading').innerHTML = `${escapeHtml(label)} <span class="heading-count">${visible.length}</span>`;
  const headings = { today: ['Ваш сегодняшний план', formatLongDate()], upcoming: ['Всё впереди', 'Запланированное будущее — тоже в ваших руках.'], completed: ['Маленькие победы', 'Каждая выполненная задача — повод собой гордиться.'] };
  const greeting = headings[currentView] || ['Добро пожаловать', 'Всё важное — под рукой. За что возьмёмся?'];
  $('#page-title').innerHTML = `${greeting[0]}<span class="title-dot">.</span>`;
  $('#page-subtitle').textContent = greeting[1];
  $$('.nav-list:not(.category-list) .nav-item').forEach(item => item.classList.toggle('active', item.dataset.view === currentView));
  renderCategories();
  $('#filter-all-count').textContent = visible.length;
  $('#task-list').replaceChildren(...visible.map(renderTask));
  const empty = $('#empty-state');
  const searching = Boolean($('#search-input').value);
  empty.classList.toggle('hidden', visible.length !== 0);
  $('#empty-title').textContent = searching ? 'Ничего не нашлось' : currentView === 'completed' ? 'Пока нет завершённых задач' : currentView === 'upcoming' ? 'Далёкие планы могут подождать' : tasks.length ? 'На сегодня всё' : 'Здесь пока тихо';
  $('#empty-description').textContent = searching ? 'Попробуйте другой запрос или проверьте написание.' : currentView === 'completed' ? 'Выполните задачу, чтобы увидеть её здесь.' : currentView === 'upcoming' ? 'Новые запланированные задачи появятся здесь.' : tasks.length ? 'Можно немного передохнуть или добавить ещё одну задачу.' : 'Добавьте задачу, и этот список оживёт.';
  $('#empty-add-button').style.display = searching || currentView === 'completed' || currentView === 'upcoming' ? 'none' : '';
  $('#quick-add-button').style.display = visible.length ? '' : 'none';
  updateCalendar();
  renderAchievements();
}

function setView(view) {
  currentView = view;
  currentFilter = 'all';
  $$('.filter-pill').forEach(button => button.classList.toggle('selected', button.dataset.filter === 'all'));
  render();
  $('#sidebar').classList.remove('mobile-open');
}

function openTaskDialog(taskId = null) {
  editingId = taskId;
  renderCategories();
  $('#task-form').reset();
  const task = tasks.find(item => item.id === taskId);
  $('#dialog-title').innerHTML = task ? 'Изменить задачу<span class="title-dot">.</span>' : 'Новая задача<span class="title-dot">.</span>';
  $('#dialog-eyebrow').textContent = task ? 'УТОЧНИМ ПЛАН' : 'ЕЩЁ ОДИН ШАГ';
  $('#submit-label').textContent = task ? 'Сохранить изменения' : 'Создать задачу';
  if (task) {
    $('#task-title').value = task.title;
    $('#task-description').value = task.description || '';
    $('#task-category').value = task.category || '';
    $('#task-priority').value = task.priority || 'medium';
    $('#task-date').value = task.date || '';
    $('#task-time').value = task.time || '';
    $('#task-reminder').checked = Boolean(task.reminder);
  }
  $('#task-dialog').showModal();
  window.setTimeout(() => $('#task-title').focus(), 40);
}

function handleTaskSubmit(event) {
  event.preventDefault();
  const title = $('#task-title').value.trim();
  if (!title) { $('#task-title').focus(); return; }
  const previous = tasks.find(item => item.id === editingId);
  const task = {
    id: previous?.id ?? (crypto.randomUUID?.() ?? `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
    title,
    description: $('#task-description').value.trim(),
    category: $('#task-category').value,
    priority: $('#task-priority').value,
    date: $('#task-date').value,
    time: $('#task-time').value,
    reminder: $('#task-reminder').checked && Boolean($('#task-date').value && $('#task-time').value),
    completed: previous?.completed ?? false,
    completedAt: previous?.completedAt ?? null,
    createdAt: previous?.createdAt ?? Date.now(),
    reminded: previous?.reminded ?? false
  };
  tasks = previous ? tasks.map(item => item.id === previous.id ? task : item) : [task, ...tasks];
  saveTasks();
  $('#task-dialog').close();
  render();
  showToast(previous ? 'Изменения сохранены' : 'Задача добавлена');
}

function toggleTask(id) {
  let earnedXp = false;
  tasks = tasks.map(task => {
    if (task.id !== id) return task;
    const completed = !task.completed;
    if (completed) { xp += 10; earnedXp = true; } else xp = Math.max(0, xp - 10);
    return { ...task, completed, completedAt: completed ? new Date().toISOString() : null };
  });
  if (earnedXp) { saveXp(); showToast('+10 XP — отличный шаг!'); }
  saveTasks(); render();
}

function deleteTask(id) {
  const task = tasks.find(item => item.id === id);
  if (!task) return;
  if (task.completed) { xp = Math.max(0, xp - 10); saveXp(); }
  tasks = tasks.filter(item => item.id !== id);
  saveTasks(); render(); showToast('Задача удалена');
}

function addCategory(event) {
  event.preventDefault();
  const name = $('#category-name').value.trim();
  if (!name) return;
  if (categories.some(item => item.name.toLocaleLowerCase('ru-RU') === name.toLocaleLowerCase('ru-RU'))) { showToast('Такая категория уже есть'); return; }
  categories.push({ id: `cat-${Date.now()}`, name, color: $('#category-color').value });
  saveCategories(); render(); $('#category-dialog').close(); showToast('Категория добавлена');
}

function deleteCategory(id) {
  const category = categories.find(item => item.id === id);
  if (!category) return;
  categories = categories.filter(item => item.id !== id);
  tasks = tasks.map(task => task.category === id ? { ...task, category: '' } : task);
  if (currentView === `category:${id}`) currentView = 'all';
  saveCategories(); saveTasks(); render(); showToast(`Категория «${category.name}» удалена`);
}

function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#page-theme-color').content = dark ? '#181a18' : '#f7f7f4';
  try { localStorage.setItem('patrick-theme', dark ? 'dark' : 'light'); } catch { /* Theme still works during this visit. */ }
  $('#theme-icon').textContent = dark ? '☼' : '☾';
  $('#theme-toggle').title = dark ? 'Светлая тема' : 'Тёмная тема';
}

function updateTimerDisplay() {
  $('#timer-display').textContent = `${String(Math.floor(timerRemaining / 60)).padStart(2, '0')}:${String(timerRemaining % 60).padStart(2, '0')}`;
  const elapsed = timerTotal ? (timerTotal - timerRemaining) / timerTotal : 0;
  const degrees = Math.max(4, elapsed * 360);
  $('#timer-ring').style.background = `conic-gradient(#93a88d ${degrees}deg,#dce5d9 ${degrees}deg,#eeeee8 ${degrees}deg)`;
  $$('.timer-progress span').forEach((segment, index) => { segment.style.background = index / 12 < elapsed ? '#88a087' : ''; });
}

function finishTimerStage() {
  window.clearInterval(timerInterval);
  timerInterval = null;
  timerOnBreak = !timerOnBreak;
  timerTotal = timerOnBreak ? 300 : 1500;
  timerRemaining = timerTotal;
  $('#timer-mode').textContent = timerOnBreak ? 'ПЕРЕДЫШКА' : 'ФОКУС-СЕССИЯ';
  $('#timer-start').innerHTML = `${timerOnBreak ? 'Начать передышку' : 'Начать фокус'} <span>→</span>`;
  showToast(timerOnBreak ? '25 минут позади. Время передышки!' : 'Передышка закончилась. Готовы к фокусу?');
  updateTimerDisplay();
}

function startTimer() {
  if (timerInterval) {
    window.clearInterval(timerInterval); timerInterval = null;
    $('#timer-start').innerHTML = `${timerOnBreak ? 'Продолжить передышку' : 'Продолжить фокус'} <span>→</span>`;
    return;
  }
  $('#timer-start').innerHTML = 'Пауза <span>Ⅱ</span>';
  timerInterval = window.setInterval(() => {
    timerRemaining -= 1;
    if (timerRemaining <= 0) { finishTimerStage(); return; }
    updateTimerDisplay();
  }, 1000);
}

function resetTimer() {
  window.clearInterval(timerInterval);
  timerInterval = null;
  timerOnBreak = false;
  timerRemaining = 1500;
  timerTotal = 1500;
  $('#timer-mode').textContent = 'ФОКУС-СЕССИЯ';
  $('#timer-start').innerHTML = 'Начать фокус <span>→</span>';
  updateTimerDisplay();
}

function checkReminders() {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const today = todayKey();
  let changed = false;
  tasks = tasks.map(task => {
    if (!task.completed && task.reminder && task.date === today && task.time === time && !task.reminded) {
      changed = true;
      showToast(`Пора: ${task.title}`, true);
      if ('Notification' in window && Notification.permission === 'granted') new Notification('Patrick · напоминание', { body: task.title, tag: task.id });
      return { ...task, reminded: true };
    }
    if (task.reminded && task.date !== today) { changed = true; return { ...task, reminded: false }; }
    return task;
  });
  if (changed) { saveTasks(); render(); }
}

function requestNotifications() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  Notification.requestPermission().then(permission => showToast(permission === 'granted' ? 'Уведомления разрешены' : 'Напоминания появятся, пока Patrick открыт')).catch(() => showToast('Напоминания появятся, пока Patrick открыт'));
}

function bindEvents() {
  $$('.nav-list:not(.category-list) .nav-item').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  $$('.filter-pill').forEach(button => button.addEventListener('click', () => {
    currentFilter = button.dataset.filter;
    $$('.filter-pill').forEach(pill => pill.classList.toggle('selected', pill === button));
    render();
  }));
  $('#add-task-button').addEventListener('click', () => openTaskDialog());
  $('#quick-add-button').addEventListener('click', () => openTaskDialog());
  $('#empty-add-button').addEventListener('click', () => openTaskDialog());
  $('#task-form').addEventListener('submit', handleTaskSubmit);
  $('#cancel-dialog').addEventListener('click', () => $('#task-dialog').close());
  $('.close-dialog').addEventListener('click', () => $('#task-dialog').close());
  $('#task-dialog').addEventListener('click', event => { if (event.target === event.currentTarget) event.currentTarget.close(); });
  $('#search-input').addEventListener('input', render);
  $('#sort-button').addEventListener('click', () => { sortByPriority = !sortByPriority; $('#sort-button span').textContent = sortByPriority ? 'По приоритету' : 'По дате'; render(); });
  $('#theme-toggle').addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'dark'));
  $('#add-category').addEventListener('click', () => { $('#category-form').reset(); $('#category-dialog').showModal(); window.setTimeout(() => $('#category-name').focus(), 40); });
  $('#category-form').addEventListener('submit', addCategory);
  $('.category-close').addEventListener('click', () => $('#category-dialog').close());
  $('.category-cancel').addEventListener('click', () => $('#category-dialog').close());
  $('#category-dialog').addEventListener('click', event => { if (event.target === event.currentTarget) event.currentTarget.close(); });
  $('#timer-start').addEventListener('click', startTimer);
  $('#timer-reset').addEventListener('click', resetTimer);
  $('#timer-skip').addEventListener('click', finishTimerStage);
  $('#menu-toggle').addEventListener('click', () => $('#sidebar').classList.toggle('mobile-open'));
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('#search-input').focus(); }
    if (event.key === 'Escape') $('#sidebar').classList.remove('mobile-open');
  });
  $('#task-reminder').addEventListener('change', event => { if (event.target.checked) requestNotifications(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkReminders(); });
}

function init() {
  const dark = document.documentElement.dataset.theme === 'dark';
  setTheme(dark);
  $('#header-date').textContent = formatLongDate();
  bindEvents();
  render();
  updateTimerDisplay();
  window.setInterval(checkReminders, 10000);
  window.setInterval(() => { $('#header-date').textContent = formatLongDate(); }, 60000);
}

init();
