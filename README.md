# Wording Assistant

Inline wording checker for any editable text on a page. While you type it marks issues with a
wavy underline, shows a small tip with the suggested replacement and reason, and lets you apply or
dismiss the fix. Select a sentence or paragraph and click **Wording** to rewrite it with the model
(Replace / Copy / Dismiss). The rewrite card has one-click tone chips — **Professional**,
**Simple**, **Casual**, **Formal**, **Meeting** — that re-request the rewrite in that tone. Model, endpoint, API key, language and tone are configurable; the
default model preset is `qwen3.6-flash` but any OpenAI-compatible chat model works.

Two model access modes are supported in the extension settings:
- **API key** — any OpenAI-compatible endpoint (`baseUrl` + `apiKey` + `model`).
- **OAuth gateway** — delegates auth to the local omp gateway (`omp auth-broker` + `omp auth-gateway`)
  so you can log in with Alibaba/QwenCloud Token Plan, Claude (Anthropic OAuth), Gemini (Google AI
  Ultra OAuth), etc., fetch the model list from `/v1/models`, and pick a model such as
  `alibaba-token-plan/qwen3.6-flash` or `anthropic/claude-sonnet-5-5`.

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

## OAuth login helper (Alibaba / Claude / Gemini)

`companion/oauth-helper.mjs` runs a local helper on `http://127.0.0.1:9321` that:
- starts `omp auth-broker serve` (:9000) and `omp auth-gateway serve` (:9001, bearer token from
  `~/.omp/auth-gateway.token`);
- exposes `/config` (gateway URL + token + provider login status), `/models` (gateway model list),
  `/providers`, and `/login` (spawns `omp auth-broker login <provider>`, relays OAuth URL and
  interactive prompts; restarts broker/gateway after a successful login).

Install/start as a user service:

```
cp companion/wording-oauth-helper.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now wording-oauth-helper.service
```

In extension settings choose **OAuth gateway**, keep helper URL `http://127.0.0.1:9321`, click
**Connect OAuth gateway**, click a provider's **Login ...** button, open the login page (and paste a
prompt value if asked, e.g. QwenCloud Token Plan API key), then pick a model from the loaded list
and **Save**. The gateway token is filled into the API key field automatically. Existing omp OAuth
accounts (Anthropic, alibaba-token-plan) are detected immediately.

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
`qwen-gw-coder-next`, `gemini-gw-2-5-flash`, `gpt-4o-mini`, plus OAuth gateway picks such as
`alibaba-token-plan/qwen3.6-flash`, `alibaba-token-plan/qwen3.8-flash`,
`anthropic/claude-sonnet-5-5`, `anthropic/claude-haiku-5-5`, `google/gemini-3.7-flash`
(any model id can be typed).

Tone values (`tone`): `neutral`, `professional`, `simple`, `casual`, `formal`, `meeting`,
`concise`, `friendly`, `academic`. The selection rewrite card also exposes the five quick
chips (professional, simple, casual, formal, meeting).

The model must return JSON `{"issues":[{"start","end","original","suggestion","reason","severity"}]}`.
`src/core/prompt.js` instructs the model, validates offsets, relocates mismatched offsets by
`original` text, drops overlaps/invalid items and caps issue count.

## Extension UI

- Options page (`options.html`): enabled, selection rewording toggle, auth mode (API key vs OAuth
  gateway), helper URL + Connect + provider login buttons + prompt input, model filter/picker from
  gateway `/v1/models`, model (with presets), API base URL, API key/gateway token, language, tone,
  debounce, Save, Test model.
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
- `qwen3.6-flash` must be served by your configured endpoint. The OAuth gateway serves it as
  `alibaba-token-plan/qwen3.6-flash`; the local LiteLLM gateway on this host exposes `qwen-gw-*`
  aliases (plus `gemini-gw-2-5-flash`). Point `baseUrl`/`model` at any endpoint that serves the
  model you want.
- Selection rewording (`selectionAction`, default true) shows a floating **Wording** button after
  selecting text in editable fields; the rewrite card can Replace in place or Copy. Page-level
  selections outside inputs are supported with Copy.
