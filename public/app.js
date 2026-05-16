import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const STORAGE_KEY = "life-todo-state";
const LEGACY_CHECKS_KEY = "life-todo-checks";
const TODOS_TABLE = "todos";

const totalCount = document.querySelector("[data-total-count]");
const restartButton = document.querySelector(".restart-button");
const completionNote = document.querySelector(".completion-note");
const syncStatus = document.querySelector("[data-sync-status]");
const fireworksCanvas = document.querySelector(".fireworks-layer");
const collapseShards = document.querySelector(".collapse-shards");
const customForm = document.querySelector(".custom-form");
const customInput = document.querySelector(".custom-input");
const grid = document.querySelector(".grid");
const context = fireworksCanvas?.getContext("2d");

let listItems = [];
let fireworks = [];
let animationFrame = 0;
let celebrationActive = false;
let celebrationTimeouts = [];
let blastTimeout = 0;
let hasSupabaseSync = false;
let supabase = null;

function setSyncStatus(message, isError = false) {
  if (!syncStatus) {
    return;
  }

  syncStatus.textContent = message;
  syncStatus.dataset.state = isError ? "error" : "ready";
}

function clearCollapseEffect() {
  if (blastTimeout) {
    window.clearTimeout(blastTimeout);
    blastTimeout = 0;
  }

  document.body.classList.remove("page-blast");

  if (collapseShards) {
    collapseShards.textContent = "";
  }
}

function clearCelebration() {
  fireworks = [];

  if (animationFrame) {
    window.cancelAnimationFrame(animationFrame);
    animationFrame = 0;
  }

  celebrationTimeouts.forEach((timeoutId) => window.clearTimeout(timeoutId));
  celebrationTimeouts = [];

  if (context && fireworksCanvas) {
    context.clearRect(0, 0, fireworksCanvas.width, fireworksCanvas.height);
  }

  clearCollapseEffect();
}

function queueFireworks(burstPositions, spacing = 180) {
  const timeoutIds = burstPositions.map(([x, y], index) =>
    window.setTimeout(() => createBurst(x, y), index * spacing)
  );

  celebrationTimeouts.push(...timeoutIds);
}

function createCollapseShard(sourceRect, targetX, targetY, index) {
  const shard = document.createElement("span");
  const startX = sourceRect.left + sourceRect.width * (0.16 + Math.random() * 0.68);
  const startY = sourceRect.top + sourceRect.height * (0.16 + Math.random() * 0.68);
  const width = 20 + Math.random() * 42;
  const height = 14 + Math.random() * 30;
  const explodeX = (Math.random() - 0.5) * Math.min(window.innerWidth * 0.45, 360);
  const explodeY = -90 - Math.random() * 180;
  const sinkX = targetX - startX + (Math.random() - 0.5) * 40;
  const sinkY = targetY - startY;
  const rotationA = `${Math.random() * 180 - 90}deg`;
  const rotationB = `${Math.random() * 720 - 360}deg`;
  const points = Array.from({ length: 4 }, () => `${15 + Math.random() * 70}% ${10 + Math.random() * 78}%`);
  const palette = [
    ["#fff1bf", "#ff8a5b"],
    ["#c4b5fd", "#7dd3fc"],
    ["#ffd166", "#ff79c6"],
    ["#8ce99a", "#7dd3fc"],
    ["#ffe5ec", "#9d8cff"]
  ];
  const colors = palette[index % palette.length];

  shard.className = "screen-shard";
  shard.style.left = `${startX}px`;
  shard.style.top = `${startY}px`;
  shard.style.width = `${width}px`;
  shard.style.height = `${height}px`;
  shard.style.setProperty("--explode-x", `${explodeX}px`);
  shard.style.setProperty("--explode-y", `${explodeY}px`);
  shard.style.setProperty("--sink-x", `${sinkX}px`);
  shard.style.setProperty("--sink-y", `${sinkY}px`);
  shard.style.setProperty("--rotate-a", rotationA);
  shard.style.setProperty("--rotate-b", rotationB);
  shard.style.setProperty("--delay", `${Math.random() * 220}ms`);
  shard.style.setProperty("--piece-a", colors[0]);
  shard.style.setProperty("--piece-b", colors[1]);
  shard.style.clipPath = `polygon(${points.join(", ")})`;
  return shard;
}

function spawnCollapseShards() {
  if (!collapseShards) {
    return;
  }

  collapseShards.textContent = "";

  const targetX = window.innerWidth / 2;
  const targetY = window.innerHeight + 150;
  const sources = Array.from(document.querySelectorAll(".hero-card, .intro-strip, .custom-panel, .todo-card, .page-footer"));

  sources.forEach((source, sourceIndex) => {
    const rect = source.getBoundingClientRect();

    if (rect.width < 8 || rect.height < 8) {
      return;
    }

    const shardCount = Math.max(6, Math.min(18, Math.round((rect.width * rect.height) / 16000)));

    for (let index = 0; index < shardCount; index += 1) {
      collapseShards.append(createCollapseShard(rect, targetX, targetY, sourceIndex + index));
    }
  });
}

function resizeCanvas() {
  if (!fireworksCanvas) {
    return;
  }

  const ratio = window.devicePixelRatio || 1;
  fireworksCanvas.width = window.innerWidth * ratio;
  fireworksCanvas.height = window.innerHeight * ratio;
  fireworksCanvas.style.width = `${window.innerWidth}px`;
  fireworksCanvas.style.height = `${window.innerHeight}px`;

  if (context) {
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
}

function normalizeItem(item, index) {
  if (!item || typeof item.text !== "string") {
    return null;
  }

  const text = item.text.trim();

  if (!text) {
    return null;
  }

  return {
    id: typeof item.id === "string" && item.id ? item.id : `item-${index}`,
    text,
    checked: Boolean(item.checked),
    createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now()
  };
}

function normalizeDatabaseItem(item, index) {
  if (!item || typeof item !== "object") {
    return null;
  }

  return normalizeItem(
    {
      id: item.id,
      text: item.text,
      checked: item.checked,
      createdAt: item.created_at
    },
    index
  );
}

function readState() {
  try {
    const savedState = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");

    if (savedState && typeof savedState === "object") {
      if (Array.isArray(savedState.items)) {
        return {
          items: savedState.items.map(normalizeItem).filter(Boolean)
        };
      }

      if (Array.isArray(savedState.customCategories)) {
        return {
          items: savedState.customCategories
            .flatMap((category) => (Array.isArray(category?.items) ? category.items : []))
            .map(normalizeItem)
            .filter(Boolean)
        };
      }

      if (Array.isArray(savedState.customItems)) {
        return {
          items: savedState.customItems.map(normalizeItem).filter(Boolean)
        };
      }
    }
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }

  try {
    const legacyChecks = JSON.parse(localStorage.getItem(LEGACY_CHECKS_KEY) ?? "[]");

    if (Array.isArray(legacyChecks)) {
      return { items: [] };
    }
  } catch {
    localStorage.removeItem(LEGACY_CHECKS_KEY);
  }

  return { items: [] };
}

function saveState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      items: listItems.map((item) => ({
        id: item.id,
        text: item.text,
        checked: item.checked,
        createdAt: item.createdAt
      }))
    })
  );
  localStorage.removeItem(LEGACY_CHECKS_KEY);
}

function toDatabaseRow(item) {
  return {
    id: item.id,
    text: item.text,
    checked: item.checked,
    created_at: item.createdAt ?? Date.now()
  };
}

async function loadSupabaseConfig() {
  const response = await fetch("/api/config");

  if (!response.ok) {
    throw new Error(`Config request failed with ${response.status}`);
  }

  const config = await response.json();

  if (
    !config ||
    typeof config.supabaseUrl !== "string" ||
    !config.supabaseUrl ||
    typeof config.supabaseAnonKey !== "string" ||
    !config.supabaseAnonKey
  ) {
    throw new Error("Supabase environment variables are missing.");
  }

  return config;
}

async function fetchSupabaseItems() {
  if (!supabase) {
    throw new Error("Supabase client is not initialized.");
  }

  const { data, error } = await supabase
    .from(TODOS_TABLE)
    .select("id, text, checked, created_at")
    .order("created_at", { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? [])
    .map((item, index) =>
      normalizeDatabaseItem(
        {
          id: item.id,
          text: item.text,
          checked: item.checked,
          createdAt: item.created_at
        },
        index
      )
    )
    .filter(Boolean);
}

async function migrateLocalItemsIfNeeded() {
  const existingItems = await fetchSupabaseItems();
  if (existingItems.length > 0) {
    return existingItems;
  }

  const cachedState = readState();
  if (cachedState.items.length === 0) {
    return [];
  }

  const { error } = await supabase
    .from(TODOS_TABLE)
    .upsert(
      cachedState.items.map(toDatabaseRow),
      { onConflict: "id" }
    );

  if (error) {
    throw error;
  }

  return fetchSupabaseItems();
}

function sortListItems() {
  listItems = [
    ...listItems.filter((item) => !item.checked),
    ...listItems.filter((item) => item.checked)
  ];
}

function createListItemElement(item) {
  const row = document.createElement("div");
  row.className = "todo-item";
  row.dataset.itemId = item.id;

  const label = document.createElement("label");
  label.className = "todo-item-main";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = item.checked;
  checkbox.setAttribute("aria-label", item.text);

  const text = document.createElement("span");
  text.textContent = item.text;

  const removeButton = document.createElement("button");
  removeButton.className = "remove-item-button";
  removeButton.type = "button";
  removeButton.setAttribute("aria-label", `Remove item ${item.text}`);
  removeButton.textContent = "Remove";

  checkbox.addEventListener("change", () => {
    const previousChecked = item.checked;
    item.checked = checkbox.checked;
    sortListItems();
    renderList();
    saveState();
    updateCompletionState();

    syncItemUpdate(item)
      .then(() => {
        if (hasSupabaseSync) {
          setSyncStatus("Supabase connected. Your list is syncing.");
        }
      })
      .catch((error) => {
        console.error("Failed to update item in Supabase", error);
        item.checked = previousChecked;
        sortListItems();
        renderList();
        saveState();
        updateCompletionState();
        setSyncStatus("Could not update that item in Supabase.", true);
      });
  });

  removeButton.addEventListener("click", (event) => {
    event.preventDefault();
    deleteItem(item.id);
  });

  label.append(checkbox, text);
  row.append(label, removeButton);
  return row;
}

function createListCard() {
  const article = document.createElement("article");
  article.className = "todo-card card-custom";

  const heading = document.createElement("div");
  heading.className = "card-heading";

  const kicker = document.createElement("p");
  kicker.className = "card-kicker";
  kicker.textContent = "01";

  const title = document.createElement("h2");
  title.textContent = "Your List";

  const note = document.createElement("p");
  note.className = "card-note";
  note.textContent = "One simple list you can add to, remove from, and finish all at once.";

  heading.append(kicker, title, note);
  article.append(heading);

  if (listItems.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "custom-empty-state";
    emptyState.textContent = "Nothing here yet. Add your first list item above.";
    article.append(emptyState);
    return article;
  }

  listItems.forEach((item) => {
    article.append(createListItemElement(item));
  });

  return article;
}

function createEmptyGridCard() {
  const article = document.createElement("article");
  article.className = "todo-card card-empty";

  const heading = document.createElement("div");
  heading.className = "card-heading";

  const kicker = document.createElement("p");
  kicker.className = "card-kicker";
  kicker.textContent = "01";

  const title = document.createElement("h2");
  title.textContent = "Start Your List";

  const note = document.createElement("p");
  note.className = "card-note";
  note.textContent = "Add your first list item above. You can remove any item whenever you want.";

  heading.append(kicker, title, note);
  article.append(heading);
  return article;
}

function renderList() {
  if (!grid) {
    return;
  }

  grid.textContent = "";
  grid.append(listItems.length === 0 ? createEmptyGridCard() : createListCard());
}

async function loadSavedState() {
  const cachedState = readState();
  listItems = cachedState.items;
  sortListItems();
  renderList();
  updateCompletionState();
  setSyncStatus("Loading your list from Supabase...");

  try {
    const remoteItems = await migrateLocalItemsIfNeeded();
    listItems = remoteItems;
    hasSupabaseSync = true;
    saveState();
    sortListItems();
    renderList();
    updateCompletionState();
    setSyncStatus("Supabase connected. Your list is syncing.");
  } catch (error) {
    console.error("Supabase sync failed", error);
    hasSupabaseSync = false;
    setSyncStatus("Supabase is not connected yet. Showing local items only.", true);
  }
}

function getTotals() {
  const total = listItems.length;
  const completed = listItems.filter((item) => item.checked).length;

  return {
    total,
    completed,
    isComplete: total > 0 && completed === total
  };
}

function updateCompletionState() {
  const { total, completed, isComplete } = getTotals();

  document.body.classList.toggle("all-done", isComplete);

  if (totalCount) {
    totalCount.textContent = String(total);
  }

  completionNote.textContent = isComplete
    ? "Everything is checked off. Time to celebrate."
    : total === 0
      ? "Add your first list item."
      : `${completed} of ${total} items checked.`;

  if (restartButton) {
    restartButton.disabled = total === 0 || completed === 0;
  }

  if (isComplete && !celebrationActive) {
    launchCelebration();
  }

  if (!isComplete) {
    celebrationActive = false;
    clearCelebration();
  }
}

function createBurst(originX, originY) {
  const colors = ["#ff7b72", "#ffd166", "#7dd3fc", "#8ce99a", "#c4b5fd", "#f9a8d4"];

  for (let index = 0; index < 36; index += 1) {
    const angle = (Math.PI * 2 * index) / 36;
    const velocity = 2 + Math.random() * 3.5;

    fireworks.push({
      x: originX,
      y: originY,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity - (Math.random() * 1.5 + 1.2),
      alpha: 1,
      decay: 0.012 + Math.random() * 0.018,
      color: colors[index % colors.length],
      radius: 2 + Math.random() * 2.4
    });
  }

  if (!animationFrame) {
    drawFireworks();
  }
}

function drawFireworks() {
  if (!context || !fireworksCanvas) {
    return;
  }

  context.clearRect(0, 0, fireworksCanvas.width, fireworksCanvas.height);
  fireworks = fireworks.filter((particle) => particle.alpha > 0);

  fireworks.forEach((particle) => {
    particle.x += particle.vx;
    particle.y += particle.vy;
    particle.vy += 0.03;
    particle.alpha -= particle.decay;

    context.globalAlpha = Math.max(particle.alpha, 0);
    context.fillStyle = particle.color;
    context.beginPath();
    context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
    context.fill();
  });

  context.globalAlpha = 1;

  if (fireworks.length > 0) {
    animationFrame = window.requestAnimationFrame(drawFireworks);
    return;
  }

  animationFrame = 0;
}

function launchCelebration() {
  celebrationActive = true;
  clearCollapseEffect();
  spawnCollapseShards();

  window.requestAnimationFrame(() => {
    document.body.classList.add("page-blast");
  });

  blastTimeout = window.setTimeout(() => {
    clearCollapseEffect();
  }, 2800);

  const burstPositions = [
    [window.innerWidth * 0.18, window.innerHeight * 0.3],
    [window.innerWidth * 0.5, window.innerHeight * 0.2],
    [window.innerWidth * 0.82, window.innerHeight * 0.34]
  ];

  queueFireworks(burstPositions);
}

async function syncItemUpdate(item) {
  if (!hasSupabaseSync || !supabase) {
    return;
  }

  const { error } = await supabase
    .from(TODOS_TABLE)
    .update({ checked: item.checked })
    .eq("id", item.id);

  if (error) {
    throw error;
  }
}

async function syncItemDelete(itemId) {
  if (!hasSupabaseSync || !supabase) {
    return;
  }

  const { error } = await supabase
    .from(TODOS_TABLE)
    .delete()
    .eq("id", itemId);

  if (error) {
    throw error;
  }
}

async function addItem(text) {
  const normalizedText = text.trim();

  if (!normalizedText) {
    return;
  }

  const item = {
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    text: normalizedText,
    checked: false,
    createdAt: Date.now()
  };

  listItems.push(item);

  renderList();
  saveState();
  updateCompletionState();

  if (!hasSupabaseSync || !supabase) {
    return;
  }

  const { error } = await supabase
    .from(TODOS_TABLE)
    .insert(toDatabaseRow(item));

  if (error) {
    listItems = listItems.filter((entry) => entry.id !== item.id);
    renderList();
    saveState();
    updateCompletionState();
    setSyncStatus("Could not save that item to Supabase.", true);
    throw error;
  }
}

async function deleteItem(itemId) {
  const nextItems = listItems.filter((item) => item.id !== itemId);

  if (nextItems.length === listItems.length) {
    return;
  }

  listItems = nextItems;
  renderList();
  saveState();
  updateCompletionState();

  try {
    await syncItemDelete(itemId);
  } catch (error) {
    console.error("Failed to delete item in Supabase", error);
    setSyncStatus("Could not delete that item in Supabase.", true);
  }
}

async function restartList() {
  listItems = listItems.map((item) => ({
    ...item,
    checked: false
  }));

  renderList();
  clearCelebration();
  celebrationActive = false;
  saveState();
  updateCompletionState();

  if (!hasSupabaseSync || !supabase || listItems.length === 0) {
    return;
  }

  const itemIds = listItems.map((item) => item.id);
  const { error } = await supabase
    .from(TODOS_TABLE)
    .update({ checked: false })
    .in("id", itemIds);

  if (error) {
    console.error("Failed to restart items in Supabase", error);
    setSyncStatus("Could not reset all items in Supabase.", true);
  }
}

async function initializeApp() {
  resizeCanvas();

  try {
    const config = await loadSupabaseConfig();
    supabase = createClient(config.supabaseUrl, config.supabaseAnonKey);
    await loadSavedState();
  } catch (error) {
    console.error("Failed to initialize Supabase", error);
    hasSupabaseSync = false;
    const cachedState = readState();
    listItems = cachedState.items;
    sortListItems();
    renderList();
    updateCompletionState();
    setSyncStatus("Supabase config is missing. Add Vercel env vars and redeploy.", true);
  }
}

initializeApp();

customForm?.addEventListener("submit", (event) => {
  event.preventDefault();

  if (!customInput) {
    return;
  }

  const nextValue = customInput.value;

  addItem(nextValue)
    .then(() => {
      customInput.value = "";
      customInput.focus();
      if (hasSupabaseSync) {
        setSyncStatus("Supabase connected. Your list is syncing.");
      }
    })
    .catch((error) => {
      console.error("Failed to add item", error);
    });
});

restartButton?.addEventListener("click", () => {
  restartList().catch((error) => {
    console.error("Failed to restart list", error);
  });
});
window.addEventListener("resize", resizeCanvas);
