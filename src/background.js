import { PROVIDERS, getProviderById, tabMatchesProvider, normalizeHttpUrl } from "./providers.js";
import {
  domExtractYouTubeTranscript,
  domExtractPageContent,
  domExtractSocialVideoCaptions,
  domExtractDownloadableVideoUrl
} from "./extractors.js";
import {
  domCheckWebAiReady,
  domAttachFilesToWebAi,
  domInjectAndSubmitPrompt,
  domReadAssistantProgress,
  domTriggerNewChat,
  domClickReadAloud
} from "./webai-driver.js";
import {
  buildContextPrompt,
  buildMapReducePrompts,
  buildAgentSystemPrompt,
  parseToolCallsFromText,
  splitTextIntoChunks
} from "./prompt-builder.js";
import {
  BUILTIN_TOOLS,
  parseMcpImportInput,
  discoverMcpTools,
  callMcpJsonRpc,
  executeBuiltinTool
} from "./mcp-client.js";

const STORAGE_CONFIG_KEY = "webai_config_v1";
const STORAGE_STATE_KEY = "webai_state_v1";

const DEFAULT_CONFIG = {
  providerId: "deepseek",
  customWebUrl: "https://www.perplexity.ai/",
  contextMode: "auto", // auto | youtube | page | selection | none
  sessionPolicy: "new_on_new_page", // new_on_new_page | reuse_open | always_new_chat
  autoCaptureOnNavigate: true,
  includeTimestamps: true,
  maxPromptChars: 42000,
  runAiInBackground: true,
  showFloatingFab: true,
  ttsRate: 1.05,
  ttsVoiceURI: "auto",
  autoCollapseHeader: true,
  agentEnabled: false,
  mcpServers: [], // [{ id, name, url, headers, enabled, tools: [] }]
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
  cachedContext: null,
  lastContextUrlForAiChat: "",
  chunkIndex: 0,
  overlayOpen: false,
  pageChangedNotice: null // { url, title } when user navigated away from cachedContext.url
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

async function getProviderTabStatus(provider) {
  if (!provider || provider.kind === "api") {
    return { kind: "api", hasOpenTab: false, tabId: null, tabTitle: "", tabUrl: "" };
  }
  const allTabs = await chrome.tabs.query({});
  const match = allTabs.find((t) => t.id && tabMatchesProvider(t.url || "", provider));
  return {
    kind: "web",
    hasOpenTab: !!match,
    tabId: match?.id || null,
    tabTitle: match?.title || provider.name,
    tabUrl: match?.url || ""
  };
}

async function broadcastState(preloadedState = null) {
  const config = await getConfig();
  const state = preloadedState || (await getChatState());
  const provider = getProviderById(config.providerId, config.customWebUrl);
  const aiTabStatus = await getProviderTabStatus(provider);
  const payload = { type: "webai_state_updated", config, state, aiTabStatus };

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

function normalizeCompareUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""));
    u.hash = "";
    return u.toString();
  } catch (_) {
    return String(rawUrl || "").trim();
  }
}

function isYouTubeVideoUrl(url) {
  return /youtube\.com\/(watch|shorts\/)|youtu\.be\//i.test(String(url || ""));
}

function isSocialVideoUrl(url) {
  return /instagram\.com\/(reel|reels|p|tv)\/|facebook\.com\/(reel|watch|share\/v|share\/r|.*\/videos)|fb\.watch\/|tiktok\.com\/|vk\.com\/(clip|video)/i.test(
    String(url || "")
  );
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
      if (updatedId === tabId && info.status === "complete") finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function toggleOverlayOnTab(tabId, forceOpen = null) {
  let delivered = false;
  try {
    const reply = await chrome.tabs.sendMessage(tabId, {
      type: "webai_toggle_overlay",
      open: forceOpen
    });
    if (reply && reply.ok) {
      delivered = true;
      await saveChatState({ overlayOpen: !!reply.open });
    }
  } catch (_) {}

  if (!delivered) {
    // Tab may have been open before extension install/reload — inject overlay dynamically
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["src/markdown-dom.js", "src/overlay.js"]
    });
    await sleep(140);
    const targetOpen = forceOpen === null ? true : !!forceOpen;
    try {
      const reply = await chrome.tabs.sendMessage(tabId, {
        type: "webai_toggle_overlay",
        open: targetOpen
      });
      await saveChatState({ overlayOpen: !!(reply?.open ?? targetOpen) });
    } catch (_) {
      await saveChatState({ overlayOpen: targetOpen });
    }
  }
}

async function captureContextFromTab(tabId = null, requestedMode = null, allowDesktopSwitch = true) {
  const config = await getConfig();
  const tab = await resolveContentTab(tabId);
  if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    await saveChatState({ cachedContext: null, chunkIndex: 0 });
    throw new Error("Откройте обычную веб-страницу или видео на YouTube.");
  }

  // Clear stale cached context from any previous URL right away
  const curState = await getChatState();
  if (curState.cachedContext?.url && normalizeCompareUrl(curState.cachedContext.url) !== normalizeCompareUrl(tab.url)) {
    await saveChatState({ cachedContext: null, chunkIndex: 0 });
  }

  const rawMode = requestedMode || config.contextMode || "auto";
  let mode = rawMode;
  if (mode === "auto") {
    mode = isYouTubeVideoUrl(tab.url) ? "youtube" : isSocialVideoUrl(tab.url) ? "social_video" : "page";
  }

  if (mode === "none") {
    await saveChatState({ cachedContext: null, chunkIndex: 0, pageChangedNotice: null });
    return null;
  }

  if (mode === "social_video" || (mode === "youtube" && isSocialVideoUrl(tab.url))) {
    await saveChatState({ statusText: "Ищу субтитры Reels / видео на странице…" });
    const cap = await runInTab(
      tab.id,
      domExtractSocialVideoCaptions,
      [{ includeTimestamps: config.includeTimestamps, maxChars: 350000 }],
      "MAIN"
    ).catch(() => null);

    if (cap && cap.ok) {
      const ctx = {
        kind: "youtube_transcript",
        url: cap.url,
        title: cap.title,
        language: cap.language || "",
        totalChars: cap.totalChars,
        segmentCount: cap.segmentCount || 0,
        truncated: !!cap.truncated,
        text: cap.text,
        capturedAt: Date.now()
      };
      await saveChatState({ cachedContext: ctx, chunkIndex: 0, statusText: "", lastError: "", pageChangedNotice: null });
      return ctx;
    }

    // Fallback to post description/comments when no CC caption track exists (e.g. burned-in text)
    const pg = await runInTab(tab.id, domExtractPageContent, [{ selectionOnly: false, maxChars: 350000 }], "ISOLATED").catch(() => null);
    if (pg?.ok && pg.text) {
      const ctx = {
        kind: "page",
        url: pg.url,
        title: pg.title,
        language: "",
        totalChars: pg.totalChars,
        segmentCount: pg.headings?.length || 0,
        truncated: !!pg.truncated,
        text: `[Примечание: текстовая дорожка субтитров у этого рилса/видео не найдена (возможно, текст вшит в кадр), извлечён текст со страницы]\n\n${pg.text}`,
        capturedAt: Date.now()
      };
      await saveChatState({ cachedContext: ctx, chunkIndex: 0, statusText: "", lastError: "", pageChangedNotice: null });
      return ctx;
    }

    await saveChatState({ cachedContext: null, chunkIndex: 0, statusText: "" });
    throw new Error(cap?.error || "Не удалось найти субтитры или текст на странице рилса/видео.");
  }

  if (mode === "youtube") {
    if (!/youtube\.com|youtu\.be/i.test(tab.url)) {
      await saveChatState({ cachedContext: null, chunkIndex: 0, statusText: "" });
      throw new Error("Текущая вкладка не является YouTube — выберите режим «Авто» или «📄 Страница».");
    }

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

    if (yt && yt.ok) {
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
      await saveChatState({ cachedContext: ctx, chunkIndex: 0, statusText: "", lastError: "", pageChangedNotice: null });
      return ctx;
    }

    // In auto mode on Shorts/videos without captions, fall back honestly to page description/comments
    if (rawMode === "auto") {
      const pgFallback = await runInTab(tab.id, domExtractPageContent, [{ selectionOnly: false, maxChars: 350000 }], "ISOLATED").catch(() => null);
      if (pgFallback?.ok && pgFallback.text && pgFallback.text.length >= 40) {
        const ctx = {
          kind: "page",
          url: pgFallback.url,
          title: pgFallback.title,
          language: "",
          totalChars: pgFallback.totalChars,
          segmentCount: pgFallback.headings?.length || 0,
          truncated: !!pgFallback.truncated,
          text: `[Примечание: у этого ролика нет субтитров, извлечён текст со страницы]\n\n${pgFallback.text}`,
          capturedAt: Date.now()
        };
        await saveChatState({ cachedContext: ctx, chunkIndex: 0, statusText: "", lastError: "", pageChangedNotice: null });
        return ctx;
      }
    }

    await saveChatState({ cachedContext: null, chunkIndex: 0, statusText: "" });
    throw new Error(yt?.error || "Не удалось извлечь транскрипт видео.");
  }

  const selectionOnly = mode === "selection";
  await saveChatState({ statusText: selectionOnly ? "Читаю выделение…" : "Читаю текст страницы…" });
  const pg = await runInTab(tab.id, domExtractPageContent, [{ selectionOnly, maxChars: 350000 }], "ISOLATED");
  if (!pg || !pg.ok) {
    await saveChatState({ cachedContext: null, chunkIndex: 0, statusText: "" });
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
  await saveChatState({ cachedContext: ctx, chunkIndex: 0, statusText: "", lastError: "", pageChangedNotice: null });
  return ctx;
}

async function findOrCreateWebAiTab(provider, runInBackground = true) {
  const allTabs = await chrome.tabs.query({});
  const existing = allTabs.find((t) => t.id && tabMatchesProvider(t.url || "", provider));
  if (existing) {
    if (!runInBackground) {
      await chrome.tabs.update(existing.id, { active: true });
    }
    return { tab: existing, wasCreated: false };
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
  return { tab: created, wasCreated: true };
}

async function waitUntilWebAiReady(tabId, provider, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = null;
  while (Date.now() < deadline && !cancelWebPolling) {
    lastStatus = await runInTab(tabId, domCheckWebAiReady, [provider], "ISOLATED").catch(() => null);
    if (lastStatus?.ready) return lastStatus;
    if (lastStatus?.reason === "login" || lastStatus?.reason === "challenge") return lastStatus;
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

async function ensureNewChatIfNeeded(aiTab, provider, forceNewChat = false) {
  if (!forceNewChat) return;
  const clicked = await runInTab(aiTab.id, domTriggerNewChat, [provider], "ISOLATED").catch(() => ({ ok: false }));
  if (!clicked?.ok && provider.newChatUrl) {
    await chrome.tabs.update(aiTab.id, { url: provider.newChatUrl });
    await waitForTabComplete(aiTab.id, 12000);
  }
  // Wait for old assistant messages to clear from DOM so preCount doesn't capture stale messages
  const clearDeadline = Date.now() + 3500;
  while (Date.now() < clearDeadline) {
    await sleep(300);
    const check = await runInTab(aiTab.id, domReadAssistantProgress, [provider, 0, "", ""], "ISOLATED").catch(() => null);
    if (check && check.count === 0) break;
  }
  await sleep(350);
}

async function runWebAiPrompt(provider, fullPrompt, config, attachments = [], startNewChat = false) {
  cancelWebPolling = false;
  await saveChatState({
    activeAiProviderId: provider.id,
    statusText: `Подключаюсь к ${provider.name}…`
  });

  const { tab: aiTab, wasCreated } = await findOrCreateWebAiTab(provider, config.runAiInBackground);
  await saveChatState({ activeAiTabId: aiTab.id });

  let ready = await waitUntilWebAiReady(aiTab.id, provider, 12000);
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

  if (startNewChat && !wasCreated) {
    await saveChatState({ statusText: `Открываю новый чат в ${provider.name}…` });
    await ensureNewChatIfNeeded(aiTab, provider, true);
    await waitUntilWebAiReady(aiTab.id, provider, 8000);
  }

  if (Array.isArray(attachments) && attachments.length > 0) {
    await saveChatState({ statusText: `Загружаю вложения (${attachments.length}) в ${provider.name}…` });
    const attRes = await runInTab(aiTab.id, domAttachFilesToWebAi, [provider, attachments], "ISOLATED");
    if (!attRes?.ok) {
      throw new Error(attRes?.error || `Не удалось прикрепить файлы в ${provider.name}.`);
    }
  }

  await saveChatState({ statusText: `Отправляю промпт в ${provider.name}…` });
  const injected = await runInTab(aiTab.id, domInjectAndSubmitPrompt, [provider, fullPrompt], "MAIN");
  if (!injected?.ok) {
    throw new Error(injected?.error || `Не удалось отправить сообщение в ${provider.name}.`);
  }

  await saveChatState({ statusText: `${provider.name} генерирует ответ…`, streamingText: "" });

  const startedAt = Date.now();
  const maxWaitMs = 300000;
  const firstTokenTimeoutMs = fullPrompt.length > 8000 ? 90000 : 45000;
  const promptNeedle = String(fullPrompt || "").trim().slice(0, 48);
  let lastText = "";
  let stableTicks = 0;
  let wokeBackgroundOnce = false;

  while (Date.now() - startedAt < maxWaitMs && !cancelWebPolling) {
    await sleep(650);
    const prog = await runInTab(
      aiTab.id,
      domReadAssistantProgress,
      [provider, injected.preCount, injected.preLastText, promptNeedle],
      "ISOLATED"
    ).catch(() => null);

    if (!prog) continue;

    if (prog.hasNewResponse && prog.text) {
      if (prog.text !== lastText) {
        lastText = prog.text;
        stableTicks = 0;
        await saveChatState({
          streamingText: lastText,
          statusText: prog.isStreaming ? `${provider.name} печатает…` : `${provider.name}: финализация…`
        });
      } else {
        stableTicks += 1;
      }

      if (!prog.isStreaming && stableTicks >= 3) {
        return lastText;
      }
    } else {
      const elapsedSec = Math.floor((Date.now() - startedAt) / 1000);
      if (!lastText && elapsedSec >= 5) {
        await saveChatState({
          statusText: prog.isStreaming
            ? `${provider.name} обдумывает запрос (${elapsedSec}с)…`
            : `${provider.name} обрабатывает контекст (${elapsedSec}с)…`
        });
      }

      // If background React tab throttled rendering for ~18s, briefly wake & restore tab once to flush DOM
      if (!wokeBackgroundOnce && !lastText && config.runAiInBackground && elapsedSec >= 18) {
        wokeBackgroundOnce = true;
        try {
          const [prevActive] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          if (prevActive?.id && prevActive.id !== aiTab.id) {
            await chrome.tabs.update(aiTab.id, { active: true });
            await sleep(240);
            await chrome.tabs.update(prevActive.id, { active: true });
          }
        } catch (_) {}
      }

      if (!prog.isStreaming && Date.now() - startedAt > firstTokenTimeoutMs && !lastText) {
        const timeoutErr = new Error(
          `${provider.name} не начал ответ за ${Math.round(firstTokenTimeoutMs / 1000)} сек. Проверьте вкладку ИИ (возможно, вкладка уснула в фоне).`
        );
        timeoutErr.code = "open_ai_tab";
        throw timeoutErr;
      }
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
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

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

function collectActiveTools(config) {
  if (!config.agentEnabled) return [];
  const external = [];
  for (const srv of config.mcpServers || []) {
    if (!srv.enabled || !Array.isArray(srv.tools)) continue;
    for (const t of srv.tools) {
      external.push({ ...t, server: srv });
    }
  }
  return [...BUILTIN_TOOLS, ...external];
}

async function runSingleToolCall(call, tools, { config, cachedContext }) {
  const builtinMatch = BUILTIN_TOOLS.find((t) => t.name === call.name);
  if (builtinMatch) {
    return await executeBuiltinTool(call.name, call.arguments, {
      cachedContext,
      maxPromptChars: config.maxPromptChars
    });
  }
  const mcpTool = tools.find((t) => t.name === call.name && t.server);
  if (!mcpTool) {
    return { ok: false, error: `Инструмент "${call.name}" не найден среди подключённых.` };
  }
  try {
    return await callMcpJsonRpc(mcpTool.server, "tools/call", {
      name: call.name,
      arguments: call.arguments || {}
    });
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

function buildContextFileAttachment(context) {
  if (!context || !context.text) return null;
  const header = [
    context.title ? `# ${context.title}` : "# Контекст страницы",
    context.url ? `URL: ${context.url}` : "",
    context.language ? `Язык: ${context.language}` : "",
    "",
    context.text
  ]
    .filter((l) => l !== "")
    .join("\n");

  // Encode UTF-8 string cleanly to base64 in Service Worker
  const bytes = new TextEncoder().encode(header);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const slug = String(context.title || "transcript")
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42) || "context";

  return {
    name: `${slug}.txt`,
    mimeType: "text/plain",
    base64: btoa(bin)
  };
}

async function handleSendPrompt(userPrompt, senderTabId = null, options = {}) {
  const cleanPrompt = String(userPrompt || "").trim();
  if (!cleanPrompt) return;

  const config = await getConfig();
  const prevState = await getChatState();
  if (prevState.isRunning) return;

  const provider = getProviderById(config.providerId, config.customWebUrl);
  const attachments = Array.isArray(options.attachments) ? [...options.attachments] : [];

  const userMsg = {
    id: `u_${Date.now()}`,
    role: "user",
    text: cleanPrompt,
    attachmentNames: attachments.map((a) => a.name),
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
    const activeContentTab = await resolveContentTab(senderTabId);
    let context = prevState.cachedContext;
    const mode = options.contextMode || config.contextMode || "auto";
    const contextUrlMismatch =
      !!activeContentTab?.url &&
      !isWebAiUrl(activeContentTab.url) &&
      (!context?.url || normalizeCompareUrl(context.url) !== normalizeCompareUrl(activeContentTab.url));

    if (mode !== "none" && (!context || options.refreshContext || contextUrlMismatch)) {
      context = await captureContextFromTab(activeContentTab?.id || senderTabId, mode, true);
    }

    const attachCtxFile = !!options.attachContextAsFile && provider.kind === "web" && !!context?.text;
    if (attachCtxFile) {
      const ctxFile = buildContextFileAttachment(context);
      if (ctxFile) {
        attachments.push(ctxFile);
        if (!userMsg.attachmentNames.includes(ctxFile.name)) {
          userMsg.attachmentNames.push(ctxFile.name);
        }
      }
    }

    const activeTools = collectActiveTools(config);
    const sysInstruction = config.agentEnabled
      ? buildAgentSystemPrompt(activeTools, config.systemInstruction)
      : provider.kind === "web"
        ? config.systemInstruction
        : "";

    const built = buildContextPrompt({
      userPrompt: cleanPrompt,
      context,
      contextMode: mode,
      chunkIndex: options.chunkIndex ?? prevState.chunkIndex ?? 0,
      maxPromptChars: config.maxPromptChars || provider.recommendedMaxChars || 42000,
      systemInstruction: sysInstruction,
      attachedContextAsFile: attachCtxFile
    });

    const policy = config.sessionPolicy || "new_on_new_page";
    const pageSwitchedForAi =
      !!context?.url &&
      !!prevState.lastContextUrlForAiChat &&
      normalizeCompareUrl(context.url) !== normalizeCompareUrl(prevState.lastContextUrlForAiChat);
    const startNewChat =
      (policy === "always_new_chat" && prevState.messages.length === 0) ||
      (policy === "new_on_new_page" && pageSwitchedForAi);

    let answerText =
      provider.kind === "api"
        ? await runDirectApiPrompt(built.prompt, config, prevState.messages)
        : await runWebAiPrompt(provider, built.prompt, config, attachments, startNewChat);

    // ── Agent / MCP Execution Loop ──
    const toolLogs = [];
    const maxRounds = 6;
    for (let round = 0; round < maxRounds && config.agentEnabled && !cancelWebPolling; round++) {
      const calls = parseToolCallsFromText(answerText);
      if (calls.length === 0) break;

      const resultsBatch = [];
      for (const call of calls) {
        await saveChatState({ statusText: `🔧 Выполняю ${call.name}…` });
        const result = await runSingleToolCall(call, activeTools, { config, cachedContext: context });
        toolLogs.push({
          toolName: call.name,
          argumentsJson: JSON.stringify(call.arguments || {}),
          resultJson: JSON.stringify(result).slice(0, 6000)
        });
        resultsBatch.push({ tool: call.name, result });
      }

      const followUp = [
        "Результаты выполнения инструментов:",
        "```json",
        JSON.stringify(resultsBatch, null, 2).slice(0, 24000),
        "```",
        "Продолжай: при необходимости вызови следующий инструмент через <tool_call>...</tool_call> или дай итоговый ответ пользователю."
      ].join("\n");

      await saveChatState({ statusText: `Отправляю результаты инструментов в ${provider.name}…`, streamingText: "" });
      const latestForHistory = await getChatState();
      answerText =
        provider.kind === "api"
          ? await runDirectApiPrompt(followUp, config, latestForHistory.messages)
          : await runWebAiPrompt(provider, followUp, config, [], false);
    }

    const latest = await getChatState();
    const assistantMsg = {
      id: `a_${Date.now()}`,
      role: "assistant",
      text: answerText,
      toolLogs,
      providerId: provider.id,
      providerName: provider.name,
      timestamp: Date.now()
    };

    await saveChatState({
      messages: [...latest.messages, assistantMsg],
      lastContextUrlForAiChat: context?.url || latest.lastContextUrlForAiChat || "",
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

async function handleRunFullSummary(senderTabId = null, customPrompt = "") {
  const config = await getConfig();
  const prevState = await getChatState();
  if (prevState.isRunning) return;

  const provider = getProviderById(config.providerId, config.customWebUrl);
  const taskPrompt =
    String(customPrompt || "").trim() ||
    "Сделай подробное структурированное резюме всего материала: главная мысль, ключевые тезисы по разделам, важные факты/цифры и таймкоды (если есть).";

  const userMsg = {
    id: `u_${Date.now()}`,
    role: "user",
    text: `📋 Полное резюме всего материала: ${taskPrompt}`,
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
    statusText: "Подготовка полного резюме…"
  });

  try {
    const activeContentTab = await resolveContentTab(senderTabId);
    let context = prevState.cachedContext;
    const contextUrlMismatch =
      !!activeContentTab?.url &&
      !isWebAiUrl(activeContentTab.url) &&
      (!context?.url || normalizeCompareUrl(context.url) !== normalizeCompareUrl(activeContentTab.url));
    if (!context || !context.text || contextUrlMismatch) {
      context = await captureContextFromTab(activeContentTab?.id || senderTabId, config.contextMode, true);
    }

    const { mapPrompts, reducePrompt } = buildMapReducePrompts({
      context,
      userPrompt: taskPrompt,
      maxPromptChars: config.maxPromptChars || provider.recommendedMaxChars || 42000,
      systemInstruction: provider.kind === "web" ? config.systemInstruction : ""
    });

    if (mapPrompts.length === 0) {
      throw new Error("Нет текста для составления резюме.");
    }

    const policy = config.sessionPolicy || "new_on_new_page";
    const pageSwitchedForAi =
      !!context?.url &&
      !!prevState.lastContextUrlForAiChat &&
      normalizeCompareUrl(context.url) !== normalizeCompareUrl(prevState.lastContextUrlForAiChat);
    const startNewChat =
      (policy === "always_new_chat" && prevState.messages.length === 0) ||
      (policy === "new_on_new_page" && pageSwitchedForAi);
    const partSummaries = [];

    for (let i = 0; i < mapPrompts.length && !cancelWebPolling; i++) {
      await saveChatState({
        statusText:
          mapPrompts.length > 1
            ? `Анализирую часть ${i + 1} из ${mapPrompts.length} (${provider.name})…`
            : `Генерирую резюме (${provider.name})…`,
        streamingText: ""
      });
      const stepRes =
        provider.kind === "api"
          ? await runDirectApiPrompt(mapPrompts[i], config, partSummaries.map((s) => ({ role: "assistant", text: s })))
          : await runWebAiPrompt(provider, mapPrompts[i], config, [], i === 0 && startNewChat);
      partSummaries.push(stepRes);
    }

    let finalAnswer = partSummaries[partSummaries.length - 1] || "";
    if (reducePrompt && !cancelWebPolling) {
      await saveChatState({
        statusText: `Объединяю ${mapPrompts.length} частей в единое резюме…`,
        streamingText: ""
      });
      finalAnswer =
        provider.kind === "api"
          ? await runDirectApiPrompt(
              `${partSummaries.map((p, idx) => `Часть ${idx + 1}:\n${p}`).join("\n\n")}\n\n${reducePrompt}`,
              config,
              []
            )
          : await runWebAiPrompt(provider, reducePrompt, config, [], false);
    }

    const latest = await getChatState();
    await saveChatState({
      messages: [
        ...latest.messages,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: finalAnswer,
          providerId: provider.id,
          providerName: provider.name,
          timestamp: Date.now()
        }
      ],
      lastContextUrlForAiChat: context?.url || latest.lastContextUrlForAiChat || "",
      isRunning: false,
      streamingText: "",
      statusText: ""
    });
  } catch (err) {
    await saveChatState({
      isRunning: false,
      streamingText: "",
      statusText: "",
      lastError: err?.message || String(err),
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

// ── Extension Action ──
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

// ── Context Menus ──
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

// ── Tab navigation detector for prompt hints & debounced auto-capture ──
let navCaptureTimer = null;
let lastAutoCaptureKey = "";

async function checkPageChangeForTab(tab) {
  if (!tab?.url || !/^https?:\/\//i.test(tab.url) || isWebAiUrl(tab.url)) return;
  const state = await getChatState();
  const config = await getConfig();
  const nextUrl = normalizeCompareUrl(tab.url);
  const cachedUrl = state.cachedContext?.url ? normalizeCompareUrl(state.cachedContext.url) : "";
  const captureKey = `${tab.id}:${nextUrl}`;

  if (cachedUrl && cachedUrl !== nextUrl) {
    // Immediately clear stale context from previous page so it never leaks into a new page/video
    await saveChatState({
      cachedContext: null,
      chunkIndex: 0,
      lastError: "",
      pageChangedNotice: config.autoCaptureOnNavigate
        ? null
        : {
            url: tab.url,
            title: tab.title || tab.url,
            isYouTube: isYouTubeVideoUrl(tab.url)
          }
    });
  } else if (state.pageChangedNotice && cachedUrl === nextUrl) {
    await saveChatState({ pageChangedNotice: null });
  }

  if (config.autoCaptureOnNavigate && !state.isRunning && config.contextMode !== "none") {
    if (cachedUrl !== nextUrl && lastAutoCaptureKey !== captureKey) {
      lastAutoCaptureKey = captureKey;
      if (navCaptureTimer) clearTimeout(navCaptureTimer);
      navCaptureTimer = setTimeout(async () => {
        navCaptureTimer = null;
        try {
          await captureContextFromTab(tab.id, null, false);
        } catch (_) {}
      }, 900);
    }
  } else if (state.pageChangedNotice && normalizeCompareUrl(state.pageChangedNotice.url) === nextUrl && tab.title) {
    if (state.pageChangedNotice.title !== tab.title) {
      await saveChatState({
        pageChangedNotice: {
          ...state.pageChangedNotice,
          title: tab.title
        }
      });
    }
  }
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await checkPageChangeForTab(tab);
  } catch (_) {}
});

chrome.tabs.onUpdated.addListener(async (_tabId, info, tab) => {
  // Listen to info.url & info.title too (critical for YouTube / Shorts / Reels SPA pushState navigation)
  if ((info.url || info.title || info.status === "complete") && tab?.active) {
    await checkPageChangeForTab(tab);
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
          const provider = getProviderById(config.providerId, config.customWebUrl);
          const aiTabStatus = await getProviderTabStatus(provider);
          const ctx = state.cachedContext;
          const chunks = ctx?.text
            ? splitTextIntoChunks(ctx.text, Math.max(3000, Number(config.maxPromptChars || 42000) - 900))
            : [];
          sendResponse({
            ok: true,
            config,
            state,
            aiTabStatus,
            providers: PROVIDERS.map((p) => ({
              id: p.id,
              name: p.name,
              kind: p.kind,
              homeUrl: p.homeUrl,
              recommendedMaxChars: p.recommendedMaxChars
            })),
            activeTab: tab
              ? {
                  id: tab.id,
                  url: tab.url,
                  title: tab.title,
                  isYouTube: isYouTubeVideoUrl(tab.url),
                  isSocialVideo: isSocialVideoUrl(tab.url)
                }
              : null,
            totalChunks: chunks.length,
            builtinToolsCount: BUILTIN_TOOLS.length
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
        case "wchat_dismiss_page_notice": {
          await saveChatState({ pageChangedNotice: null });
          sendResponse({ ok: true });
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
        case "wchat_run_full_summary": {
          handleRunFullSummary(senderTabId, msg.prompt || "");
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
            lastContextUrlForAiChat: "",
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
          const provider = getProviderById(config.providerId, config.customWebUrl);
          if (provider.kind === "api") {
            sendResponse({ ok: false, error: "Выбран режим прямого API — веб-вкладка не требуется." });
            break;
          }
          const { tab: aiTab } = await findOrCreateWebAiTab(provider, false);
          await saveChatState({ activeAiTabId: aiTab.id, activeAiProviderId: provider.id });
          sendResponse({ ok: true, tabId: aiTab.id });
          break;
        }
        case "wchat_new_ai_chat": {
          const config = await getConfig();
          const provider = getProviderById(config.providerId, config.customWebUrl);
          if (provider.kind === "web") {
            const { tab: aiTab } = await findOrCreateWebAiTab(provider, config.runAiInBackground);
            await ensureNewChatIfNeeded(aiTab, provider, true);
          }
          const cleared = await saveChatState({
            messages: [],
            lastContextUrlForAiChat: "",
            streamingText: "",
            lastError: "",
            lastErrorAction: ""
          });
          sendResponse({ ok: true, state: cleared });
          break;
        }
        case "wchat_native_tts": {
          const config = await getConfig();
          const provider = getProviderById(config.providerId, config.customWebUrl);
          const status = await getProviderTabStatus(provider);
          if (!status.hasOpenTab || !status.tabId) {
            sendResponse({ ok: false, error: "Вкладка провайдера не открыта." });
            break;
          }
          const res = await runInTab(status.tabId, domClickReadAloud, [provider], "ISOLATED");
          sendResponse(res || { ok: false });
          break;
        }
        case "wchat_mcp_add_or_test": {
          const parsed = parseMcpImportInput(msg.rawInput);
          if (!parsed) {
            sendResponse({ ok: false, error: "Не удалось распознать URL, JSON или cURL для MCP-сервера." });
            break;
          }
          const tools = await discoverMcpTools(parsed);
          const cfg = await getConfig();
          const id = `mcp_${Date.now()}`;
          const newServer = {
            id,
            name: msg.customName?.trim() || parsed.name,
            url: parsed.url,
            headers: parsed.headers || {},
            enabled: true,
            tools
          };
          const updated = await saveConfig({ mcpServers: [...(cfg.mcpServers || []), newServer] });
          sendResponse({ ok: true, server: newServer, config: updated });
          break;
        }
        case "wchat_mcp_toggle_server": {
          const cfg = await getConfig();
          const nextServers = (cfg.mcpServers || []).map((s) =>
            s.id === msg.serverId ? { ...s, enabled: !s.enabled } : s
          );
          const updated = await saveConfig({ mcpServers: nextServers });
          sendResponse({ ok: true, config: updated });
          break;
        }
        case "wchat_mcp_remove_server": {
          const cfg = await getConfig();
          const nextServers = (cfg.mcpServers || []).filter((s) => s.id !== msg.serverId);
          const updated = await saveConfig({ mcpServers: nextServers });
          sendResponse({ ok: true, config: updated });
          break;
        }
        case "wchat_toggle_overlay": {
          const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          const targetTab = activeTab?.url && /^https?:\/\//i.test(activeTab.url)
            ? activeTab
            : await resolveContentTab(senderTabId);
          if (!targetTab?.id || !targetTab.url || !/^https?:\/\//i.test(targetTab.url)) {
            const msgErr = "Плавающая панель работает на обычных сайтах (http/https), не на служебных страницах chrome://.";
            await saveChatState({ lastError: msgErr });
            sendResponse({ ok: false, error: msgErr });
            break;
          }
          await toggleOverlayOnTab(targetTab.id, msg.open ?? null);
          sendResponse({ ok: true });
          break;
        }
        case "wchat_overlay_state_sync": {
          await saveChatState({ overlayOpen: !!msg.open });
          sendResponse({ ok: true });
          break;
        }
        case "wchat_export_md": {
          const out = await exportContextMarkdown();
          sendResponse({ ok: true, result: out });
          break;
        }
        case "wchat_download_video": {
          const tab = await resolveContentTab(senderTabId);
          if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
            throw new Error("Откройте страницу с видео (например Facebook Reels/Watch).");
          }
          await saveChatState({ statusText: "Ищу прямую ссылку на видео (.mp4)…", lastError: "" });
          const res = await runInTab(tab.id, domExtractDownloadableVideoUrl, [], "MAIN");
          if (!res || !res.ok || !res.url) {
            await saveChatState({ statusText: "" });
            throw new Error(res?.error || "Не удалось получить ссылку на видео.");
          }
          const dlId = await chrome.downloads.download({
            url: res.url,
            filename: `webai-chat/${res.filename}`,
            saveAs: false
          });
          await saveChatState({ statusText: "" });
          sendResponse({ ok: true, downloadId: dlId, filename: `webai-chat/${res.filename}`, quality: res.quality });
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
