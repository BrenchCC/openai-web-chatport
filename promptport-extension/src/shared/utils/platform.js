export function detectPlatform(url) {
  try {
    const hostname = new URL(url).hostname;
    if (hostname === 'chatgpt.com' || hostname === 'chat.openai.com') {
      return 'chatgpt';
    }
    return null;
  } catch {
    return null;
  }
}
