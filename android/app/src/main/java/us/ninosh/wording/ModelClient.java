package us.ninosh.wording;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;

/**
 * One blocking model call: either an OpenAI-compatible {@code /chat/completions} with the user's own key, or, in OAuth
 * mode, the user's own PC helper's {@code /complete}. Run it off the main thread.
 */
final class ModelClient {
    private static final int READ_TIMEOUT_MS = 60_000; // a slow model, not a dead server

    private ModelClient() {}

    static String complete(ModelConfig cfg, String system, String user) throws IOException {
        if (cfg.viaHelper) {
            Http r = Http.call(cfg.baseUrl + "/complete", HelperAuth.headers(cfg.apiKey, cfg.access),
                    helperRequest(cfg.model, system, user), READ_TIMEOUT_MS);
            return parseHelper(r.status, r.body);
        }
        Http r = Http.call(cfg.baseUrl + "/chat/completions", new String[] {"Authorization", "Bearer " + cfg.apiKey},
                request(cfg.model, system, user), READ_TIMEOUT_MS);
        return parse(r.status, r.body);
    }

    static String request(String model, String system, String user) {
        try {
            return new JSONObject().put("model", model).put("messages", messages(system, user)).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e); // only a NaN number can fail here, and there is none
        }
    }

    /** The helper takes the messages and, optionally, a model id; its endpoint and key stay its own. */
    static String helperRequest(String model, String system, String user) {
        try {
            JSONObject o = new JSONObject().put("messages", messages(system, user));
            if (model != null && !model.isEmpty()) o.put("model", model);
            return o.toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private static JSONArray messages(String system, String user) throws JSONException {
        return new JSONArray()
                .put(new JSONObject().put("role", "system").put("content", system))
                .put(new JSONObject().put("role", "user").put("content", Prompts.clip(user)));
    }

    /** The model's text; the server's own message when it refused (OpenAI-style {@code error.message} or a plain {@code error}). */
    static String parse(int status, String json) throws IOException {
        try {
            JSONObject o = new JSONObject(json);
            if (status >= 400) throw new IOException(errorText(o, status));
            JSONArray choices = o.optJSONArray("choices");
            String content = choices == null || choices.length() == 0 ? ""
                    : choices.getJSONObject(0).getJSONObject("message").optString("content").trim();
            if (content.isEmpty()) throw new IOException("the model returned nothing");
            return content;
        } catch (JSONException e) {
            throw new IOException(status >= 400 ? "the server answered " + status : "the server sent something unexpected");
        }
    }

    /** The text from a helper answer {@code {content}}; its own message when it refused. */
    static String parseHelper(int status, String json) throws IOException {
        if (HelperAuth.loginRedirect(status)) throw new IOException(HelperAuth.LOGIN_NEEDED);
        try {
            JSONObject o = new JSONObject(json);
            if (status >= 400) throw new IOException(errorText(o, status));
            String content = o.optString("content").trim();
            if (content.isEmpty()) throw new IOException("the model returned nothing");
            return content;
        } catch (JSONException e) {
            if (status == 401 || status == 403) throw new IOException(HelperAuth.LOGIN_NEEDED); // Access's own page
            throw new IOException(status >= 400 ? "the helper answered " + status : "the helper sent something unexpected");
        }
    }

    private static String errorText(JSONObject o, int status) {
        JSONObject nested = o.optJSONObject("error");
        String text = nested != null ? nested.optString("message") : o.optString("error");
        return text == null || text.isEmpty() ? "the server answered " + status : text;
    }
}
