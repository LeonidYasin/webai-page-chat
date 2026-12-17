/**
 * Lightweight MCP (Model Context Protocol) JSON-RPC 2.0 client for HTTP / Streamable-HTTP
 * and built-in zero-server browser tools.
 */

import { splitTextIntoChunks } from "./prompt-builder.js";
import { normalizeHttpUrl } from "./providers.js";

export const BUILTIN_TOOLS = [
  {
    name: "search_context",
    description: "Поиск фрагментов и таймкодов по полному кэшированному транскрипту YouTube или тексту страницы.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Ключевые слова или фраза для поиска" }
      },
      required: ["query"]
    }
  },
  {
    name: "read_context_chunk",
    description: "Прочитать указанную часть (1-based индекс) длинного транскрипта или страницы.",
    inputSchema: {
      type: "object",
      properties: {
        partIndex: { type: "integer", description: "Номер части, начиная с 1" }
      },
      required: ["partIndex"]
    }
  },
  {
    name: "fetch_url_text",
    description: "Загрузить текстовое содержимое внешней веб-страницы (HTTP/HTTPS) для анализа или фактчека.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Полный HTTP/HTTPS URL страницы" }
      },
      required: ["url"]
    }
  }
];

export function parseMcpImportInput(rawInput) {
  const txt = String(rawInput || "").trim();
  if (!txt) return null;

  // 1. Try JSON snippet ({ mcpServers: { ... } } or { url, headers })
  if (txt.startsWith("{")) {
    try {
      const obj = JSON.parse(txt);
      if (obj.mcpServers && typeof obj.mcpServers === "object") {
        const entries = Object.entries(obj.mcpServers);
        if (entries.length > 0) {
          const [name, cfg] = entries[0];
          const url = normalizeHttpUrl(cfg?.url || cfg?.serverUrl || "");
          if (url) {
            return {
              name,
              url,
              headers: cfg.headers && typeof cfg.headers === "object" ? cfg.headers : {}
            };
          }
        }
      }
      const directUrl = normalizeHttpUrl(obj.url || obj.serverUrl || "");
      if (directUrl) {
        return {
          name: obj.name || new URL(directUrl).hostname,
          url: directUrl,
          headers: obj.headers && typeof obj.headers === "object" ? obj.headers : {}
        };
      }
    } catch (_) {}
  }

  // 2. Try cURL snippet
  if (/^curl\s+/i.test(txt)) {
    const urlMatch = txt.match(/https?:\/\/[^\s"'\\]+/i);
    const url = normalizeHttpUrl(urlMatch ? urlMatch[0] : "");
    if (!url) return null;
    const headers = {};
    const hRe = /(?:-H|--header)\s+["']([^"']+)["']/gi;
    let hm;
    while ((hm = hRe.exec(txt)) !== null) {
      const colonIdx = hm[1].indexOf(":");
      if (colonIdx > 0) {
        const k = hm[1].slice(0, colonIdx).trim();
        const v = hm[1].slice(colonIdx + 1).trim();
        if (k) headers[k] = v;
      }
    }
    return {
      name: new URL(url).hostname,
      url,
      headers
    };
  }

  // 3. Plain URL
  const plainUrl = normalizeHttpUrl(txt);
  if (plainUrl) {
    return {
      name: new URL(plainUrl).hostname,
      url: plainUrl,
      headers: {}
    };
  }
  return null;
}

function parseSseOrJson(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch (_) {}
  }
  // Streamable HTTP / SSE payload: grab last JSON data line
  let lastParsed = null;
  for (const line of trimmed.split("\n")) {
    const l = line.trim();
    if (!l.startsWith("data:")) continue;
    const body = l.slice(5).trim();
    if (!body || body === "[DONE]") continue;
    try {
      lastParsed = JSON.parse(body);
    } catch (_) {}
  }
  return lastParsed;
}

export async function callMcpJsonRpc(server, method, params = {}, timeoutMs = 15000) {
  const url = normalizeHttpUrl(server?.url);
  if (!url) throw new Error("Некорректный URL MCP-сервера.");

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...(server.headers && typeof server.headers === "object" ? server.headers : {})
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method,
        params
      }),
      signal: ctrl.signal
    });
    const raw = await resp.text();
    if (!resp.ok) {
      throw new Error(`MCP HTTP ${resp.status}: ${raw.slice(0, 180)}`);
    }
    const parsed = parseSseOrJson(raw);
    if (!parsed) {
      throw new Error("Не удалось разобрать JSON-RPC ответ MCP-сервера.");
    }
    if (parsed.error) {
      throw new Error(parsed.error.message || JSON.stringify(parsed.error));
    }
    return parsed.result ?? parsed;
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverMcpTools(server) {
  // Send initialize best-effort, then tools/list
  try {
    await callMcpJsonRpc(
      server,
      "initialize",
      {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "webai-page-chat", version: "1.1.0" }
      },
      8000
    );
  } catch (_) {}
  const listRes = await callMcpJsonRpc(server, "tools/list", {}, 12000);
  const tools = Array.isArray(listRes?.tools) ? listRes.tools : [];
  return tools.map((t) => ({
    name: String(t.name || "").trim(),
    description: String(t.description || ""),
    inputSchema: t.inputSchema || { type: "object", properties: {} },
    serverId: server.id
  }));
}

export async function executeBuiltinTool(name, args = {}, { cachedContext, maxPromptChars }) {
  if (name === "search_context") {
    const text = cachedContext?.text || "";
    if (!text) return { ok: false, error: "Контекст страницы/видео сейчас пуст." };
    const q = String(args.query || "").trim().toLowerCase();
    if (!q) return { ok: false, error: "Не указан параметр query." };
    const lines = text.split("\n");
    const hits = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        const snippet = lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 3)).join(" ");
        hits.push(snippet.slice(0, 320));
        if (hits.length >= 8) break;
      }
    }
    if (hits.length === 0) {
      return { ok: true, matches: [], note: "Точных совпадений не найдено; попробуй другое ключевое слово или read_context_chunk." };
    }
    return { ok: true, matchCount: hits.length, matches: hits };
  }

  if (name === "read_context_chunk") {
    const text = cachedContext?.text || "";
    if (!text) return { ok: false, error: "Контекст страницы/видео сейчас пуст." };
    const chunks = splitTextIntoChunks(text, Math.max(4000, Number(maxPromptChars || 40000) - 1200));
    const partIndex = Math.max(1, Math.min(chunks.length, Number(args.partIndex) || 1));
    return {
      ok: true,
      partIndex,
      totalParts: chunks.length,
      text: chunks[partIndex - 1] || ""
    };
  }

  if (name === "fetch_url_text") {
    const url = normalizeHttpUrl(args.url);
    if (!url) return { ok: false, error: "Допустимы только http:// и https:// ссылки." };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      const html = await resp.text();
      const plain = html
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return { ok: resp.ok, status: resp.status, url, text: plain.slice(0, 12000) };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}
