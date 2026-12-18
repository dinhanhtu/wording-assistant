# Wording Assistant

One project with two features: the inline **wording** checker/rewriter and **Reply**, which drafts
an answer to selected text from your local project context. Reply learns your own writing style
from the wording side (see [Reply and writing style](#reply-and-writing-style)); that style data
never leaves your machine except as a short summary inside a Reply prompt.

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

## iPad / iPhone Safari (Userscripts app)

Untested on a device. Safari cannot load the Firefox/Chromium extensions, so this uses the free **Userscripts** app (App Store) with a helper-backed userscript. Needs the iPad on the tailnet (Tailscale app connected) and the helper published with `tailscale serve --bg --https=9322 http://127.0.0.1:9322`.

```sh
npm run build
node scripts/install-ipad.mjs --send   # writes ~/.config/reply-assistant/ipad/wording-assistant.user.js, then Taildrop to the iPad
```

Without Taildrop: the same command also copies the file to `ipad-share/` (git-excluded) in this repo. In the em-pi app, open a pane whose folder is this repo, then Explorer > `ipad-share` > `wording-assistant.user.js` > Download.

On the iPad: open the Userscripts app once and choose a folder (iCloud Drive/Userscripts); save the file (Taildrop: Tailscale > Files > Save to Files; Explorer: Download, then move it from Downloads in Files) into that folder; enable the Userscripts extension in Safari (aA menu > Manage Extensions, allow on all websites). Select text on a page: Wording / Reply / Translate appear. The file embeds the helper token, so it is written 0600 outside the repo. Pages with a strict `connect-src` CSP can block the call to the helper.

## Android WebView

1. Copy `dist/wording.js` into app assets.
2. Inject it in `onPageFinished` (`evaluateJavascript`).
3. Optional: expose a `WordingNative.complete(payload)` JS interface that returns the model's
   message content string. The bootstrap uses it as the transport, avoiding page CORS limits.
   See `android/WebViewIntegration.kt`.
4. The in-page `W` badge lets the user choose base URL, model and API key on the device.

Phone without a model endpoint (the em-pi Android app does this): publish the helper on the tailnet and let the
page use it for everything. The helper keeps the model endpoint and key; the page only holds the helper token.

```
sudo tailscale serve --bg --https=9322 http://127.0.0.1:9322   # https://<host>.ts.net:9322, tailnet only
npm run helper:link                                            # QR code: wording-helper://setup?url=...&token=...
```
Set `completeViaHelper: true` with `replyHelperUrl` and `replyHelperToken`; wording checks then go to
the token-gated `POST /complete` (messages only: endpoint, key and model are the helper's). Requests that
arrive through a proxy (`X-Forwarded-For`, `Tailscale-User-Login`) always need the token, even without an
`Origin`. The em-pi app's `android/README.md` covers the app side.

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

## Reply and writing style

Select text on a page (or in a field) and click **Reply**. The card drafts an answer with the
configured model, grounded in snippets the helper retrieves from your local projects (RAG, tasks,
behaviors, learnings, features, architecture, memory). Tone and length, source and project
toggles, per-snippet checkboxes, **Regenerate**, shorter/longer refinements, **Copy** and
**Replace** (in a field) are on the card. Options: the **Reply** section of the options page, or
the in-page settings panel for the userscript.

Reply helper (`companion/reply-helper.mjs`, `127.0.0.1:9322`, `X-Reply-Token` header, token in
`~/.config/reply-assistant/token`; env vars keep their `REPLY_*` names):

```
cp companion/reply-helper.service ~/.config/systemd/user/   # ExecStart: ~/Develop/wording/companion/reply-helper.mjs
systemctl --user daemon-reload && systemctl --user enable --now reply-helper.service
npm run install:min   # writes ~/.config/Min/userscripts/wording-assistant.user.js with the helper token
```

Writing style (local only):
- Learned from text you type in textareas and rich-text fields (on blur) and from wording
  suggestions you accept. Never from generated replies, password fields or single-line inputs.
  Eligible text is 20-2000 characters.
- Stored as a small profile (counts, traits, up to 16 redacted examples) in `chrome.storage.local`
  key `wordingStyle`, or `localStorage` key `wording:style` for the userscript/WebView. Never in
  `storage.sync`, never uploaded; the raw profile is never sent anywhere.
- A Reply prompt includes it only when **Learn my writing style** is on and at least 3 samples
  exist: a trait summary plus at most 3 redacted examples, sent to your configured model endpoint
  (in helper mode via the loopback helper, which does not store it).
- Turn learning off with the toggle; delete everything with **Clear style data** (options page or
  settings panel).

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
npm run test:unit    # config, prompt, offset parsing, reply prompt and style tests
npm run test:helper  # reply helper HTTP + project discovery + parsers
npm run test:browser # Playwright: marks/tip/apply on textarea/input/contenteditable, WebView
                     # native bridge + settings, unpacked Chromium extension + options page,
                     # Reply card and style learning (standalone + extension)
npm test             # build + unit + helper + browser
```

Playwright uses the system Chromium at `/run/current-system/sw/bin/chromium` and the global
Playwright install under `~/.npm-packages/lib/node_modules/playwright`.

## Notes / limits

- Password fields and `data-wording-ignore` subtrees are never read or sent.
- Content inside cross-origin iframes is handled by the extension (`all_frames: true`); a plain
  userscript only sees the top frame.
- Android WebView has no extension API; the injected bundle is the supported path. Reply works
  there through the helper over HTTP (`replyHelperUrl`); the old `ReplyNative` bridge is gone.
- `qwen3.6-flash` must be served by your configured endpoint. The OAuth gateway serves it as
  `alibaba-token-plan/qwen3.6-flash`; the local LiteLLM gateway on this host exposes `qwen-gw-*`
  aliases (plus `gemini-gw-2-5-flash`). Point `baseUrl`/`model` at any endpoint that serves the
  model you want.
- Selection rewording (`selectionAction`, default true) shows a floating **Wording** button after
  selecting text in editable fields; the rewrite card can Replace in place or Copy. Page-level
  selections outside inputs are supported with Copy.


## Publishing to addons.mozilla.org (AMO) / signing for Zen

The Zen warning **"could not be verified for use in Twilight. Proceed with caution."**
appears for unsigned sideloaded extensions (installed with `xpinstall.signatures.required=false`).
Installing an AMO-signed XPI removes it.

AMO requirements handled in the build:
- MV3 Firefox manifest: `dist/firefox-amo/manifest.json` and upload archive
  `dist/wording-assistant-amo.zip` (contents at zip root).
- `browser_specific_settings.gecko.id` = `wording-assistant@local` (matches the existing
  sideloaded install so storage/config carries over).
- `browser_specific_settings.gecko.data_collection_permissions.required` =
  `["websiteContent", "authenticationInfo"]` (required for new AMO submissions since Nov 2025;
  user text and configured API credentials are transmitted to the user-chosen model endpoint).
- `strict_min_version` = `142.0`; `web-ext lint` reports 0 errors / 0 warnings / 0 notices.
- `PRIVACY.md` and MIT `LICENSE` are in the repo for the AMO listing form.

QA before upload:

```
npm run build
npx web-ext lint --source-dir dist/firefox-amo
```

Signing/submitting requires AMO API credentials (JWT issuer + secret from
https://addons.mozilla.org/developers/addon/api/key/):

```
# Self-distributed (unlisted) signed XPI — fastest, removes Zen warning, not public
npx web-ext sign --source-dir dist/firefox-amo --channel unlisted \
  --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET"

# Public AMO listing (reviewed; add --amo-metadata for listing details)
npx web-ext sign --source-dir dist/firefox-amo --channel listed \
  --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET"
```

With credentials in `~/.config/em/secrets.env` as `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`, the
unlisted path produces a signed `wording-assistant@local` XPI in `web-ext-artifacts/`; copy that
XPI to `<zen-profile>/extensions/wording-assistant@local.xpi` and restart Zen. Listed publishing
is done from https://addons.mozilla.org/developers/ (or the same `--channel listed` command) and
needs listing copy, screenshots and review.


## Publishing to the Chrome Web Store

The Chromium MV3 build is packaged at `dist/wording-assistant-chromium.zip` (manifest at zip root).

1. Create/register a Chrome Web Store developer account at https://chrome.google.com/webstore/devconsole
   (one-time USD 5 registration fee, Google account).
2. Developer Dashboard -> New item -> upload `dist/wording-assistant-chromium.zip`.
3. Store listing: name "Wording Assistant", summary/description from README, category (Productivity),
   icon (128px generated), at least one screenshot (1280x800 or 640x480).
4. Privacy practices:
   - Privacy policy URL: https://github.com/dinhanhtu/wording-assistant/blob/main/PRIVACY.md
   - Data usage: website content + authentication info (sent only to the user-configured model endpoint).
   - Permission justification:
     - `storage`: save user settings (model, endpoint, language, tone).
     - `<all_urls>` host permission / content scripts: detect editable fields on pages and inject the
       inline wording marks, tip and selection-rewording overlay; background fetches the user-configured
       OpenAI-compatible endpoint (including localhost OAuth gateway).
5. Submit for review. Chrome signs and assigns the CWS extension ID automatically; updates are uploaded
   as new ZIP versions in the dashboard.

Programmatic upload requires Chrome Web Store API OAuth credentials (Chrome Web Store Publisher API
client ID/secret + refresh token) for the developer account; without those, upload the ZIP in the
developer dashboard.
