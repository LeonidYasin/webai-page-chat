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
  const prevSaved = window.__webaiLastYtState || null;
  const stalePrevDomText =
    prevSaved && prevSaved.videoId && videoId && prevSaved.videoId !== videoId ? prevSaved.text || "" : "";

  let fullText = "";
  let segmentCount = 0;
  let source = "";
  let language = document.documentElement.lang || "";
  let resolvedTitle = "";
  let cachedPageHtml = "";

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
          cachedPageHtml = await htmlResp.text();
          const parsedPr =
            extractJsonAfterMarker(cachedPageHtml, "ytInitialPlayerResponse = ") ||
            extractJsonAfterMarker(cachedPageHtml, "var ytInitialPlayerResponse = ");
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

  // 1b. Try YouTube internal youtubei/v1/get_transcript endpoint for exact current videoId
  if (!fullText && videoId && window.location.hostname.includes("youtube.com")) {
    try {
      const apiKey = window.ytcfg?.get?.("INNERTUBE_API_KEY") || "";
      const ytCtx = window.ytcfg?.get?.("INNERTUBE_CONTEXT") || null;
      if (apiKey && ytCtx) {
        if (!cachedPageHtml) {
          const r = await fetch(window.location.href, { credentials: "same-origin" }).catch(() => null);
          if (r && r.ok) cachedPageHtml = await r.text();
        }
        const paramMatch = cachedPageHtml.match(/"getTranscriptEndpoint"\s*:\s*\{\s*"params"\s*:\s*"([^"]+)"/);
        const trParams = paramMatch ? paramMatch[1] : "";
        if (trParams) {
          const trResp = await fetch(`/youtubei/v1/get_transcript?key=${encodeURIComponent(apiKey)}`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ context: ytCtx, params: trParams })
          });
          if (trResp.ok) {
            const trJson = await trResp.json();
            const segList =
              trJson?.actions?.[0]?.updateEngagementPanelAction?.content?.transcriptRenderer?.content?.transcriptSearchPanelRenderer?.body?.transcriptSegmentListRenderer?.initialSegments ||
              [];
            const parts = [];
            for (const item of segList) {
              const seg = item?.transcriptSegmentRenderer;
              if (!seg) continue;
              const txt = (seg.snippet?.runs || []).map((r) => r.text || "").join("").replace(/\s+/g, " ").trim();
              if (!txt) continue;
              const ts = (seg.startTimeText?.simpleText || "").trim();
              parts.push(includeTimestamps && ts ? `[${ts}] ${txt}` : txt);
            }
            if (parts.length > 0) {
              fullText = parts.join(includeTimestamps ? "\n" : " ");
              segmentCount = parts.length;
              source = "youtubei_get_transcript";
            }
          }
        }
      }
    } catch (_) {}
  }

  // 2. Fallback to DOM transcript panel (reject stale segments from previous SPA video!)
  if (!fullText) {
    const existing = collectDomSegments();
    if (existing.text && existing.text !== stalePrevDomText) {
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
        for (let i = 0; i < 16; i++) {
          await sleep(320);
          const got = collectDomSegments();
          if (got.text && got.text !== stalePrevDomText) {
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

  try {
    window.__webaiLastYtState = { videoId, text: fullText };
  } catch (_) {}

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

export async function domExtractSocialVideoCaptions(options = {}) {
  const includeTimestamps = options.includeTimestamps !== false;
  const maxChars = Math.max(2000, Number(options.maxChars) || 300000);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function unescapeUrlStr(raw) {
    return String(raw || "")
      .replace(/\\\//g, "/")
      .replace(/\\u0026/gi, "&")
      .replace(/\\u0025/gi, "%")
      .replace(/\\u003d/gi, "=")
      .replace(/&amp;/g, "&")
      .trim();
  }

  function formatSec(totalSec) {
    const s = Math.max(0, Math.floor(Number(totalSec) || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  function parseVttOrSrt(raw, withTs) {
    const text = String(raw || "").replace(/\r\n/g, "\n").trim();
    if (!text) return { text: "", count: 0 };
    const lines = text.split("\n");
    const out = [];
    let currentTs = "";
    let lastLine = "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line === "WEBVTT" || line.startsWith("Kind:") || line.startsWith("Language:") || line.startsWith("NOTE")) {
        continue;
      }
      if (/^\d+$/.test(line)) continue;
      const tsMatch = line.match(/^(\d{1,2}:)?(\d{2}:\d{2})[.,]\d{3}\s*-->/);
      if (tsMatch) {
        currentTs = tsMatch[1] ? `${tsMatch[1]}${tsMatch[2]}` : tsMatch[2];
        continue;
      }
      const clean = line.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      if (!clean || clean === lastLine) continue;
      lastLine = clean;
      out.push(withTs && currentTs ? `[${currentTs}] ${clean}` : clean);
    }
    return {
      text: out.join(withTs ? "\n" : " "),
      count: out.length
    };
  }

  async function tryFetchCaptionUrl(url) {
    const cleanUrl = unescapeUrlStr(url);
    if (!/^https?:\/\//i.test(cleanUrl)) return "";
    for (const cred of ["same-origin", "omit"]) {
      try {
        const resp = await fetch(cleanUrl, { credentials: cred });
        if (resp.ok) {
          const txt = await resp.text();
          if (txt && txt.trim().length > 10) return txt;
        }
      } catch (_) {}
    }
    return "";
  }

  let fullText = "";
  let segmentCount = 0;
  let source = "";
  let language = document.documentElement.lang || "";

  // 1. Check HTML5 <video> textTracks & <track> elements
  const videos = Array.from(document.querySelectorAll("video"));
  for (const v of videos) {
    const tracks = Array.from(v.textTracks || []);
    for (const tr of tracks) {
      if (tr.kind && tr.kind !== "captions" && tr.kind !== "subtitles") continue;
      if (tr.mode === "disabled") {
        try {
          tr.mode = "hidden";
          await sleep(150);
        } catch (_) {}
      }
      const cues = Array.from(tr.cues || []);
      if (cues.length > 0) {
        const lines = [];
        let last = "";
        for (const c of cues) {
          const txt = String(c.text || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
          if (!txt || txt === last) continue;
          last = txt;
          lines.push(includeTimestamps ? `[${formatSec(c.startTime)}] ${txt}` : txt);
        }
        if (lines.length > 0) {
          fullText = lines.join(includeTimestamps ? "\n" : " ");
          segmentCount = lines.length;
          language = tr.language || language;
          source = "html5_textTracks";
          break;
        }
      }
    }
    if (fullText) break;

    const trackEls = Array.from(v.querySelectorAll('track[src]'));
    for (const el of trackEls) {
      const raw = await tryFetchCaptionUrl(el.src);
      const parsed = parseVttOrSrt(raw, includeTimestamps);
      if (parsed.text) {
        fullText = parsed.text;
        segmentCount = parsed.count;
        language = el.srclang || language;
        source = "html5_track_src";
        break;
      }
    }
    if (fullText) break;
  }

  // 2. Scan embedded JSON / scripts (Facebook, Instagram, TikTok, VK) for subtitle URLs
  if (!fullText) {
    const candidateUrls = [];
    const seenUrls = new Set();
    const keyPatterns = [
      /"(?:video_subtitles_uri|subtitles_url|captions_url|subtitle_url|webvtt_url|Url)"\s*:\s*"(https?:[^"]+)"/gi,
      /"(https?:[^"]+\.(?:vtt|srt)(?:\?[^"]*)?)"/gi
    ];

    for (const script of Array.from(document.scripts || [])) {
      const content = script.textContent || "";
      if (!content || content.length > 2500000) continue;
      if (
        !content.includes("subtitle") &&
        !content.includes("caption") &&
        !content.includes(".vtt") &&
        !content.includes(".srt")
      ) {
        continue;
      }
      for (const re of keyPatterns) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(content)) !== null) {
          const u = unescapeUrlStr(m[1]);
          if (u && !seenUrls.has(u)) {
            seenUrls.add(u);
            candidateUrls.push(u);
          }
          if (candidateUrls.length >= 8) break;
        }
      }
      if (candidateUrls.length >= 8) break;
    }

    for (const cu of candidateUrls) {
      const raw = await tryFetchCaptionUrl(cu);
      if (!raw) continue;
      const parsed = parseVttOrSrt(raw, includeTimestamps);
      if (parsed.text && parsed.text.length > 15) {
        fullText = parsed.text;
        segmentCount = parsed.count;
        source = "embedded_caption_url";
        break;
      }
    }
  }

  if (!fullText) {
    return {
      ok: false,
      url: window.location.href,
      title: document.title || "",
      error: "На этой странице не найдена отдельная дорожка субтитров (возможно, текст вшит в само видео)."
    };
  }

  const clipped = fullText.slice(0, maxChars);
  return {
    ok: true,
    url: window.location.href,
    title: document.title || "",
    source,
    language,
    segmentCount,
    totalChars: fullText.length,
    truncated: fullText.length > clipped.length,
    text: clipped
  };
}

export function domExtractDownloadableVideoUrl() {
  function unescapeUrlStr(raw) {
    return String(raw || "")
      .replace(/\\\//g, "/")
      .replace(/\\u0026/gi, "&")
      .replace(/\\u0025/gi, "%")
      .replace(/\\u003d/gi, "=")
      .replace(/&amp;/g, "&")
      .trim();
  }

  function makeSlug(rawTitle) {
    const clean = String(rawTitle || "video")
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    return `${clean || "facebook-video"}.mp4`;
  }

  const pageTitle = (document.title || "").replace(/\s*\|\s*Facebook$/i, "").trim();
  const candidates = [];

  // 1. Scan Facebook / Instagram / social JSON scripts for progressive MP4 URLs (HD prioritized)
  const prioritizedPatterns = [
    { quality: "HD", re: /"browser_native_hd_url"\s*:\s*"(https?:[^"]+)"/gi },
    { quality: "HD", re: /"playable_url_quality_hd"\s*:\s*"(https?:[^"]+)"/gi },
    { quality: "HD", re: /"hd_src_no_ratelimit"\s*:\s*"(https?:[^"]+)"/gi },
    { quality: "HD", re: /"hd_src"\s*:\s*"(https?:[^"]+)"/gi },
    { quality: "SD", re: /"browser_native_sd_url"\s*:\s*"(https?:[^"]+)"/gi },
    { quality: "SD", re: /"playable_url"\s*:\s*"(https?:[^"]+)"/gi },
    { quality: "SD", re: /"sd_src_no_ratelimit"\s*:\s*"(https?:[^"]+)"/gi },
    { quality: "SD", re: /"sd_src"\s*:\s*"(https?:[^"]+)"/gi },
    { quality: "MP4", re: /"video_url"\s*:\s*"(https?:[^"]+)"/gi }
  ];

  for (const script of Array.from(document.scripts || [])) {
    const content = script.textContent || "";
    if (!content || content.length > 3000000) continue;
    if (
      !content.includes("playable_url") &&
      !content.includes("browser_native_") &&
      !content.includes("hd_src") &&
      !content.includes("sd_src") &&
      !content.includes("video_url")
    ) {
      continue;
    }
    for (const pat of prioritizedPatterns) {
      pat.re.lastIndex = 0;
      let m;
      while ((m = pat.re.exec(content)) !== null) {
        const u = unescapeUrlStr(m[1]);
        if (/^https?:\/\//i.test(u) && !u.startsWith("blob:")) {
          candidates.push({ url: u, quality: pat.quality });
        }
      }
    }
  }

  // 2. Fallback: direct <video src> or <source src> (not blob:)
  let hasBlobVideo = false;
  for (const v of Array.from(document.querySelectorAll("video"))) {
    const src = v.currentSrc || v.src || v.querySelector("source[src]")?.src || "";
    if (src.startsWith("blob:")) {
      hasBlobVideo = true;
      continue;
    }
    if (/^https?:\/\//i.test(src)) {
      candidates.push({ url: src, quality: "DOM" });
    }
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      error: hasBlobVideo
        ? "Это видео использует раздельный поток DASH/MSE (blob:) без прямой MP4-ссылки — браузерное расширение не может склеить отдельные видео- и аудио-сегменты без локального ffmpeg/yt-dlp."
        : "На текущей странице не найдена прямая ссылка на видео (.mp4). Убедитесь, что видео открыто (или запущено воспроизведение)."
    };
  }

  const best = candidates.find((c) => c.quality === "HD") || candidates[0];
  return {
    ok: true,
    url: best.url,
    quality: best.quality,
    filename: makeSlug(pageTitle || "video"),
    title: pageTitle || "Видео"
  };
}
