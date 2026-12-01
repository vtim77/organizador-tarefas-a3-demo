"use strict";

const STORAGE_KEY = "organizador-tarefas.v1";
const THEME_STORAGE_KEY = "organizador-tarefas.tema.v1";
const MODE_STORAGE_KEY = "organizador-tarefas.modo.v1";
const PRIORITIES = ["low", "medium", "high"];
const CATEGORIES = ["Trabalho", "Faculdade", "Pessoal"];
const PRIORITY_LABELS = {
  low: "Prioridade baixa",
  medium: "Prioridade média",
  high: "Prioridade alta"
};
const THEMES = {
  default: "Roxo",
  forest: "Verde",
  plum: "Ameixa",
  terracotta: "Terracota",
  slate: "Grafite"
};

class Task {
  constructor({
    id,
    title,
    description = "",
    dueDate = "",
    priority = "medium",
    category = "Pessoal",
    completed = false,
    createdAt
  }) {
    this.id = id;
    this.title = title;
    this.description = description;
    this.dueDate = dueDate;
    this.priority = priority;
    this.category = category;
    this.completed = completed;
    this.createdAt = createdAt;
  }

  update({ title, description, dueDate, priority, category }) {
    this.title = title;
    this.description = description;
    this.dueDate = dueDate;
    this.priority = priority;
    this.category = category;
  }
}

class TaskRepository {
  load() {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === null) return { tasks: [], migrated: false };

    const data = JSON.parse(stored);
    if (!Array.isArray(data) || !data.every(TaskRepository.isValidTask)) {
      throw new Error("Os dados salvos não estão no formato esperado.");
    }

    // Tarefas criadas antes da categoria recebem "Pessoal" sem perder os demais dados.
    let migrated = false;
    const tasks = data.map((item) => {
      let category = item.category;
      if (!CATEGORIES.includes(category)) {
        category = "Pessoal";
        migrated = true;
      }
      return new Task({ ...item, category });
    });

    return { tasks, migrated };
  }

  save(tasks) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }

  static isValidTask(item) {
    return item !== null
      && typeof item === "object"
      && typeof item.id === "string"
      && typeof item.title === "string"
      && typeof item.description === "string"
      && typeof item.dueDate === "string"
      && PRIORITIES.includes(item.priority)
      && typeof item.completed === "boolean"
      && typeof item.createdAt === "string";
  }
}

const repository = new TaskRepository();
const form = document.querySelector("#task-form");
const titleInput = document.querySelector("#title");
const descriptionInput = document.querySelector("#description");
const dueDateInput = document.querySelector("#due-date");
const priorityInput = document.querySelector("#priority");
const categoryInput = document.querySelector("#category");
const taskIdInput = document.querySelector("#task-id");
const saveButton = document.querySelector("#save-task");
const cancelEditButton = document.querySelector("#cancel-edit");
const taskList = document.querySelector("#task-list");
const emptyState = document.querySelector("#empty-state");
const feedback = document.querySelector("#feedback");
const filterButtons = [...document.querySelectorAll("[data-filter]")];
const themePicker = document.querySelector("#theme-picker");
const modeToggle = document.querySelector("#mode-toggle");
const searchInput = document.querySelector("#search");
const categoryFilter = document.querySelector("#category-filter");
const sortOrder = document.querySelector("#sort-order");
const clearCompletedButton = document.querySelector("#clear-completed");
const undoToast = document.querySelector("#undo-toast");
const undoMessage = document.querySelector("#undo-message");
const undoButton = document.querySelector("#undo-delete");

let tasks = [];
let currentFilter = "all";
let storageReady = false;
let modePreference = null;
let preferenceWarning = "";
let pendingDeletion = null;
let undoTimeout = null;

function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateDifferenceInDays(fromDate, toDate) {
  // UTC evita que mudanças de horário de verão alterem a diferença entre os dias.
  const [fromYear, fromMonth, fromDay] = fromDate.split("-").map(Number);
  const [toYear, toMonth, toDay] = toDate.split("-").map(Number);
  const from = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const to = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.round((to - from) / 86400000);
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themePicker.querySelectorAll('input[name="theme"]').forEach((input) => {
    input.checked = input.value === theme;
  });
}

function isDarkMode() {
  if (modePreference !== null) return modePreference === "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function updateModeButton() {
  const dark = isDarkMode();
  document.documentElement.dataset.mode = modePreference ?? "system";
  modeToggle.textContent = dark ? "Modo claro" : "Modo escuro";
  modeToggle.setAttribute("aria-pressed", String(dark));
  modeToggle.setAttribute(
    "aria-label",
    dark ? "Ativar modo claro" : "Ativar modo escuro"
  );
}

function initializePreferences() {
  let theme = "default";

  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme !== null) {
      if (Object.prototype.hasOwnProperty.call(THEMES, savedTheme)) {
        theme = savedTheme;
      } else {
        preferenceWarning = "A preferência de cor salva é inválida; usando roxo.";
      }
    }

    const savedMode = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (savedMode === "dark" || savedMode === "light") {
      modePreference = savedMode;
    } else if (savedMode !== null) {
      preferenceWarning = "A preferência de modo salva é inválida; usando a configuração do dispositivo.";
    }
  } catch (error) {
    preferenceWarning = `Não foi possível carregar as preferências salvas: ${error.message}`;
  }

  applyTheme(theme);
  updateModeButton();

  themePicker.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.name !== "theme") return;
    if (!Object.prototype.hasOwnProperty.call(THEMES, input.value)) return;

    applyTheme(input.value);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, input.value);
      showFeedback(`Cor ${THEMES[input.value]} salva neste navegador.`);
    } catch (error) {
      showFeedback(`A cor foi aplicada, mas não foi possível salvar a preferência: ${error.message}`, true);
    }
  });

  modeToggle.addEventListener("click", () => {
    modePreference = isDarkMode() ? "light" : "dark";
    updateModeButton();
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, modePreference);
      showFeedback(`Modo ${modePreference === "dark" ? "escuro" : "claro"} ativado.`);
    } catch (error) {
      showFeedback(`O modo foi aplicado, mas não foi possível salvar a preferência: ${error.message}`, true);
    }
  });

  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (modePreference === null) updateModeButton();
  });
}

function showFeedback(message, isError = false) {
  feedback.textContent = message;
  feedback.classList.toggle("is-error", isError);
}

function setFormEnabled(enabled) {
  form.querySelectorAll("input, textarea, select, button").forEach((control) => {
    control.disabled = !enabled;
  });
  filterButtons.forEach((button) => {
    button.disabled = !enabled;
  });
  searchInput.disabled = !enabled;
  categoryFilter.disabled = !enabled;
  sortOrder.disabled = !enabled;
  clearCompletedButton.disabled = !enabled || !tasks.some((task) => task.completed);
}

function loadTasks() {
  try {
    const result = repository.load();
    tasks = result.tasks;
    storageReady = true;
    if (result.migrated) {
      try {
        repository.save(tasks);
        preferenceWarning = "Tarefas antigas foram mantidas e receberam a categoria Pessoal.";
      } catch (error) {
        preferenceWarning = `As tarefas antigas foram carregadas, mas a migração de categoria não pôde ser salva: ${error.message}`;
      }
    }
  } catch (error) {
    storageReady = false;
    showFeedback(`Não foi possível ler as tarefas salvas: ${error.message} Os dados não foram alterados.`, true);
  }
}

function saveTasks(nextTasks) {
  try {
    repository.save(nextTasks);
    tasks = nextTasks;
    return true;
  } catch (error) {
    showFeedback(`Não foi possível salvar as alterações neste navegador: ${error.message}`, true);
    return false;
  }
}

function createTag(text, className = "") {
  const tag = document.createElement("span");
  tag.className = `task-tag ${className}`.trim();
  tag.textContent = text;
  return tag;
}

function createActionButton(label, className, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `task-action ${className}`.trim();
  button.textContent = label;
  button.addEventListener("click", handler);
  return button;
}

function getDueLabel(task, today) {
  if (!task.dueDate) return null;
  if (task.completed) return `Prazo: ${formatDueDate(task.dueDate)}`;

  const daysUntil = dateDifferenceInDays(today, task.dueDate);
  if (daysUntil < 0) {
    const daysLate = Math.abs(daysUntil);
    return {
      text: `Atrasada há ${daysLate} ${daysLate === 1 ? "dia" : "dias"}`,
      className: "due-overdue"
    };
  }
  if (daysUntil === 0) return { text: "Vence hoje", className: "due-today" };
  if (daysUntil === 1) return { text: "Vence amanhã", className: "due-soon" };
  return { text: `Vence em ${daysUntil} dias`, className: "due-future" };
}

function formatDueDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR").format(new Date(year, month - 1, day));
}

function createTaskCard(task, today) {
  const item = document.createElement("li");
  item.className = `task-card priority-border-${task.priority}${task.completed ? " is-completed" : ""}`;

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "task-check";
  checkbox.checked = task.completed;
  checkbox.setAttribute(
    "aria-label",
    `${task.completed ? "Reabrir" : "Marcar como concluída"}: ${task.title}`
  );
  checkbox.addEventListener("change", () => toggleTask(task.id, checkbox.checked));

  const main = document.createElement("div");
  main.className = "task-main";

  const title = document.createElement("h3");
  title.className = "task-title";
  title.textContent = task.title;
  main.append(title);

  if (task.description) {
    const description = document.createElement("p");
    description.className = "task-description";
    description.textContent = task.description;
    main.append(description);
  }

  const meta = document.createElement("div");
  meta.className = "task-meta";
  meta.append(createTag(PRIORITY_LABELS[task.priority], `priority-${task.priority}`));
  meta.append(createTag(task.category, "category-tag"));

  const due = getDueLabel(task, today);
  if (due) {
    if (typeof due === "string") {
      meta.append(createTag(due));
    } else {
      meta.append(createTag(due.text, due.className));
    }
  }
  meta.append(createTag(task.completed ? "Concluída" : "Pendente", task.completed ? "status-completed" : ""));
  main.append(meta);

  const actions = document.createElement("div");
  actions.className = "task-actions";
  actions.append(createActionButton("Editar", "", () => startEditing(task)));
  actions.append(createActionButton("Excluir", "delete", () => deleteTask(task.id)));

  item.append(checkbox, main, actions);
  return item;
}

function getTaskCounts(today) {
  const pending = tasks.filter((task) => !task.completed);
  const todayTasks = pending.filter((task) => task.dueDate === today);
  const overdueTasks = pending.filter((task) => task.dueDate && task.dueDate < today);
  const completed = tasks.filter((task) => task.completed);
  return { pending, todayTasks, overdueTasks, completed };
}

function updateDaySummary(counts) {
  const summary = document.querySelector("#day-summary");
  if (tasks.length > 0 && counts.completed.length === tasks.length) {
    summary.textContent = "Tudo concluído. Bom trabalho!";
    return;
  }

  if (counts.todayTasks.length === 0 && counts.overdueTasks.length === 0) {
    summary.textContent = "Nada urgente por enquanto. Siga no seu ritmo.";
    return;
  }

  const todayCount = counts.todayTasks.length;
  const overdueCount = counts.overdueTasks.length;
  const todayText = todayCount === 0
    ? "Você não tem tarefas vencendo hoje"
    : `Você tem ${todayCount} ${todayCount === 1 ? "tarefa vencendo" : "tarefas vencendo"} hoje`;
  const overdueText = overdueCount === 0
    ? "nenhuma tarefa atrasada"
    : `${overdueCount} ${overdueCount === 1 ? "tarefa atrasada" : "tarefas atrasadas"}`;
  summary.textContent = `${todayText} e ${todayCount === 0 ? "tem " : ""}${overdueText}.`;
}

function updateProgress(completedCount) {
  const percentage = tasks.length === 0 ? 0 : Math.round((completedCount / tasks.length) * 100);
  const progressRing = document.querySelector("#progress-ring");
  progressRing.style.setProperty("--progress", `${percentage}%`);
  progressRing.setAttribute("aria-label", `${percentage}% concluído`);
  document.querySelector("#progress-value").textContent = `${percentage}%`;
}

function normalizeText(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

function taskMatchesStatus(task, today) {
  if (currentFilter === "pending") return !task.completed;
  if (currentFilter === "today") return !task.completed && task.dueDate === today;
  if (currentFilter === "overdue") return !task.completed && Boolean(task.dueDate) && task.dueDate < today;
  if (currentFilter === "completed") return task.completed;
  return true;
}

function compareTasks(a, b) {
  if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);

  if (sortOrder.value === "priority") {
    const priorityRank = { high: 0, medium: 1, low: 2 };
    return priorityRank[a.priority] - priorityRank[b.priority]
      || (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
  }

  if (sortOrder.value === "recent") {
    return b.createdAt.localeCompare(a.createdAt);
  }

  if (!a.dueDate) return b.dueDate ? 1 : b.createdAt.localeCompare(a.createdAt);
  if (!b.dueDate) return -1;
  return a.dueDate.localeCompare(b.dueDate);
}

function visibleTasks(today) {
  const query = normalizeText(searchInput.value.trim());
  const category = categoryFilter.value;

  return tasks
    .filter((task) => taskMatchesStatus(task, today))
    .filter((task) => category === "all" || task.category === category)
    .filter((task) => {
      if (!query) return true;
      return normalizeText(`${task.title} ${task.description} ${task.category}`).includes(query);
    })
    .sort(compareTasks);
}

function render() {
  // Recalcula contadores e lista juntos para manter os números sincronizados com os filtros.
  const today = getLocalDateString();
  const counts = getTaskCounts(today);
  const completedCount = counts.completed.length;
  const percentage = tasks.length === 0 ? 0 : Math.round((completedCount / tasks.length) * 100);
  const todayDate = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long"
  });
  document.querySelector("#today-date").textContent =
    todayDate.charAt(0).toUpperCase() + todayDate.slice(1);

  document.querySelector("#total-count").textContent = String(tasks.length);
  document.querySelector("#pending-count").textContent = String(counts.pending.length);
  document.querySelector("#today-count").textContent = String(counts.todayTasks.length);
  document.querySelector("#overdue-count").textContent = String(counts.overdueTasks.length);
  document.querySelector("#completed-count").textContent = String(completedCount);

  document.querySelector("#filter-count-all").textContent = String(tasks.length);
  document.querySelector("#filter-count-pending").textContent = String(counts.pending.length);
  document.querySelector("#filter-count-today").textContent = String(counts.todayTasks.length);
  document.querySelector("#filter-count-overdue").textContent = String(counts.overdueTasks.length);
  document.querySelector("#filter-count-completed").textContent = String(completedCount);

  updateDaySummary(counts);
  updateProgress(completedCount);
  clearCompletedButton.disabled = !storageReady || completedCount === 0;

  const shown = visibleTasks(today);
  taskList.replaceChildren(...shown.map((task) => createTaskCard(task, today)));
  document.querySelector("#shown-count").textContent = `Mostrando ${shown.length} de ${tasks.length} tarefas`;
  emptyState.hidden = shown.length > 0;

  if (shown.length === 0) {
    const heading = emptyState.querySelector("h3");
    const description = emptyState.querySelector("p");
    if (tasks.length === 0) {
      heading.textContent = "Nenhuma tarefa por aqui. Adicione uma ao lado para começar.";
      description.textContent = "Quando aparecer uma tarefa, ela ficará organizada nesta lista.";
    } else {
      heading.textContent = "Nenhuma tarefa encontrada";
      description.textContent = "Tente mudar os filtros ou a busca.";
    }
  }
}

function resetForm() {
  form.reset();
  taskIdInput.value = "";
  categoryInput.value = "Pessoal";
  saveButton.textContent = "Adicionar tarefa";
  cancelEditButton.hidden = true;
  document.querySelector("#form-heading").textContent = "Nova tarefa";
}

function startEditing(task) {
  taskIdInput.value = task.id;
  titleInput.value = task.title;
  descriptionInput.value = task.description;
  dueDateInput.value = task.dueDate;
  priorityInput.value = task.priority;
  categoryInput.value = task.category;
  saveButton.textContent = "Salvar alterações";
  cancelEditButton.hidden = false;
  document.querySelector("#form-heading").textContent = "Editar tarefa";
  titleInput.focus();
}

function toggleTask(id, completed) {
  const nextTasks = tasks.map((task) => {
    if (task.id !== id) return task;
    const updated = new Task(task);
    updated.completed = completed;
    return updated;
  });

  if (saveTasks(nextTasks)) {
    showFeedback(completed ? "Tarefa marcada como concluída." : "Tarefa voltou para pendentes.");
  }
  render();
}

function clearUndoTimer() {
  if (undoTimeout !== null) {
    window.clearTimeout(undoTimeout);
    undoTimeout = null;
  }
}

function hideUndoToast() {
  clearUndoTimer();
  pendingDeletion = null;
  undoToast.hidden = true;
}

function showUndoToast(message, deletedEntries) {
  clearUndoTimer();
  pendingDeletion = deletedEntries;
  undoMessage.textContent = message;
  undoToast.hidden = false;
  undoTimeout = window.setTimeout(hideUndoToast, 5000);
}

function deleteTask(id) {
  const index = tasks.findIndex((task) => task.id === id);
  if (index < 0) return;
  const task = tasks[index];
  if (!window.confirm(`Excluir a tarefa “${task.title}”?`)) return;

  if (saveTasks(tasks.filter((item) => item.id !== id))) {
    if (taskIdInput.value === id) resetForm();
    showUndoToast("Tarefa excluída.", [{ task, index }]);
    showFeedback("Tarefa excluída. Você pode desfazer por 5 segundos.");
    render();
  }
}

function undoDeletion() {
  if (!pendingDeletion) return;

  // Reinsere cada tarefa na posição original, inclusive quando várias foram limpas juntas.
  const restored = [...tasks];
  [...pendingDeletion]
    .sort((a, b) => a.index - b.index)
    .forEach(({ task, index }) => {
      restored.splice(Math.min(index, restored.length), 0, task);
    });

  if (saveTasks(restored)) {
    hideUndoToast();
    showFeedback("Exclusão desfeita.");
    render();
  }
}

function clearCompletedTasks() {
  const completed = tasks
    .map((task, index) => ({ task, index }))
    .filter(({ task }) => task.completed);
  if (completed.length === 0) return;

  const confirmation = completed.length === 1
    ? "Limpar a tarefa concluída? Você poderá desfazer em até 5 segundos."
    : `Limpar as ${completed.length} tarefas concluídas? Você poderá desfazer em até 5 segundos.`;
  if (!window.confirm(confirmation)) return;

  const completedIds = new Set(completed.map(({ task }) => task.id));
  if (saveTasks(tasks.filter((task) => !completedIds.has(task.id)))) {
    if (completedIds.has(taskIdInput.value)) resetForm();
    showUndoToast(
      `${completed.length} ${completed.length === 1 ? "tarefa concluída removida" : "tarefas concluídas removidas"}.`,
      completed
    );
    showFeedback("Tarefas concluídas removidas. Você pode desfazer por 5 segundos.");
    render();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!storageReady) return;

  const title = titleInput.value.trim();
  if (!title) {
    showFeedback("Escreva um título para a tarefa.", true);
    titleInput.focus();
    return;
  }

  const values = {
    title,
    description: descriptionInput.value.trim(),
    dueDate: dueDateInput.value,
    priority: priorityInput.value,
    category: categoryInput.value
  };
  const id = taskIdInput.value;
  let nextTasks;
  let message;

  if (id) {
    nextTasks = tasks.map((task) => {
      if (task.id !== id) return task;
      const updated = new Task(task);
      updated.update(values);
      return updated;
    });
    message = "Alterações salvas.";
  } else {
    const newTask = new Task({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ...values,
      completed: false,
      createdAt: new Date().toISOString()
    });
    nextTasks = [...tasks, newTask];
    message = "Tarefa adicionada.";
  }

  if (saveTasks(nextTasks)) {
    resetForm();
    showFeedback(message);
    render();
  }
});

cancelEditButton.addEventListener("click", () => {
  resetForm();
  showFeedback("Edição cancelada.");
});

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    filterButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle("is-active", selected);
      item.setAttribute("aria-pressed", String(selected));
    });
    render();
  });
});

searchInput.addEventListener("input", render);
categoryFilter.addEventListener("change", render);
sortOrder.addEventListener("change", render);
clearCompletedButton.addEventListener("click", clearCompletedTasks);
undoButton.addEventListener("click", undoDeletion);

initializePreferences();
loadTasks();
render();
if (preferenceWarning) showFeedback(preferenceWarning, true);
