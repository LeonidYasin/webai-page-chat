/**
 * Self-contained Web AI DOM automation drivers executed inside the AI provider tab
 * (e.g. chat.deepseek.com, claude.ai, chatgpt.com, chat.qwen.ai, gemini.google.com, grok.com).
 * No external server or API key required — uses the user's live browser session.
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

    // Geometric fallback near the chat composer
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
    // Rich editors (ProseMirror, Quill, contenteditable)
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

  await sleep(220);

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

  await sleep(250);
  // Check if text is still sitting inside input unsent — if so, retry send button once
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

export function domReadAssistantProgress(provider, preCount, preLastText) {
  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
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
  const text = latestNode ? (latestNode.innerText || latestNode.textContent || "").trim() : "";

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

  if (!isStreaming && latestNode) {
    const streamingAttr =
      latestNode.getAttribute("data-is-streaming") ||
      latestNode.closest?.("[data-is-streaming]")?.getAttribute("data-is-streaming");
    if (streamingAttr === "true") {
      isStreaming = true;
    }
  }

  const hasNewResponse =
    count > preCount ||
    (count === preCount && count > 0 && text.length > 0 && text !== preLastText);

  return {
    count,
    text,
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
