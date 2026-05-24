import { toOpenAIMessages } from './openai.js';

export function toPythonCode(messages) {
  const payload = JSON.stringify(toOpenAIMessages(messages), null, 4);
  return `from openai import OpenAI\n\nclient = OpenAI()\n\nmessages = ${payload}\n\nresponse = client.chat.completions.create(\n    model="gpt-4.1-mini",\n    messages=messages\n)\n\nprint(response.choices[0].message.content)\n`;
}
