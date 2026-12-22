(function initChatportChatGPTExtractor(global) {
  function cleanText(text) {
    return text
      .replace(/(?:展开收起|展开|收起)(?=\n|$)/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]+\n/g, '\n')
      .split('\n')
      .filter((line) => !isNoiseLine(line))
      .join('\n')
      .trim();
  }

  function isNoiseLine(line) {
    const normalized = line.trim();
    if (!normalized) return false;

    return [
      '展开',
      '收起',
      '展开收起',
      '来源',
      '复制表格',
      '复制消息',
      '复制回复',
      '编辑消息',
      '切换模型',
      '更多操作',
      '喜欢',
      '不喜欢',
      'Copy',
      'Copy message',
      'Copy response',
      'Copy table',
      'Sources',
    ].includes(normalized);
  }

  function escapeMarkdownTableCell(text) {
    return cleanText(text).replace(/\|/g, '\\|').replace(/\n+/g, '<br>');
  }

  function tableToMarkdown(table) {
    const rows = [...table.querySelectorAll('tr')].map((row) =>
      [...row.querySelectorAll('th, td')].map((cell) => escapeMarkdownTableCell(cell.innerText || cell.textContent || ''))
    ).filter((cells) => cells.length > 0);

    if (rows.length === 0) return '';

    const columnCount = Math.max(...rows.map((row) => row.length));
    const normalizedRows = rows.map((row) => [
      ...row,
      ...Array(Math.max(0, columnCount - row.length)).fill(''),
    ]);
    const header = normalizedRows[0];
    const separator = Array(columnCount).fill('---');
    const body = normalizedRows.slice(1);

    return [
      `| ${header.join(' | ')} |`,
      `| ${separator.join(' | ')} |`,
      ...body.map((row) => `| ${row.join(' | ')} |`),
    ].join('\n');
  }

  function detectCodeLanguage(code) {
    const classNames = [...code.classList];
    const languageClass = classNames.find((className) => className.startsWith('language-'));
    if (languageClass) return languageClass.replace(/^language-/, '');

    const label = code.closest('pre')?.parentElement?.querySelector('[data-language]')?.getAttribute('data-language');
    return label || '';
  }

  function removeNoiseNodes(root) {
    const selectors = [
      'button',
      '[role="button"]',
      '[aria-label*="Copy"]',
      '[aria-label*="Regenerate"]',
      '[aria-label*="Good response"]',
      '[aria-label*="Bad response"]',
      '[aria-label*="复制"]',
      '[aria-label*="重新生成"]',
      '[aria-label*="喜欢"]',
      '[aria-label*="不喜欢"]',
      '[data-testid*="copy"]',
      '[data-testid*="composer"]',
    ];

    root.querySelectorAll(selectors.join(',')).forEach((node) => node.remove());
  }

  function escapeMarkdownLinkLabel(text) {
    return text.replace(/\\/g, '\\\\').replace(/\]/g, '\\]');
  }

  function linkToMarkdown(anchor) {
    const href = anchor.href || anchor.getAttribute('href') || '';
    const label = cleanText(anchor.innerText || anchor.textContent || href);
    if (!href || href.startsWith('javascript:')) return label;
    if (!label || label === href) return href;

    return `[${escapeMarkdownLinkLabel(label)}](${href})`;
  }

  function preserveLinksAsMarkdown(root) {
    root.querySelectorAll('a[href]').forEach((anchor) => {
      anchor.replaceWith(document.createTextNode(linkToMarkdown(anchor)));
    });
  }

  function cleanLinkLabel(text) {
    return cleanText(text).replace(/\s*\+\d+$/, '').trim();
  }

  function isBlockElement(node) {
    return [
      'ARTICLE',
      'BLOCKQUOTE',
      'DIV',
      'H1',
      'H2',
      'H3',
      'H4',
      'H5',
      'H6',
      'LI',
      'OL',
      'P',
      'PRE',
      'SECTION',
      'TABLE',
      'UL',
    ].includes(node.nodeName);
  }

  function appendBlockBreak(text) {
    const trimmedEnd = text.replace(/[ \t]+$/g, '');
    if (!trimmedEnd) return '';
    return trimmedEnd.endsWith('\n\n') ? trimmedEnd : `${trimmedEnd}\n\n`;
  }

  function serializeInlineChildren(node, state) {
    return [...node.childNodes].map((child) => serializeMarkdownNode(child, state)).join('');
  }

  function serializeList(list, state) {
    const ordered = list.nodeName === 'OL';
    const items = [...list.children].filter((child) => child.nodeName === 'LI');
    const lines = items.map((item, index) => {
      const marker = ordered ? `${index + 1}.` : '-';
      const content = serializeInlineChildren(item, state)
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      const indented = content.replace(/\n(?!$)/g, '\n   ');
      return `${marker} ${indented}`;
    });

    return appendBlockBreak(lines.join('\n\n'));
  }

  function serializeLink(anchor, state) {
    const href = anchor.href || anchor.getAttribute('href') || '';
    const label = cleanLinkLabel(anchor.innerText || anchor.textContent || href);
    if (!href || href.startsWith('javascript:')) return label;
    if (!label || label === href) return href;

    let footnote = state.links.find((link) => link.href === href && link.label === label);
    if (!footnote) {
      footnote = {
        href,
        label,
        title: anchor.getAttribute('title') || anchor.getAttribute('aria-label') || label,
        index: state.links.length + 1,
      };
      state.links.push(footnote);
    }

    return `([${escapeMarkdownLinkLabel(label)}][${footnote.index}])`;
  }

  function serializeMarkdownNode(node, state) {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.nodeName;
    if (tag === 'BUTTON' || node.getAttribute('role') === 'button') return '';
    if (tag === 'BR') return '\n';
    if (tag === 'A') return serializeLink(node, state);
    if (tag === 'STRONG' || tag === 'B') {
      const content = serializeInlineChildren(node, state).trim();
      return content ? `**${content}**` : '';
    }
    if (tag === 'EM' || tag === 'I') {
      const content = serializeInlineChildren(node, state).trim();
      return content ? `_${content}_` : '';
    }
    if (tag === 'CODE' && node.closest('pre')) return node.textContent || '';
    if (tag === 'CODE') return `\`${node.textContent || ''}\``;
    if (tag === 'PRE') {
      const code = node.querySelector('code');
      const raw = code?.textContent || node.textContent || '';
      const language = code ? detectCodeLanguage(code) : '';
      return appendBlockBreak(`\`\`\`${language}\n${raw.trimEnd()}\n\`\`\``);
    }
    if (tag === 'TABLE') return appendBlockBreak(tableToMarkdown(node));
    if (tag === 'UL' || tag === 'OL') return serializeList(node, state);
    if (/^H[1-6]$/.test(tag)) {
      const level = Number(tag.slice(1));
      const content = serializeInlineChildren(node, state).trim();
      return appendBlockBreak(`${'#'.repeat(level)} ${content}`);
    }

    const content = serializeInlineChildren(node, state);
    return isBlockElement(node) ? appendBlockBreak(content.trim()) : content;
  }

  function markdownFootnotes(links) {
    if (links.length === 0) return '';
    return `\n${links.map((link) => {
      const title = link.title ? ` "${link.title.replace(/"/g, '\\"')}"` : '';
      return `[${link.index}]: ${link.href}${title}`;
    }).join('\n')}`;
  }

  function extractNativeLikeMarkdown(node) {
    const clone = node.cloneNode(true);
    removeNoiseNodes(clone);
    const state = { links: [] };
    const content = cleanText(serializeInlineChildren(clone, state));
    return `${content}${markdownFootnotes(state.links)}`.trim();
  }

  function extractMarkdownLikeText(node, options = {}) {
    if (options.nativeLikeMarkdown) return extractNativeLikeMarkdown(node);

    const clone = node.cloneNode(true);
    removeNoiseNodes(clone);
    if (options.preserveLinks) preserveLinksAsMarkdown(clone);

    clone.querySelectorAll('table').forEach((table) => {
      const markdown = tableToMarkdown(table);
      if (markdown) table.replaceWith(document.createTextNode(`\n${markdown}\n`));
    });

    clone.querySelectorAll('pre code').forEach((code) => {
      const pre = code.closest('pre');
      if (!pre) return;
      const raw = code.textContent || '';
      const language = detectCodeLanguage(code);
      const fence = `\n\`\`\`${language}\n${raw.trimEnd()}\n\`\`\`\n`;
      pre.replaceWith(document.createTextNode(fence));
    });

    return cleanText(clone.innerText || clone.textContent || '');
  }

  function mergeAdjacentMessages(messages) {
    const merged = [];

    messages.forEach((message) => {
      const previous = merged[merged.length - 1];
      if (previous?.role === message.role) {
        previous.content = cleanText(`${previous.content}\n\n${message.content}`);
        return;
      }

      merged.push({ ...message, index: merged.length });
    });

    return merged;
  }

  function buildResult(url, messages, warnings = []) {
    const normalizedMessages = mergeAdjacentMessages(messages).map((message, index) => ({
      ...message,
      index,
    }));

    const stats = {
      total: normalizedMessages.length,
      user: normalizedMessages.filter((m) => m.role === 'user').length,
      assistant: normalizedMessages.filter((m) => m.role === 'assistant').length,
    };

    return {
      platform: 'chatgpt',
      url,
      messages: normalizedMessages,
      stats,
      warnings,
    };
  }

  function detectRole(messageNode) {
    const unitRole = messageNode.getAttribute('data-chatgpt-search-unit-key')?.split(':').pop();
    if (unitRole === 'user' || unitRole === 'assistant') return unitRole;

    const roleAttr = messageNode.getAttribute('data-message-author-role');
    if (roleAttr === 'user' || roleAttr === 'assistant') return roleAttr;

    const fromAncestor = messageNode.closest('[data-message-author-role]')?.getAttribute('data-message-author-role');
    if (fromAncestor === 'user' || fromAncestor === 'assistant') return fromAncestor;

    const label = (messageNode.getAttribute('aria-label') || '').toLowerCase();
    if (label.includes('you said')) return 'user';
    if (label.includes('chatgpt said')) return 'assistant';

    return null;
  }

  function getMessageContainers() {
    const selector = [
      '[data-message-author-role]',
      '[data-chatgpt-search-unit-key$=":user"]',
      '[data-chatgpt-search-unit-key$=":assistant"]',
    ].join(',');
    const candidates = [...document.querySelectorAll(selector)].filter((node) =>
      !node.closest('[inert], [aria-hidden="true"]') && !node.parentElement.closest(selector)
    );
    if (candidates.length > 0) return candidates;

    return [...document.querySelectorAll('article')].filter((node) =>
      node.textContent && node.textContent.trim().length > 0
    );
  }

  function getMessageEntries() {
    return getMessageContainers()
      .map((node) => ({ node, role: detectRole(node) }))
      .filter((entry) => entry.role);
  }

  function getMergedMessageEntries() {
    const merged = [];

    getMessageEntries().forEach((entry) => {
      const previous = merged[merged.length - 1];
      if (previous?.role === entry.role) {
        previous.nodes.push(entry.node);
        previous.node = entry.node;
        return;
      }

      merged.push({ ...entry, nodes: [entry.node] });
    });

    return merged;
  }

  function isThoughtButton(button) {
    const label = getControlLabel(button);
    return label.includes('thought') || label.includes('思考') || label.includes('已思考');
  }

  function getMessageBody(node) {
    const markdownBody = node.querySelector('.markdown');
    const explicitBody = node.querySelector('[data-message-content]');
    return markdownBody || explicitBody || node;
  }

  function getThoughtScope(node) {
    let current = node;
    for (let depth = 0; current && current !== document.body && depth < 8; depth += 1) {
      const messageNodes = [...current.querySelectorAll('[data-message-author-role]')];
      if (!current.matches?.('[data-message-author-role]') && messageNodes.length > 1) break;

      const hasThought = [...current.querySelectorAll('button')].some(isThoughtButton);
      const hasReplyCopy = [...current.querySelectorAll('button, [role="button"]')].some(hasNativeMessageCopyLabel);
      if (hasThought && hasReplyCopy) return current;
      current = current.parentElement;
    }

    return node;
  }

  function cloneAfterThoughtContent(node) {
    const scope = getThoughtScope(node);
    const thoughtButton = [...scope.querySelectorAll('button')].find(isThoughtButton);
    if (!thoughtButton || !scope.lastChild) return null;

    const range = document.createRange();
    try {
      range.setStartAfter(thoughtButton);
      range.setEndAfter(scope.lastChild);
    } catch {
      return null;
    }

    const wrapper = document.createElement('div');
    wrapper.append(range.cloneContents());
    range.detach();

    return cleanText(wrapper.textContent || '') ? wrapper : null;
  }

  function extractMessageContent(node, role, options) {
    if (node.hasAttribute('data-chatgpt-search-unit-key')) {
      const body = node.querySelector('[data-user-message-bubble]') || node;
      return extractMarkdownLikeText(body, options);
    }

    if (role === 'assistant') {
      const body = getMessageBody(node);
      if (body !== node) return extractMarkdownLikeText(body, options);

      const afterThought = cloneAfterThoughtContent(node);
      if (afterThought) return extractMarkdownLikeText(getMessageBody(afterThought), options);
    }

    return extractMarkdownLikeText(getMessageBody(node), options);
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function getControlLabel(node) {
    return [
      node.getAttribute('aria-label'),
      node.getAttribute('title'),
      node.textContent,
    ].filter(Boolean).join(' ').trim().toLowerCase();
  }

  function isCodeCopyButton(button) {
    const label = getControlLabel(button);
    return label.includes('copy code') || label.includes('复制代码') || Boolean(button.closest('pre'));
  }

  function hasNativeMessageCopyLabel(button) {
    const label = getControlLabel(button);
    return [
      'copy message',
      'copy response',
      'copy reply',
      '复制消息',
      '复制回复',
    ].some((needle) => label.includes(needle));
  }

  function isContentCopyButton(button) {
    const label = getControlLabel(button);
    if (hasNativeMessageCopyLabel(button)) return false;
    if (isCodeCopyButton(button)) return true;

    if ([
      'copy table',
      '复制表格',
    ].some((needle) => label.includes(needle))) {
      return true;
    }

    return Boolean(button.closest('[data-message-content], .markdown'));
  }

  function isNativeMessageCopyButton(button) {
    if (isContentCopyButton(button)) return false;
    return hasNativeMessageCopyLabel(button);
  }

  function isCopyButton(button) {
    const label = getControlLabel(button);
    return label.includes('copy') || label.includes('复制');
  }

  function isNearMessage(rect, messageRect) {
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.top >= messageRect.top - 12 &&
      rect.top <= messageRect.bottom + 120
    );
  }

  function findNativeCopyButtonIn(root, messageNode) {
    const messageRect = messageNode.getBoundingClientRect();
    const buttons = [...root.querySelectorAll('button, [role="button"]')]
      .filter((button) => !isContentCopyButton(button))
      .filter((button) => isNearMessage(button.getBoundingClientRect(), messageRect));

    return buttons.find(isNativeMessageCopyButton) || null;
  }

  function findNativeCopyButtonByPosition(messageNode) {
    const messageRect = messageNode.getBoundingClientRect();
    const contentNode = messageNode.querySelector('[data-message-content]') || messageNode.querySelector('.markdown') || messageNode;
    const contentRect = contentNode.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('button, [role="button"]')]
      .filter((button) =>
        isCopyButton(button) &&
        !isContentCopyButton(button)
      )
      .map((button) => ({ button, rect: button.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0 && rect.height > 0);

    const candidates = buttons
      .filter(({ rect }) =>
        isNearMessage(rect, messageRect) &&
        rect.bottom >= contentRect.bottom - 8
      )
      .map(({ button, rect }) => ({
        button,
        exactLabelScore: isNativeMessageCopyButton(button) ? 0 : 1000,
        distance: Math.abs(rect.top - contentRect.bottom) + Math.abs(rect.left - messageRect.left) / 20,
      }))
      .sort((a, b) => (a.exactLabelScore + a.distance) - (b.exactLabelScore + b.distance));

    return candidates[0]?.button || null;
  }

  function findNativeCopyButton(messageNode) {
    let root = messageNode;
    for (let i = 0; root && i < 5; i += 1) {
      const button = findNativeCopyButtonIn(root, messageNode);
      if (button) return button;
      root = root.parentElement;
    }

    return findNativeCopyButtonByPosition(messageNode);
  }

  async function readClipboardText() {
    return navigator.clipboard.readText();
  }

  async function copyMessageWithNativeButton(messageNode) {
    const button = findNativeCopyButton(messageNode);
    if (!button) {
      throw new Error('Native copy button not found');
    }

    const before = await readClipboardText().catch(() => '');
    messageNode.scrollIntoView({ block: 'center', inline: 'nearest' });
    messageNode.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await delay(30);
    button.click();

    const startedAt = Date.now();
    let latest = before;
    while (Date.now() - startedAt < 1200) {
      await delay(80);
      latest = await readClipboardText().catch(() => latest);
      if (latest && latest !== before) return cleanText(latest);
    }

    if (latest) return cleanText(latest);
    throw new Error('Native copy did not write clipboard text');
  }

  function extractChatGPTConversation(url) {
    return extractChatGPTConversationWithOptions(url);
  }

  function extractChatGPTRichConversation(url) {
    return extractChatGPTConversationWithOptions(url, { nativeLikeMarkdown: true });
  }

  function extractChatGPTConversationWithOptions(url, options = {}) {
    const messages = [];

    getMessageEntries().forEach(({ node, role }) => {
      const content = extractMessageContent(node, role, options);
      if (!content) return;

      messages.push({
        role,
        content,
        index: messages.length,
        source: {
          platform: 'chatgpt',
          url,
        },
      });
    });

    return buildResult(url, messages);
  }

  async function getChatGPTNativeCopyTarget(_url, message) {
    const index = message?.index || 0;
    const entry = getMergedMessageEntries()[index];
    if (!entry) {
      return { done: true };
    }

    entry.node.scrollIntoView({ block: 'center', inline: 'nearest' });
    entry.node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await delay(80);

    const button = findNativeCopyButton(entry.node);
    if (!button) {
      throw new Error('Native copy button not found');
    }

    const rect = button.getBoundingClientRect();
    return {
      done: false,
      index,
      role: entry.role,
      point: {
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
      },
    };
  }

  global.ChatportExtractors = global.ChatportExtractors || {};
  global.ChatportExtractors.extractChatGPTConversation = extractChatGPTConversation;
  global.ChatportExtractors.extractChatGPTRichConversation = extractChatGPTRichConversation;
  global.ChatportExtractors.getChatGPTNativeCopyTarget = getChatGPTNativeCopyTarget;
})(globalThis);
