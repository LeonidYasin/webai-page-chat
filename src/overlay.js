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
      color: #f1f5f9;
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
      right: 12px;
      bottom: 12px;
      width: min(420px, calc(100vw - 20px));
      height: min(70dvh, 580px);
      max-height: calc(100dvh - 20px);
      display: none;
      flex-direction: column;
      background: #0b1120;
      border: 1px solid #334155;
      border-radius: 16px;
      box-shadow: 0 14px 40px rgba(0,0,0,0.68);
      overflow: hidden;
      z-index: 2147483647;
    }
    .drawer.open { display: flex; }
    .header {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px;
      background: #111827;
      border-bottom: 1px solid #334155;
    }
    .title {
      flex: 1;
      font-size: 13px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .btn {
      background: #1e293b;
      color: #e2e8f0;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 4px 8px;
      font-size: 12px;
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
      gap: 6px;
      align-items: center;
      flex-wrap: wrap;
    }
    .select {
      flex: 1;
      min-width: 140px;
      background: #1e293b;
      color: #f8fafc;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 5px 8px;
      font-size: 12px;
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
    .ctx-bar {
      padding: 6px 10px;
      background: #131e35;
      border-bottom: 1px solid #334155;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
      color: #5eead4;
    }
    .ctx-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .settings {
      padding: 8px 10px;
      background: #111827;
      border-bottom: 1px solid #334155;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 11px;
      max-height: 220px;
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
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12px;
    }
    .msg {
      max-width: 92%;
      padding: 8px 10px;
      border-radius: 12px;
      line-height: 1.4;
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
      margin-bottom: 4px;
      font-weight: 600;
    }
    .msg-body p { margin: 0 0 6px; }
    .msg-body p:last-child { margin-bottom: 0; }
    .msg-body pre {
      margin: 6px 0;
      padding: 7px;
      background: #090e1a;
      border: 1px solid #334155;
      border-radius: 8px;
      overflow-x: auto;
      font-size: 11px;
    }
    .msg-body a { color: #38bdf8; }
    .composer {
      display: flex;
      gap: 6px;
      padding: 8px 10px;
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
      font-size: 12px;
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
  const captureBtn = el("button", { type: "button", className: "btn btn-accent", text: "Захватить" });
  const focusAiBtn = el("button", { type: "button", className: "btn", text: "↗", title: "Открыть вкладку ИИ" });
  const newChatBtn = el("button", { type: "button", className: "btn", text: "↺", title: "Новый чат" });
  const settingsBtn = el("button", { type: "button", className: "btn", text: "⚙", title: "Настройки" });
  const closeBtn = el("button", { type: "button", className: "btn", text: "✕", title: "Свернуть" });

  const modeButtons = [
    ["auto", "Авто"],
    ["youtube", "🎬 YT"],
    ["page", "📄 Стр"],
    ["selection", "✂️ Выд"],
    ["none", "💬 Без"]
  ].map(([mode, label]) => el("button", { type: "button", className: "chip", "data-mode": mode, text: label }));

  const ctxBar = el("div", { className: "ctx-bar hidden" });
  const ctxLabel = el("span", { className: "ctx-label" });
  const copyCtxBtn = el("button", { type: "button", className: "btn", text: "📋" });
  const exportCtxBtn = el("button", { type: "button", className: "btn", text: "💾" });
  ctxBar.append(ctxLabel, copyCtxBtn, exportCtxBtn);

  const settingsBox = el("div", { className: "settings hidden" });
  const customUrlInput = el("input", { className: "input", type: "url", placeholder: "URL для «Другой веб-чат»" });
  const maxCharsInput = el("input", { className: "input", type: "number", min: "4000", max: "120000" });
  const bgCheckbox = el("input", { type: "checkbox" });
  const fabCheckbox = el("input", { type: "checkbox" });
  const saveSettingsBtn = el("button", { type: "button", className: "btn btn-accent", text: "Сохранить" });
  settingsBox.append(
    el("label", { text: "URL для «Другой веб-чат»" }),
    customUrlInput,
    el("label", { text: "Лимит символов на запрос" }),
    maxCharsInput,
    el("label", { className: "row" }, bgCheckbox, el("span", { text: "Отправлять во вкладку ИИ в фоне" })),
    el("label", { className: "row" }, fabCheckbox, el("span", { text: "Показывать кнопку «💬 ИИ»" })),
    saveSettingsBtn,
    el("div", {
      style: "color:#94a3b8;",
      text: "WebAI Chat v1.0.0 — работает напрямую через ваши открытые вкладки ИИ без локального сервера."
    })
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
    el("div", { text: "Нажмите «Захватить» для чтения видео/страницы или выберите быстрое действие:" }),
    el(
      "div",
      { className: "row", style: "justify-content:center;" },
      ...[
        ["📌 Саммари", "Сделай подробное структурированное саммари: главная мысль, ключевые тезисы и выводы."],
        ["⏱ Таймкоды", "Составь таймкоды и оглавление по основным темам с краткими пояснениями."],
        ["💡 Просто", "Объясни суть материала простыми словами и приведи 3 практических вывода."]
      ].map(([label, prompt]) => {
        const b = el("button", { type: "button", className: "chip", text: label });
        b.addEventListener("click", () => sendPrompt(prompt));
        return b;
      })
    )
  );

  const promptInput = el("textarea", { rows: "1", placeholder: "Спросите о видео или странице…" });
  const sendBtn = el("button", { type: "button", className: "send-btn", text: "➤" });

  const drawer = el(
    "section",
    { className: "drawer", "aria-label": "WebAI Chat панель" },
    el(
      "header",
      { className: "header" },
      el("span", { className: "title", text: "WebAI Page & YT Chat" }),
      focusAiBtn,
      newChatBtn,
      settingsBtn,
      closeBtn
    ),
    el(
      "div",
      { className: "controls" },
      el("div", { className: "row" }, providerSelect, captureBtn),
      el("div", { className: "row" }, ...modeButtons)
    ),
    ctxBar,
    settingsBox,
    statusBar,
    errorBar,
    messagesBox,
    el("footer", { className: "composer" }, promptInput, sendBtn)
  );

  shadow.append(style, fabBtn, drawer);

  let uiState = { config: null, state: null, providers: [], open: false };

  async function sendBg(msg) {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (_) {
      return null;
    }
  }

  function render() {
    const cfg = uiState.config;
    const st = uiState.state;
    const isOpen = !!uiState.open;

    drawer.classList.toggle("open", isOpen);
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

    const mode = cfg?.contextMode || "auto";
    for (const b of modeButtons) {
      b.classList.toggle("active", b.dataset.mode === mode);
    }

    const ctx = st?.cachedContext;
    if (ctx?.text && mode !== "none") {
      ctxBar.classList.remove("hidden");
      const prefix = ctx.kind === "youtube_transcript" ? "🎬" : ctx.kind === "selection" ? "✂️" : "📄";
      ctxLabel.textContent = `${prefix} ${ctx.totalChars.toLocaleString("ru-RU")} симв. • ${ctx.title || ""}`;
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

    const msgs = st?.messages || [];
    if (!msgs.length && !st?.isRunning) {
      messagesBox.replaceChildren(emptyBox);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const m of msgs) {
      const card = el("div", { className: `msg ${m.role === "user" ? "user" : "assistant"}` });
      if (m.role === "assistant") {
        card.appendChild(el("div", { className: "msg-meta", text: m.providerName || "WebAI" }));
        const body = el("div", { className: "msg-body" });
        globalThis.__WebAiMarkdown.renderMarkdownInto(body, m.text || "");
        card.appendChild(body);
      } else {
        card.textContent = m.text || "";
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
    messagesBox.scrollTop = messagesBox.scrollHeight;
  }

  async function sendPrompt(custom = null) {
    if (uiState.state?.isRunning && !custom) {
      await sendBg({ action: "wchat_abort" });
      return;
    }
    const text = (custom ?? promptInput.value).trim();
    if (!text) return;
    if (!custom) promptInput.value = "";
    await sendBg({ action: "wchat_send_prompt", prompt: text });
  }

  fabBtn.addEventListener("click", () => {
    uiState.open = true;
    render();
    refresh();
  });

  closeBtn.addEventListener("click", () => {
    uiState.open = false;
    render();
  });

  providerSelect.addEventListener("change", () => {
    sendBg({ action: "wchat_update_config", patch: { providerId: providerSelect.value } });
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

  focusAiBtn.addEventListener("click", () => sendBg({ action: "wchat_focus_ai_tab" }));
  errorFocusBtn.addEventListener("click", () => sendBg({ action: "wchat_focus_ai_tab" }));
  newChatBtn.addEventListener("click", () => sendBg({ action: "wchat_new_ai_chat" }));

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
      maxCharsInput.value = cfg.maxPromptChars || 28000;
      bgCheckbox.checked = cfg.runAiInBackground !== false;
      fabCheckbox.checked = cfg.showFloatingFab !== false;
    }
    settingsBox.classList.toggle("hidden");
  });

  saveSettingsBtn.addEventListener("click", async () => {
    await sendBg({
      action: "wchat_update_config",
      patch: {
        customWebUrl: customUrlInput.value.trim(),
        maxPromptChars: Number(maxCharsInput.value) || 28000,
        runAiInBackground: bgCheckbox.checked,
        showFloatingFab: fabCheckbox.checked
      }
    });
    settingsBox.classList.add("hidden");
  });

  sendBtn.addEventListener("click", () => sendPrompt());
  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "webai_state_updated") {
      uiState.config = msg.config;
      uiState.state = msg.state;
      render();
    } else if (msg?.type === "webai_toggle_overlay") {
      uiState.open = !!msg.open;
      render();
      if (uiState.open) refresh();
    }
  });

  async function refresh() {
    const res = await sendBg({ action: "wchat_get_state" });
    if (res?.ok) {
      uiState.config = res.config;
      uiState.state = res.state;
      uiState.providers = res.providers || [];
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
