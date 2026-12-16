# Wording Assistant privacy policy

Wording Assistant does not operate any developer-controlled servers, analytics, or telemetry.

- **Text you check or rewrite**: The text you type in a tracked form field or select for rewording is sent to the model endpoint you configure in the extension settings (for example a local gateway on `127.0.0.1` or an OpenAI-compatible API you choose). It is processed there to return wording issues or a rewrite and is not stored by the extension beyond the page you are editing.
- **Credentials**: Your API key / gateway token and OAuth credentials are stored in your browser's extension storage (or local credentials managed by your local `omp` auth helper). They are sent only to the endpoint you configure to authenticate your request. Credentials remain on your machine unless you configure a remote endpoint and send them to it.
- **Local helper (optional)**: The optional OAuth helper runs only on `127.0.0.1` and manages logins for providers you choose (Alibaba/QwenCloud, Anthropic Claude, Google AI Ultra). It is not required for API-key mode.
- **Settings**: Base URL, model, language, tone and debounce are stored in browser local extension storage.

The extension does not collect, sell, or share personal data with the extension developer. Third-party model endpoints you configure have their own privacy policies.
