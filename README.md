# Wording Assistant

Inline wording checker for any editable text on a page. While you type it marks issues with a
wavy underline, shows a small tip with the suggested replacement and reason, and lets you apply or
dismiss the fix. Model, endpoint, API key, language and tone are configurable; the default model
preset is `qwen3.6-flash` but any OpenAI-compatible chat model works.

## Targets

| Target | Artifact | Install |
|---|---|---|
| Zen Browser (Firefox) | `dist/firefox/` (MV2), `dist/wording-firefox.xpi` | `about:debugging` -> This Firefox -> Load Temporary Add-on -> `dist/firefox/manifest.json` (temporary), or copy `dist/wording-firefox.xpi` to `<zen-profile>/extensions/wording-assistant@local.xpi` with `xpinstall.signatures.required=false` and `extensions.autoDisableScopes=0` prefs, then restart Zen (persistent) |
| Chrome / Chromium / Electron Chromium | `dist/chromium/` (MV3) | `chrome://extensions` -> Developer mode -> Load unpacked -> `dist/chromium/` |
| Min browser | `dist/wording.user.js` | Copy to Min's userscripts directory (`~/.config/Min/userscripts/`), then restart or reload Min |
| Tampermonkey / Violentmonkey | `dist/wording.user.js` | Install as a userscript |
| Android WebView | `dist/wording.js` | Inject with `WebView.evaluateJavascript`; optional native bridge (`android/WebViewIntegration.kt`) |

Min's built-in userscript manager runs page scripts without an extension background worker, so
`dist/wording.user.js` talks to the model directly (CORS must allow the page origin) or uses a
native/JS transport via `WordingAssistant.setTransport(fn)`. A floating `W` badge opens the
settings panel (base URL, API key, model, language, tone) and persists to `localStorage`.

## Android WebView

1. Copy `dist/wording.js` into app assets.
2. Inject it in `onPageFinished` (`evaluateJavascript`).
3. Optional: expose a `WordingNative.complete(payload)` JS interface that returns the model's
   message content string. The bootstrap uses it as the transport, avoiding page CORS limits.
   See `android/WebViewIntegration.kt`.
4. The in-page `W` badge lets the user choose base URL, model and API key on the device.

For programmatic configuration before injection:

```js
window.__WORDING_CONFIG__ = { baseUrl: 'https://host/v1', apiKey: '...', model: 'qwen3.6-flash' };
// then inject dist/wording.js
```

## Model configuration

Defaults (`src/core/config.js`):

```
baseUrl:  http://localhost:4000/v1
model:    qwen3.6-flash
language: auto
tone:     neutral
debounceMs: 700
```

Model presets: `qwen3.6-flash`, `qwen-gw-32b`, `qwen-gw-next-80b`, `qwen-gw-235b`,
`qwen-gw-coder-next`, `gemini-gw-2-5-flash`, `gpt-4o-mini` (any model id can be typed).

The model must return JSON `{"issues":[{"start","end","original","suggestion","reason","severity"}]}`.
`src/core/prompt.js` instructs the model, validates offsets, relocates mismatched offsets by
`original` text, drops overlaps/invalid items and caps issue count.

## Extension UI

- Options page (`options.html`): enabled, model (with presets), API base URL, API key, language,
  tone, debounce, Save, Test model.
- Toolbar popup: enable toggle, quick model field, Save, Settings.
- Content script: reads `wordingConfig` from `chrome.storage.local`, sends model requests through
  the background worker so the API key stays out of page context and CORS does not apply.

## Development

```
npm run build        # builds dist/ (extension dirs, userscript, webview bundle, icons)
npm run test:unit    # config, prompt, offset parsing tests
npm run test:browser # Playwright: marks/tip/apply on textarea/input/contenteditable, WebView
                     # native bridge + settings, unpacked Chromium extension + options page
npm test             # build + unit + browser
```

Playwright uses the system Chromium at `/run/current-system/sw/bin/chromium` and the global
Playwright install under `~/.npm-packages/lib/node_modules/playwright`.

## Notes / limits

- Password fields and `data-wording-ignore` subtrees are never read or sent.
- Content inside cross-origin iframes is handled by the extension (`all_frames: true`); a plain
  userscript only sees the top frame.
- Android WebView has no extension API; the injected bundle is the supported path.
- `qwen3.6-flash` must be served by your configured endpoint. The local LiteLLM gateway on this
  host exposes `qwen-gw-*` aliases (plus `gemini-gw-2-5-flash`); point `baseUrl`/`model` at any
  endpoint that serves the model you want.
