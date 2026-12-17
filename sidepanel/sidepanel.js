import { splitTextIntoChunks, stripMarkdownForTts } from "../src/prompt-builder.js";

const els = {
  appShell: document.querySelector(".app-shell"),
  brandArea: document.querySelector(".brand"),
  tabSubtitle: document.getElementById("tabSubtitle"),
  collapseHeaderBtn: document.getElementById("collapseHeaderBtn"),
  focusAiBtn: document.getElementById("focusAiBtn"),
  toggleOverlayBtn: document.getElementById("toggleOverlayBtn"),
  newChatBtn: document.getElementById("newChatBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  providerSelect: document.getElementById("providerSelect"),
  agentToggleChip: document.getElementById("agentToggleChip"),
  downloadVideoBtn: document.getElementById("downloadVideoBtn"),
  captureBtn: document.getElementById("captureBtn"),
  aiTabStatusText: document.getElementById("aiTabStatusText"),
  sessionPolicyBtn: document.getElementById("sessionPolicyBtn"),
  modeChips: Array.from(document.querySelectorAll(".mode-chips .chip")),
  pageChangeBanner: document.getElementById("pageChangeBanner"),
  pageChangeText: document.getElementById("pageChangeText"),
  refreshContextBtn: document.getElementById("refreshContextBtn"),
  dismissPageNoticeBtn: document.getElementById("dismissPageNoticeBtn"),
  contextCard: document.getElementById("contextCard"),
  contextTitle: document.getElementById("contextTitle"),
  contextStats: document.getElementById("contextStats"),
  attachCtxFileBtn: document.getElementById("attachCtxFileBtn"),
  copyCtxBtn: document.getElementById("copyCtxBtn"),
  exportMdBtn: document.getElementById("exportMdBtn"),
  previewCtxBtn: document.getElementById("previewCtxBtn"),
  chunkBar: document.getElementById("chunkBar"),
  fullSummaryBtn: document.getElementById("fullSummaryBtn"),
  chunkButtons: document.getElementById("chunkButtons"),
  contextPreviewBox: document.getElementById("contextPreviewBox"),
  settingsPanel: document.getElementById("settingsPanel"),
  sysInstructionInput: document.getElementById("sysInstructionInput"),
  maxCharsInput: document.getElementById("maxCharsInput"),
  ttsRateSelect: document.getElementById("ttsRateSelect"),
  ttsVoiceSelect: document.getElementById("ttsVoiceSelect"),
  autoCollapseCheckbox: document.getElementById("autoCollapseCheckbox"),
  timestampsCheckbox: document.getElementById("timestampsCheckbox"),
  bgTabCheckbox: document.getElementById("bgTabCheckbox"),
  autoCaptureCheckbox: document.getElementById("autoCaptureCheckbox"),
  fabCheckbox: document.getElementById("fabCheckbox"),
  customWebUrlInput: document.getElementById("customWebUrlInput"),
  mcpImportInput: document.getElementById("mcpImportInput"),
  mcpCustomNameInput: document.getElementById("mcpCustomNameInput"),
  addMcpBtn: document.getElementById("addMcpBtn"),
  mcpErrorBox: document.getElementById("mcpErrorBox"),
  mcpServersList: document.getElementById("mcpServersList"),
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
  toggleQuickBarBtn: document.getElementById("toggleQuickBarBtn"),
  quickPromptsRow: document.getElementById("quickPromptsRow"),
  attachmentsBar: document.getElementById("attachmentsBar"),
  filePickerInput: document.getElementById("filePickerInput"),
  attachBtn: document.getElementById("attachBtn"),
  promptInput: document.getElementById("promptInput"),
  sendBtn: document.getElementById("sendBtn")
};

let localState = {
  config: null,
  state: null,
  providers: [],
  activeTab: null,
  aiTabStatus: null,
  pendingAttachments: [],
  attachContextAsFile: false,
  speakingMessageId: null,
  ttsRunToken: 0,
  quickBarCollapsed: false,
  headerCollapsed: false,
  headerLockUntil: 0,
  lastScrollTop: 0,
  lastRenderedMsgKey: "",
  lastRenderedMsgCount: 0
};

async function sendBg(payload) {
  return await chrome.runtime.sendMessage(payload);
}

function updateTopbarSubtitle() {
  const cfg = localState.config;
  const providerObj = localState.providers.find((p) => p.id === cfg?.providerId);
  if (localState.headerCollapsed) {
    const tabIcon = localState.aiTabStatus?.hasOpenTab ? "🟢" : "🟡";
    els.tabSubtitle.textContent = `${providerObj?.name || "WebAI"} ${tabIcon} • нажмите ▼ чтобы развернуть`;
  } else if (localState.activeTab?.title) {
    els.tabSubtitle.textContent = localState.activeTab.title;
  }
}

function setHeaderCollapsed(collapsed) {
  const next = !!collapsed;
  if (localState.headerCollapsed !== next) {
    localState.headerLockUntil = Date.now() + 360;
  }
  localState.headerCollapsed = next;
  els.appShell.classList.toggle("header-collapsed", localState.headerCollapsed);
  els.collapseHeaderBtn.textContent = localState.headerCollapsed ? "▼" : "▲";
  els.collapseHeaderBtn.setAttribute("aria-expanded", String(!localState.headerCollapsed));
  els.collapseHeaderBtn.title = localState.headerCollapsed ? "Развернуть шапку" : "Свернуть шапку";
  updateTopbarSubtitle();
}

function populateVoiceSelect() {
  if (!window.speechSynthesis || !els.ttsVoiceSelect) return;
  const voices = window.speechSynthesis.getVoices() || [];
  const selected = localState.config?.ttsVoiceURI || "auto";
  const currentOpts = Array.from(els.ttsVoiceSelect.options).map((o) => o.value);
  if (voices.length === 0 && currentOpts.length >= 1) return;

  const frag = document.createDocumentFragment();
  const autoOpt = document.createElement("option");
  autoOpt.value = "auto";
  autoOpt.textContent = "Авто (лучший Natural / Google / Microsoft)";
  frag.appendChild(autoOpt);

  const sorted = [...voices].sort((a, b) => {
    const aRu = (a.lang || "").toLowerCase().startsWith("ru") ? 0 : 1;
    const bRu = (b.lang || "").toLowerCase().startsWith("ru") ? 0 : 1;
    if (aRu !== bRu) return aRu - bRu;
    return (a.name || "").localeCompare(b.name || "");
  });
  for (const v of sorted) {
    const opt = document.createElement("option");
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    frag.appendChild(opt);
  }
  els.ttsVoiceSelect.replaceChildren(frag);
  els.ttsVoiceSelect.value = selected;
}

function stopTts() {
  localState.ttsRunToken += 1;
  try {
    window.speechSynthesis?.cancel();
  } catch (_) {}
  localState.speakingMessageId = null;
}

function speakMessage(msgId, markdownText) {
  if (!window.speechSynthesis) return;
  if (localState.speakingMessageId === msgId) {
    stopTts();
    renderMessages();
    return;
  }
  stopTts();
  const plain = stripMarkdownForTts(markdownText);
  if (!plain) return;

  const isRu = /[а-яё]/i.test(plain);
  const langPrefix = isRu ? "ru" : "en";
  const voices = window.speechSynthesis.getVoices() || [];
  const chosenVoice = globalThis.__WebAiMarkdown.pickBestTtsVoice(
    voices,
    langPrefix,
    localState.config?.ttsVoiceURI || "auto"
  );
  const parts = globalThis.__WebAiMarkdown.splitTextForTtsSentences(plain, 220);
  if (parts.length === 0) return;

  const token = ++localState.ttsRunToken;
  localState.speakingMessageId = msgId;
  renderMessages();

  const rate = Number(localState.config?.ttsRate) || 1.05;
  let idx = 0;

  const speakNext = () => {
    if (token !== localState.ttsRunToken || idx >= parts.length) {
      if (token === localState.ttsRunToken) {
        localState.speakingMessageId = null;
        renderMessages();
      }
      return;
    }
    const utter = new SpeechSynthesisUtterance(parts[idx]);
    utter.lang = chosenVoice?.lang || (isRu ? "ru-RU" : "en-US");
    if (chosenVoice) utter.voice = chosenVoice;
    utter.rate = rate;
    utter.onend = () => {
      idx += 1;
      speakNext();
    };
    utter.onerror = () => {
      if (token === localState.ttsRunToken) {
        localState.speakingMessageId = null;
        renderMessages();
      }
    };
    window.speechSynthesis.speak(utter);
  };

  speakNext();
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

function renderAiTabStatus() {
  const st = localState.aiTabStatus;
  const cfg = localState.config;
  if (!st || st.kind === "api") {
    els.aiTabStatusText.textContent = "🔌 Прямой OpenAI-совместимый API (вкладка не нужна)";
    els.sessionPolicyBtn.classList.add("hidden");
    return;
  }
  els.sessionPolicyBtn.classList.remove("hidden");
  const policy = cfg?.sessionPolicy || "new_on_new_page";
  els.sessionPolicyBtn.textContent =
    policy === "always_new_chat"
      ? "🆕 Всегда новый"
      : policy === "reuse_open"
        ? "💬 Текущий чат"
        : "🆕 При смене стр.";

  if (st.hasOpenTab) {
    els.aiTabStatusText.textContent =
      policy === "always_new_chat"
        ? `🟢 Вкладка открыта (начнёт новый чат): ${st.tabTitle}`
        : policy === "new_on_new_page"
          ? `🟢 Вкладка открыта (новый чат при смене страницы): ${st.tabTitle}`
          : `🟢 Пойдёт в открытый чат: ${st.tabTitle}`;
  } else {
    els.aiTabStatusText.textContent = "🟡 Вкладка ИИ не открыта — откройте заранее и войдите (или откроется при отправке)";
  }
}

function renderQuickPrompts() {
  els.quickPromptsRow.classList.toggle("hidden", localState.quickBarCollapsed);
  els.toggleQuickBarBtn.textContent = localState.quickBarCollapsed ? "Показать" : "Скрыть";
  els.toggleQuickBarBtn.setAttribute("aria-expanded", String(!localState.quickBarCollapsed));
  if (localState.quickBarCollapsed) return;

  const isYt = localState.activeTab?.isYouTube || localState.state?.cachedContext?.kind === "youtube_transcript";
  const presets = isYt
    ? [
        { label: "📄 Абстракт (1 абз.)", prompt: "Напиши предельно сжатое резюме всего материала ровно в ОДНОМ абзаце (4–6 предложений), как научный abstract: предмет, ключевой аргумент и главный вывод — без списков и воды." },
        { label: "3️⃣ 3 идеи", prompt: "Сформулируй ровно 3 самые главные идеи этого материала: каждую идею — ровно в одном ёмком предложении (нумерованный список 1–3)." },
        { label: "📌 Саммари", prompt: "Сделай подробное структурированное саммари: главная мысль, ключевые тезисы и выводы." },
        { label: "📋 Резюме всего", action: "full_summary" },
        { label: "⏱ Таймкоды", prompt: "Составь таймкоды и оглавление по основным темам с краткими пояснениями." },
        { label: "🔍 Критика", prompt: "Выдели спорные утверждения, скрытые допущения и слабые места аргументации." },
        { label: "💡 Просто", prompt: "Объясни суть видео простыми словами и приведи 3 практических вывода." }
      ]
    : [
        { label: "📄 Абстракт (1 абз.)", prompt: "Напиши предельно сжатое резюме всей страницы ровно в ОДНОМ абзаце (4–6 предложений), как научный abstract: предмет, ключевой аргумент и главный вывод — без списков и воды." },
        { label: "3️⃣ 3 идеи", prompt: "Сформулируй ровно 3 самые главные идеи этого материала: каждую идею — ровно в одном ёмком предложении (нумерованный список 1–3)." },
        { label: "📌 Кратко", prompt: "Сделай краткую структурированную выжимку главных мыслей и фактов страницы." },
        { label: "📋 Резюме всего", action: "full_summary" },
        { label: "📑 По пунктам", prompt: "Разбей материал на логические разделы и оформи ключевые тезисы списком." },
        { label: "🔍 Факты и критика", prompt: "Проверь логику текста: выпиши ключевые факты, риски и спорные моменты." },
        { label: "🌐 Перевести/упростить", prompt: "Переведи на понятный русский язык и объясни простыми словами." }
      ];

  const frag = document.createDocumentFragment();
  for (const item of presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quick-btn";
    btn.textContent = item.label;
    btn.addEventListener("click", () => {
      if (item.action === "full_summary") {
        sendBg({ action: "wchat_run_full_summary" });
      } else {
        submitPrompt(item.prompt);
      }
    });
    frag.appendChild(btn);
  }
  els.quickPromptsRow.replaceChildren(frag);
}

function renderAttachmentsBar() {
  const hasAny = localState.pendingAttachments.length > 0 || localState.attachContextAsFile;
  els.attachmentsBar.classList.toggle("hidden", !hasAny);
  if (!hasAny) return;

  const frag = document.createDocumentFragment();
  if (localState.attachContextAsFile) {
    const chip = document.createElement("span");
    chip.className = "att-chip";
    chip.textContent = "📄 Весь контекст как .txt ";
    const rm = document.createElement("button");
    rm.type = "button";
    rm.textContent = "×";
    rm.addEventListener("click", () => {
      localState.attachContextAsFile = false;
      renderAttachmentsBar();
      renderContextCard();
    });
    chip.appendChild(rm);
    frag.appendChild(chip);
  }

  localState.pendingAttachments.forEach((att, idx) => {
    const chip = document.createElement("span");
    chip.className = "att-chip";
    chip.textContent = `📎 ${att.name} `;
    const rm = document.createElement("button");
    rm.type = "button";
    rm.textContent = "×";
    rm.addEventListener("click", () => {
      localState.pendingAttachments.splice(idx, 1);
      renderAttachmentsBar();
    });
    chip.appendChild(rm);
    frag.appendChild(chip);
  });

  els.attachmentsBar.replaceChildren(frag);
}

function renderMcpServersList() {
  const servers = localState.config?.mcpServers || [];
  if (servers.length === 0) {
    const p = document.createElement("p");
    p.className = "muted-note";
    p.textContent = "Внешние MCP-серверы пока не добавлены.";
    els.mcpServersList.replaceChildren(p);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const srv of servers) {
    const card = document.createElement("div");
    card.className = "mcp-card";

    const info = document.createElement("div");
    info.className = "mcp-card-info";
    const title = document.createElement("strong");
    title.textContent = `${srv.enabled ? "🟢" : "⚪"} ${srv.name}`;
    const sub = document.createElement("span");
    sub.className = "muted-note";
    sub.textContent = `${srv.url} • инстр.: ${(srv.tools || []).length}`;
    info.append(title, sub);

    const actions = document.createElement("div");
    actions.className = "context-tools";
    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "mini-btn";
    toggleBtn.textContent = srv.enabled ? "Выкл" : "Вкл";
    toggleBtn.addEventListener("click", () => sendBg({ action: "wchat_mcp_toggle_server", serverId: srv.id }));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "mini-btn";
    delBtn.textContent = "🗑";
    delBtn.addEventListener("click", () => sendBg({ action: "wchat_mcp_remove_server", serverId: srv.id }));

    actions.append(toggleBtn, delBtn);
    card.append(info, actions);
    frag.appendChild(card);
  }
  els.mcpServersList.replaceChildren(frag);
}

function syncSettingsFields() {
  const cfg = localState.config;
  if (!cfg) return;
  els.sysInstructionInput.value = cfg.systemInstruction || "";
  els.maxCharsInput.value = cfg.maxPromptChars || 42000;
  els.ttsRateSelect.value = String(cfg.ttsRate || 1.05);
  populateVoiceSelect();
  els.ttsVoiceSelect.value = cfg.ttsVoiceURI || "auto";
  els.autoCollapseCheckbox.checked = cfg.autoCollapseHeader !== false;
  els.timestampsCheckbox.checked = cfg.includeTimestamps !== false;
  els.bgTabCheckbox.checked = cfg.runAiInBackground !== false;
  els.autoCaptureCheckbox.checked = !!cfg.autoCaptureOnNavigate;
  els.fabCheckbox.checked = cfg.showFloatingFab !== false;
  els.customWebUrlInput.value = cfg.customWebUrl || "";
  els.apiBaseUrlInput.value = cfg.apiBaseUrl || "";
  els.apiKeyInput.value = cfg.apiKey || "";
  els.apiModelInput.value = cfg.apiModel || "";
  renderMcpServersList();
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
  els.contextPreviewBox.textContent =
    ctx.text.slice(0, 12000) + (ctx.text.length > 12000 ? "\n\n…(показаны первые 12 000 симв.)" : "");

  els.attachCtxFileBtn.classList.toggle("btn-accent-mini", localState.attachContextAsFile);

  const chunks = splitTextIntoChunks(ctx.text, Math.max(3000, Number(cfg?.maxPromptChars || 42000) - 900));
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
  const lastMsg = msgs[msgs.length - 1];
  const renderKey = `${msgs.length}:${lastMsg?.id || ""}:${lastMsg?.text?.length || 0}:${!!st?.isRunning}:${st?.streamingText?.length || 0}:${st?.statusText || ""}:${localState.speakingMessageId || ""}`;

  if (renderKey === localState.lastRenderedMsgKey) {
    return;
  }

  const prevScrollTop = els.messagesList.scrollTop;
  const prevGapFromBottom = els.messagesList.scrollHeight - els.messagesList.scrollTop - els.messagesList.clientHeight;
  const wasNearBottom = prevGapFromBottom < 90;
  const addedNewMessage = msgs.length > localState.lastRenderedMsgCount;

  localState.lastRenderedMsgKey = renderKey;
  localState.lastRenderedMsgCount = msgs.length;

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

      if (Array.isArray(m.toolLogs) && m.toolLogs.length > 0) {
        const logsBox = document.createElement("details");
        logsBox.className = "tool-logs-box";
        const sum = document.createElement("summary");
        sum.textContent = `🔧 Выполнено инструментов: ${m.toolLogs.length}`;
        logsBox.appendChild(sum);
        for (const tl of m.toolLogs) {
          const pre = document.createElement("pre");
          pre.textContent = `${tl.toolName}(${tl.argumentsJson})\n→ ${tl.resultJson}`;
          logsBox.appendChild(pre);
        }
        card.appendChild(logsBox);
      }

      const body = document.createElement("div");
      body.className = "msg-body";
      globalThis.__WebAiMarkdown.renderMarkdownInto(body, m.text || "");
      card.appendChild(body);

      const actions = document.createElement("div");
      actions.className = "msg-actions";

      const isSpeaking = localState.speakingMessageId === m.id;
      const ttsBtn = document.createElement("button");
      ttsBtn.type = "button";
      ttsBtn.className = isSpeaking ? "mini-btn btn-accent-mini" : "mini-btn";
      ttsBtn.textContent = isSpeaking ? "⏹ Стоп" : "🔊 Озвучить";
      ttsBtn.addEventListener("click", () => speakMessage(m.id, m.text || ""));

      const nativeTtsBtn = document.createElement("button");
      nativeTtsBtn.type = "button";
      nativeTtsBtn.className = "mini-btn";
      nativeTtsBtn.textContent = "🔊 Вкладка";
      nativeTtsBtn.title = "Нажать кнопку озвучки прямо во вкладке DeepSeek/ChatGPT";
      nativeTtsBtn.addEventListener("click", () => sendBg({ action: "wchat_native_tts" }));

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

      actions.append(ttsBtn, nativeTtsBtn, copyBtn);
      card.appendChild(actions);
    } else {
      const attSuffix =
        Array.isArray(m.attachmentNames) && m.attachmentNames.length > 0
          ? `\n[${m.attachmentNames.map((n) => `📎 ${n}`).join(", ")}]`
          : "";
      card.textContent = (m.text || "") + attSuffix;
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
  if (addedNewMessage || (st?.isRunning && wasNearBottom)) {
    els.messagesList.scrollTop = els.messagesList.scrollHeight;
  } else {
    els.messagesList.scrollTop = prevScrollTop;
  }
}

function renderAll() {
  const cfg = localState.config;
  const st = localState.state;
  renderProviders();
  renderAiTabStatus();
  renderQuickPrompts();
  renderAttachmentsBar();
  updateTopbarSubtitle();

  els.agentToggleChip.classList.toggle("active", !!cfg?.agentEnabled);
  const canDlVideo =
    !!localState.activeTab?.isSocialVideo ||
    /facebook\.com|fb\.watch|instagram\.com|tiktok\.com|vk\.com/i.test(localState.activeTab?.url || "");
  els.downloadVideoBtn.classList.toggle("hidden", !canDlVideo);

  const mode = cfg?.contextMode || "auto";
  for (const btn of els.modeChips) {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  }

  if (st?.pageChangedNotice?.title) {
    els.pageChangeBanner.classList.remove("hidden");
    els.pageChangeText.textContent = `Новая страница: ${st.pageChangedNotice.title}`;
  } else {
    els.pageChangeBanner.classList.add("hidden");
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
  localState.aiTabStatus = res.aiTabStatus || null;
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
  const attachments = [...localState.pendingAttachments];
  const attachContextAsFile = localState.attachContextAsFile;
  localState.pendingAttachments = [];
  localState.attachContextAsFile = false;
  renderAttachmentsBar();

  if (localState.config?.autoCollapseHeader !== false) {
    setHeaderCollapsed(true);
  }

  await sendBg({
    action: "wchat_send_prompt",
    prompt: text,
    options: { attachments, attachContextAsFile }
  });
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const idx = dataUrl.indexOf(",");
      resolve({
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        base64: idx >= 0 ? dataUrl.slice(idx + 1) : ""
      });
    };
    reader.onerror = () => reject(reader.error || new Error("Read error"));
    reader.readAsDataURL(file);
  });
}

// Event bindings
els.providerSelect.addEventListener("change", () => {
  sendBg({ action: "wchat_update_config", patch: { providerId: els.providerSelect.value } });
});

els.agentToggleChip.addEventListener("click", () => {
  sendBg({ action: "wchat_update_config", patch: { agentEnabled: !localState.config?.agentEnabled } });
});

els.sessionPolicyBtn.addEventListener("click", () => {
  const order = ["new_on_new_page", "reuse_open", "always_new_chat"];
  const idx = order.indexOf(localState.config?.sessionPolicy || "new_on_new_page");
  const next = order[(idx + 1) % order.length];
  sendBg({ action: "wchat_update_config", patch: { sessionPolicy: next } });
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

els.downloadVideoBtn.addEventListener("click", async () => {
  els.downloadVideoBtn.textContent = "⏳";
  const res = await sendBg({ action: "wchat_download_video" }).catch(() => null);
  if (res?.ok) {
    els.downloadVideoBtn.textContent = "✓ MP4";
    setTimeout(() => {
      els.downloadVideoBtn.textContent = "📥 Видео";
    }, 2000);
  } else {
    els.downloadVideoBtn.textContent = "📥 Видео";
  }
});

els.refreshContextBtn.addEventListener("click", async () => {
  await sendBg({ action: "wchat_capture_context" });
  await refreshState(false);
});

els.dismissPageNoticeBtn.addEventListener("click", () => sendBg({ action: "wchat_dismiss_page_notice" }));
els.fullSummaryBtn.addEventListener("click", () => sendBg({ action: "wchat_run_full_summary" }));
els.attachCtxFileBtn.addEventListener("click", () => {
  localState.attachContextAsFile = !localState.attachContextAsFile;
  renderAttachmentsBar();
  renderContextCard();
});

els.collapseHeaderBtn.addEventListener("click", () => {
  setHeaderCollapsed(!localState.headerCollapsed);
});

els.brandArea.addEventListener("click", () => {
  if (localState.headerCollapsed) {
    setHeaderCollapsed(false);
  }
});

els.messagesList.addEventListener("scroll", () => {
  if (localState.config?.autoCollapseHeader === false) return;
  if (Date.now() < localState.headerLockUntil) return;
  const st = els.messagesList.scrollTop;
  const maxScroll = els.messagesList.scrollHeight - els.messagesList.clientHeight;
  if (maxScroll < 90) {
    localState.lastScrollTop = st;
    return;
  }
  if (st > 48 && st > localState.lastScrollTop + 10 && !localState.headerCollapsed) {
    setHeaderCollapsed(true);
  } else if (st <= 2 && localState.lastScrollTop > 4 && localState.headerCollapsed) {
    setHeaderCollapsed(false);
  }
  localState.lastScrollTop = st;
});

els.focusAiBtn.addEventListener("click", () => sendBg({ action: "wchat_focus_ai_tab" }));
els.errorOpenAiBtn.addEventListener("click", () => sendBg({ action: "wchat_focus_ai_tab" }));
els.toggleOverlayBtn.addEventListener("click", () => sendBg({ action: "wchat_toggle_overlay" }));
els.newChatBtn.addEventListener("click", () => {
  stopTts();
  sendBg({ action: "wchat_new_ai_chat" });
});

els.settingsBtn.addEventListener("click", () => {
  const opening = els.settingsPanel.classList.contains("hidden");
  if (opening) syncSettingsFields();
  els.settingsPanel.classList.toggle("hidden");
});

els.addMcpBtn.addEventListener("click", async () => {
  els.mcpErrorBox.classList.add("hidden");
  const rawInput = els.mcpImportInput.value.trim();
  if (!rawInput) return;
  els.addMcpBtn.textContent = "Проверка…";
  const res = await sendBg({
    action: "wchat_mcp_add_or_test",
    rawInput,
    customName: els.mcpCustomNameInput.value.trim()
  }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
  els.addMcpBtn.textContent = "+ Добавить и проверить";
  if (res?.ok) {
    els.mcpImportInput.value = "";
    els.mcpCustomNameInput.value = "";
    localState.config = res.config;
    renderMcpServersList();
  } else {
    els.mcpErrorBox.textContent = res?.error || "Ошибка подключения к MCP";
    els.mcpErrorBox.classList.remove("hidden");
  }
});

els.saveSettingsBtn.addEventListener("click", async () => {
  await sendBg({
    action: "wchat_update_config",
    patch: {
      systemInstruction: els.sysInstructionInput.value.trim(),
      maxPromptChars: Number(els.maxCharsInput.value) || 42000,
      ttsRate: Number(els.ttsRateSelect.value) || 1.05,
      ttsVoiceURI: els.ttsVoiceSelect.value || "auto",
      autoCollapseHeader: els.autoCollapseCheckbox.checked,
      includeTimestamps: els.timestampsCheckbox.checked,
      runAiInBackground: els.bgTabCheckbox.checked,
      autoCaptureOnNavigate: els.autoCaptureCheckbox.checked,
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

els.toggleQuickBarBtn.addEventListener("click", () => {
  localState.quickBarCollapsed = !localState.quickBarCollapsed;
  renderQuickPrompts();
});

els.attachBtn.addEventListener("click", () => els.filePickerInput.click());
els.filePickerInput.addEventListener("change", async () => {
  const files = Array.from(els.filePickerInput.files || []);
  for (const f of files) {
    const encoded = await readFileAsBase64(f);
    localState.pendingAttachments.push(encoded);
  }
  els.filePickerInput.value = "";
  renderAttachmentsBar();
});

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
    if (msg.aiTabStatus) localState.aiTabStatus = msg.aiTabStatus;
    renderMcpServersList();
    renderAll();
  }
});

chrome.tabs.onActivated.addListener(() => refreshState(false));
chrome.tabs.onUpdated.addListener((_, info) => {
  if (info.url || info.title || info.status === "complete") refreshState(false);
});

if (window.speechSynthesis) {
  window.speechSynthesis.addEventListener("voiceschanged", populateVoiceSelect);
  populateVoiceSelect();
}

refreshState(true);
