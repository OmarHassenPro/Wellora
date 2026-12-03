const key = "wellora-offline-shopping";
const status = document.querySelector("#status");
const items = document.querySelector("#items");
const syncButton = document.querySelector("#sync");
const clearButton = document.querySelector("#clear");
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
        void sync();
      });
      label.append(box, name);
      items.append(label);
    }
  }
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
