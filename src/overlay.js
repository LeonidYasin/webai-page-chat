(() => {
  if (window !== window.top) return;
  const HOST_ID = "webai-page-chat-host";
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "all: initial; position: fixed; z-index: 2147483647;";

  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #e2e8f0;
      font-size: 13px;
    }
    * { box-sizing: border-box; }
    .hidden { display: none !important; }
    .fab {
      position: fixed;
      right: 14px;
      bottom: 74px;
      z-index: 2147483647;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 13px;
      border-radius: 999px;
      border: 1px solid rgba(94, 234, 212, 0.6);
      background: linear-gradient(135deg, #1e1b4b, #0d9488);
      color: #f8fafc;
      font-size: 12px;
      font-weight: 600;
      box-shadow: 0 6px 20px rgba(0,0,0,0.45);
      cursor: pointer;
      touch-action: manipulation;
    }
    .fab.running {
      border-color: #38bdf8;
      box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.35), 0 6px 20px rgba(0,0,0,0.45);
    }
    .drawer {
      position: fixed;
      right: 10px;
      bottom: 10px;
      width: min(440px, calc(100vw - 18px));
      height: min(74dvh, 620px);
      max-height: calc(100dvh - 18px);
      display: none;
      flex-direction: column;
      background: #0b1120;
      border: 1px solid #334155;
      border-radius: 16px;
      box-shadow: 0 14px 40px rgba(0,0,0,0.72);
      overflow: hidden;
      z-index: 2147483647;
    }
    .drawer.open { display: flex; }
    .collapsible-deck {
      max-height: 440px;
      opacity: 1;
      overflow: hidden;
      transition: max-height 0.22s ease, opacity 0.18s ease;
      flex-shrink: 0;
    }
    .drawer.header-collapsed .collapsible-deck {
      max-height: 0;
      opacity: 0;
      pointer-events: none;
    }
    .drawer.header-collapsed .header { padding: 5px 10px; }
    .header {
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 8px 10px;
      background: #111827;
      border-bottom: 1px solid #334155;
    }
    .title {
      flex: 1;
      font-size: 13px;
      font-weight: 700;
      color: #ffffff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .btn {
      background: #1e293b;
      color: #e2e8f0;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 4px 7px;
      font-size: 11.5px;
      cursor: pointer;
    }
    .btn:hover { background: #334155; }
    .btn-accent {
      background: #0d9488;
      border-color: #14b8a6;
      color: #ffffff;
      font-weight: 600;
    }
    .controls {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 7px 10px;
      background: #0f172a;
      border-bottom: 1px solid #1e293b;
    }
    .row {
      display: flex;
      gap: 5px;
      align-items: center;
      flex-wrap: wrap;
    }
    .select {
      flex: 1;
      min-width: 120px;
      background: #1e293b;
      color: #ffffff;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 5px 7px;
      font-size: 12px;
    }
    .ai-tab-status {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 4px 8px;
      border-radius: 7px;
      background: #131c31;
      border: 1px solid #1e293b;
      font-size: 11px;
      color: #94a3b8;
    }
    .ai-tab-status span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .chip {
      background: #1e293b;
      color: #94a3b8;
      border: 1px solid #334155;
      border-radius: 999px;
      padding: 3px 8px;
      font-size: 11px;
      cursor: pointer;
    }
    .chip.active {
      background: #0d9488;
      border-color: #14b8a6;
      color: #ffffff;
      font-weight: 600;
    }
    .page-notice {
      padding: 6px 10px;
      background: #172554;
      border-bottom: 1px solid #2563eb;
      color: #dbeafe;
      font-size: 11px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .ctx-bar {
      padding: 6px 10px;
      background: #131e35;
      border-bottom: 1px solid #334155;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 5px;
      font-size: 11px;
      color: #5eead4;
      flex-wrap: wrap;
    }
    .ctx-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 140px;
    }
    .settings {
      padding: 8px 10px;
      background: #111827;
      border-bottom: 1px solid #334155;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 11px;
      max-height: 240px;
      overflow-y: auto;
    }
    .input {
      width: 100%;
      background: #090e1a;
      color: #f8fafc;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 5px 8px;
      font-size: 12px;
      font-family: inherit;
    }
    .status {
      padding: 6px 10px;
      background: #0c192c;
      border-bottom: 1px solid #1e3a5f;
      color: #7dd3fc;
      font-size: 11px;
    }
    .error {
      padding: 6px 10px;
      background: #450a0a;
      border-bottom: 1px solid #dc2626;
      color: #fecaca;
      font-size: 11px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .messages {
      flex: 1;
      overflow-y: auto;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .empty {
      margin: auto 0;
      text-align: center;
      color: #94a3b8;
      font-size: 12px;
    }
    .msg {
      max-width: 95%;
      padding: 9px 11px;
      border-radius: 12px;
      line-height: 1.5;
      word-break: break-word;
    }
    .msg.user {
      align-self: flex-end;
      background: #1d4ed8;
      color: #eff6ff;
      white-space: pre-wrap;
    }
    .msg.assistant {
      align-self: flex-start;
      background: #1e293b;
      border: 1px solid #334155;
    }
    .msg-meta {
      font-size: 10px;
      color: #5eead4;
      margin-bottom: 5px;
      font-weight: 700;
    }
    .msg-body { font-size: 13px; color: #e2e8f0; }
    .msg-body strong { color: #ffffff; font-weight: 700; }
    .msg-body h2, .msg-body .md-h1 { margin: 8px 0 4px; font-size: 15.5px; color: #ffffff; font-weight: 700; }
    .msg-body h3, .msg-body .md-h2 { margin: 7px 0 4px; font-size: 14px; color: #f8fafc; font-weight: 700; }
    .msg-body h4, .msg-body .md-h3 { margin: 6px 0 3px; font-size: 13px; color: #5eead4; font-weight: 700; }
    .msg-body p { margin: 0 0 6px; }
    .msg-body p:last-child { margin-bottom: 0; }
    .msg-body ul, .msg-body ol { margin: 4px 0 6px; padding-left: 18px; }
    .msg-body blockquote {
      margin: 5px 0;
      padding: 5px 8px;
      border-left: 3px solid #14b8a6;
      background: rgba(15, 23, 42, 0.55);
    }
    .msg-body pre {
      margin: 6px 0;
      padding: 7px;
      background: #090e1a;
      border: 1px solid #334155;
      border-radius: 8px;
      overflow-x: auto;
      font-size: 11px;
    }
    .msg-body code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      background: rgba(15, 23, 42, 0.75);
      padding: 1px 4px;
      border-radius: 4px;
      color: #93c5fd;
    }
    .msg-body pre code { background: transparent; padding: 0; color: #e2e8f0; }
    .msg-body a { color: #38bdf8; }
    .md-table-wrap { overflow-x: auto; margin: 6px 0; }
    .md-table-wrap table { width: 100%; border-collapse: collapse; font-size: 11.5px; background: #0f172a; }
    .md-table-wrap th, .md-table-wrap td { border: 1px solid #334155; padding: 4px 6px; text-align: left; }
    .md-table-wrap th { background: #172554; color: #ffffff; }
    .md-think, .tool-logs-box {
      margin: 0 0 6px;
      padding: 4px 7px;
      border-radius: 7px;
      background: #0f172a;
      border: 1px solid #334155;
      font-size: 11px;
    }
    .md-think summary, .tool-logs-box summary { cursor: pointer; color: #7dd3fc; font-weight: 600; }
    .tool-logs-box pre { margin: 4px 0 0; max-height: 90px; overflow: auto; white-space: pre-wrap; font-size: 10px; }
    .msg-actions { display: flex; gap: 4px; justify-content: flex-end; margin-top: 6px; flex-wrap: wrap; }
    .quick-bar {
      padding: 5px 10px;
      background: #0f172a;
      border-top: 1px solid #334155;
    }
    .quick-scroll {
      display: flex;
      flex-wrap: nowrap;
      overflow-x: auto;
      gap: 5px;
      scrollbar-width: thin;
    }
    .quick-scroll .chip {
      white-space: nowrap;
      flex-shrink: 0;
    }
    .att-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 5px 10px;
      background: #131e35;
      border-top: 1px solid #334155;
    }
    .att-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 999px;
      background: #1e293b;
      border: 1px solid #38bdf8;
      font-size: 11px;
    }
    .composer {
      display: flex;
      gap: 6px;
      padding: 7px 10px;
      background: #111827;
      border-top: 1px solid #334155;
      align-items: flex-end;
    }
    .composer textarea {
      flex: 1;
      resize: none;
      min-height: 36px;
      max-height: 92px;
      background: #090e1a;
      color: #f8fafc;
      border: 1px solid #334155;
      border-radius: 9px;
      padding: 7px 9px;
      font-family: inherit;
      font-size: 12.5px;
    }
    .send-btn {
      width: 36px;
      height: 36px;
      border: none;
      border-radius: 9px;
      background: #0d9488;
      color: #ffffff;
      font-weight: 700;
      cursor: pointer;
    }
    .send-btn.stop { background: #dc2626; }
  `;

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "className") node.className = v;
      else if (k === "text") node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const c of children) {
      if (c != null) node.append(c);
    }
    return node;
  }

  const fabBtn = el("button", { type: "button", className: "fab", text: "💬 ИИ" });
  const providerSelect = el("select", { className: "select", "aria-label": "Провайдер ИИ" });
  const agentChip = el("button", { type: "button", className: "chip", text: "🤖 MCP" });
  const downloadVideoBtn = el("button", { type: "button", className: "btn hidden", text: "📥 Видео", title: "Скачать видео (.mp4 с Facebook / Reels)" });
  const captureBtn = el("button", { type: "button", className: "btn btn-accent", text: "Захватить" });
  const collapseHdrBtn = el("button", { type: "button", className: "btn", text: "▲", title: "Свернуть шапку" });
  const focusAiBtn = el("button", { type: "button", className: "btn", text: "↗", title: "Открыть вкладку ИИ" });
  const newChatBtn = el("button", { type: "button", className: "btn", text: "↺", title: "Новый чат" });
  const settingsBtn = el("button", { type: "button", className: "btn", text: "⚙", title: "Настройки" });
  const closeBtn = el("button", { type: "button", className: "btn", text: "✕", title: "Свернуть" });

  const aiTabStatusBar = el("div", { className: "ai-tab-status" });
  const aiTabStatusText = el("span", { text: "Проверка вкладки ИИ…" });
  const sessionPolicyBtn = el("button", { type: "button", className: "btn", text: "💬 Текущий чат" });
  aiTabStatusBar.append(aiTabStatusText, sessionPolicyBtn);

  const modeButtons = [
    ["auto", "Авто"],
    ["youtube", "🎬 YT"],
    ["page", "📄 Стр"],
    ["selection", "✂️ Выд"],
    ["none", "💬 Без"]
  ].map(([mode, label]) => el("button", { type: "button", className: "chip", "data-mode": mode, text: label }));

  const pageNoticeBar = el("div", { className: "page-notice hidden" });
  const pageNoticeText = el("span");
  const refreshCtxBtn = el("button", { type: "button", className: "btn btn-accent", text: "🔄 Обновить" });
  const dismissNoticeBtn = el("button", { type: "button", className: "btn", text: "✕" });
  pageNoticeBar.append(pageNoticeText, el("div", { className: "row" }, refreshCtxBtn, dismissNoticeBtn));

  const ctxBar = el("div", { className: "ctx-bar hidden" });
  const ctxLabel = el("span", { className: "ctx-label" });
  const fullSumBtn = el("button", { type: "button", className: "btn btn-accent", text: "📋 Резюме всего" });
  const attachCtxFileBtn = el("button", { type: "button", className: "btn", text: "📎 .txt" });
  const copyCtxBtn = el("button", { type: "button", className: "btn", text: "📋" });
  const exportCtxBtn = el("button", { type: "button", className: "btn", text: "💾" });
  ctxBar.append(ctxLabel, fullSumBtn, attachCtxFileBtn, copyCtxBtn, exportCtxBtn);

  const settingsBox = el("div", { className: "settings hidden" });
  const customUrlInput = el("input", { className: "input", type: "url", placeholder: "URL для «Другой веб-чат»" });
  const maxCharsInput = el("input", { className: "input", type: "number", min: "4000", max: "120000" });
  const mcpImportInput = el("input", { className: "input", type: "text", placeholder: "MCP URL / JSON / cURL" });
  const addMcpBtn = el("button", { type: "button", className: "btn btn-accent", text: "+ Добавить MCP" });
  const mcpListBox = el("div");
  const bgCheckbox = el("input", { type: "checkbox" });
  const autoCapCheckbox = el("input", { type: "checkbox" });
  const fabCheckbox = el("input", { type: "checkbox" });
  const saveSettingsBtn = el("button", { type: "button", className: "btn btn-accent", text: "Сохранить" });
  settingsBox.append(
    el("label", { text: "URL для «Другой веб-чат»" }),
    customUrlInput,
    el("label", { text: "Лимит символов на 1 сообщение" }),
    maxCharsInput,
    el("label", { text: "Подключить MCP-сервер (HTTP/SSE):" }),
    el("div", { className: "row" }, mcpImportInput, addMcpBtn),
    mcpListBox,
    el("label", { className: "row" }, bgCheckbox, el("span", { text: "Отправлять во вкладку ИИ в фоне" })),
    el("label", { className: "row" }, autoCapCheckbox, el("span", { text: "Авто-захват при смене страницы" })),
    el("label", { className: "row" }, fabCheckbox, el("span", { text: "Показывать кнопку «💬 ИИ»" })),
    saveSettingsBtn
  );

  const statusBar = el("div", { className: "status hidden" });
  const errorBar = el("div", { className: "error hidden" });
  const errorText = el("span");
  const errorFocusBtn = el("button", { type: "button", className: "btn hidden", text: "Открыть ИИ" });
  errorBar.append(errorText, errorFocusBtn);

  const messagesBox = el("div", { className: "messages" });
  const emptyBox = el(
    "div",
    { className: "empty" },
    el("div", { text: "Нажмите «Захватить» для чтения видео/страницы или выберите быструю команду внизу." })
  );

  const quickBar = el("div", { className: "quick-bar" });
  const quickRow = el("div", { className: "quick-scroll" });
  quickBar.append(quickRow);

  const attBar = el("div", { className: "att-bar hidden" });
  const filePicker = el("input", { type: "file", multiple: "multiple", className: "hidden" });
  const attachBtn = el("button", { type: "button", className: "btn", text: "📎", title: "Прикрепить файл" });
  const promptInput = el("textarea", { rows: "1", placeholder: "Спросите о видео или странице…" });
  const sendBtn = el("button", { type: "button", className: "send-btn", text: "➤" });

  const headerTitle = el("span", { className: "title", text: "WebAI Page & YT Chat", style: "cursor:pointer;" });
  const collapsibleDeck = el(
    "div",
    { className: "collapsible-deck" },
    el(
      "div",
      { className: "controls" },
      el("div", { className: "row" }, providerSelect, agentChip, downloadVideoBtn, captureBtn),
      aiTabStatusBar,
      el("div", { className: "row" }, ...modeButtons)
    ),
    pageNoticeBar,
    ctxBar
  );

  const drawer = el(
    "section",
    { className: "drawer", "aria-label": "WebAI Chat панель" },
    el(
      "header",
      { className: "header" },
      headerTitle,
      collapseHdrBtn,
      focusAiBtn,
      newChatBtn,
      settingsBtn,
      closeBtn
    ),
    collapsibleDeck,
    settingsBox,
    statusBar,
    errorBar,
    messagesBox,
    quickBar,
    attBar,
    filePicker,
    el("footer", { className: "composer" }, attachBtn, promptInput, sendBtn)
  );

  shadow.append(style, fabBtn, drawer);

  let uiState = {
    config: null,
    state: null,
    providers: [],
    aiTabStatus: null,
    open: false,
    pendingAttachments: [],
    attachContextAsFile: false,
    speakingId: null,
    ttsRunToken: 0,
    headerCollapsed: false,
    headerLockUntil: 0,
    lastScrollTop: 0,
    lastRenderedMsgKey: "",
    lastRenderedMsgCount: 0
  };

  function setHeaderCollapsed(collapsed) {
    const next = !!collapsed;
    if (uiState.headerCollapsed !== next) {
      uiState.headerLockUntil = Date.now() + 360;
    }
    uiState.headerCollapsed = next;
    drawer.classList.toggle("header-collapsed", uiState.headerCollapsed);
    collapseHdrBtn.textContent = uiState.headerCollapsed ? "▼" : "▲";
  }

  async function sendBg(msg) {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (_) {
      return null;
    }
  }

  function stopTts() {
    uiState.ttsRunToken += 1;
    try {
      window.speechSynthesis?.cancel();
    } catch (_) {}
    uiState.speakingId = null;
  }

  function speakMsg(id, mdText) {
    if (!window.speechSynthesis) return;
    if (uiState.speakingId === id) {
      stopTts();
      render();
      return;
    }
    stopTts();
    const plain = globalThis.__WebAiMarkdown.stripMarkdownForTts(mdText);
    if (!plain) return;
    const isRu = /[а-яё]/i.test(plain);
    const voices = window.speechSynthesis.getVoices() || [];
    const voice = globalThis.__WebAiMarkdown.pickBestTtsVoice(
      voices,
      isRu ? "ru" : "en",
      uiState.config?.ttsVoiceURI || "auto"
    );
    const parts = globalThis.__WebAiMarkdown.splitTextForTtsSentences(plain, 220);
    if (!parts.length) return;

    const token = ++uiState.ttsRunToken;
    uiState.speakingId = id;
    render();

    const rate = Number(uiState.config?.ttsRate) || 1.05;
    let idx = 0;
    const speakNext = () => {
      if (token !== uiState.ttsRunToken || idx >= parts.length) {
        if (token === uiState.ttsRunToken) {
          uiState.speakingId = null;
          render();
        }
        return;
      }
      const u = new SpeechSynthesisUtterance(parts[idx]);
      u.lang = voice?.lang || (isRu ? "ru-RU" : "en-US");
      if (voice) u.voice = voice;
      u.rate = rate;
      u.onend = () => {
        idx += 1;
        speakNext();
      };
      u.onerror = () => {
        if (token === uiState.ttsRunToken) {
          uiState.speakingId = null;
          render();
        }
      };
      window.speechSynthesis.speak(u);
    };
    speakNext();
  }

  function renderQuickBar() {
    const isYt =
      /youtube\.com\/(watch|shorts\/)|youtu\.be\//i.test(window.location.href) ||
      uiState.state?.cachedContext?.kind === "youtube_transcript";
    const items = isYt
      ? [
          ["📄 Абстракт (1 абз.)", "Напиши предельно сжатое резюме всего материала ровно в ОДНОМ абзаце (4–6 предложений), как научный abstract: предмет, ключевой аргумент и главный вывод — без списков и воды."],
          ["3️⃣ 3 идеи", "Сформулируй ровно 3 самые главные идеи этого материала: каждую идею — ровно в одном ёмком предложении (нумерованный список 1–3)."],
          ["📌 Саммари", "Сделай подробное структурированное саммари: главная мысль, ключевые тезисы и выводы."],
          ["📋 Резюме всего", null, "full_summary"],
          ["⏱ Таймкоды", "Составь таймкоды и оглавление по основным темам с краткими пояснениями."],
          ["💡 Просто", "Объясни суть видео простыми словами и приведи 3 практических вывода."]
        ]
      : [
          ["📄 Абстракт (1 абз.)", "Напиши предельно сжатое резюме всей страницы ровно в ОДНОМ абзаце (4–6 предложений), как научный abstract: предмет, ключевой аргумент и главный вывод — без списков и воды."],
          ["3️⃣ 3 идеи", "Сформулируй ровно 3 самые главные идеи этого материала: каждую идею — ровно в одном ёмком предложении (нумерованный список 1–3)."],
          ["📌 Кратко", "Сделай краткую структурированную выжимку главных мыслей и фактов страницы."],
          ["📋 Резюме всего", null, "full_summary"],
          ["🔍 Критика", "Выдели ключевые факты, спорные места и скрытые допущения."],
          ["💡 Просто", "Переведи на понятный русский язык и объясни простыми словами."]
        ];

    const frag = document.createDocumentFragment();
    for (const [label, prompt, act] of items) {
      const b = el("button", { type: "button", className: "chip", text: label });
      b.addEventListener("click", () => {
        if (act === "full_summary") sendBg({ action: "wchat_run_full_summary" });
        else sendPrompt(prompt);
      });
      frag.appendChild(b);
    }
    quickRow.replaceChildren(frag);
  }

  function renderAttBar() {
    const hasAny = uiState.pendingAttachments.length > 0 || uiState.attachContextAsFile;
    attBar.classList.toggle("hidden", !hasAny);
    if (!hasAny) return;
    const frag = document.createDocumentFragment();
    if (uiState.attachContextAsFile) {
      const rm = el("button", { type: "button", className: "btn", text: "×" });
      rm.addEventListener("click", () => {
        uiState.attachContextAsFile = false;
        render();
      });
      frag.appendChild(el("span", { className: "att-chip", text: "📄 Контекст как .txt" }, rm));
    }
    uiState.pendingAttachments.forEach((a, idx) => {
      const rm = el("button", { type: "button", className: "btn", text: "×" });
      rm.addEventListener("click", () => {
        uiState.pendingAttachments.splice(idx, 1);
        render();
      });
      frag.appendChild(el("span", { className: "att-chip", text: `📎 ${a.name}` }, rm));
    });
    attBar.replaceChildren(frag);
  }

  function renderMcpList() {
    const servers = uiState.config?.mcpServers || [];
    if (!servers.length) {
      mcpListBox.replaceChildren(el("div", { style: "color:#94a3b8;", text: "Внешних MCP-серверов нет." }));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const s of servers) {
      const tBtn = el("button", { type: "button", className: "btn", text: s.enabled ? "Выкл" : "Вкл" });
      tBtn.addEventListener("click", () => sendBg({ action: "wchat_mcp_toggle_server", serverId: s.id }));
      const dBtn = el("button", { type: "button", className: "btn", text: "🗑" });
      dBtn.addEventListener("click", () => sendBg({ action: "wchat_mcp_remove_server", serverId: s.id }));
      frag.appendChild(
        el(
          "div",
          { className: "row", style: "justify-content:space-between;" },
          el("span", { text: `${s.enabled ? "🟢" : "⚪"} ${s.name} (${(s.tools || []).length})` }),
          el("div", { className: "row" }, tBtn, dBtn)
        )
      );
    }
    mcpListBox.replaceChildren(frag);
  }

  function render() {
    const cfg = uiState.config;
    const st = uiState.state;
    const isOpen = !!uiState.open;

    drawer.classList.toggle("open", isOpen);
    drawer.classList.toggle("header-collapsed", !!uiState.headerCollapsed);
    collapseHdrBtn.textContent = uiState.headerCollapsed ? "▼" : "▲";
    fabBtn.classList.toggle("hidden", isOpen || cfg?.showFloatingFab === false);
    fabBtn.classList.toggle("running", !!st?.isRunning);

    if (uiState.providers.length && providerSelect.options.length === 0) {
      for (const p of uiState.providers) {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = p.name;
        providerSelect.appendChild(opt);
      }
    }
    if (cfg?.providerId) providerSelect.value = cfg.providerId;
    agentChip.classList.toggle("active", !!cfg?.agentEnabled);
    const showDl = /facebook\.com|fb\.watch|instagram\.com|tiktok\.com|vk\.com/i.test(window.location.href);
    downloadVideoBtn.classList.toggle("hidden", !showDl);

    const tabSt = uiState.aiTabStatus;
    if (!tabSt || tabSt.kind === "api") {
      aiTabStatusText.textContent = "🔌 Прямой API";
      sessionPolicyBtn.classList.add("hidden");
    } else {
      sessionPolicyBtn.classList.remove("hidden");
      const policy = cfg?.sessionPolicy || "new_on_new_page";
      sessionPolicyBtn.textContent =
        policy === "always_new_chat"
          ? "🆕 Всегда"
          : policy === "reuse_open"
            ? "💬 Текущий"
            : "🆕 При смене";
      aiTabStatusText.textContent = tabSt.hasOpenTab
        ? `🟢 Вкладка открыта: ${tabSt.tabTitle}`
        : "🟡 Вкладка не открыта (откройте/войдите заранее)";
    }

    const mode = cfg?.contextMode || "auto";
    for (const b of modeButtons) {
      b.classList.toggle("active", b.dataset.mode === mode);
    }

    if (st?.pageChangedNotice?.title) {
      pageNoticeBar.classList.remove("hidden");
      pageNoticeText.textContent = `Новая страница: ${st.pageChangedNotice.title}`;
    } else {
      pageNoticeBar.classList.add("hidden");
    }

    const ctx = st?.cachedContext;
    if (ctx?.text && mode !== "none") {
      ctxBar.classList.remove("hidden");
      const prefix = ctx.kind === "youtube_transcript" ? "🎬" : ctx.kind === "selection" ? "✂️" : "📄";
      ctxLabel.textContent = `${prefix} ${ctx.totalChars.toLocaleString("ru-RU")} симв. • ${ctx.title || ""}`;
      attachCtxFileBtn.classList.toggle("btn-accent", uiState.attachContextAsFile);
    } else {
      ctxBar.classList.add("hidden");
    }

    if (st?.isRunning || st?.statusText) {
      statusBar.classList.remove("hidden");
      statusBar.textContent = st.statusText || "Выполняю запрос…";
    } else {
      statusBar.classList.add("hidden");
    }

    if (st?.lastError) {
      errorBar.classList.remove("hidden");
      errorText.textContent = st.lastError;
      errorFocusBtn.classList.toggle("hidden", st.lastErrorAction !== "open_ai_tab");
    } else {
      errorBar.classList.add("hidden");
    }

    sendBtn.textContent = st?.isRunning ? "■" : "➤";
    sendBtn.classList.toggle("stop", !!st?.isRunning);

    renderQuickBar();
    renderAttBar();
    renderMcpList();

    const msgs = st?.messages || [];
    const lastMsg = msgs[msgs.length - 1];
    const renderKey = `${msgs.length}:${lastMsg?.id || ""}:${lastMsg?.text?.length || 0}:${!!st?.isRunning}:${st?.streamingText?.length || 0}:${st?.statusText || ""}:${uiState.speakingId || ""}`;
    if (renderKey === uiState.lastRenderedMsgKey) {
      return;
    }

    const prevScrollTop = messagesBox.scrollTop;
    const prevGapFromBottom = messagesBox.scrollHeight - messagesBox.scrollTop - messagesBox.clientHeight;
    const wasNearBottom = prevGapFromBottom < 90;
    const addedNewMessage = msgs.length > uiState.lastRenderedMsgCount;

    uiState.lastRenderedMsgKey = renderKey;
    uiState.lastRenderedMsgCount = msgs.length;

    if (!msgs.length && !st?.isRunning) {
      messagesBox.replaceChildren(emptyBox);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const m of msgs) {
      const card = el("div", { className: `msg ${m.role === "user" ? "user" : "assistant"}` });
      if (m.role === "assistant") {
        card.appendChild(el("div", { className: "msg-meta", text: m.providerName || "WebAI" }));
        if (Array.isArray(m.toolLogs) && m.toolLogs.length > 0) {
          const det = el("details", { className: "tool-logs-box" }, el("summary", { text: `🔧 Инструменты: ${m.toolLogs.length}` }));
          for (const tl of m.toolLogs) {
            det.appendChild(el("pre", { text: `${tl.toolName}(${tl.argumentsJson})\n→ ${tl.resultJson}` }));
          }
          card.appendChild(det);
        }
        const body = el("div", { className: "msg-body" });
        globalThis.__WebAiMarkdown.renderMarkdownInto(body, m.text || "");
        card.appendChild(body);

        const ttsBtn = el("button", {
          type: "button",
          className: uiState.speakingId === m.id ? "btn btn-accent" : "btn",
          text: uiState.speakingId === m.id ? "⏹ Стоп" : "🔊"
        });
        ttsBtn.addEventListener("click", () => speakMsg(m.id, m.text || ""));
        const copyBtn = el("button", { type: "button", className: "btn", text: "📋" });
        copyBtn.addEventListener("click", async () => {
          await navigator.clipboard.writeText(m.text || "");
          copyBtn.textContent = "✓";
          setTimeout(() => {
            copyBtn.textContent = "📋";
          }, 1200);
        });
        card.appendChild(el("div", { className: "msg-actions" }, ttsBtn, copyBtn));
      } else {
        const suffix =
          Array.isArray(m.attachmentNames) && m.attachmentNames.length
            ? `\n[${m.attachmentNames.map((n) => `📎 ${n}`).join(", ")}]`
            : "";
        card.textContent = (m.text || "") + suffix;
      }
      frag.appendChild(card);
    }

    if (st?.isRunning) {
      const live = el("div", { className: "msg assistant" });
      live.appendChild(el("div", { className: "msg-meta", text: st.statusText || "Генерация…" }));
      const body = el("div", { className: "msg-body" });
      globalThis.__WebAiMarkdown.renderMarkdownInto(body, st.streamingText || "Ожидаю ответ от модели…");
      live.appendChild(body);
      frag.appendChild(live);
    }

    messagesBox.replaceChildren(frag);
    if (addedNewMessage || (st?.isRunning && wasNearBottom)) {
      messagesBox.scrollTop = messagesBox.scrollHeight;
    } else {
      messagesBox.scrollTop = prevScrollTop;
    }
  }

  async function sendPrompt(custom = null) {
    if (uiState.state?.isRunning && !custom) {
      await sendBg({ action: "wchat_abort" });
      return;
    }
    const text = (custom ?? promptInput.value).trim();
    if (!text) return;
    if (!custom) promptInput.value = "";
    const attachments = [...uiState.pendingAttachments];
    const attachContextAsFile = uiState.attachContextAsFile;
    uiState.pendingAttachments = [];
    uiState.attachContextAsFile = false;
    if (uiState.config?.autoCollapseHeader !== false) {
      uiState.headerCollapsed = true;
    }
    render();
    await sendBg({
      action: "wchat_send_prompt",
      prompt: text,
      options: { attachments, attachContextAsFile }
    });
  }

  function readFileBase64(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const d = String(r.result || "");
        const idx = d.indexOf(",");
        resolve({ name: file.name, mimeType: file.type || "application/octet-stream", base64: idx >= 0 ? d.slice(idx + 1) : "" });
      };
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
  }

  fabBtn.addEventListener("click", () => {
    uiState.open = true;
    sendBg({ action: "wchat_overlay_state_sync", open: true });
    render();
    refresh();
  });

  closeBtn.addEventListener("click", () => {
    uiState.open = false;
    sendBg({ action: "wchat_overlay_state_sync", open: false });
    render();
  });

  collapseHdrBtn.addEventListener("click", () => {
    setHeaderCollapsed(!uiState.headerCollapsed);
  });

  headerTitle.addEventListener("click", () => {
    if (uiState.headerCollapsed) {
      setHeaderCollapsed(false);
    }
  });

  messagesBox.addEventListener("scroll", () => {
    if (uiState.config?.autoCollapseHeader === false) return;
    if (Date.now() < uiState.headerLockUntil) return;
    const st = messagesBox.scrollTop;
    const maxScroll = messagesBox.scrollHeight - messagesBox.clientHeight;
    if (maxScroll < 90) {
      uiState.lastScrollTop = st;
      return;
    }
    if (st > 48 && st > uiState.lastScrollTop + 10 && !uiState.headerCollapsed) {
      setHeaderCollapsed(true);
    } else if (st <= 2 && uiState.lastScrollTop > 4 && uiState.headerCollapsed) {
      setHeaderCollapsed(false);
    }
    uiState.lastScrollTop = st;
  });

  providerSelect.addEventListener("change", () => {
    sendBg({ action: "wchat_update_config", patch: { providerId: providerSelect.value } });
  });

  agentChip.addEventListener("click", () => {
    sendBg({ action: "wchat_update_config", patch: { agentEnabled: !uiState.config?.agentEnabled } });
  });

  sessionPolicyBtn.addEventListener("click", () => {
    const order = ["new_on_new_page", "reuse_open", "always_new_chat"];
    const idx = order.indexOf(uiState.config?.sessionPolicy || "new_on_new_page");
    const next = order[(idx + 1) % order.length];
    sendBg({ action: "wchat_update_config", patch: { sessionPolicy: next } });
  });

  for (const b of modeButtons) {
    b.addEventListener("click", () => {
      sendBg({ action: "wchat_update_config", patch: { contextMode: b.dataset.mode } });
    });
  }

  captureBtn.addEventListener("click", async () => {
    await sendBg({ action: "wchat_capture_context" });
    await refresh();
  });

  downloadVideoBtn.addEventListener("click", async () => {
    downloadVideoBtn.textContent = "⏳";
    const res = await sendBg({ action: "wchat_download_video" });
    if (res?.ok) {
      downloadVideoBtn.textContent = "✓ MP4";
      setTimeout(() => {
        downloadVideoBtn.textContent = "📥 Видео";
      }, 2000);
    } else {
      downloadVideoBtn.textContent = "📥 Видео";
    }
  });

  refreshCtxBtn.addEventListener("click", async () => {
    await sendBg({ action: "wchat_capture_context" });
    await refresh();
  });
  dismissNoticeBtn.addEventListener("click", () => sendBg({ action: "wchat_dismiss_page_notice" }));
  fullSumBtn.addEventListener("click", () => sendBg({ action: "wchat_run_full_summary" }));
  attachCtxFileBtn.addEventListener("click", () => {
    uiState.attachContextAsFile = !uiState.attachContextAsFile;
    render();
  });

  focusAiBtn.addEventListener("click", () => sendBg({ action: "wchat_focus_ai_tab" }));
  errorFocusBtn.addEventListener("click", () => sendBg({ action: "wchat_focus_ai_tab" }));
  newChatBtn.addEventListener("click", () => {
    stopTts();
    sendBg({ action: "wchat_new_ai_chat" });
  });

  copyCtxBtn.addEventListener("click", async () => {
    const t = uiState.state?.cachedContext?.text || "";
    if (!t) return;
    await navigator.clipboard.writeText(t);
    copyCtxBtn.textContent = "✓";
    setTimeout(() => {
      copyCtxBtn.textContent = "📋";
    }, 1200);
  });

  exportCtxBtn.addEventListener("click", async () => {
    const r = await sendBg({ action: "wchat_export_md" });
    if (r?.ok) {
      exportCtxBtn.textContent = "✓";
      setTimeout(() => {
        exportCtxBtn.textContent = "💾";
      }, 1500);
    }
  });

  settingsBtn.addEventListener("click", () => {
    const cfg = uiState.config;
    if (cfg) {
      customUrlInput.value = cfg.customWebUrl || "";
      maxCharsInput.value = cfg.maxPromptChars || 42000;
      bgCheckbox.checked = cfg.runAiInBackground !== false;
      autoCapCheckbox.checked = !!cfg.autoCaptureOnNavigate;
      fabCheckbox.checked = cfg.showFloatingFab !== false;
    }
    settingsBox.classList.toggle("hidden");
  });

  addMcpBtn.addEventListener("click", async () => {
    const raw = mcpImportInput.value.trim();
    if (!raw) return;
    addMcpBtn.textContent = "…";
    const res = await sendBg({ action: "wchat_mcp_add_or_test", rawInput: raw });
    addMcpBtn.textContent = "+ Добавить MCP";
    if (res?.ok) {
      mcpImportInput.value = "";
      uiState.config = res.config;
      render();
    }
  });

  saveSettingsBtn.addEventListener("click", async () => {
    await sendBg({
      action: "wchat_update_config",
      patch: {
        customWebUrl: customUrlInput.value.trim(),
        maxPromptChars: Number(maxCharsInput.value) || 42000,
        runAiInBackground: bgCheckbox.checked,
        autoCaptureOnNavigate: autoCapCheckbox.checked,
        showFloatingFab: fabCheckbox.checked
      }
    });
    settingsBox.classList.add("hidden");
  });

  attachBtn.addEventListener("click", () => filePicker.click());
  filePicker.addEventListener("change", async () => {
    for (const f of Array.from(filePicker.files || [])) {
      uiState.pendingAttachments.push(await readFileBase64(f));
    }
    filePicker.value = "";
    render();
  });

  sendBtn.addEventListener("click", () => sendPrompt());
  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "webai_state_updated") {
      uiState.config = msg.config;
      uiState.state = msg.state;
      if (msg.aiTabStatus) uiState.aiTabStatus = msg.aiTabStatus;
      render();
    } else if (msg?.type === "webai_toggle_overlay") {
      uiState.open = msg.open === null || msg.open === undefined ? !uiState.open : !!msg.open;
      render();
      if (uiState.open) refresh();
      sendResponse({ ok: true, open: uiState.open });
      return true;
    }
    return false;
  });

  async function refresh() {
    const res = await sendBg({ action: "wchat_get_state" });
    if (res?.ok) {
      uiState.config = res.config;
      uiState.state = res.state;
      uiState.providers = res.providers || [];
      uiState.aiTabStatus = res.aiTabStatus || null;
      render();
    }
  }

  function init() {
    if (!document.body) {
      setTimeout(init, 200);
      return;
    }
    document.body.appendChild(host);
    refresh();
  }

  init();
})();
