<h1 align="center">
  <img src="promptport-extension/assets/icons/chatport-icon.svg" width="96" height="96" alt="chatport icon" />
  <br />
  chatport
</h1>

Copy ChatGPT conversations as API-ready OpenAI `messages` JSON.

chatport is a small Chrome extension for turning the current ChatGPT web conversation into a clean `messages` array you can paste into OpenAI API code. It runs locally in the browser and supports `chatgpt.com` and `chat.openai.com`.

## Features

- Extracts ChatGPT conversations into OpenAI-style `{ role, content }` messages.
- Copies formatted JSON for direct API use.
- Copies a ready-to-edit Python snippet using the OpenAI SDK.
- Preserves useful structure from ChatGPT output, including code blocks and tables.
- Provides a native-copy mode that clicks ChatGPT's own copy buttons and then exports the copied messages as JSON.
- Runs locally. Conversation data is not uploaded by the extension.

## Install locally

This repository currently ships as an unpacked Chrome extension. No build step is required.

1. Clone or download this repository.
2. Open Chrome and go to `chrome://extensions`.
3. Enable `Developer mode`.
4. Click `Load unpacked`.
5. Select the `promptport-extension` folder.
6. Pin `chatport` to the toolbar if you want quick access.

After editing files, return to `chrome://extensions` and click `Reload` on the chatport extension.

## Usage

1. Open a conversation on `https://chatgpt.com` or `https://chat.openai.com`.
2. Click the chatport toolbar icon.
3. Review the detected message count and preview.
4. Choose one of the copy actions:
   - `Copy JSON` copies an OpenAI-compatible `messages` array.
   - `Copy Python` copies a minimal Python example with the extracted messages.
   - `Copy Native JSON (debugger on click)` uses ChatGPT's native copy buttons, then writes the resulting `messages` JSON to your clipboard.

If the popup says the current page is not supported, switch to a ChatGPT conversation tab and refresh the popup.

## Output format

`Copy JSON` produces an array like this:

```json
[
  {
    "role": "user",
    "content": "Summarize this conversation."
  },
  {
    "role": "assistant",
    "content": "Here is a concise summary..."
  }
]
```

`Copy Python` wraps the same message array in a starter OpenAI SDK call:

```python
from openai import OpenAI

client = OpenAI()

messages = [
    {
        "role": "user",
        "content": "Summarize this conversation."
    }
]

response = client.chat.completions.create(
    model="gpt-4.1-mini",
    messages=messages
)

print(response.choices[0].message.content)
```

## Permissions

chatport asks Chrome for the permissions it needs to read the active ChatGPT page and copy output to the clipboard:

- `activeTab` and `scripting` inject the extractor when the current tab is a supported ChatGPT page.
- `clipboardRead` and `clipboardWrite` support copy actions and native-copy verification.
- `debugger` is used by `Copy Native JSON (debugger on click)` to click ChatGPT's native copy buttons. The extension attaches only for that copy run and detaches afterward.
- Host permissions are limited to `https://chatgpt.com/*` and `https://chat.openai.com/*`.

## Project structure

```text
promptport-extension/
  manifest.json
  assets/icons/                 Extension and popup icons
  src/background/native-copy.js  Debugger-backed native copy flow
  src/content/                   ChatGPT page extraction
  src/popup/                     Toolbar popup UI
  src/shared/                    Formatters, types, and utilities
```

## Development checks

There is no package manager or build pipeline required for the current extension. Useful local checks are:

```bash
python3 -m json.tool promptport-extension/manifest.json
node --input-type=module --check < promptport-extension/src/popup/popup.js
node --input-type=module --check < promptport-extension/src/background/native-copy.js
node --input-type=commonjs --check < promptport-extension/src/content/extractors/chatgpt.js
```

For visual changes, reload the unpacked extension in `chrome://extensions` and verify the toolbar icon and popup in Chrome.

## Limitations

- Only ChatGPT web conversations are supported in this version.
- ChatGPT may change its DOM or copy button labels, which can require extractor updates.
- Native-copy mode depends on Chrome's debugger API and may briefly show Chrome's debugger attachment notice.

## Star History

[![Star History Chart](docs/assets/star-history.svg)](https://www.star-history.com/?repos=BrenchCC%2Fopenai-web-chatport&type=Date&legend=top-left)
