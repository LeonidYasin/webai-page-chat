/**
 * Self-contained DOM extractor functions injected via chrome.scripting.executeScript.
 * IMPORTANT: Each exported function must be self-contained (no external closures)
 * because Chrome serializes the function body into the target page.
 */

export async function domExtractYouTubeTranscript(options = {}) {
  const includeTimestamps = options.includeTimestamps !== false;
  const maxChars = Math.max(2000, Number(options.maxChars) || 300000);
  const HOST_ID = "webai-page-chat-host";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isOwnUi(el) {
    return !el || el.id === HOST_ID || (typeof el.closest === "function" && !!el.closest(`#${HOST_ID}`));
  }

  function extractVideoId(urlStr) {
    try {
      const u = new URL(urlStr);
      if (u.hostname.includes("youtu.be")) {
        return u.pathname.replace(/^\//, "").split("/")[0] || "";
      }
      if (u.pathname.startsWith("/shorts/")) {
        return u.pathname.split("/")[2] || "";
      }
      return u.searchParams.get("v") || "";
    } catch (_) {
      return "";
    }
  }

  function formatSec(totalSec) {
    const s = Math.max(0, Math.floor(Number(totalSec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
  }

  function collectDomSegments() {
    const itemSelectors = [
      "ytd-transcript-segment-renderer",
      "ytm-transcript-segment-renderer",
      "transcript-segment-view-model"
    ];
    for (const sel of itemSelectors) {
      const nodes = Array.from(document.querySelectorAll(sel));
      if (nodes.length === 0) continue;
      const lines = [];
      for (const n of nodes) {
        const tsEl = n.querySelector(".segment-timestamp, [class*='timestamp']");
        const txtEl = n.querySelector(".segment-text, yt-formatted-string.segment-text, [class*='segment-text']");
        const ts = (tsEl?.innerText || tsEl?.textContent || "").replace(/\s+/g, " ").trim();
        const txt = (txtEl?.innerText || txtEl?.textContent || n.innerText || n.textContent || "")
          .replace(/\s+/g, " ")
          .trim();
        if (!txt) continue;
        if (includeTimestamps && ts && !txt.startsWith(ts)) {
          lines.push(`[${ts}] ${txt}`);
        } else {
          lines.push(txt);
        }
      }
      if (lines.length > 0) {
        return { text: lines.join("\n"), count: lines.length };
      }
    }
    return { text: "", count: 0 };
  }

  function findVisibleButton(regexList, exactSelectors = []) {
    for (const sel of exactSelectors) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (isOwnUi(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) return el;
        }
      } catch (_) {}
    }
    const candidates = document.querySelectorAll("button, [role='button'], tp-yt-paper-button, ytm-button-renderer button");
    for (const re of regexList) {
      for (const el of candidates) {
        if (isOwnUi(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const label = ((el.innerText || el.textContent || "") + " " + (el.getAttribute("aria-label") || ""))
          .replace(/\s+/g, " ")
          .trim();
        if (label && re.test(label)) return el;
      }
    }
    return null;
  }

  function extractJsonAfterMarker(html, marker) {
    const idx = html.indexOf(marker);
    if (idx < 0) return null;
    const start = html.indexOf("{", idx + marker.length);
    if (start < 0) return null;
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === "{") depth += 1;
        else if (ch === "}") {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(html.slice(start, i + 1));
            } catch (_) {
              return null;
            }
          }
        }
      }
    }
    return null;
  }

  const videoId = extractVideoId(window.location.href);
  let fullText = "";
  let segmentCount = 0;
  let source = "";
  let language = document.documentElement.lang || "";
  let resolvedTitle = "";

  // 1. Prefer live playerResponse captionTracks in MAIN world (#shorts-player or #movie_player)
  try {
    const mp = document.querySelector("#shorts-player") || document.querySelector("#movie_player");
    let pr =
      (mp && typeof mp.getPlayerResponse === "function" ? mp.getPlayerResponse() : null) ||
      window.ytInitialPlayerResponse ||
      window.ytplayer?.config?.args?.raw_player_response;
    let prVideoId = pr?.videoDetails?.videoId || "";

    // On YouTube SPA navigation (especially Shorts), global ytInitialPlayerResponse may belong to previous video
    if (videoId && (!pr || prVideoId !== videoId || !pr?.captions)) {
      try {
        const htmlResp = await fetch(window.location.href, { credentials: "same-origin" });
        if (htmlResp.ok) {
          const html = await htmlResp.text();
          const parsedPr =
            extractJsonAfterMarker(html, "ytInitialPlayerResponse = ") ||
            extractJsonAfterMarker(html, "var ytInitialPlayerResponse = ");
          if (parsedPr && (!parsedPr.videoDetails?.videoId || parsedPr.videoDetails.videoId === videoId)) {
            pr = parsedPr;
            prVideoId = pr?.videoDetails?.videoId || "";
          }
        }
      } catch (_) {}
    }

    if (pr?.videoDetails?.title && (!videoId || !prVideoId || prVideoId === videoId)) {
      resolvedTitle = pr.videoDetails.title;
    }

    const tracks = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks || null;

    if (Array.isArray(tracks) && tracks.length > 0 && (!videoId || !prVideoId || prVideoId === videoId)) {
      const pageLang = (document.documentElement.lang || "").split("-")[0].toLowerCase();
      const preferred =
        (pageLang && tracks.find((t) => (t.languageCode || "").toLowerCase().startsWith(pageLang) && t.kind !== "asr")) ||
        (pageLang && tracks.find((t) => (t.languageCode || "").toLowerCase().startsWith(pageLang))) ||
        tracks.find((t) => /^ru/i.test(t.languageCode) && t.kind !== "asr") ||
        tracks.find((t) => /^ru/i.test(t.languageCode)) ||
        tracks.find((t) => /^en/i.test(t.languageCode) && t.kind !== "asr") ||
        tracks.find((t) => /^en/i.test(t.languageCode)) ||
        tracks[0];

      if (preferred?.baseUrl) {
        language = preferred.languageCode || language;
        const absUrl = preferred.baseUrl.startsWith("/")
          ? `${window.location.origin}${preferred.baseUrl}`
          : String(preferred.baseUrl);
        const base = absUrl.replace(/&fmt=[^&]+/g, "");

        try {
          const jsonResp = await fetch(`${base}&fmt=json3`, { credentials: "same-origin" });
          const rawJson = jsonResp.ok ? await jsonResp.text() : "";
          if (rawJson.trim()) {
            const parsed = JSON.parse(rawJson);
            const parts = [];
            for (const ev of parsed?.events || []) {
              if (!Array.isArray(ev.segs)) continue;
              const line = ev.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
              if (!line) continue;
              if (includeTimestamps && typeof ev.tStartMs === "number") {
                parts.push(`[${formatSec(ev.tStartMs / 1000)}] ${line}`);
              } else {
                parts.push(line);
              }
            }
            if (parts.length > 0) {
              fullText = parts.join(includeTimestamps ? "\n" : " ");
              segmentCount = parts.length;
              source = "youtube_caption_json3";
            }
          }
        } catch (_) {}

        if (!fullText) {
          try {
            const xmlResp = await fetch(base, { credentials: "same-origin" });
            const xmlText = xmlResp.ok ? await xmlResp.text() : "";
            if (xmlText.trim()) {
              const doc = new DOMParser().parseFromString(xmlText, "text/xml");
              const nodes = Array.from(doc.querySelectorAll("text"));
              const parts = [];
              for (const n of nodes) {
                const line = (n.textContent || "").replace(/\s+/g, " ").trim();
                if (!line) continue;
                const startAttr = n.getAttribute("start");
                if (includeTimestamps && startAttr != null) {
                  parts.push(`[${formatSec(Number(startAttr))}] ${line}`);
                } else {
                  parts.push(line);
                }
              }
              if (parts.length > 0) {
                fullText = parts.join(includeTimestamps ? "\n" : " ");
                segmentCount = parts.length;
                source = "youtube_caption_xml";
              }
            }
          } catch (_) {}
        }
      }
    }
  } catch (_) {}

  // 2. Fallback to DOM transcript panel (already open or click "Show transcript")
  if (!fullText) {
    const existing = collectDomSegments();
    if (existing.text) {
      fullText = existing.text;
      segmentCount = existing.count;
      source = "dom_panel";
    }
  }

  let clickedExpand = false;
  let clickedTranscriptBtn = false;
  if (!fullText && window.location.hostname.includes("youtube.com")) {
    const expandBtn = findVisibleButton(
      [/^\.\.\.\s*(ещ[ёе]|more)$/i, /^(ещ[ёе]|more)$/i, /раскрыть описание|показать полностью|show more|expand description/i],
      [
        "#description-inline-expander #expand",
        "ytd-text-inline-expander #expand",
        "tp-yt-paper-button#expand",
        "#expand.ytd-text-inline-expander",
        "ytm-expandable-video-description-body-renderer button"
      ]
    );
    if (expandBtn) {
      try {
        expandBtn.scrollIntoView({ block: "center", behavior: "instant" });
        expandBtn.click();
        clickedExpand = true;
        await sleep(900);
      } catch (_) {}
    }

    let trBtn = findVisibleButton(
      [/показать расшифровк|расшифровка видео|show transcript|transcript/i],
      [
        "ytd-video-description-transcript-section-renderer button",
        "ytm-video-description-transcript-section-renderer button",
        "[aria-label*='расшифров' i]",
        "[aria-label*='transcript' i]"
      ]
    );
    if (!trBtn) {
      window.scrollBy(0, 320);
      await sleep(450);
      trBtn = findVisibleButton([/показать расшифровк|расшифровка видео|show transcript|transcript/i]);
    }
    if (trBtn) {
      try {
        trBtn.scrollIntoView({ block: "center", behavior: "instant" });
        trBtn.click();
        clickedTranscriptBtn = true;
        for (let i = 0; i < 14; i++) {
          await sleep(300);
          const got = collectDomSegments();
          if (got.text) {
            fullText = got.text;
            segmentCount = got.count;
            source = "dom_panel";
            break;
          }
        }
      } catch (_) {}
    }
  }

  if (!fullText) {
    return {
      ok: false,
      url: window.location.href,
      title: document.title || "",
      videoId,
      clickedExpand,
      clickedTranscriptBtn,
      error: "Не удалось найти субтитры или расшифровку для этого видео (возможно, у ролика отключены субтитры или нужно переключить m.youtube.com в ПК-версию)."
    };
  }

  const clipped = fullText.slice(0, maxChars);
  return {
    ok: true,
    url: window.location.href,
    title: resolvedTitle || (document.title || "").replace(/\s*-\s*YouTube$/, "").trim(),
    videoId,
    source,
    language,
    segmentCount,
    totalChars: fullText.length,
    truncated: fullText.length > clipped.length,
    text: clipped
  };
}

export function domExtractPageContent(options = {}) {
  const maxChars = Math.max(2000, Number(options.maxChars) || 300000);
  const selectionOnly = !!options.selectionOnly;
  const HOST_ID = "webai-page-chat-host";

  function isOwnUi(el) {
    return !el || el.id === HOST_ID || (typeof el.closest === "function" && !!el.closest(`#${HOST_ID}`));
  }

  const selection = (window.getSelection ? String(window.getSelection()) : "").trim();
  const title = document.title || "";
  const url = window.location.href;
  const description = document.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() || "";

  if (selectionOnly) {
    if (!selection) {
      return {
        ok: false,
        url,
        title,
        error: "На странице сейчас ничего не выделено. Выделите нужный фрагмент текста или выберите режим «Вся страница»."
      };
    }
    return {
      ok: true,
      url,
      title,
      description,
      headings: [],
      selection,
      totalChars: selection.length,
      truncated: selection.length > maxChars,
      text: selection.slice(0, maxChars)
    };
  }

  const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
    .filter((h) => !isOwnUi(h))
    .slice(0, 40)
    .map((h) => `${h.tagName}: ${(h.innerText || h.textContent || "").replace(/\s+/g, " ").trim()}`)
    .filter((line) => line.length > 4);

  function collectDeepText(root, depth = 0, seen = new Set()) {
    if (!root || depth > 5) return "";
    const chunks = [];
    try {
      if (isOwnUi(root)) return "";
      const direct = (typeof root.innerText === "string" && root.innerText)
        ? root.innerText.trim()
        : (root.textContent ? root.textContent.trim() : "");
      if (direct) {
        const key = direct.slice(0, 120);
        if (!seen.has(key)) {
          seen.add(key);
          chunks.push(direct);
        }
      }
      const all = root.querySelectorAll ? root.querySelectorAll("*") : [];
      for (const el of all) {
        if (isOwnUi(el)) continue;
        if (el.shadowRoot) {
          const st = collectDeepText(el.shadowRoot, depth + 1, seen);
          if (st) chunks.push(st);
        }
        if (el.tagName === "IFRAME") {
          try {
            if (el.contentDocument && el.contentDocument.body) {
              const ft = collectDeepText(el.contentDocument.body, depth + 1, seen);
              if (ft) chunks.push(`[IFRAME ${el.src || "inline"}]\n${ft}`);
            }
          } catch (_) {}
        }
      }
    } catch (_) {}
    return chunks.join("\n\n").trim();
  }

  const mainRoot =
    document.querySelector("article") ||
    document.querySelector("main") ||
    document.querySelector('[role="main"]') ||
    document.body ||
    document.documentElement;

  let bodyText = collectDeepText(mainRoot);
  if (bodyText.length < 300 && mainRoot !== document.body && document.body) {
    bodyText = collectDeepText(document.body);
  }

  // Strip our own overlay text if accidentally included at root
  const normalized = bodyText.replace(/\n{3,}/g, "\n\n").trim();
  if (!normalized && !selection) {
    return {
      ok: false,
      url,
      title,
      error: "Не удалось извлечь текст со страницы."
    };
  }

  const clipped = normalized.slice(0, maxChars);
  return {
    ok: true,
    url,
    title,
    description,
    headings,
    selection,
    totalChars: normalized.length,
    truncated: normalized.length > clipped.length,
    text: clipped
  };
}
