import { toOpenAIJson } from '../shared/formatters/openai.js';
import { toPythonCode } from '../shared/formatters/python.js';
import { copyToClipboard } from '../shared/utils/clipboard.js';
import { detectPlatform } from '../shared/utils/platform.js';

const statusEl = document.getElementById('status');
const statsEl = document.getElementById('stats');
const previewEl = document.getElementById('preview');
const copyJsonBtn = document.getElementById('copy-json');
const copyPythonBtn = document.getElementById('copy-python');
const copyNativeJsonBtn = document.getElementById('copy-native-json');
const refreshBtn = document.getElementById('refresh');

let extracted = null;

function setStatus(text) { statusEl.textContent = text; }

async function getActiveSupportedTab() {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (detectPlatform(activeTab?.url || '') === 'chatgpt') return activeTab;

  const chatgptTabs = await chrome.tabs.query({
    url: [
      'https://chatgpt.com/*',
      'https://chat.openai.com/*',
    ],
  });

  return chatgptTabs
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || activeTab;
}

async function requestExtraction(tabId, type = 'CHATPORT_EXTRACT', payload = {}) {
  const message = { type, ...payload };
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        'src/content/extractors/chatgpt.js',
        'src/content/index.js',
      ],
    });

    return chrome.tabs.sendMessage(tabId, message);
  }
}

function renderPreview(messages) {
  const lines = messages.slice(0, 6).map((msg, i) => `${i + 1}. ${msg.role}\n${msg.content.slice(0, 120)}${msg.content.length > 120 ? '...' : ''}`);
  previewEl.textContent = lines.join('\n\n') || '-';
}

async function fetchExtraction() {
  try {
    const tab = await getActiveSupportedTab();
    const url = tab?.url || '';
    if (detectPlatform(url) !== 'chatgpt') {
      extracted = null;
      statsEl.classList.add('hidden');
      renderPreview([]);
      setStatus('Current page is not supported. PromptPort V0.1 only supports ChatGPT web.');
      return;
    }

    const response = await requestExtraction(tab.id);
    if (!response?.ok) {
      extracted = null;
      setStatus('Failed to extract conversation.');
      return;
    }

    extracted = response.result;
    if (extracted.messages.length === 0) {
      statsEl.classList.add('hidden');
      renderPreview([]);
      setStatus('No messages detected on this page. Please open a ChatGPT conversation first.');
      return;
    }

    setStatus('ChatGPT conversation detected.');
    statsEl.classList.remove('hidden');
    statsEl.textContent = `${extracted.stats.total} messages detected · ${extracted.stats.user} user · ${extracted.stats.assistant} assistant`;
    renderPreview(extracted.messages);
  } catch (error) {
    extracted = null;
    statsEl.classList.add('hidden');
    renderPreview([]);
    setStatus(`Failed to extract conversation: ${error?.message || 'Unknown error'}`);
  }
}

async function copy(formatter) {
  if (!extracted?.messages?.length) {
    setStatus('No messages detected on this page. Please open a ChatGPT conversation first.');
    return;
  }

  try {
    await copyToClipboard(formatter(extracted.messages));
    setStatus('Copied to clipboard.');
  } catch {
    setStatus('Failed to copy. Please try again.');
  }
}

async function copyNativeJson() {
  try {
    const tab = await getActiveSupportedTab();
    const url = tab?.url || '';
    if (detectPlatform(url) !== 'chatgpt') {
      setStatus('Current page is not supported. PromptPort V0.1 only supports ChatGPT web.');
      return;
    }

    setStatus('Attaching debugger for this native copy run...');
    const response = await chrome.runtime.sendMessage({
      type: 'CHATPORT_COPY_NATIVE_JSON',
      tabId: tab.id,
    });
    if (!response?.ok) {
      throw new Error(response?.error || 'Native copy failed.');
    }

    extracted = response.result;
    if (extracted.messages.length) {
      await copyToClipboard(toOpenAIJson(extracted.messages));
    }

    statsEl.classList.remove('hidden');
    statsEl.textContent = `${extracted.stats.total} messages detected · ${extracted.stats.user} user · ${extracted.stats.assistant} assistant`;
    renderPreview(extracted.messages);
    if (extracted.messages.length) {
      const usedFallback = extracted.warnings.some((warning) =>
        warning.includes('used rich extracted fallback') ||
        warning.includes('did not produce message')
      );
      setStatus(usedFallback ? 'Native copy failed for some messages; copied fallback JSON.' : 'Copied native JSON to clipboard.');
    } else {
      setStatus(extracted.warnings[0] || 'No messages copied from native buttons.');
    }
  } catch (error) {
    setStatus(`Failed to use native copy buttons: ${error?.message || 'Unknown error'}`);
  }
}

copyJsonBtn.addEventListener('click', () => copy(toOpenAIJson));
copyPythonBtn.addEventListener('click', () => copy(toPythonCode));
copyNativeJsonBtn.addEventListener('click', copyNativeJson);
refreshBtn.addEventListener('click', fetchExtraction);

fetchExtraction();
