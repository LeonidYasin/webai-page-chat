/**
 * Context chunking and prompt assembly helpers (pure functions, unit-tested).
 */

export function splitTextIntoChunks(text, maxChunkChars = 28000) {
  const clean = String(text || "").trim();
  const limit = Math.max(2000, Number(maxChunkChars) || 28000);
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
  maxPromptChars = 28000,
  systemInstruction = ""
}) {
  const question = String(userPrompt || "").trim();
  const prefix = String(systemInstruction || "").trim();

  if (contextMode === "none" || !context || !context.text) {
    return {
      prompt: prefix ? `${prefix}\n\n${question}` : question,
      totalChunks: 0,
      chunkIndex: 0
    };
  }

  const overhead = 900 + question.length + prefix.length;
  const available = Math.max(3000, Number(maxPromptChars || 28000) - overhead);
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
