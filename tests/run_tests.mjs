import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { PROVIDERS, getProviderById, tabMatchesProvider, normalizeHttpUrl } from "../src/providers.js";
import { domExtractYouTubeTranscript, domExtractSocialVideoCaptions, domExtractDownloadableVideoUrl } from "../src/extractors.js";
import { domReadAssistantProgress } from "../src/webai-driver.js";
import {
  splitTextIntoChunks,
  buildContextPrompt,
  buildMapReducePrompts,
  buildAgentSystemPrompt,
  parseToolCallsFromText,
  stripMarkdownForTts
} from "../src/prompt-builder.js";
import { parseMcpImportInput, executeBuiltinTool } from "../src/mcp-client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `Invalid PNG signature in ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}

test("manifest.json is valid MV3 with matching icons and sidePanel action", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, "1.2.2");
  assert.ok(!manifest.action?.default_popup, "action.default_popup must be omitted so chrome.action.onClicked fires");
  assert.ok(manifest.side_panel?.default_path);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.side_panel.default_path)));
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));

  for (const [sizeStr, relPath] of Object.entries(manifest.icons)) {
    const abs = path.join(ROOT, relPath);
    assert.ok(fs.existsSync(abs), `Missing icon ${relPath}`);
    const dims = readPngDimensions(abs);
    const expected = Number(sizeStr);
    assert.equal(dims.width, expected);
    assert.equal(dims.height, expected);
  }
});

test("providers registry includes DeepSeek, Claude, ChatGPT, Qwen, Gemini, Grok, custom_web, and api_custom", () => {
  const ids = PROVIDERS.map((p) => p.id);
  for (const required of ["deepseek", "claude", "chatgpt", "qwen", "gemini", "grok", "custom_web", "api_custom"]) {
    assert.ok(ids.includes(required), `Missing provider ${required}`);
  }

  assert.equal(tabMatchesProvider("https://chat.deepseek.com/a/chat/s/123", getProviderById("deepseek")), true);
  assert.equal(tabMatchesProvider("https://claude.ai/chat/abc", getProviderById("claude")), true);
  assert.equal(tabMatchesProvider("https://chatgpt.com/c/xyz", getProviderById("chatgpt")), true);
  assert.equal(tabMatchesProvider("https://chat.qwen.ai/", getProviderById("qwen")), true);
  assert.equal(tabMatchesProvider("https://gemini.google.com/app", getProviderById("gemini")), true);

  assert.equal(normalizeHttpUrl("javascript:alert(1)"), "");
  const custom = getProviderById("custom_web", "https://www.perplexity.ai/search/123");
  assert.equal(custom.urlMatchPrefixes[0], "https://www.perplexity.ai/");
});

test("splitTextIntoChunks, buildContextPrompt, and buildMapReducePrompts handle long transcripts", () => {
  const longText = Array.from({ length: 140 }, (_, i) => `Строка ${i}: важный фрагмент лекции про архитектуру.`).join("\n");
  const chunks = splitTextIntoChunks(longText, 2200);
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every((c) => c.length <= 2200));

  const built = buildContextPrompt({
    userPrompt: "Сделай саммари",
    context: {
      kind: "youtube_transcript",
      title: "Лекция по AI",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      language: "ru",
      text: longText
    },
    contextMode: "youtube",
    chunkIndex: 1,
    maxPromptChars: 3500,
    systemInstruction: "Отвечай кратко"
  });

  assert.ok(built.totalChunks >= 2);
  assert.equal(built.chunkIndex, 1);
  assert.match(built.prompt, /Транскрипт YouTube-видео \(часть 2 из/);

  const fileAttached = buildContextPrompt({
    userPrompt: "Разбери прикреплённый файл",
    context: { title: "Видео", url: "https://youtube.com/watch?v=1", text: longText },
    attachedContextAsFile: true
  });
  assert.match(fileAttached.prompt, /прикреплён к сообщению файлом/);
  assert.ok(!fileAttached.prompt.includes("<<<CONTEXT"));

  const mr = buildMapReducePrompts({
    context: { title: "Длинное видео", url: "https://youtube.com/watch?v=1", text: longText },
    maxPromptChars: 3600
  });
  assert.ok(mr.mapPrompts.length >= 3);
  assert.match(mr.reducePrompt, /объедини разборы всех частей/i);
});

test("agent prompt builder, <think>-safe tool parser, and MCP config importer work accurately", async () => {
  const sys = buildAgentSystemPrompt(
    [{ name: "search_context", description: "Поиск", inputSchema: { type: "object" } }],
    "Будь точным."
  );
  assert.match(sys, /<tool_call>/);
  assert.match(sys, /search_context/);

  const modelOut = `
    <think>Возможно стоит вызвать <tool_call>{"name":"fake_thought_tool","arguments":{}}</tool_call></think>
    Сейчас найду нужный таймкод:
    <tool_call>{"name": "search_context", "arguments": {"query": "таймкод"}}</tool_call>
  `;
  const calls = parseToolCallsFromText(modelOut);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "search_context");
  assert.equal(calls[0].arguments.query, "таймкод");

  const fromUrl = parseMcpImportInput("http://127.0.0.1:8775/mcp");
  assert.equal(fromUrl.url, "http://127.0.0.1:8775/mcp");

  const fromJson = parseMcpImportInput('{"mcpServers":{"tunxbox":{"url":"http://127.0.0.1:8766/mcp","headers":{"Authorization":"Bearer abc"}}}}');
  assert.equal(fromJson.name, "tunxbox");
  assert.equal(fromJson.headers.Authorization, "Bearer abc");

  const fromCurl = parseMcpImportInput('curl -X POST "https://mcp.example.com/sse" -H "Authorization: Bearer tok123"');
  assert.equal(fromCurl.url, "https://mcp.example.com/sse");
  assert.equal(fromCurl.headers.Authorization, "Bearer tok123");

  const searchRes = await executeBuiltinTool(
    "search_context",
    { query: "нейросеть" },
    { cachedContext: { text: "[00:10] Введение\n[01:20] Как работает нейросеть на практике\n[02:00] Итог" }, maxPromptChars: 20000 }
  );
  assert.equal(searchRes.ok, true);
  assert.equal(searchRes.matchCount, 1);
  assert.match(searchRes.matches[0], /01:20/);
});

test("markdown-dom.js renders bold, tables, <think>, sanitizes URLs, and strips markdown for TTS", () => {
  const code = fs.readFileSync(path.join(ROOT, "src/markdown-dom.js"), "utf8");
  function makeNode(tag) {
    return {
      tagName: tag.toUpperCase(),
      className: "",
      attrs: {},
      children: [],
      _text: "",
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      appendChild(c) {
        this.children.push(c);
      },
      replaceChildren(...nodes) {
        this.children = nodes;
      },
      set textContent(v) {
        this._text = String(v);
      },
      get textContent() {
        return this._text || this.children.map((c) => c.textContent ?? c.data ?? "").join("");
      }
    };
  }
  const fakeDoc = {
    createElement: (tag) => makeNode(tag),
    createTextNode: (txt) => ({ nodeType: 3, data: String(txt), textContent: String(txt) }),
    createDocumentFragment: () => makeNode("#fragment")
  };
  const sandbox = { document: fakeDoc, URL };
  vm.runInNewContext(code, sandbox);

  const api = sandbox.__WebAiMarkdown;
  assert.equal(api.sanitizeUrl("javascript:alert(1)"), "");
  assert.equal(api.sanitizeUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");

  const container = makeNode("div");
  const sampleMd = [
    "<think>внутренняя мысль</think>",
    "## Итоги",
    "- Пункт с **жирным** и [безопасной](https://example.com) и [xss](javascript:alert(1))",
    "| Модель | Скорость |",
    "| --- | --- |",
    "| DeepSeek | Быстро |",
    "```js",
    "const x = 1;",
    "```"
  ].join("\n");

  api.renderMarkdownInto(container, sampleMd);
  const serialized = JSON.stringify(container);
  assert.ok(serialized.includes('"tagName":"TABLE"'));
  assert.ok(serialized.includes('"tagName":"STRONG"'));
  assert.ok(serialized.includes('"tagName":"DETAILS"'));
  assert.ok(!serialized.includes('"href":"javascript:'));

  const ttsText = stripMarkdownForTts(sampleMd);
  assert.ok(!ttsText.includes("внутренняя мысль"));
  assert.ok(!ttsText.includes("**"));
  assert.match(ttsText, /Пункт с жирным/);

  const best = api.pickBestTtsVoice(
    [
      { name: "eSpeak Russian", voiceURI: "espeak-ru", lang: "ru-RU", localService: true },
      { name: "Microsoft Dmitry Online (Natural) - Russian", voiceURI: "ms-dmitry", lang: "ru-RU", localService: false },
      { name: "Google US English", voiceURI: "g-en", lang: "en-US", localService: false }
    ],
    "ru",
    "auto"
  );
  assert.equal(best.voiceURI, "ms-dmitry");

  const manual = api.pickBestTtsVoice(
    [
      { name: "eSpeak Russian", voiceURI: "espeak-ru", lang: "ru-RU" },
      { name: "Google русский", voiceURI: "g-ru", lang: "ru-RU" }
    ],
    "ru",
    "espeak-ru"
  );
  assert.equal(manual.voiceURI, "espeak-ru");

  const chunksTts = api.splitTextForTtsSentences(
    "Первое предложение. Второе довольно длинное предложение для проверки разбиения! Третье предложение?",
    45
  );
  assert.ok(chunksTts.length >= 2);
});

test("domExtractYouTubeTranscript recovers fresh Shorts playerResponse on SPA navigation", async () => {
  const fnSource = domExtractYouTubeTranscript.toString();
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevFetch = globalThis.fetch;

  try {
    globalThis.window = {
      location: {
        href: "https://www.youtube.com/shorts/NEW_SHORTS_99",
        origin: "https://www.youtube.com",
        hostname: "www.youtube.com"
      },
      // Simulate stale SPA global from previous video
      ytInitialPlayerResponse: {
        videoDetails: { videoId: "OLD_VIDEO_11", title: "Old Video" },
        captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "ru", baseUrl: "/old" }] } }
      }
    };
    globalThis.document = {
      title: "Old Video - YouTube",
      documentElement: { lang: "ru" },
      querySelector: () => null,
      querySelectorAll: () => []
    };
    globalThis.fetch = async (url) => {
      if (url === "https://www.youtube.com/shorts/NEW_SHORTS_99") {
        const freshPr = JSON.stringify({
          videoDetails: { videoId: "NEW_SHORTS_99", title: "Fresh Shorts Clip" },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [{ languageCode: "ru", baseUrl: "/api/timedtext?v=NEW_SHORTS_99" }]
            }
          }
        });
        return { ok: true, text: async () => `<html><script>var ytInitialPlayerResponse = ${freshPr};</script></html>` };
      }
      if (url.includes("NEW_SHORTS_99") && url.includes("fmt=json3")) {
        return {
          ok: true,
          text: async () => JSON.stringify({ events: [{ tStartMs: 2000, segs: [{ utf8: "Свежий текст Shorts" }] }] })
        };
      }
      return { ok: false, text: async () => "" };
    };

    const runner = new Function(`return (${fnSource})`)();
    const res = await runner({ includeTimestamps: true });
    assert.equal(res.ok, true);
    assert.equal(res.videoId, "NEW_SHORTS_99");
    assert.equal(res.title, "Fresh Shorts Clip");
    assert.match(res.text, /\[00:02\] Свежий текст Shorts/);
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.fetch = prevFetch;
  }
});

test("domExtractSocialVideoCaptions parses WebVTT from embedded Reels/Facebook subtitle URI", async () => {
  const fnSource = domExtractSocialVideoCaptions.toString();
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevFetch = globalThis.fetch;

  try {
    globalThis.window = { location: { href: "https://www.facebook.com/reel/123456" } };
    globalThis.document = {
      title: "Demo Reel | Facebook",
      documentElement: { lang: "ru" },
      scripts: [
        {
          textContent: '{"video_subtitles_uri":"https:\\/\\/video.xx.fbcdn.net\\/subs.vtt?a=1\\u0026b=2"}'
        }
      ],
      querySelectorAll: () => []
    };
    globalThis.fetch = async (url) => {
      if (url === "https://video.xx.fbcdn.net/subs.vtt?a=1&b=2") {
        return {
          ok: true,
          text: async () => "WEBVTT\n\n00:01.000 --> 00:03.500\nПервая фраза рилса\n\n00:04.000 --> 00:06.000\nВторая фраза"
        };
      }
      return { ok: false, text: async () => "" };
    };

    const runner = new Function(`return (${fnSource})`)();
    const res = await runner({ includeTimestamps: true });
    assert.equal(res.ok, true);
    assert.equal(res.source, "embedded_caption_url");
    assert.match(res.text, /\[00:01\] Первая фраза рилса/);
    assert.match(res.text, /\[00:04\] Вторая фраза/);
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.fetch = prevFetch;
  }
});

test("domExtractDownloadableVideoUrl prioritizes Facebook HD MP4 and detects blob-only MSE streams", () => {
  const fnSource = domExtractDownloadableVideoUrl.toString();
  const prevDocument = globalThis.document;

  try {
    globalThis.document = {
      title: "AI Demo Reel | Facebook",
      scripts: [
        {
          textContent:
            '{"playable_url":"https:\\/\\/video.xx.fbcdn.net\\/sd.mp4?x=1\\u0026y=2","browser_native_hd_url":"https:\\/\\/video.xx.fbcdn.net\\/hd.mp4?x=1\\u0026y=2"}'
        }
      ],
      querySelectorAll: () => []
    };
    const runner = new Function(`return (${fnSource})`)();
    const hdRes = runner();
    assert.equal(hdRes.ok, true);
    assert.equal(hdRes.quality, "HD");
    assert.equal(hdRes.url, "https://video.xx.fbcdn.net/hd.mp4?x=1&y=2");
    assert.match(hdRes.filename, /\.mp4$/);

    // Blob-only DASH stream check
    globalThis.document = {
      title: "DASH Stream | Facebook",
      scripts: [],
      querySelectorAll: () => [{ currentSrc: "blob:https://www.facebook.com/abc", src: "" }]
    };
    const blobRes = runner();
    assert.equal(blobRes.ok, false);
    assert.match(blobRes.error, /DASH\/MSE/);
  } finally {
    globalThis.document = prevDocument;
  }
});

test("domReadAssistantProgress detects response when count < preCount after new chat and via promptNeedle fallback", () => {
  const fnSource = domReadAssistantProgress.toString();
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;

  try {
    globalThis.window = { getComputedStyle: () => ({ display: "block", visibility: "visible" }) };

    // Case 1: New chat switched after preCount=4 -> only 1 assistant block exists now
    const fakeNode = {
      nodeType: 1,
      tagName: "DIV",
      className: "ds-markdown",
      innerText: "Вот готовое резюме ролика.",
      textContent: "Вот готовое резюме ролика.",
      childNodes: [{ nodeType: 3, nodeValue: "Вот готовое резюме ролика." }],
      children: [],
      getAttribute: () => null,
      querySelector: () => null,
      closest: () => null,
      contains: () => false
    };
    globalThis.document = {
      querySelectorAll: (sel) => (sel === ".ds-markdown" ? [fakeNode] : []),
      querySelector: () => null
    };
    const runner = new Function(`return (${fnSource})`)();
    const res1 = runner(getProviderById("deepseek"), 4, "Старый ответ");
    assert.equal(res1.hasNewResponse, true);
    assert.match(res1.text, /Вот готовое резюме/);

    // Case 2: Selector missed class name, fallback finds response after promptNeedle in main text
    globalThis.document = {
      querySelectorAll: () => [],
      querySelector: (sel) =>
        sel === "main"
          ? {
              innerText: "Сделай краткое саммари этого видео\n\nГлавный вывод: архитектура стала проще и надёжнее."
            }
          : null
    };
    const res2 = runner(getProviderById("deepseek"), 0, "", "Сделай краткое саммари этого видео");
    assert.equal(res2.hasNewResponse, true);
    assert.match(res2.text, /Главный вывод: архитектура стала проще/);
  } finally {
    globalThis.document = prevDocument;
    globalThis.window = prevWindow;
  }
});
