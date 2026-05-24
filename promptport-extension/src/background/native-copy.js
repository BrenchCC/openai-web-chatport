import { toOpenAIJson } from '../shared/formatters/openai.js';
import { detectPlatform } from '../shared/utils/platform.js';

const DEBUGGER_PROTOCOL_VERSION = '1.3';
const CONTENT_SCRIPT_FILES = [
  'src/content/extractors/chatgpt.js',
  'src/content/index.js',
];

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestExtraction(tabId, type = 'CHATPORT_EXTRACT', payload = {}) {
  const message = { type, ...payload };
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: CONTENT_SCRIPT_FILES,
    });

    return chrome.tabs.sendMessage(tabId, message);
  }
}

async function runInTab(tabId, func, args = []) {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    func,
    args,
  });

  return result?.result;
}

async function writeClipboardFromTab(tabId, text) {
  return runInTab(tabId, async (value) => {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '0';
      textarea.style.left = '0';
      textarea.style.width = '1px';
      textarea.style.height = '1px';
      textarea.style.opacity = '0';
      document.body.append(textarea);
      textarea.focus();
      textarea.select();

      try {
        return document.execCommand('copy');
      } finally {
        textarea.remove();
      }
    }
  }, [text]);
}

async function readClipboardFromTab(tabId) {
  return runInTab(tabId, async () => navigator.clipboard.readText().catch(() => ''), []);
}

async function withDebugger(tabId, callback) {
  const target = { tabId };
  await chrome.debugger.attach(target, DEBUGGER_PROTOCOL_VERSION);

  try {
    return await callback(target);
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

async function focusTab(tab) {
  if (typeof tab?.windowId === 'number') {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => null);
  }

  await chrome.tabs.update(tab.id, { active: true }).catch(() => null);
  await delay(200);
}

async function debuggerClick(target, point) {
  await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: point.x,
    y: point.y,
    button: 'none',
  });
  await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
  await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
}

async function readChangedClipboard(tabId, previousText, timeoutMs = 2000) {
  const startedAt = Date.now();
  let latest = previousText;

  while (Date.now() - startedAt < timeoutMs) {
    await delay(100);
    latest = await readClipboardFromTab(tabId);
    if (latest && latest !== previousText) return latest;
  }

  return latest && latest !== previousText ? latest : '';
}

async function writeClipboardBaseline(tabId, sentinel) {
  await writeClipboardFromTab(tabId, sentinel).catch(() => false);
  return readClipboardFromTab(tabId).catch(() => '');
}

function normalizeText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function getContentProbe(content) {
  const lines = String(content || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !line.startsWith('|') && !/^[-:| ]+$/.test(line));

  const line = lines.find((candidate) => candidate.length >= 12) || lines[0] || '';
  return line.slice(0, 48);
}

function looksLikeCopiedMessagesJson(content) {
  const trimmed = String(content || '').trim();
  return (
    (trimmed.startsWith('[') || trimmed.startsWith('{')) &&
    trimmed.includes('"role"') &&
    trimmed.includes('"content"')
  );
}

function isPlausibleNativeContent(nativeContent, fallbackContent) {
  const normalizedNative = normalizeText(nativeContent);
  const normalizedFallback = normalizeText(fallbackContent);
  if (!normalizedNative || looksLikeCopiedMessagesJson(normalizedNative)) return false;
  if (!normalizedFallback) return true;

  const probe = normalizeText(getContentProbe(fallbackContent));
  if (!probe) return true;

  return normalizedNative.includes(probe) || normalizedFallback.includes(normalizedNative);
}

async function copyNativeJson(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const url = tab?.url || '';
  if (detectPlatform(url) !== 'chatgpt') {
    throw new Error('Current page is not supported. PromptPort V0.1 only supports ChatGPT web.');
  }

  const extractedResponse = await requestExtraction(tabId);
  if (!extractedResponse?.ok) {
    throw new Error(extractedResponse?.error || 'Failed to extract conversation.');
  }

  const richExtractedResponse = await requestExtraction(tabId, 'CHATPORT_EXTRACT_RICH').catch(() => null);
  const expectedCount = extractedResponse.result?.messages?.length || 40;
  const fallbackMessages = (
    richExtractedResponse?.ok && richExtractedResponse.result?.messages?.length
      ? richExtractedResponse.result.messages
      : extractedResponse.result?.messages
  ) || [];
  const nativeMessages = [];
  const warnings = [];
  if (!richExtractedResponse?.ok) {
    warnings.push('Rich fallback extraction failed; plain extracted content will be used if native copy fails.');
  }

  await focusTab(tab);

  await withDebugger(tabId, async (target) => {
    for (let index = 0; index < expectedCount; index += 1) {
      const response = await requestExtraction(tabId, 'CHATPORT_NATIVE_COPY_TARGET', { index });
      if (!response?.ok) {
        warnings.push(response?.error || `Failed to find native copy target for message ${index + 1}.`);
        continue;
      }

      if (response.result?.done) break;

      const sentinel = `__chatport_native_copy_${Date.now()}_${index}__`;
      const previousText = await writeClipboardBaseline(tabId, sentinel);
      await debuggerClick(target, response.result.point);

      const content = await readChangedClipboard(tabId, previousText);
      if (!content) {
        warnings.push(`Native copy did not write clipboard text for message ${index + 1}.`);
        continue;
      }

      nativeMessages[index] = {
        role: response.result.role,
        content,
        index,
        source: {
          platform: 'chatgpt',
          url,
        },
      };
    }
  });

  const messages = fallbackMessages.map((fallback, index) => {
    const native = nativeMessages[index];
    if (native && isPlausibleNativeContent(native.content, fallback.content)) {
      return { ...native, index };
    }

    if (native?.content) {
      warnings.push(`Native copy for message ${index + 1} looked incomplete; used rich extracted fallback.`);
    } else {
      warnings.push(`Native copy did not produce message ${index + 1}; used rich extracted fallback.`);
    }

    return {
      ...fallback,
      index,
      source: {
        platform: 'chatgpt',
        url,
      },
    };
  });

  const stats = {
    total: messages.length,
    user: messages.filter((message) => message.role === 'user').length,
    assistant: messages.filter((message) => message.role === 'assistant').length,
  };
  const result = {
    platform: 'chatgpt',
    url,
    messages,
    stats,
    warnings,
  };

  if (messages.length > 0) {
    await writeClipboardFromTab(tabId, toOpenAIJson(messages));
  }

  return result;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'CHATPORT_COPY_NATIVE_JSON') return false;

  copyNativeJson(message.tabId)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));

  return true;
});
