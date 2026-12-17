/**
 * Safe DOM-only Markdown renderer (zero innerHTML / zero XSS).
 * Supports headings (h2-h4), bold, italic, inline code, links, fenced code,
 * lists, blockquotes, horizontal rules, GFM tables, and <think> reasoning blocks.
 */
(function (root) {
  "use strict";

  function sanitizeUrl(rawUrl) {
    const raw = String(rawUrl || "").trim();
    if (!raw) return "";
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.toString();
      }
    } catch (_) {}
    return "";
  }

  function appendInlineMarkdown(parent, text) {
    const str = String(text || "");
    const tokenRe = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g;
    let lastIdx = 0;
    let match;

    while ((match = tokenRe.exec(str)) !== null) {
      if (match.index > lastIdx) {
        parent.appendChild(document.createTextNode(str.slice(lastIdx, match.index)));
      }
      const token = match[0];
      if ((token.startsWith("**") && token.endsWith("**")) || (token.startsWith("__") && token.endsWith("__"))) {
        const strong = document.createElement("strong");
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      } else if (token.startsWith("`") && token.endsWith("`")) {
        const code = document.createElement("code");
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      } else if (token.startsWith("[")) {
        const closeBracket = token.indexOf("](");
        const label = token.slice(1, closeBracket);
        const href = sanitizeUrl(token.slice(closeBracket + 2, -1));
        if (href) {
          const a = document.createElement("a");
          a.href = href;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = label;
          parent.appendChild(a);
        } else {
          parent.appendChild(document.createTextNode(token));
        }
      } else if (token.startsWith("*") && token.endsWith("*")) {
        const em = document.createElement("em");
        em.textContent = token.slice(1, -1);
        parent.appendChild(em);
      } else {
        parent.appendChild(document.createTextNode(token));
      }
      lastIdx = tokenRe.lastIndex;
    }

    if (lastIdx < str.length) {
      parent.appendChild(document.createTextNode(str.slice(lastIdx)));
    }
  }

  function parseTableRow(line) {
    return line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
  }

  function isTableSeparator(line) {
    return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
  }

  function renderMarkdownBlocks(fragment, rawBlockText) {
    const lines = String(rawBlockText || "").split("\n");
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block ```lang
      if (line.trimStart().startsWith("```")) {
        const lang = line.trimStart().slice(3).trim();
        const codeLines = [];
        i += 1;
        while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;

        const pre = document.createElement("pre");
        pre.setAttribute("role", "region");
        pre.setAttribute("tabindex", "0");
        pre.setAttribute("aria-label", lang ? `Код (${lang})` : "Блок кода");
        const code = document.createElement("code");
        if (lang) code.className = `language-${lang.replace(/[^a-z0-9_-]/gi, "")}`;
        code.textContent = codeLines.join("\n");
        pre.appendChild(code);
        fragment.appendChild(pre);
        continue;
      }

      // Horizontal rule
      if (/^\s*([-*_]){3,}\s*$/.test(line)) {
        fragment.appendChild(document.createElement("hr"));
        i += 1;
        continue;
      }

      // GFM Table
      if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = parseTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
          rows.push(parseTableRow(lines[i]));
          i += 1;
        }
        const wrap = document.createElement("div");
        wrap.className = "md-table-wrap";
        const table = document.createElement("table");
        const thead = document.createElement("thead");
        const headTr = document.createElement("tr");
        for (const hCell of headers) {
          const th = document.createElement("th");
          appendInlineMarkdown(th, hCell);
          headTr.appendChild(th);
        }
        thead.appendChild(headTr);
        table.appendChild(thead);

        if (rows.length > 0) {
          const tbody = document.createElement("tbody");
          for (const rCells of rows) {
            const tr = document.createElement("tr");
            for (let c = 0; c < headers.length; c++) {
              const td = document.createElement("td");
              appendInlineMarkdown(td, rCells[c] || "");
              tr.appendChild(td);
            }
            tbody.appendChild(tr);
          }
          table.appendChild(tbody);
        }
        wrap.appendChild(table);
        fragment.appendChild(wrap);
        continue;
      }

      // Heading # .. ####
      const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = Math.min(4, Math.max(2, headingMatch[1].length + 1));
        const h = document.createElement(`h${level}`);
        h.className = `md-h${headingMatch[1].length}`;
        appendInlineMarkdown(h, headingMatch[2].trim());
        fragment.appendChild(h);
        i += 1;
        continue;
      }

      // Unordered list
      if (/^\s*[-*•]\s+/.test(line)) {
        const ul = document.createElement("ul");
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInlineMarkdown(li, lines[i].replace(/^\s*[-*•]\s+/, ""));
          ul.appendChild(li);
          i += 1;
        }
        fragment.appendChild(ul);
        continue;
      }

      // Ordered list
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const ol = document.createElement("ol");
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInlineMarkdown(li, lines[i].replace(/^\s*\d+[.)]\s+/, ""));
          ol.appendChild(li);
          i += 1;
        }
        fragment.appendChild(ol);
        continue;
      }

      // Blockquote
      if (line.trimStart().startsWith("> ")) {
        const bq = document.createElement("blockquote");
        const quoteLines = [];
        while (i < lines.length && lines[i].trimStart().startsWith("> ")) {
          quoteLines.push(lines[i].trimStart().slice(2));
          i += 1;
        }
        appendInlineMarkdown(bq, quoteLines.join("\n"));
        fragment.appendChild(bq);
        continue;
      }

      if (!line.trim()) {
        i += 1;
        continue;
      }

      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trimStart().startsWith("```") &&
        !/^\s*([-*_]){3,}\s*$/.test(lines[i]) &&
        !/^(#{1,4})\s+/.test(lines[i]) &&
        !/^\s*[-*•]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !lines[i].trimStart().startsWith("> ") &&
        !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        paraLines.push(lines[i]);
        i += 1;
      }
      const p = document.createElement("p");
      appendInlineMarkdown(p, paraLines.join("\n"));
      fragment.appendChild(p);
    }
  }

  function renderMarkdownInto(container, markdownText) {
    if (!container) return;
    const text = String(markdownText || "").replace(/\r\n/g, "\n");
    const fragment = document.createDocumentFragment();

    // Separate <think>...</think> blocks cleanly
    const thinkRe = /<think>([\s\S]*?)<\/think>/gi;
    let last = 0;
    let match;
    while ((match = thinkRe.exec(text)) !== null) {
      if (match.index > last) {
        renderMarkdownBlocks(fragment, text.slice(last, match.index));
      }
      const thinkBody = match[1].trim();
      if (thinkBody) {
        const details = document.createElement("details");
        details.className = "md-think";
        const summary = document.createElement("summary");
        summary.textContent = "💭 Рассуждения модели";
        const body = document.createElement("div");
        body.className = "md-think-body";
        renderMarkdownBlocks(body, thinkBody);
        details.appendChild(summary);
        details.appendChild(body);
        fragment.appendChild(details);
      }
      last = thinkRe.lastIndex;
    }

    if (last < text.length) {
      renderMarkdownBlocks(fragment, text.slice(last));
    }

    container.replaceChildren(fragment);
  }

  function stripMarkdownForTts(markdownText) {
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
      .replace(/__([^_]+)__/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/\n{2,}/g, ". ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function pickBestTtsVoice(voices, langPrefix = "ru", preferredVoiceURI = "auto") {
    const list = Array.isArray(voices) ? voices : [];
    if (list.length === 0) return null;
    if (preferredVoiceURI && preferredVoiceURI !== "auto") {
      const exact = list.find((v) => v.voiceURI === preferredVoiceURI || v.name === preferredVoiceURI);
      if (exact) return exact;
    }
    const langLow = String(langPrefix || "ru").toLowerCase().slice(0, 2);
    const matching = list.filter((v) => (v.lang || "").toLowerCase().startsWith(langLow));
    const pool = matching.length > 0 ? matching : list;

    function scoreVoice(v) {
      const name = `${v.name || ""} ${v.voiceURI || ""}`.toLowerCase();
      let score = 0;
      if ((v.lang || "").toLowerCase().startsWith(langLow)) score += 100;
      if (name.includes("natural") || name.includes("neural") || name.includes("online")) score += 80;
      if (name.includes("google")) score += 60;
      if (name.includes("microsoft") && (name.includes("dmitry") || name.includes("svetlana") || name.includes("irina") || name.includes("pavel") || name.includes("dariya"))) score += 55;
      if (v.localService === false) score += 25;
      if (name.includes("espeak") || name.includes("festival")) score -= 80;
      if (v.default) score += 10;
      return score;
    }

    return [...pool].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || null;
  }

  function splitTextForTtsSentences(plainText, maxPartChars = 220) {
    const clean = String(plainText || "").replace(/\s+/g, " ").trim();
    if (!clean) return [];
    const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
    const parts = [];
    let current = "";
    for (const rawS of sentences) {
      const s = rawS.trim();
      if (!s) continue;
      if (current && current.length + 1 + s.length > maxPartChars) {
        parts.push(current);
        current = s;
      } else {
        current = current ? `${current} ${s}` : s;
      }
    }
    if (current) parts.push(current);
    return parts;
  }

  root.__WebAiMarkdown = {
    sanitizeUrl,
    renderMarkdownInto,
    stripMarkdownForTts,
    pickBestTtsVoice,
    splitTextForTtsSentences
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
