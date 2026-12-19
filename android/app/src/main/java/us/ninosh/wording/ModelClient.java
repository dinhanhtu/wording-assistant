package us.ninosh.wording;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** One blocking OpenAI-compatible {@code /chat/completions} call with the user's own key. Run it off the main thread. */
final class ModelClient {
    private static final int READ_TIMEOUT_MS = 60_000; // a slow model, not a dead server

    private ModelClient() {}

    static String complete(ModelConfig cfg, String system, String user) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(cfg.baseUrl + "/chat/completions").openConnection();
        try {
            c.setRequestMethod("POST");
            c.setConnectTimeout(10_000);
            c.setReadTimeout(READ_TIMEOUT_MS);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Authorization", "Bearer " + cfg.apiKey);
            c.getOutputStream().write(request(cfg.model, system, user).getBytes(StandardCharsets.UTF_8));
            int status = c.getResponseCode();
            return parse(status, read(status < 400 ? c.getInputStream() : c.getErrorStream()));
        } finally {
            c.disconnect();
        }
    }

    static String request(String model, String system, String user) {
        try {
            JSONArray messages = new JSONArray()
                    .put(new JSONObject().put("role", "system").put("content", system))
                    .put(new JSONObject().put("role", "user").put("content", Prompts.clip(user)));
            return new JSONObject().put("model", model).put("messages", messages).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e); // only a NaN number can fail here, and there is none
        }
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

    private static String errorText(JSONObject o, int status) {
        JSONObject nested = o.optJSONObject("error");
        String text = nested != null ? nested.optString("message") : o.optString("error");
        return text == null || text.isEmpty() ? "the server answered " + status : text;
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try (InputStream src = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = src.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
}
