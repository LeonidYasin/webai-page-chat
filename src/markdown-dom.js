/**
 * Safe DOM-only Markdown renderer (zero innerHTML / zero XSS).
 * Attached to globalThis.__WebAiMarkdown so both classic content scripts
 * and ES modules / sidepanel scripts can use the exact same implementation.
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
    const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g;
    let lastIdx = 0;
    let match;

    while ((match = tokenRe.exec(str)) !== null) {
      if (match.index > lastIdx) {
        parent.appendChild(document.createTextNode(str.slice(lastIdx, match.index)));
      }
      const token = match[0];
      if (token.startsWith("**") && token.endsWith("**")) {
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

  function renderMarkdownInto(container, markdownText) {
    if (!container) return;
    const text = String(markdownText || "").replace(/\r\n/g, "\n");
    const fragment = document.createDocumentFragment();

    const lines = text.split("\n");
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

      // Heading # .. ###
      const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = Math.min(4, Math.max(2, headingMatch[1].length + 1));
        const h = document.createElement(`h${level}`);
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
        appendInlineMarkdown(bq, quoteLines.join(" "));
        fragment.appendChild(bq);
        continue;
      }

      // Blank line
      if (!line.trim()) {
        i += 1;
        continue;
      }

      // Paragraph (accumulate consecutive non-empty plain lines)
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trimStart().startsWith("```") &&
        !/^(#{1,4})\s+/.test(lines[i]) &&
        !/^\s*[-*•]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !lines[i].trimStart().startsWith("> ")
      ) {
        paraLines.push(lines[i]);
        i += 1;
      }
      const p = document.createElement("p");
      appendInlineMarkdown(p, paraLines.join("\n"));
      fragment.appendChild(p);
    }

    container.replaceChildren(fragment);
  }

  root.__WebAiMarkdown = {
    sanitizeUrl,
    renderMarkdownInto
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
