const key = "wellora-offline-shopping";
const status = document.querySelector("#status");
const items = document.querySelector("#items");
const syncButton = document.querySelector("#sync");
const clearButton = document.querySelector("#clear");
const tools = document.querySelector("#tools");
const search = document.querySelector("#find");
const remaining = document.querySelector("#remaining");

function updateView() {
  if (!tools) return;
  tools.hidden = !list?.rows.length;
  const rows = [...items.querySelectorAll("label")];
  const query = search.value.trim().toLocaleLowerCase();
  let picked = 0;
  let visible = 0;
  for (const row of rows) {
    const checked = row.querySelector("input").checked;
    if (checked) picked++;
    row.hidden =
      (remaining.checked && checked) || !row.dataset.search.includes(query);
    if (!row.hidden) visible++;
  }
  for (const heading of items.querySelectorAll("h2")) {
    let next = heading.nextElementSibling;
    while (next?.matches("label[hidden]")) next = next.nextElementSibling;
    heading.hidden = !next?.matches("label");
  }
  document.querySelector("#picked").textContent =
    picked + " of " + rows.length + " picked up";
  const progress = document.querySelector("#trip-progress");
  progress.max = rows.length || 1;
  progress.value = picked;
  const emptyMessage = document.querySelector("#empty-message");
  if (emptyMessage)
    emptyMessage.textContent =
      picked === rows.length && remaining.checked && !query
        ? "Everything on this list is picked up."
        : "No matching items.";
  document.querySelector("#no-match").hidden = !rows.length || visible > 0;
}
search?.addEventListener("input", updateView);
remaining?.addEventListener("change", updateView);
document.querySelector("#reset")?.addEventListener("click", () => {
  search.value = "";
  remaining.checked = false;
  updateView();
  search.focus();
});
let list;
let working = false;
try {
  list = JSON.parse(localStorage.getItem(key));
} catch {
  /* Empty checklist. */
}
if (list && Date.now() - list.savedAt > 7 * 86400000) {
  localStorage.removeItem(key);
  list = null;
}

function write() {
  localStorage.setItem(key, JSON.stringify(list));
}

function render() {
  items.replaceChildren();
  syncButton.hidden = clearButton.hidden = !list;
  if (!list) {
    updateView();
    status.textContent =
      "Open the offline checklist from Wellora while online to save a copy.";
    return;
  }
  status.textContent = "Week of " + list.week;
  const checks = new Map(list.checked.map((id) => [id, true]));
  for (const change of list.pending) checks.set(change.id, change.checked);
  const groups = new Map();
  for (const row of list.rows) {
    const store = row.store || "Other items";
    if (!groups.has(store)) groups.set(store, []);
    groups.get(store).push(row);
  }
  for (const [store, rows] of groups) {
    const heading = document.createElement("h2");
    heading.textContent = store;
    items.append(heading);
    for (const row of rows) {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = row.id;
      box.checked = Boolean(checks.get(row.id));
      const name = document.createElement("span");
      name.textContent = [row.name, row.quantity].filter(Boolean).join(" · ");
      box.addEventListener("change", () => {
        if (!list) return;
        list.pending = [
          ...list.pending.filter((change) => change.id !== row.id),
          { id: row.id, checked: box.checked },
        ];
        write();
        updateView();
        if (label.hidden)
          (
            items.querySelector("label:not([hidden]) input") || remaining
          ).focus();
        void sync();
      });
      const icon = document.createElement("span");
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = row.emoji || "🍽️";
      label.dataset.search = [row.ingredientName, row.name, store]
        .join(" ")
        .toLocaleLowerCase();
      label.append(box, icon, name);
      items.append(label);
    }
  }
  updateView();
  if (!list.rows.length) items.textContent = "There are no remaining items.";
}

async function sync() {
  if (!list || !list.pending.length || working) return;
  if (!navigator.onLine) {
    status.textContent = "Offline · checkmarks saved on this device.";
    return;
  }
  const copy = list;
  const changes = [...copy.pending];
  working = true;
  try {
    const response = await fetch("/api/shopping/checklist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account: copy.account, week: copy.week, changes }),
    });
    if (!response.ok)
      throw new Error(
        response.status === 401 || response.status === 403
          ? "Sign in to the same Wellora account to sync."
          : "Checkmarks saved here. Try syncing again.",
      );
    const { checked } = await response.json();
    if (list !== copy) return;
    list.checked = checked;
    list.pending = list.pending.filter((change) => !changes.includes(change));
    const synced = new Set(checked);
    for (const change of list.pending) {
      if (change.checked) synced.add(change.id);
      else synced.delete(change.id);
    }
    for (const box of items.querySelectorAll("input"))
      box.checked = synced.has(box.value);
    updateView();
    write();
    status.textContent = "Checkmarks synced.";
  } catch (error) {
    status.textContent =
      error instanceof TypeError
        ? "Offline · checkmarks saved on this device."
        : error.message;
  } finally {
    working = false;
    if (
      list === copy &&
      list.pending.length &&
      list.pending.some((change) => !changes.includes(change))
    )
      void sync();
  }
}

clearButton.addEventListener("click", () => {
  list = null;
  localStorage.removeItem(key);
  render();
});
syncButton.addEventListener("click", sync);
window.addEventListener("online", sync);
window.addEventListener("storage", (event) => {
  if (event.key === key && !event.newValue) {
    list = null;
    render();
  }
});
render();
void sync();
