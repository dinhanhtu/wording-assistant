# Wording for Android

A standalone app, separate from em-pi. Select text in any app and pick **Wording** in the selection menu to translate it,
improve it or draft a reply; **Replace** writes the result back when the field is editable. Optionally it reads message
notifications and offers a quiet "Draft a reply" notification for each one that has a reply box.

- **No Wording account, no Wording server, no key in the APK.** You bring the model, in one of two modes:
  - **My API key:** any OpenAI-compatible model: a base URL such as `https://api.openai.com/v1`, your own key and a
    model name (OpenAI, OpenRouter, Groq, a local Ollama…). The key is kept in the app's private storage (backups are
    off) and is sent only to that URL.
  - **OAuth (my PC):** the address and token of your own `companion/reply-helper.mjs` (reachable over Tailscale). **Sign
    in…** lists its providers (Claude, Gemini, Alibaba), opens the login page on the phone and relays the code back; the
    OAuth sign-in itself lives on the PC and the app holds no OAuth credential. **Pick model…** chooses from the PC's
    models. This mode needs that helper running; without it, use the key mode. A helper published behind Cloudflare
    Access (`REPLY_ACCESS_TEAM` and `REPLY_ACCESS_AUD` set on the helper, see `companion/access-jwt.mjs`) needs no
    token: **Cloudflare login…** signs in on the Access page and the app keeps the login for that host only. Use the
    one-time PIN identity provider; Google refuses to sign in inside a WebView.
  Plain `http://` is accepted only for a model or helper on the phone or the user's own network (loopback, private
  ranges, Tailscale, `.local`).
- **Reply drafts are opt-in twice:** the switch in the app, and Android's own "Notification access". A message's text is
  sent to your model only when you tap the offer; nothing reaches the chat app until you tap **Send**, which fires that
  app's own reply button.
- Not included: the browser extension's glossary, learning and page-wide marks. Those stay in the extension.

## Build

```
nix-build sdk.nix -o .sdk      # once: the Android SDK
./release.sh                   # tests, lint, signed release APK
```

`release.sh` signs with a key outside the repo (the one-time `keytool` command is at the top of the script). Without
`WORDING_KEYSTORE` set, `assembleRelease` leaves an unsigned APK, which Android will not install.

Unit tests cover URL checking, request and response handling, prompts and which notifications get an offer. The
selection menu, the listener and the send path need a device and are not covered by tests.
