chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const supportedMessages = new Set([
    'CHATPORT_EXTRACT',
    'CHATPORT_EXTRACT_RICH',
    'CHATPORT_NATIVE_COPY_TARGET',
  ]);

  if (!supportedMessages.has(message?.type)) return false;

  (async () => {
    try {
      const extractors = globalThis.ChatportExtractors || {};
      const extract = {
        CHATPORT_EXTRACT: extractors.extractChatGPTConversation,
        CHATPORT_EXTRACT_RICH: extractors.extractChatGPTRichConversation,
        CHATPORT_NATIVE_COPY_TARGET: extractors.getChatGPTNativeCopyTarget,
      }[message.type];

      if (typeof extract !== 'function') {
        throw new Error('Extractor not initialized');
      }

      const result = await extract(window.location.href, message);
      sendResponse({ ok: true, result });
    } catch (error) {
      sendResponse({ ok: false, error: String(error) });
    }
  })();

  return true;
});
