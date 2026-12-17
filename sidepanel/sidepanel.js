import { splitTextIntoChunks } from "../src/prompt-builder.js";

const els = {
  tabSubtitle: document.getElementById("tabSubtitle"),
  focusAiBtn: document.getElementById("focusAiBtn"),
  toggleOverlayBtn: document.getElementById("toggleOverlayBtn"),
  newChatBtn: document.getElementById("newChatBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  providerSelect: document.getElementById("providerSelect"),
  captureBtn: document.getElementById("captureBtn"),
  modeChips: Array.from(document.querySelectorAll(".mode-chips .chip")),
  contextCard: document.getElementById("contextCard"),
  contextTitle: document.getElementById("contextTitle"),
  contextStats: document.getElementById("contextStats"),
  copyCtxBtn: document.getElementById("copyCtxBtn"),
  exportMdBtn: document.getElementById("exportMdBtn"),
  previewCtxBtn: document.getElementById("previewCtxBtn"),
  chunkBar: document.getElementById("chunkBar"),
  chunkButtons: document.getElementById("chunkButtons"),
  contextPreviewBox: document.getElementById("contextPreviewBox"),
  settingsPanel: document.getElementById("settingsPanel"),
  sysInstructionInput: document.getElementById("sysInstructionInput"),
  maxCharsInput: document.getElementById("maxCharsInput"),
  timestampsCheckbox: document.getElementById("timestampsCheckbox"),
  bgTabCheckbox: document.getElementById("bgTabCheckbox"),
  fabCheckbox: document.getElementById("fabCheckbox"),
  customWebUrlInput: document.getElementById("customWebUrlInput"),
  apiBaseUrlInput: document.getElementById("apiBaseUrlInput"),
  apiKeyInput: document.getElementById("apiKeyInput"),
  apiModelInput: document.getElementById("apiModelInput"),
  saveSettingsBtn: document.getElementById("saveSettingsBtn"),
  statusBanner: document.getElementById("statusBanner"),
  statusText: document.getElementById("statusText"),
  errorBanner: document.getElementById("errorBanner"),
  errorText: document.getElementById("errorText"),
  errorOpenAiBtn: document.getElementById("errorOpenAiBtn"),
  messagesList: document.getElementById("messagesList"),
  emptyState: document.getElementById("emptyState"),
  quickBtns: Array.from(document.querySelectorAll(".quick-btn")),
  promptInput: document.getElementById("promptInput"),
  sendBtn: document.getElementById("sendBtn")
};

let localState = {
  config: null,
  state: null,
  providers: [],
  activeTab: null
};

async function sendBg(payload) {
  return await chrome.runtime.sendMessage(payload);
}

function renderProviders() {
  if (!localState.providers.length) return;
  const current = localState.config?.providerId || "deepseek";
  if (els.providerSelect.options.length === 0) {
    for (const p of localState.providers) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      els.providerSelect.appendChild(opt);
    }
  }
  els.providerSelect.value = current;
}

function syncSettingsFields() {
  const cfg = localState.config;
  if (!cfg) return;
  els.sysInstructionInput.value = cfg.systemInstruction || "";
  els.maxCharsInput.value = cfg.maxPromptChars || 28000;
  els.timestampsCheckbox.checked = cfg.includeTimestamps !== false;
  els.bgTabCheckbox.checked = cfg.runAiInBackground !== false;
  els.fabCheckbox.checked = cfg.showFloatingFab !== false;
  els.customWebUrlInput.value = cfg.customWebUrl || "";
  els.apiBaseUrlInput.value = cfg.apiBaseUrl || "";
  els.apiKeyInput.value = cfg.apiKey || "";
  els.apiModelInput.value = cfg.apiModel || "";
}

function renderContextCard() {
  const ctx = localState.state?.cachedContext;
  const cfg = localState.config;
  if (!ctx || !ctx.text || cfg?.contextMode === "none") {
    els.contextCard.classList.add("hidden");
    return;
  }

  els.contextCard.classList.remove("hidden");
  const kindLabel =
    ctx.kind === "youtube_transcript"
      ? "🎬 Транскрипт YouTube"
      : ctx.kind === "selection"
        ? "✂️ Выделение"
        : "📄 Страница";

  els.contextTitle.textContent = ctx.title || ctx.url || kindLabel;
  const parts = [kindLabel, `${ctx.totalChars.toLocaleString("ru-RU")} симв.`];
  if (ctx.language) parts.push(ctx.language.toUpperCase());
  els.contextStats.textContent = parts.join(" • ");
  els.contextPreviewBox.textContent = ctx.text.slice(0, 12000) + (ctx.text.length > 12000 ? "\n\n…(показаны первые 12 000 симв.)" : "");

  const chunks = splitTextIntoChunks(ctx.text, Math.max(3000, Number(cfg?.maxPromptChars || 28000) - 900));
  if (chunks.length > 1) {
    els.chunkBar.classList.remove("hidden");
    const activeIdx = Math.min(localState.state?.chunkIndex || 0, chunks.length - 1);
    const frag = document.createDocumentFragment();
    chunks.forEach((_, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = idx === activeIdx ? "chip active" : "chip";
      btn.textContent = `${idx + 1}/${chunks.length}`;
      btn.addEventListener("click", () => sendBg({ action: "wchat_set_chunk", chunkIndex: idx }));
      frag.appendChild(btn);
    });
    els.chunkButtons.replaceChildren(frag);
  } else {
    els.chunkBar.classList.add("hidden");
  }
}

function renderMessages() {
  const st = localState.state;
  const msgs = st?.messages || [];

  if (msgs.length === 0 && !st?.isRunning) {
    els.messagesList.replaceChildren(els.emptyState);
    els.emptyState.classList.remove("hidden");
    return;
  }

  const frag = document.createDocumentFragment();
  for (const m of msgs) {
    const card = document.createElement("article");
    card.className = `msg ${m.role === "user" ? "user" : "assistant"}`;

    if (m.role === "assistant") {
      const meta = document.createElement("div");
      meta.className = "msg-meta";
      meta.textContent = m.providerName || "WebAI";
      card.appendChild(meta);

      const body = document.createElement("div");
      body.className = "msg-body";
      globalThis.__WebAiMarkdown.renderMarkdownInto(body, m.text || "");
      card.appendChild(body);

      const actions = document.createElement("div");
      actions.className = "msg-actions";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "mini-btn";
      copyBtn.textContent = "Копировать";
      copyBtn.addEventListener("click", async () => {
        await navigator.clipboard.writeText(m.text || "");
        copyBtn.textContent = "Скопировано ✓";
        setTimeout(() => {
          copyBtn.textContent = "Копировать";
        }, 1500);
      });
      actions.appendChild(copyBtn);
      card.appendChild(actions);
    } else {
      card.textContent = m.text || "";
    }
    frag.appendChild(card);
  }

  if (st?.isRunning) {
    const live = document.createElement("article");
    live.className = "msg assistant";
    const meta = document.createElement("div");
    meta.className = "msg-meta";
    meta.textContent = st.statusText || "Генерация ответа…";
    live.appendChild(meta);

    const body = document.createElement("div");
    body.className = "msg-body";
    globalThis.__WebAiMarkdown.renderMarkdownInto(body, st.streamingText || "Ожидаю ответ от модели…");
    live.appendChild(body);
    frag.appendChild(live);
  }

  els.messagesList.replaceChildren(frag);
  els.messagesList.scrollTop = els.messagesList.scrollHeight;
}

function renderAll() {
  const cfg = localState.config;
  const st = localState.state;
  renderProviders();

  if (localState.activeTab?.title) {
    els.tabSubtitle.textContent = localState.activeTab.title;
  }

  const mode = cfg?.contextMode || "auto";
  for (const btn of els.modeChips) {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  }

  if (st?.isRunning || st?.statusText) {
    els.statusBanner.classList.remove("hidden");
    els.statusText.textContent = st.statusText || "Выполняю запрос…";
  } else {
    els.statusBanner.classList.add("hidden");
  }

  if (st?.lastError) {
    els.errorBanner.classList.remove("hidden");
    els.errorText.textContent = st.lastError;
    els.errorOpenAiBtn.classList.toggle("hidden", st.lastErrorAction !== "open_ai_tab");
  } else {
    els.errorBanner.classList.add("hidden");
  }

  els.sendBtn.textContent = st?.isRunning ? "■" : "➤";
  els.sendBtn.classList.toggle("stop", !!st?.isRunning);
  els.sendBtn.setAttribute("aria-label", st?.isRunning ? "Остановить генерацию" : "Отправить запрос");

  renderContextCard();
  renderMessages();
}

async function refreshState(syncInputs = false) {
  const res = await sendBg({ action: "wchat_get_state" }).catch(() => null);
  if (!res?.ok) return;
  localState.config = res.config;
  localState.state = res.state;
  localState.providers = res.providers || [];
  localState.activeTab = res.activeTab || null;
  if (syncInputs) syncSettingsFields();
  renderAll();
}

async function submitPrompt(customText = null) {
  if (localState.state?.isRunning && !customText) {
    await sendBg({ action: "wchat_abort" });
    return;
  }
  const text = (customText ?? els.promptInput.value).trim();
  if (!text) return;
  if (!customText) {
    els.promptInput.value = "";
  }
  await sendBg({ action: "wchat_send_prompt", prompt: text });
}

// Event bindings
els.providerSelect.addEventListener("change", () => {
  sendBg({ action: "wchat_update_config", patch: { providerId: els.providerSelect.value } });
});

for (const chip of els.modeChips) {
  chip.addEventListener("click", () => {
    sendBg({ action: "wchat_update_config", patch: { contextMode: chip.dataset.mode } });
  });
}

els.captureBtn.addEventListener("click", async () => {
  await sendBg({ action: "wchat_capture_context" });
  await refreshState(false);
});

els.focusAiBtn.addEventListener("click", () => sendBg({ action: "wchat_focus_ai_tab" }));
els.errorOpenAiBtn.addEventListener("click", () => sendBg({ action: "wchat_focus_ai_tab" }));
els.toggleOverlayBtn.addEventListener("click", () => sendBg({ action: "wchat_toggle_overlay" }));
els.newChatBtn.addEventListener("click", () => sendBg({ action: "wchat_new_ai_chat" }));

els.settingsBtn.addEventListener("click", () => {
  const opening = els.settingsPanel.classList.contains("hidden");
  if (opening) syncSettingsFields();
  els.settingsPanel.classList.toggle("hidden");
});

els.saveSettingsBtn.addEventListener("click", async () => {
  await sendBg({
    action: "wchat_update_config",
    patch: {
      systemInstruction: els.sysInstructionInput.value.trim(),
      maxPromptChars: Number(els.maxCharsInput.value) || 28000,
      includeTimestamps: els.timestampsCheckbox.checked,
      runAiInBackground: els.bgTabCheckbox.checked,
      showFloatingFab: els.fabCheckbox.checked,
      customWebUrl: els.customWebUrlInput.value.trim(),
      apiBaseUrl: els.apiBaseUrlInput.value.trim(),
      apiKey: els.apiKeyInput.value.trim(),
      apiModel: els.apiModelInput.value.trim()
    }
  });
  els.settingsPanel.classList.add("hidden");
});

els.copyCtxBtn.addEventListener("click", async () => {
  const txt = localState.state?.cachedContext?.text || "";
  if (!txt) return;
  await navigator.clipboard.writeText(txt);
  els.copyCtxBtn.textContent = "✓";
  setTimeout(() => {
    els.copyCtxBtn.textContent = "📋";
  }, 1200);
});

els.exportMdBtn.addEventListener("click", async () => {
  const res = await sendBg({ action: "wchat_export_md" });
  if (res?.ok) {
    els.exportMdBtn.textContent = "✓";
    setTimeout(() => {
      els.exportMdBtn.textContent = "💾";
    }, 1500);
  }
});

els.previewCtxBtn.addEventListener("click", () => {
  const hidden = els.contextPreviewBox.classList.toggle("hidden");
  els.previewCtxBtn.setAttribute("aria-expanded", String(!hidden));
});

for (const btn of els.quickBtns) {
  btn.addEventListener("click", () => submitPrompt(btn.dataset.prompt));
}

els.sendBtn.addEventListener("click", () => submitPrompt());
els.promptInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    submitPrompt();
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "webai_state_updated") {
    localState.config = msg.config;
    localState.state = msg.state;
    renderAll();
  }
});

chrome.tabs.onActivated.addListener(() => refreshState(false));
chrome.tabs.onUpdated.addListener((_, info) => {
  if (info.status === "complete") refreshState(false);
});

refreshState(true);
