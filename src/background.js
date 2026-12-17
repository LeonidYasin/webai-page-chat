import { PROVIDERS, getProviderById, tabMatchesProvider, normalizeHttpUrl } from "./providers.js";
import { domExtractYouTubeTranscript, domExtractPageContent } from "./extractors.js";
import {
  domCheckWebAiReady,
  domInjectAndSubmitPrompt,
  domReadAssistantProgress,
  domTriggerNewChat
} from "./webai-driver.js";
import { buildContextPrompt, splitTextIntoChunks } from "./prompt-builder.js";

const STORAGE_CONFIG_KEY = "webai_config_v1";
const STORAGE_STATE_KEY = "webai_state_v1";

const DEFAULT_CONFIG = {
  providerId: "deepseek",
  customWebUrl: "https://www.perplexity.ai/",
  contextMode: "auto", // auto | youtube | page | selection | none
  includeTimestamps: true,
  maxPromptChars: 28000,
  runAiInBackground: true,
  showFloatingFab: true,
  systemInstruction: "Отвечай на русском языке, чётко, структурно и опираясь на переданный контекст.",
  apiBaseUrl: "https://api.deepseek.com/v1",
  apiKey: "",
  apiModel: "deepseek-chat"
};

const DEFAULT_STATE = {
  messages: [],
  isRunning: false,
  statusText: "",
  streamingText: "",
  lastError: "",
  lastErrorAction: "", // open_ai_tab | ""
  activeAiTabId: null,
  activeAiProviderId: "",
  cachedContext: null, // { kind, url, title, language, totalChars, segmentCount, text, truncated, capturedAt }
  chunkIndex: 0,
  overlayOpen: false
};

let activeAbortController = null;
let cancelWebPolling = false;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getConfig() {
  const data = await chrome.storage.local.get(STORAGE_CONFIG_KEY);
  return { ...DEFAULT_CONFIG, ...(data[STORAGE_CONFIG_KEY] || {}) };
}

async function saveConfig(patch) {
  const next = { ...(await getConfig()), ...(patch || {}) };
  await chrome.storage.local.set({ [STORAGE_CONFIG_KEY]: next });
  await broadcastState();
  return next;
}

async function getChatState() {
  const data = await chrome.storage.local.get(STORAGE_STATE_KEY);
  return { ...DEFAULT_STATE, ...(data[STORAGE_STATE_KEY] || {}) };
}

async function saveChatState(patch) {
  const next = { ...(await getChatState()), ...(patch || {}) };
  await chrome.storage.local.set({ [STORAGE_STATE_KEY]: next });
  await broadcastState(next);
  return next;
}

async function broadcastState(preloadedState = null) {
  const config = await getConfig();
  const state = preloadedState || (await getChatState());
  const payload = { type: "webai_state_updated", config, state };

  chrome.runtime.sendMessage(payload, () => {
    void chrome.runtime.lastError;
  });

  try {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    for (const tab of tabs) {
      if (tab?.id && tab.url && /^https?:\/\//i.test(tab.url)) {
        chrome.tabs.sendMessage(tab.id, payload, () => {
          void chrome.runtime.lastError;
        });
      }
    }
  } catch (_) {}
}

function isYouTubeVideoUrl(url) {
  return /youtube\.com\/(watch|shorts\/)|youtu\.be\//i.test(String(url || ""));
}

function isWebAiUrl(url) {
  if (!url) return false;
  return PROVIDERS.some((p) => p.kind === "web" && tabMatchesProvider(url, p));
}

async function resolveContentTab(senderTabId = null) {
  if (senderTabId) {
    try {
      const t = await chrome.tabs.get(senderTabId);
      if (t?.url && /^https?:\/\//i.test(t.url)) return t;
    } catch (_) {}
  }
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (active?.url && /^https?:\/\//i.test(active.url)) return active;
  const all = await chrome.tabs.query({ lastFocusedWindow: true });
  return all.find((t) => t.url && /^https?:\/\//i.test(t.url) && !isWebAiUrl(t.url)) || all[0] || null;
}

async function runInTab(tabId, func, args = [], world = "ISOLATED") {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world,
    func,
    args
  });
  return results?.[0]?.result ?? null;
}

async function waitForTabComplete(tabId, timeoutMs = 14000) {
  try {
    const t = await chrome.tabs.get(tabId);
    if (t?.status === "complete") return true;
  } catch (_) {
    return false;
  }
  return await new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve(ok);
    };
    const onUpdated = (updatedId, info) => {
      if (updatedId === tabId && info.status === "complete") {
        finish(true);
      }
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function toggleOverlayOnTab(tabId, forceOpen = null) {
  const state = await getChatState();
  const nextOpen = forceOpen === null ? !state.overlayOpen : !!forceOpen;
  await saveChatState({ overlayOpen: nextOpen });
  chrome.tabs.sendMessage(tabId, { type: "webai_toggle_overlay", open: nextOpen }, () => {
    void chrome.runtime.lastError;
  });
}

async function captureContextFromTab(tabId = null, requestedMode = null, allowDesktopSwitch = true) {
  const config = await getConfig();
  const tab = await resolveContentTab(tabId);
  if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    throw new Error("Откройте обычную веб-страницу или видео на YouTube.");
  }

  let mode = requestedMode || config.contextMode || "auto";
  if (mode === "auto") {
    mode = isYouTubeVideoUrl(tab.url) ? "youtube" : "page";
  }

  if (mode === "none") {
    await saveChatState({ cachedContext: null, chunkIndex: 0 });
    return null;
  }

  if (mode === "youtube") {
    await saveChatState({ statusText: "Извлекаю транскрипт YouTube…" });
    let yt = await runInTab(
      tab.id,
      domExtractYouTubeTranscript,
      [{ includeTimestamps: config.includeTimestamps, maxChars: 350000 }],
      "MAIN"
    );

    if ((!yt || !yt.ok) && allowDesktopSwitch && /^https?:\/\/m\.youtube\.com\/watch/i.test(tab.url)) {
      const u = new URL(tab.url);
      u.hostname = "www.youtube.com";
      u.searchParams.set("app", "desktop");
      u.searchParams.set("persist_app", "0");
      await saveChatState({ statusText: "Переключаю m.youtube.com в ПК-версию для расшифровки…" });
      await chrome.tabs.update(tab.id, { url: u.toString() });
      await waitForTabComplete(tab.id, 12000);
      await sleep(1800);
      yt = await runInTab(
        tab.id,
        domExtractYouTubeTranscript,
        [{ includeTimestamps: config.includeTimestamps, maxChars: 350000 }],
        "MAIN"
      );
    }

    if (!yt || !yt.ok) {
      throw new Error(yt?.error || "Не удалось извлечь транскрипт видео.");
    }

    const ctx = {
      kind: "youtube_transcript",
      url: yt.url,
      title: yt.title,
      language: yt.language || "",
      totalChars: yt.totalChars,
      segmentCount: yt.segmentCount || 0,
      truncated: !!yt.truncated,
      text: yt.text,
      capturedAt: Date.now()
    };
    await saveChatState({ cachedContext: ctx, chunkIndex: 0, statusText: "", lastError: "" });
    return ctx;
  }

  const selectionOnly = mode === "selection";
  await saveChatState({ statusText: selectionOnly ? "Читаю выделение…" : "Читаю текст страницы…" });
  const pg = await runInTab(tab.id, domExtractPageContent, [{ selectionOnly, maxChars: 350000 }], "ISOLATED");
  if (!pg || !pg.ok) {
    throw new Error(pg?.error || "Не удалось прочитать текст страницы.");
  }

  const ctx = {
    kind: selectionOnly ? "selection" : "page",
    url: pg.url,
    title: pg.title,
    language: "",
    totalChars: pg.totalChars,
    segmentCount: pg.headings?.length || 0,
    truncated: !!pg.truncated,
    text: pg.text,
    capturedAt: Date.now()
  };
  await saveChatState({ cachedContext: ctx, chunkIndex: 0, statusText: "", lastError: "" });
  return ctx;
}

async function findOrCreateWebAiTab(provider, runInBackground = true) {
  const allTabs = await chrome.tabs.query({});
  const existing = allTabs.find((t) => t.id && tabMatchesProvider(t.url || "", provider));
  if (existing) {
    if (!runInBackground) {
      await chrome.tabs.update(existing.id, { active: true });
    }
    return existing;
  }

  if (!provider.homeUrl) {
    throw new Error(`Для провайдера ${provider.name} не задан URL.`);
  }

  const created = await chrome.tabs.create({
    url: provider.homeUrl,
    active: !runInBackground
  });
  await waitForTabComplete(created.id, 15000);
  await sleep(1200);
  return created;
}

async function waitUntilWebAiReady(tabId, provider, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = null;
  while (Date.now() < deadline && !cancelWebPolling) {
    lastStatus = await runInTab(tabId, domCheckWebAiReady, [provider], "ISOLATED").catch(() => null);
    if (lastStatus?.ready) return lastStatus;
    if (lastStatus?.reason === "login" || lastStatus?.reason === "challenge") {
      return lastStatus;
    }
    await sleep(600);
  }
  return (
    lastStatus || {
      ready: false,
      reason: "timeout",
      message: `Вкладка ${provider.name} не успела загрузить поле чата.`
    }
  );
}

async function runWebAiPrompt(provider, fullPrompt, config) {
  cancelWebPolling = false;
  await saveChatState({
    activeAiProviderId: provider.id,
    statusText: `Подключаюсь к ${provider.name}…`
  });

  const aiTab = await findOrCreateWebAiTab(provider, config.runAiInBackground);
  await saveChatState({ activeAiTabId: aiTab.id });

  let ready = await waitUntilWebAiReady(aiTab.id, provider, 12000);
  // If tab stayed unhydrated in background on mobile/desktop, focus briefly and retry once
  if (!ready.ready && ready.reason === "loading" && config.runAiInBackground) {
    await chrome.tabs.update(aiTab.id, { active: true });
    ready = await waitUntilWebAiReady(aiTab.id, provider, 8000);
  }

  if (!ready.ready) {
    const err = new Error(ready.message || `Откройте ${provider.name} и войдите в аккаунт.`);
    err.code = "open_ai_tab";
    err.tabId = aiTab.id;
    throw err;
  }

  await saveChatState({ statusText: `Отправляю промпт в ${provider.name}…` });
  const injected = await runInTab(aiTab.id, domInjectAndSubmitPrompt, [provider, fullPrompt], "MAIN");
  if (!injected?.ok) {
    throw new Error(injected?.error || `Не удалось отправить сообщение в ${provider.name}.`);
  }

  await saveChatState({ statusText: `${provider.name} генерирует ответ…`, streamingText: "" });

  const startedAt = Date.now();
  const maxWaitMs = 180000;
  let lastText = "";
  let stableTicks = 0;

  while (Date.now() - startedAt < maxWaitMs && !cancelWebPolling) {
    await sleep(650);
    const prog = await runInTab(
      aiTab.id,
      domReadAssistantProgress,
      [provider, injected.preCount, injected.preLastText],
      "ISOLATED"
    ).catch(() => null);

    if (!prog) continue;

    if (prog.hasNewResponse && prog.text) {
      if (prog.text !== lastText) {
        lastText = prog.text;
        stableTicks = 0;
        await saveChatState({
          streamingText: lastText,
          statusText: prog.isStreaming ? `${provider.name} печатает…` : `${provider.name}: проверка завершения…`
        });
      } else {
        stableTicks += 1;
      }

      if (!prog.isStreaming && stableTicks >= 3) {
        return lastText;
      }
    } else if (!prog.isStreaming && Date.now() - startedAt > 25000 && !lastText) {
      throw new Error(`${provider.name} не начал ответ за 25 сек. Проверьте вкладку ИИ.`);
    }
  }

  if (cancelWebPolling) {
    return lastText || "Остановлено пользователем.";
  }
  return lastText || "Время ожидания ответа истекло — проверьте вкладку ИИ.";
}

async function runDirectApiPrompt(fullPrompt, config, historyMessages) {
  const baseUrl = normalizeHttpUrl(config.apiBaseUrl).replace(/\/+$/, "");
  if (!baseUrl) throw new Error("Укажите корректный Base URL в настройках API.");

  activeAbortController = new AbortController();
  const headers = { "Content-Type": "application/json" };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const recentTurns = (historyMessages || [])
    .slice(-8)
    .map((m) => ({ role: m.role, content: m.text }));

  const body = {
    model: config.apiModel || "deepseek-chat",
    stream: true,
    messages: [
      ...(config.systemInstruction ? [{ role: "system", content: config.systemInstruction }] : []),
      ...recentTurns,
      { role: "user", content: fullPrompt }
    ]
  };

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: activeAbortController.signal
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`API HTTP ${resp.status}: ${errText.slice(0, 220)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload);
        const delta = parsed.choices?.[0]?.delta?.content || parsed.choices?.[0]?.message?.content || "";
        if (delta) {
          fullText += delta;
          await saveChatState({ streamingText: fullText });
        }
      } catch (_) {}
    }
  }
  return fullText || "(Пустой ответ API)";
}

async function handleSendPrompt(userPrompt, senderTabId = null, options = {}) {
  const cleanPrompt = String(userPrompt || "").trim();
  if (!cleanPrompt) return;

  const config = await getConfig();
  const prevState = await getChatState();
  if (prevState.isRunning) return;

  const provider = getProviderById(config.providerId, config.customWebUrl);
  const userMsg = {
    id: `u_${Date.now()}`,
    role: "user",
    text: cleanPrompt,
    providerId: provider.id,
    providerName: provider.name,
    timestamp: Date.now()
  };

  await saveChatState({
    messages: [...prevState.messages, userMsg],
    isRunning: true,
    streamingText: "",
    lastError: "",
    lastErrorAction: "",
    statusText: "Подготовка контекста…"
  });

  try {
    let context = prevState.cachedContext;
    const mode = options.contextMode || config.contextMode || "auto";
    if (mode !== "none" && (!context || options.refreshContext)) {
      context = await captureContextFromTab(senderTabId, mode, true);
    }

    const built = buildContextPrompt({
      userPrompt: cleanPrompt,
      context,
      contextMode: mode,
      chunkIndex: options.chunkIndex ?? prevState.chunkIndex ?? 0,
      maxPromptChars: config.maxPromptChars || provider.recommendedMaxChars || 28000,
      systemInstruction: provider.kind === "web" ? config.systemInstruction : ""
    });

    const answerText =
      provider.kind === "api"
        ? await runDirectApiPrompt(built.prompt, config, prevState.messages)
        : await runWebAiPrompt(provider, built.prompt, config);

    const latest = await getChatState();
    const assistantMsg = {
      id: `a_${Date.now()}`,
      role: "assistant",
      text: answerText,
      providerId: provider.id,
      providerName: provider.name,
      timestamp: Date.now()
    };

    await saveChatState({
      messages: [...latest.messages, assistantMsg],
      isRunning: false,
      streamingText: "",
      statusText: ""
    });
  } catch (err) {
    const isAbort = err?.name === "AbortError";
    await saveChatState({
      isRunning: false,
      streamingText: "",
      statusText: "",
      lastError: isAbort ? "" : err?.message || String(err),
      lastErrorAction: err?.code === "open_ai_tab" ? "open_ai_tab" : ""
    });
  } finally {
    activeAbortController = null;
    cancelWebPolling = false;
  }
}

async function exportContextMarkdown() {
  const state = await getChatState();
  const ctx = state.cachedContext;
  if (!ctx || !ctx.text) {
    throw new Error("Сначала извлеките транскрипт YouTube или текст страницы.");
  }
  const safeSlug = String(ctx.title || "context")
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "page-context";

  const md = [
    `# ${ctx.title || "WebAI Context"}`,
    "",
    `- URL: ${ctx.url || ""}`,
    `- Тип: ${ctx.kind}`,
    ctx.language ? `- Язык: ${ctx.language}` : "",
    `- Символов: ${ctx.totalChars}`,
    "",
    "---",
    "",
    ctx.text
  ]
    .filter((line) => line !== "")
    .join("\n");

  const dataUrl = "data:text/markdown;charset=utf-8," + encodeURIComponent(md);
  const downloadId = await chrome.downloads.download({
    url: dataUrl,
    filename: `webai-chat/${safeSlug}.md`,
    saveAs: false
  });
  return { downloadId, filename: `webai-chat/${safeSlug}.md`, chars: ctx.text.length };
}

// ── Extension Action (Side Panel on Desktop Chrome, Floating Overlay fallback on Mobile) ──
chrome.action.onClicked.addListener(async (tab) => {
  if (chrome.sidePanel?.open && tab?.windowId) {
    try {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      return;
    } catch (_) {}
  }
  if (tab?.id && tab.url && /^https?:\/\//i.test(tab.url)) {
    await toggleOverlayOnTab(tab.id);
  }
});

// ── Context Menus (with immediate user feedback) ──
chrome.runtime.onInstalled.addListener(() => {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: "webai-open-page",
        title: "Обсудить всю страницу в WebAI",
        contexts: ["page"]
      });
      chrome.contextMenus.create({
        id: "webai-open-selection",
        title: "Обсудить выделение в WebAI",
        contexts: ["selection"]
      });
      chrome.contextMenus.create({
        id: "webai-yt-transcript",
        title: "Извлечь транскрипт YouTube в WebAI",
        contexts: ["page", "video"],
        documentUrlPatterns: ["*://*.youtube.com/*", "*://youtu.be/*"]
      });
    });
  } catch (_) {}
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (chrome.sidePanel?.open && tab?.windowId) {
    try {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    } catch (_) {
      if (tab?.id) await toggleOverlayOnTab(tab.id, true);
    }
  } else if (tab?.id) {
    await toggleOverlayOnTab(tab.id, true);
  }

  try {
    if (info.menuItemId === "webai-yt-transcript") {
      await saveConfig({ contextMode: "youtube" });
      await captureContextFromTab(tab?.id || null, "youtube", true);
    } else if (info.menuItemId === "webai-open-selection") {
      await saveConfig({ contextMode: "selection" });
      await captureContextFromTab(tab?.id || null, "selection", false);
    } else if (info.menuItemId === "webai-open-page") {
      await saveConfig({ contextMode: "page" });
      await captureContextFromTab(tab?.id || null, "page", false);
    }
  } catch (err) {
    await saveChatState({ lastError: err?.message || String(err), statusText: "" });
  }
});

// ── Message Router ──
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      const senderTabId = sender?.tab?.id || null;
      switch (msg?.action) {
        case "wchat_get_state": {
          const config = await getConfig();
          const state = await getChatState();
          const tab = await resolveContentTab(senderTabId);
          const ctx = state.cachedContext;
          const chunks = ctx?.text
            ? splitTextIntoChunks(ctx.text, Math.max(3000, Number(config.maxPromptChars || 28000) - 900))
            : [];
          sendResponse({
            ok: true,
            config,
            state,
            providers: PROVIDERS.map((p) => ({
              id: p.id,
              name: p.name,
              kind: p.kind,
              homeUrl: p.homeUrl,
              recommendedMaxChars: p.recommendedMaxChars
            })),
            activeTab: tab ? { id: tab.id, url: tab.url, title: tab.title, isYouTube: isYouTubeVideoUrl(tab.url) } : null,
            totalChunks: chunks.length
          });
          break;
        }
        case "wchat_update_config": {
          const updated = await saveConfig(msg.patch);
          sendResponse({ ok: true, config: updated });
          break;
        }
        case "wchat_set_chunk": {
          const updated = await saveChatState({ chunkIndex: Math.max(0, Number(msg.chunkIndex) || 0) });
          sendResponse({ ok: true, state: updated });
          break;
        }
        case "wchat_capture_context": {
          const ctx = await captureContextFromTab(senderTabId, msg.mode || null, true);
          sendResponse({ ok: true, context: ctx });
          break;
        }
        case "wchat_send_prompt": {
          handleSendPrompt(msg.prompt, senderTabId, msg.options || {});
          sendResponse({ ok: true });
          break;
        }
        case "wchat_abort": {
          cancelWebPolling = true;
          if (activeAbortController) activeAbortController.abort();
          await saveChatState({ isRunning: false, statusText: "", streamingText: "" });
          sendResponse({ ok: true });
          break;
        }
        case "wchat_clear_chat": {
          cancelWebPolling = true;
          if (activeAbortController) activeAbortController.abort();
          const cleared = await saveChatState({
            messages: [],
            isRunning: false,
            streamingText: "",
            statusText: "",
            lastError: "",
            lastErrorAction: ""
          });
          sendResponse({ ok: true, state: cleared });
          break;
        }
        case "wchat_focus_ai_tab": {
          const config = await getConfig();
          const state = await getChatState();
          const provider = getProviderById(config.providerId, config.customWebUrl);
          if (provider.kind === "api") {
            sendResponse({ ok: false, error: "Выбран режим прямого API — веб-вкладка не требуется." });
            break;
          }
          if (state.activeAiTabId) {
            try {
              const t = await chrome.tabs.get(state.activeAiTabId);
              if (t && tabMatchesProvider(t.url || "", provider)) {
                await chrome.tabs.update(t.id, { active: true });
                sendResponse({ ok: true, tabId: t.id });
                break;
              }
            } catch (_) {}
          }
          const aiTab = await findOrCreateWebAiTab(provider, false);
          await saveChatState({ activeAiTabId: aiTab.id, activeAiProviderId: provider.id });
          sendResponse({ ok: true, tabId: aiTab.id });
          break;
        }
        case "wchat_new_ai_chat": {
          const config = await getConfig();
          const provider = getProviderById(config.providerId, config.customWebUrl);
          if (provider.kind === "web") {
            const aiTab = await findOrCreateWebAiTab(provider, config.runAiInBackground);
            const clicked = await runInTab(aiTab.id, domTriggerNewChat, [provider], "ISOLATED").catch(() => ({ ok: false }));
            if (!clicked?.ok && provider.newChatUrl) {
              await chrome.tabs.update(aiTab.id, { url: provider.newChatUrl });
              await waitForTabComplete(aiTab.id, 12000);
            }
          }
          const cleared = await saveChatState({
            messages: [],
            streamingText: "",
            lastError: "",
            lastErrorAction: ""
          });
          sendResponse({ ok: true, state: cleared });
          break;
        }
        case "wchat_toggle_overlay": {
          const tab = await resolveContentTab(senderTabId);
          if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
            sendResponse({ ok: false, error: "Откройте веб-страницу для показа плавающей панели." });
            break;
          }
          await toggleOverlayOnTab(tab.id, msg.open ?? null);
          sendResponse({ ok: true });
          break;
        }
        case "wchat_export_md": {
          const out = await exportContextMarkdown();
          sendResponse({ ok: true, result: out });
          break;
        }
        default:
          sendResponse({ ok: false, error: "Unknown action" });
      }
    } catch (err) {
      await saveChatState({ lastError: err?.message || String(err), statusText: "" });
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
