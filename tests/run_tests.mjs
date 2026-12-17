import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { PROVIDERS, getProviderById, tabMatchesProvider, normalizeHttpUrl } from "../src/providers.js";
import { splitTextIntoChunks, buildContextPrompt } from "../src/prompt-builder.js";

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

test("splitTextIntoChunks and buildContextPrompt handle long transcripts cleanly", () => {
  const longText = Array.from({ length: 120 }, (_, i) => `Строка ${i}: важный фрагмент лекции про архитектуру.`).join("\n");
  const chunks = splitTextIntoChunks(longText, 2200);
  assert.ok(chunks.length >= 2);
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
  assert.match(built.prompt, /Сделай саммари/);
});

test("markdown-dom.js sanitizes URLs and renders safe DOM nodes without innerHTML", () => {
  const code = fs.readFileSync(path.join(ROOT, "src/markdown-dom.js"), "utf8");
  function makeNode(tag) {
    return {
      tagName: tag.toUpperCase(),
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
  api.renderMarkdownInto(
    container,
    "## Итоги\n- Пункт с **жирным** и [безопасной](https://example.com) и [xss](javascript:alert(1))\n```js\nconst x = 1;\n```"
  );
  const renderedText = container.textContent;
  assert.match(renderedText, /Итоги/);
  assert.match(renderedText, /безопасной/);
  assert.match(renderedText, /const x = 1;/);
  const flattened = JSON.stringify(container);
  assert.ok(!flattened.includes('"href":"javascript:'));
});
