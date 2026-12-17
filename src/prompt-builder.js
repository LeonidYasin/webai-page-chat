/**
 * Context chunking, Map-Reduce full summary builders, Agent/MCP prompt assembly,
 * tool-call parsing, and TTS text normalization (pure functions, unit-tested).
 */

export function splitTextIntoChunks(text, maxChunkChars = 40000) {
  const clean = String(text || "").trim();
  const limit = Math.max(2000, Number(maxChunkChars) || 40000);
  if (!clean) return [];
  if (clean.length <= limit) return [clean];

  const chunks = [];
  let cursor = 0;
  while (cursor < clean.length) {
    let end = Math.min(cursor + limit, clean.length);
    if (end < clean.length) {
      const slice = clean.slice(cursor, end);
      const breakAt = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(". "), slice.lastIndexOf(" "));
      if (breakAt > limit * 0.65) {
        end = cursor + breakAt + 1;
      }
    }
    const piece = clean.slice(cursor, end).trim();
    if (piece) chunks.push(piece);
    cursor = end;
  }
  return chunks;
}

export function buildContextPrompt({
  userPrompt,
  context,
  contextMode = "auto",
  chunkIndex = 0,
  maxPromptChars = 40000,
  systemInstruction = "",
  attachedContextAsFile = false
}) {
  const question = String(userPrompt || "").trim();
  const prefix = String(systemInstruction || "").trim();

  if (attachedContextAsFile) {
    const blocks = [];
    if (prefix) blocks.push(prefix);
    if (context?.title || context?.url) {
      blocks.push(
        [
          "Полный текст контекста прикреплён к сообщению файлом.",
          context.title ? `Название: ${context.title}` : "",
          context.url ? `URL: ${context.url}` : ""
        ]
          .filter(Boolean)
          .join("\n")
      );
    }
    blocks.push(question);
    return {
      prompt: blocks.join("\n\n"),
      totalChunks: 1,
      chunkIndex: 0
    };
  }

  if (contextMode === "none" || !context || !context.text) {
    return {
      prompt: prefix ? `${prefix}\n\n${question}` : question,
      totalChunks: 0,
      chunkIndex: 0
    };
  }

  const overhead = 900 + question.length + prefix.length;
  const available = Math.max(3000, Number(maxPromptChars || 40000) - overhead);
  const chunks = splitTextIntoChunks(context.text, available);
  const safeIdx = Math.min(Math.max(0, Number(chunkIndex) || 0), Math.max(0, chunks.length - 1));
  const body = chunks[safeIdx] || "";

  const kindLabel =
    context.kind === "youtube_transcript"
      ? "Транскрипт YouTube-видео"
      : context.kind === "selection"
        ? "Выделенный фрагмент страницы"
        : "Содержимое веб-страницы";

  const partLabel = chunks.length > 1 ? ` (часть ${safeIdx + 1} из ${chunks.length})` : "";
  const headerLines = [
    `${kindLabel}${partLabel}:`,
    context.title ? `Название: ${context.title}` : "",
    context.url ? `URL: ${context.url}` : "",
    context.language ? `Язык: ${context.language}` : ""
  ].filter(Boolean);

  const blocks = [];
  if (prefix) blocks.push(prefix);
  blocks.push(headerLines.join("\n"));
  blocks.push(`<<<CONTEXT\n${body}\nCONTEXT>>>`);
  blocks.push(`Задача / вопрос пользователя:\n${question}`);

  return {
    prompt: blocks.join("\n\n"),
    totalChunks: chunks.length,
    chunkIndex: safeIdx
  };
}

export function buildMapReducePrompts({
  context,
  userPrompt = "Сделай подробное структурированное резюме всего материала с главными выводами и таймкодами (если есть).",
  maxPromptChars = 40000,
  systemInstruction = ""
}) {
  if (!context || !context.text) {
    return { mapPrompts: [], reducePrompt: "" };
  }
  const available = Math.max(3000, Number(maxPromptChars || 40000) - 1100);
  const chunks = splitTextIntoChunks(context.text, available);
  if (chunks.length <= 1) {
    const single = buildContextPrompt({
      userPrompt,
      context,
      contextMode: context.kind === "youtube_transcript" ? "youtube" : "page",
      chunkIndex: 0,
      maxPromptChars,
      systemInstruction
    });
    return { mapPrompts: [single.prompt], reducePrompt: "" };
  }

  const meta = [
    context.title ? `Название: ${context.title}` : "",
    context.url ? `URL: ${context.url}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  const mapPrompts = chunks.map((chunk, idx) => {
    const lines = [];
    if (idx === 0 && systemInstruction.trim()) lines.push(systemInstruction.trim());
    if (idx === 0 && meta) lines.push(meta);
    lines.push(
      `Это фрагмент ${idx + 1} из ${chunks.length} одного большого материала. Кратко выпиши ключевые тезисы, факты, аргументы и таймкоды (если есть) только из этого фрагмента. Финальный общий итог пока НЕ пиши — я пришлю остальные части.`
    );
    lines.push(`<<<PART_${idx + 1}_OF_${chunks.length}\n${chunk}\nPART_${idx + 1}>>>`);
    return lines.join("\n\n");
  });

  const reducePrompt = [
    `Все ${chunks.length} частей материала переданы выше.`,
    `Теперь объедини разборы всех частей в ЕДИНОЕ цельное резюме всего материала без повторов и с учётом исходной задачи:`,
    userPrompt
  ].join("\n\n");

  return { mapPrompts, reducePrompt };
}

export function buildAgentSystemPrompt(tools = [], baseInstruction = "") {
  const activeTools = (tools || []).filter((t) => t && t.name);
  if (activeTools.length === 0) return String(baseInstruction || "").trim();

  const toolLines = activeTools.map((t) => {
    const schemaStr = t.inputSchema ? JSON.stringify(t.inputSchema) : "{}";
    return `- ${t.name}: ${t.description || "инструмент"} | args: ${schemaStr}`;
  });

  return [
    String(baseInstruction || "").trim(),
    "У тебя подключены инструменты (MCP / браузер). Если для точного ответа нужно вызвать инструмент, верни СТРОГО блок следующего вида (можно несколько блоков подряд, если нужны параллельные вызовы) и дождись результата:",
    '<tool_call>{"name": "tool_name", "arguments": {"param": "value"}}</tool_call>',
    "Если инструменты больше не нужны, дай обычный итоговый ответ пользователю с markdown-форматированием.",
    "Доступные инструменты:",
    ...toolLines
  ]
    .filter(Boolean)
    .join("\n");
}

export function parseToolCallsFromText(rawText) {
  const cleaned = String(rawText || "")
    // Remove DeepSeek-R1 thinking blocks so internal thoughts never trigger tool calls
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();

  const calls = [];
  const tagRe = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let match;
  while ((match = tagRe.exec(cleaned)) !== null) {
    const parsed = tryParseToolJson(match[1]);
    if (parsed) calls.push(parsed);
  }

  if (calls.length === 0) {
    const fenceRe = /```(?:tool_call|json)\s*\n([\s\S]*?)\n```/gi;
    while ((match = fenceRe.exec(cleaned)) !== null) {
      const parsed = tryParseToolJson(match[1]);
      if (parsed && parsed.name) calls.push(parsed);
    }
  }
  return calls;
}

function tryParseToolJson(candidate) {
  try {
    const obj = JSON.parse(String(candidate || "").trim());
    if (obj && typeof obj.name === "string" && obj.name.trim()) {
      return {
        name: obj.name.trim(),
        arguments: obj.arguments && typeof obj.arguments === "object" ? obj.arguments : {}
      };
    }
  } catch (_) {}
  return null;
}

export function stripMarkdownForTts(markdownText) {
  return String(markdownText || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, " ")
    .replace(/```[\s\S]*?```/g, " блок кода опущен. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*•>]\s+/gm, "")
    .replace(/^\s*\|?[-:| ]+\|?\s*$/gm, "")
    .replace(/\|/g, ", ")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\n{2,}/g, ". ")
    .replace(/\s+/g, " ")
    .trim();
}
