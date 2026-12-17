/**
 * Registry of supported Web AI chat providers and Direct API mode.
 * Shared by background service worker and UI.
 */

export const PROVIDERS = [
  {
    id: "deepseek",
    name: "DeepSeek Web",
    kind: "web",
    homeUrl: "https://chat.deepseek.com/",
    newChatUrl: "https://chat.deepseek.com/",
    urlMatchPrefixes: ["https://chat.deepseek.com/"],
    recommendedMaxChars: 48000,
    inputSelectors: [
      "textarea#chat-input",
      'textarea[placeholder*="DeepSeek" i]',
      'textarea[placeholder*="Спросите" i]',
      'textarea[placeholder*="Message" i]',
      "textarea"
    ],
    sendSelectors: [
      '[data-testid="send-button"]',
      'div[role="button"][aria-label*="send" i]',
      'button[aria-label*="send" i]',
      'button[aria-label*="отправ" i]'
    ],
    fileInputSelectors: ['input[type="file"]'],
    newChatSelectors: [
      'a[href="/"]',
      '[aria-label*="New chat" i]',
      '[aria-label*="Новый чат" i]'
    ],
    assistantSelectors: [
      ".ds-markdown",
      '[class*="ds-markdown"]',
      '[data-message-author-role="assistant"]',
      '[data-role="assistant"]',
      '[class*="markdown"]'
    ],
    stopSelectors: [
      'button[aria-label*="stop" i]',
      'button[aria-label*="стоп" i]',
      'div[role="button"][aria-label*="stop" i]',
      '[class*="stop-generating" i]'
    ],
    readAloudSelectors: [
      'button[aria-label*="read aloud" i]',
      'button[aria-label*="озвуч" i]',
      'button[aria-label*="прослуш" i]',
      'button[aria-label*="speak" i]',
      'button[aria-label*="voice" i]',
      'button[aria-label*="audio" i]',
      '[data-testid*="speak" i]',
      '[data-testid*="audio" i]',
      'div[role="button"][aria-label*="озвуч" i]',
      'div[role="button"][aria-label*="speak" i]'
    ]
  },
  {
    id: "claude",
    name: "Claude Web",
    kind: "web",
    homeUrl: "https://claude.ai/new",
    newChatUrl: "https://claude.ai/new",
    urlMatchPrefixes: ["https://claude.ai/"],
    recommendedMaxChars: 60000,
    inputSelectors: [
      'div.ProseMirror[contenteditable="true"]',
      'fieldset div[contenteditable="true"]',
      'div[contenteditable="true"][data-testid="chat-input"]',
      'div[contenteditable="true"]'
    ],
    sendSelectors: [
      'button[aria-label*="Send message" i]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="Отправ" i]',
      'button[data-testid="send-button"]'
    ],
    fileInputSelectors: ['input[type="file"]'],
    newChatSelectors: [
      'a[href="/new"]',
      'button[aria-label*="New chat" i]'
    ],
    assistantSelectors: [
      '[data-testid="assistant-message"]',
      ".font-claude-response",
      ".font-claude-message",
      '[data-is-streaming]'
    ],
    stopSelectors: [
      'button[aria-label*="Stop response" i]',
      'button[aria-label*="Stop" i]',
      'button[data-testid="stop-button"]'
    ],
    readAloudSelectors: []
  },
  {
    id: "chatgpt",
    name: "ChatGPT Web",
    kind: "web",
    homeUrl: "https://chatgpt.com/",
    newChatUrl: "https://chatgpt.com/",
    urlMatchPrefixes: ["https://chatgpt.com/", "https://chat.openai.com/"],
    recommendedMaxChars: 48000,
    inputSelectors: [
      "#prompt-textarea",
      'div#prompt-textarea[contenteditable="true"]',
      'textarea[name="prompt-textarea"]',
      'textarea[placeholder*="Ask" i]',
      'div[contenteditable="true"]'
    ],
    sendSelectors: [
      'button[data-testid="send-button"]',
      'button[aria-label*="Send prompt" i]',
      'button[aria-label*="Send" i]'
    ],
    fileInputSelectors: ['input[type="file"]'],
    newChatSelectors: [
      'a[href="/"]',
      'button[data-testid="create-new-chat-button"]',
      'a[data-testid="create-new-chat-button"]'
    ],
    assistantSelectors: [
      '[data-message-author-role="assistant"] .markdown',
      '[data-message-author-role="assistant"]',
      'article[data-turn="assistant"]'
    ],
    stopSelectors: [
      'button[data-testid="stop-button"]',
      'button[aria-label*="Stop streaming" i]',
      'button[aria-label*="Stop" i]'
    ],
    readAloudSelectors: [
      'button[data-testid="voice-play-turn-action-button"]',
      'button[aria-label*="Read aloud" i]'
    ]
  },
  {
    id: "qwen",
    name: "Qwen Web",
    kind: "web",
    homeUrl: "https://chat.qwen.ai/",
    newChatUrl: "https://chat.qwen.ai/",
    urlMatchPrefixes: ["https://chat.qwen.ai/", "https://qianwen.aliyun.com/"],
    recommendedMaxChars: 48000,
    inputSelectors: [
      "textarea#chat-input",
      'textarea[placeholder*="Qwen" i]',
      'textarea[placeholder*="Ask" i]',
      'textarea[placeholder*="Спрос" i]',
      "textarea",
      'div[contenteditable="true"]'
    ],
    sendSelectors: [
      "button#send-message-button",
      'button[type="submit"]',
      'button[aria-label*="Send" i]',
      '[class*="send-btn" i]'
    ],
    fileInputSelectors: ['input[type="file"]'],
    newChatSelectors: [
      '[class*="new-chat" i]',
      'button[aria-label*="New chat" i]'
    ],
    assistantSelectors: [
      ".markdown-prose",
      '[class*="response-message"]',
      '[class*="assistant"] .markdown',
      '[data-role="assistant"]'
    ],
    stopSelectors: [
      'button[aria-label*="Stop" i]',
      '[class*="stop-btn" i]',
      '[class*="stopButton" i]'
    ],
    readAloudSelectors: []
  },
  {
    id: "gemini",
    name: "Gemini Web",
    kind: "web",
    homeUrl: "https://gemini.google.com/app",
    newChatUrl: "https://gemini.google.com/app",
    urlMatchPrefixes: ["https://gemini.google.com/"],
    recommendedMaxChars: 64000,
    inputSelectors: [
      'rich-textarea .ql-editor[contenteditable="true"]',
      'div.ql-editor[contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
      'textarea[aria-label*="Enter a prompt" i]'
    ],
    sendSelectors: [
      "button.send-button",
      'button[aria-label*="Send message" i]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="Отправ" i]'
    ],
    fileInputSelectors: ['input[type="file"]'],
    newChatSelectors: [
      'a[href="/app"]',
      'button[aria-label*="New chat" i]'
    ],
    assistantSelectors: [
      "model-response message-content",
      "model-response .markdown",
      ".model-response-text"
    ],
    stopSelectors: [
      'button[aria-label*="Stop response" i]',
      'button[aria-label*="Stop" i]',
      "button.stop-button"
    ],
    readAloudSelectors: [
      'button[aria-label*="Listen" i]'
    ]
  },
  {
    id: "grok",
    name: "Grok Web",
    kind: "web",
    homeUrl: "https://grok.com/",
    newChatUrl: "https://grok.com/",
    urlMatchPrefixes: ["https://grok.com/", "https://x.com/i/grok"],
    recommendedMaxChars: 48000,
    inputSelectors: [
      'textarea[aria-label*="Ask" i]',
      "textarea",
      'div[contenteditable="true"]'
    ],
    sendSelectors: [
      'button[type="submit"]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="Submit" i]'
    ],
    fileInputSelectors: ['input[type="file"]'],
    newChatSelectors: [
      'a[href="/"]',
      'button[aria-label*="New chat" i]'
    ],
    assistantSelectors: [
      ".message-bubble",
      '[class*="response"] .prose',
      ".prose"
    ],
    stopSelectors: [
      'button[aria-label*="Stop" i]'
    ],
    readAloudSelectors: []
  },
  {
    id: "custom_web",
    name: "Другой веб-чат (URL)",
    kind: "web",
    homeUrl: "https://www.perplexity.ai/",
    newChatUrl: "https://www.perplexity.ai/",
    urlMatchPrefixes: [],
    recommendedMaxChars: 32000,
    inputSelectors: [
      "textarea#chat-input",
      'div.ProseMirror[contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
      "textarea",
      'div[contenteditable="true"]'
    ],
    sendSelectors: [
      'button[data-testid="send-button"]',
      'button[type="submit"]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="Submit" i]',
      'button[aria-label*="Отправ" i]'
    ],
    fileInputSelectors: ['input[type="file"]'],
    newChatSelectors: [
      'button[aria-label*="New" i]',
      'a[href="/"]'
    ],
    assistantSelectors: [
      '[data-message-author-role="assistant"]',
      '[class*="markdown"]',
      ".prose",
      "article"
    ],
    stopSelectors: [
      'button[aria-label*="Stop" i]',
      'button[aria-label*="Стоп" i]'
    ],
    readAloudSelectors: []
  },
  {
    id: "api_custom",
    name: "Прямой API (OpenAI-совм.)",
    kind: "api",
    homeUrl: "",
    newChatUrl: "",
    urlMatchPrefixes: [],
    recommendedMaxChars: 60000,
    inputSelectors: [],
    sendSelectors: [],
    fileInputSelectors: [],
    newChatSelectors: [],
    assistantSelectors: [],
    stopSelectors: [],
    readAloudSelectors: []
  }
];

export function getProviderById(providerId, customUrl = "") {
  const found = PROVIDERS.find((p) => p.id === providerId) || PROVIDERS[0];
  if (found.id !== "custom_web") return found;
  const cleanUrl = normalizeHttpUrl(customUrl) || found.homeUrl;
  let originPrefix = "";
  try {
    originPrefix = new URL(cleanUrl).origin + "/";
  } catch (_) {}
  return {
    ...found,
    homeUrl: cleanUrl,
    newChatUrl: cleanUrl,
    urlMatchPrefixes: originPrefix ? [originPrefix] : []
  };
}

export function normalizeHttpUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch (_) {}
  return "";
}

export function tabMatchesProvider(tabUrl, provider) {
  if (!tabUrl || !provider) return false;
  if (Array.isArray(provider.urlMatchPrefixes) && provider.urlMatchPrefixes.length > 0) {
    return provider.urlMatchPrefixes.some((prefix) => tabUrl.startsWith(prefix));
  }
  return false;
}
