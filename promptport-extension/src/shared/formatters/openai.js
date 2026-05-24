export function toOpenAIMessages(messages) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
}

export function toOpenAIJson(messages) {
  return JSON.stringify(toOpenAIMessages(messages), null, 2);
}
