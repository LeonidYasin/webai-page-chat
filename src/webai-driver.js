/**
 * Self-contained Web AI DOM automation drivers executed inside the AI provider tab
 * (e.g. chat.deepseek.com, claude.ai, chatgpt.com, chat.qwen.ai, gemini.google.com, grok.com).
 * Converts live DOM responses back into rich Markdown (preserving bold, headings, lists,
 * tables, code blocks, links) and supports file attachments via <input type="file">.
 */

export function domCheckWebAiReady(provider) {
  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findInput() {
    for (const sel of provider?.inputSelectors || []) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (isVisible(el) && !el.disabled) return el;
        }
      } catch (_) {}
    }
    for (const el of document.querySelectorAll('textarea, div[contenteditable="true"], [role="textbox"]')) {
      if (isVisible(el) && !el.disabled) return el;
    }
    return null;
  }

  const input = findInput();
  const titleLower = (document.title || "").toLowerCase();
  const bodySnippet = (document.body?.innerText || "").slice(0, 1200).toLowerCase();

  const looksLikeChallenge =
    titleLower.includes("just a moment") ||
    titleLower.includes("attention required") ||
    bodySnippet.includes("verify you are human") ||
    bodySnippet.includes("checking your browser") ||
    bodySnippet.includes("подтвердите, что вы человек");

  if (!input && looksLikeChallenge) {
    return {
      ready: false,
      reason: "challenge",
      url: window.location.href,
      message: "Во вкладке ИИ открыта проверка безопасности (Cloudflare/CAPTCHA). Откройте вкладку ИИ и пройдите её вручную."
    };
  }

  const looksLikeLogin =
    !input &&
    (window.location.pathname.includes("login") ||
      window.location.pathname.includes("auth") ||
      bodySnippet.includes("sign in") ||
      bodySnippet.includes("log in") ||
      bodySnippet.includes("войти") ||
      bodySnippet.includes("создать аккаунт"));

  if (!input && looksLikeLogin) {
    return {
      ready: false,
      reason: "login",
      url: window.location.href,
      message: `Требуется вход в аккаунт ${provider?.name || "веб-ИИ"}. Откройте вкладку и авторизуйтесь.`
    };
  }

  if (!input) {
    return {
      ready: false,
      reason: "loading",
      url: window.location.href,
      message: `Поле ввода на ${provider?.name || "сайте ИИ"} ещё не загрузилось.`
    };
  }

  return {
    ready: true,
    reason: "ok",
    url: window.location.href
  };
}

export async function domAttachFilesToWebAi(provider, filesPayload = []) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!Array.isArray(filesPayload) || filesPayload.length === 0) {
    return { ok: true, attachedCount: 0 };
  }

  function findFileInput() {
    for (const sel of provider?.fileInputSelectors || ['input[type="file"]']) {
      try {
        const list = Array.from(document.querySelectorAll(sel));
        if (list.length > 0) return list[list.length - 1];
      } catch (_) {}
    }
    return document.querySelector('input[type="file"]');
  }

  const fileInput = findFileInput();
  if (!fileInput) {
    return {
      ok: false,
      error: `На странице ${provider?.name || "веб-ИИ"} не найдено поле загрузки файлов (<input type="file">).`
    };
  }

  const dt = new DataTransfer();
  for (const item of filesPayload) {
    const b64 = String(item.base64 || "");
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const file = new File([bytes], item.name || "context.txt", {
      type: item.mimeType || "text/plain"
    });
    dt.items.add(file);
  }

  try {
    fileInput.files = dt.files;
  } catch (err) {
    return {
      ok: false,
      error: `Не удалось передать файлы в input: ${err?.message || String(err)}`
    };
  }

  fileInput.dispatchEvent(new Event("input", { bubbles: true }));
  fileInput.dispatchEvent(new Event("change", { bubbles: true }));

  // Give the web chat UI time to upload/parse the attached file before submit
  await sleep(1600);
  return { ok: true, attachedCount: dt.files.length };
}

export async function domInjectAndSubmitPrompt(provider, promptText) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findInput() {
    for (const sel of provider?.inputSelectors || []) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (isVisible(el) && !el.disabled) return el;
        }
      } catch (_) {}
    }
    for (const el of document.querySelectorAll('textarea, div[contenteditable="true"], [role="textbox"]')) {
      if (isVisible(el) && !el.disabled) return el;
    }
    return null;
  }

  function collectAssistantNodes() {
    const picked = [];
    for (const sel of provider?.assistantSelectors || []) {
      try {
        const list = Array.from(document.querySelectorAll(sel));
        if (list.length > 0) {
          for (const n of list) {
            if (!picked.some((existing) => existing === n || existing.contains(n) || n.contains(existing))) {
              picked.push(n);
            }
          }
          if (picked.length > 0) break;
        }
      } catch (_) {}
    }
    return picked;
  }

  function findSendButton(inputEl) {
    for (const sel of provider?.sendSelectors || []) {
      try {
        for (const btn of document.querySelectorAll(sel)) {
          if (!isVisible(btn)) continue;
          if (btn.disabled || btn.getAttribute("aria-disabled") === "true") continue;
          return btn;
        }
      } catch (_) {}
    }

    const container =
      inputEl?.closest("form") ||
      inputEl?.closest('[class*="composer" i]') ||
      inputEl?.closest('[class*="input" i]') ||
      inputEl?.parentElement?.parentElement?.parentElement ||
      document.body;

    const candidates = Array.from(container.querySelectorAll('button, div[role="button"]'));
    const valid = [];
    for (const btn of candidates) {
      if (!isVisible(btn)) continue;
      if (btn.disabled || btn.getAttribute("aria-disabled") === "true") continue;
      const rect = btn.getBoundingClientRect();
      if (rect.width < 16 || rect.width > 140 || rect.height < 16 || rect.height > 140) continue;
      const label = (
        (btn.textContent || "") +
        " " +
        (btn.getAttribute("aria-label") || "") +
        " " +
        (btn.getAttribute("title") || "")
      ).toLowerCase();
      if (
        label.includes("think") ||
        label.includes("мышл") ||
        label.includes("search") ||
        label.includes("поиск") ||
        label.includes("attach") ||
        label.includes("file") ||
        label.includes("файл") ||
        label.includes("voice") ||
        label.includes("mic") ||
        btn.querySelector('input[type="file"]')
      ) {
        continue;
      }
      let score = rect.left + rect.top;
      if (btn.querySelector("svg, path")) score += 400;
      if (label.includes("send") || label.includes("отправ") || label.includes("submit")) score += 1000;
      valid.push({ btn, score });
    }
    valid.sort((a, b) => b.score - a.score);
    return valid[0]?.btn || null;
  }

  function triggerReactEnterOrClick(el, mode) {
    let curr = el;
    for (let depth = 0; depth < 5 && curr; depth++) {
      try {
        for (const key of Object.keys(curr)) {
          if (key.startsWith("__reactProps$") || key.startsWith("__reactEventHandlers$")) {
            const props = curr[key];
            if (mode === "click" && props && typeof props.onClick === "function") {
              props.onClick({ preventDefault() {}, stopPropagation() {}, bubbles: true });
              return true;
            }
            if (mode === "enter" && props && typeof props.onKeyDown === "function") {
              props.onKeyDown({
                key: "Enter",
                code: "Enter",
                keyCode: 13,
                which: 13,
                shiftKey: false,
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                preventDefault() {},
                stopPropagation() {},
                nativeEvent: { isComposing: false }
              });
              return true;
            }
          }
        }
      } catch (_) {}
      curr = curr.parentElement;
    }
    return false;
  }

  const inputEl = findInput();
  if (!inputEl) {
    return {
      ok: false,
      error: `Поле ввода на ${provider?.name || "сайте ИИ"} не найдено.`
    };
  }

  const preNodes = collectAssistantNodes();
  const preCount = preNodes.length;
  const preLastText = preNodes.length > 0 ? (preNodes[preNodes.length - 1].innerText || "").trim() : "";

  try {
    inputEl.focus();
  } catch (_) {}

  const text = String(promptText || "");
  const isTextarea = inputEl.tagName === "TEXTAREA" || inputEl.tagName === "INPUT";

  if (isTextarea) {
    const proto = inputEl.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(inputEl, text);
    } else {
      inputEl.value = text;
    }
    inputEl.dispatchEvent(new Event("input", { bubbles: true }));
    inputEl.dispatchEvent(new Event("change", { bubbles: true }));
  } else {
    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(inputEl);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      document.execCommand("delete", false);
    } catch (_) {}

    let inserted = false;
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      const pasteEvt = new ClipboardEvent("paste", {
        clipboardData: dt,
        bubbles: true,
        cancelable: true
      });
      inputEl.dispatchEvent(pasteEvt);
      await sleep(60);
      if ((inputEl.innerText || inputEl.textContent || "").trim().length >= Math.min(text.length, 16)) {
        inserted = true;
      }
    } catch (_) {}

    if (!inserted) {
      try {
        document.execCommand("insertText", false, text);
        await sleep(50);
        if ((inputEl.innerText || inputEl.textContent || "").trim().length >= Math.min(text.length, 16)) {
          inserted = true;
        }
      } catch (_) {}
    }

    if (!inserted) {
      inputEl.textContent = text;
      inputEl.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
  }

  await sleep(text.length > 5000 ? 450 : 250);

  let sendBtn = findSendButton(inputEl);
  let submittedVia = "";

  if (sendBtn) {
    try {
      triggerReactEnterOrClick(sendBtn, "click");
      sendBtn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
      sendBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      sendBtn.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true }));
      sendBtn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
      sendBtn.click();
      submittedVia = "send_button";
    } catch (_) {}
  }

  if (!submittedVia) {
    const enterCalled = triggerReactEnterOrClick(inputEl, "enter");
    inputEl.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true
      })
    );
    inputEl.dispatchEvent(
      new KeyboardEvent("keyup", {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true
      })
    );
    submittedVia = enterCalled ? "react_enter" : "keyboard_enter";
  }

  await sleep(280);
  const remaining = isTextarea ? (inputEl.value || "") : (inputEl.innerText || inputEl.textContent || "");
  if (remaining.trim().length > 0 && remaining.trim() === text.trim()) {
    sendBtn = findSendButton(inputEl);
    if (sendBtn) {
      try {
        sendBtn.click();
        submittedVia = "send_button_retry";
      } catch (_) {}
    }
  }

  return {
    ok: true,
    submittedVia,
    preCount,
    preLastText
  };
}

export function domReadAssistantProgress(provider, preCount, preLastText, promptNeedle = "") {
  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function inlineChildrenToMd(node) {
    let out = "";
    for (const child of node.childNodes || []) {
      out += nodeToMd(child, { inline: true });
    }
    return out;
  }

  function tableToMd(tableEl) {
    const rows = Array.from(tableEl.querySelectorAll("tr"));
    if (rows.length === 0) return "";
    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll("th, td")).map((cell) =>
        inlineChildrenToMd(cell).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim()
      )
    );
    const colCount = Math.max(...matrix.map((r) => r.length), 1);
    const header = matrix[0];
    while (header.length < colCount) header.push("");
    const sep = Array(colCount).fill("---");
    const lines = [
      `| ${header.join(" | ")} |`,
      `| ${sep.join(" | ")} |`
    ];
    for (let r = 1; r < matrix.length; r++) {
      const row = matrix[r];
      while (row.length < colCount) row.push("");
      lines.push(`| ${row.join(" | ")} |`);
    }
    return `\n\n${lines.join("\n")}\n\n`;
  }

  function nodeToMd(node, ctx = {}) {
    if (!node) return "";
    if (node.nodeType === 3) {
      return ctx.pre ? node.nodeValue || "" : (node.nodeValue || "").replace(/\s+/g, " ");
    }
    if (node.nodeType !== 1) return "";
    const tag = node.tagName.toLowerCase();
    if (tag === "button" || tag === "svg" || tag === "style" || tag === "script") return "";

    // DeepSeek-R1 / Claude thinking blocks
    const cls = typeof node.className === "string" ? node.className.toLowerCase() : "";
    if (cls.includes("ds-think") || cls.includes("thinking-content") || node.getAttribute("data-testid") === "thinking") {
      const inner = inlineChildrenToMd(node).trim();
      return inner ? `\n\n<think>\n${inner}\n</think>\n\n` : "";
    }

    if (tag === "br") return "\n";
    if (tag === "hr") return "\n\n---\n\n";
    if (tag === "strong" || tag === "b") {
      const t = inlineChildrenToMd(node).trim();
      return t ? `**${t}**` : "";
    }
    if (tag === "em" || tag === "i") {
      const t = inlineChildrenToMd(node).trim();
      return t ? `*${t}*` : "";
    }
    if (tag === "code") {
      if (node.parentElement && node.parentElement.tagName.toLowerCase() === "pre") {
        return node.textContent || "";
      }
      const t = (node.textContent || "").trim();
      return t ? `\`${t}\`` : "";
    }
    if (tag === "pre") {
      const codeEl = node.querySelector("code");
      const langMatch = (codeEl?.className || "").match(/language-([a-z0-9_-]+)/i);
      const lang = langMatch ? langMatch[1] : "";
      const codeTxt = (codeEl ? codeEl.textContent : node.textContent || "").replace(/\n+$/, "");
      return `\n\n\`\`\`${lang}\n${codeTxt}\n\`\`\`\n\n`;
    }
    if (tag === "a") {
      const href = node.getAttribute("href") || "";
      const label = inlineChildrenToMd(node).trim();
      if (href && /^https?:\/\//i.test(href) && label) {
        return `[${label}](${href})`;
      }
      return label;
    }
    if (/^h[1-6]$/.test(tag)) {
      const lvl = Math.min(4, Number(tag[1]));
      const t = inlineChildrenToMd(node).trim();
      return t ? `\n\n${"#".repeat(lvl)} ${t}\n\n` : "";
    }
    if (tag === "blockquote") {
      const inner = inlineChildrenToMd(node).trim();
      if (!inner) return "";
      const lines = inner.split("\n").map((l) => `> ${l.trim()}`);
      return `\n\n${lines.join("\n")}\n\n`;
    }
    if (tag === "ul" || tag === "ol") {
      const items = [];
      let idx = 1;
      for (const child of node.children) {
        if (child.tagName.toLowerCase() !== "li") continue;
        const itemText = inlineChildrenToMd(child).replace(/\n{2,}/g, "\n  ").trim();
        if (!itemText) continue;
        items.push(tag === "ol" ? `${idx}. ${itemText}` : `- ${itemText}`);
        idx += 1;
      }
      return items.length ? `\n\n${items.join("\n")}\n\n` : "";
    }
    if (tag === "table") {
      return tableToMd(node);
    }
    if (tag === "p") {
      const t = inlineChildrenToMd(node).trim();
      return t ? `\n\n${t}\n\n` : "";
    }

    let acc = "";
    for (const child of node.childNodes || []) {
      acc += nodeToMd(child, ctx);
    }
    if (tag === "div" && acc && !acc.endsWith("\n")) {
      return `${acc}\n`;
    }
    return acc;
  }

  function extractFormattedMarkdown(rootNode) {
    if (!rootNode) return "";
    const md = nodeToMd(rootNode).replace(/\n{3,}/g, "\n\n").trim();
    if (md.length >= 2) return md;
    return (rootNode.innerText || rootNode.textContent || "").trim();
  }

  const picked = [];
  for (const sel of provider?.assistantSelectors || []) {
    try {
      const list = Array.from(document.querySelectorAll(sel));
      if (list.length > 0) {
        for (const n of list) {
          if (!picked.some((existing) => existing === n || existing.contains(n) || n.contains(existing))) {
            picked.push(n);
          }
        }
        if (picked.length > 0) break;
      }
    } catch (_) {}
  }

  const count = picked.length;
  const latestNode = count > 0 ? picked[count - 1] : null;
  const text = latestNode ? extractFormattedMarkdown(latestNode) : "";
  const rawPlainText = latestNode ? (latestNode.innerText || latestNode.textContent || "").trim() : "";

  let isStreaming = false;
  for (const sel of provider?.stopSelectors || []) {
    try {
      for (const btn of document.querySelectorAll(sel)) {
        if (isVisible(btn)) {
          isStreaming = true;
          break;
        }
      }
    } catch (_) {}
    if (isStreaming) break;
  }

  if (!isStreaming) {
    // Detect DeepSeek / Web AI Stop square (<svg><rect/></svg>) inside composer action buttons or busy spinners
    const composer =
      document.querySelector("textarea#chat-input")?.closest("div") ||
      document.querySelector('textarea, div[contenteditable="true"]')?.closest("form, div[class*='input' i]");
    if (composer) {
      const actionBtns = composer.querySelectorAll('button, div[role="button"]');
      for (const b of actionBtns) {
        if (!isVisible(b)) continue;
        if (b.querySelector("svg rect") && !b.querySelector('input[type="file"]')) {
          isStreaming = true;
          break;
        }
      }
    }
    if (!isStreaming) {
      const busy = document.querySelector('[aria-busy="true"], [class*="ds-loading" i], [class*="typing-indicator" i]');
      if (busy && isVisible(busy)) isStreaming = true;
    }
  }

  if (!isStreaming && latestNode) {
    const streamingAttr =
      latestNode.getAttribute("data-is-streaming") ||
      latestNode.closest?.("[data-is-streaming]")?.getAttribute("data-is-streaming");
    if (streamingAttr === "true") {
      isStreaming = true;
    }
  }

  let hasNewResponse =
    count > preCount ||
    (count > 0 && count < preCount && rawPlainText.length > 0) ||
    (count === preCount && count > 0 && rawPlainText.length > 0 && rawPlainText !== preLastText);

  let finalText = text;
  let finalPlain = rawPlainText;

  // Fallback: if assistantSelectors missed a response (e.g. class change), look after promptNeedle in main chat text
  if (!hasNewResponse && promptNeedle && String(promptNeedle).length >= 8) {
    try {
      const needle = String(promptNeedle).trim().slice(0, 48);
      const chatRoot = document.querySelector("main") || document.body;
      const fullVisible = (chatRoot?.innerText || "").trim();
      const idx = fullVisible.lastIndexOf(needle);
      if (idx >= 0) {
        const tail = fullVisible.slice(idx + needle.length).trim();
        // Strip common composer/footer text at the very bottom if present
        const cleanedTail = tail
          .replace(/(DeepThink|Search|R1|New chat|AI-generated, for reference only|Только для справки)[\s\S]*$/i, "")
          .trim();
        if (cleanedTail.length >= 12 && cleanedTail !== preLastText) {
          hasNewResponse = true;
          finalText = cleanedTail;
          finalPlain = cleanedTail;
        }
      }
    } catch (_) {}
  }

  return {
    count,
    text: finalText,
    rawPlainText: finalPlain,
    isStreaming,
    hasNewResponse
  };
}

export function domTriggerNewChat(provider) {
  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  for (const sel of provider?.newChatSelectors || []) {
    try {
      for (const el of document.querySelectorAll(sel)) {
        if (isVisible(el)) {
          el.click();
          return { ok: true };
        }
      }
    } catch (_) {}
  }
  return { ok: false };
}

export function domClickReadAloud(provider) {
  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  for (const sel of provider?.readAloudSelectors || []) {
    try {
      const list = Array.from(document.querySelectorAll(sel)).filter(isVisible);
      if (list.length > 0) {
        list[list.length - 1].click();
        return { ok: true };
      }
    } catch (_) {}
  }
  return { ok: false, error: "Кнопка озвучки на странице провайдера не найдена." };
}
