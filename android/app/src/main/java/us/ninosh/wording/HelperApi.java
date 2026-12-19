package us.ninosh.wording;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * The login side of the user's own PC helper: which OAuth providers it is signed in to, signing in to one, and the
 * models it offers. Blocking calls; run them off the main thread.
 */
final class HelperApi {
    private static final int TIMEOUT_MS = 20_000;

    static final class Provider {
        final String id;
        final String label;
        final boolean loggedIn;

        Provider(String id, String label, boolean loggedIn) {
            this.id = id;
            this.label = label;
            this.loggedIn = loggedIn;
        }
    }

    /** A sign-in running on the PC: a page to open, maybe a prompt to answer, finally done or failed. */
    static final class Login {
        final String id;
        final boolean done;
        final String status;
        final String url;
        final String prompt;
        final String instructions;
        final String error;

        Login(JSONObject o) {
            id = o.optString("id");
            done = o.optBoolean("done");
            status = o.optString("status");
            url = o.optString("url");
            prompt = o.optString("prompt");
            instructions = o.optString("instructions");
            error = o.optString("error");
        }

        boolean succeeded() {
            return done && "done".equals(status);
        }
    }

    private final String base;
    private final String token;
    private final String access;

    /** {@code token} and {@code access} (a Cloudflare Access login) may each be empty, not both. */
    HelperApi(String base, String token, String access) {
        this.base = base;
        this.token = token;
        this.access = access;
    }

    List<Provider> providers() throws IOException {
        return parseProviders(get("/providers"));
    }

    List<String> models() throws IOException {
        return parseModels(get("/models"));
    }

    Login start(String provider) throws IOException {
        return login(post("/login", json("provider", provider)));
    }

    Login poll(String id) throws IOException {
        return login(get("/login/" + id));
    }

    Login answer(String id, String text) throws IOException {
        return login(post("/login/" + id + "/input", json("text", text)));
    }

    Login cancel(String id) throws IOException {
        return login(post("/login/" + id + "/cancel", "{}"));
    }

    static List<Provider> parseProviders(String json) throws IOException {
        try {
            JSONArray a = new JSONObject(json).getJSONArray("providers");
            List<Provider> out = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) {
                JSONObject p = a.getJSONObject(i);
                String id = p.getString("id");
                out.add(new Provider(id, p.optString("label", id), p.optBoolean("loggedIn")));
            }
            return out;
        } catch (JSONException e) {
            throw new IOException("the helper sent something unexpected");
        }
    }

    /** Model ids from an OpenAI-style {@code {data:[{id}]}} list. */
    static List<String> parseModels(String json) throws IOException {
        try {
            JSONArray a = new JSONObject(json).getJSONArray("data");
            List<String> out = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) out.add(a.getJSONObject(i).getString("id"));
            return out;
        } catch (JSONException e) {
            throw new IOException("the helper sent something unexpected");
        }
    }

    private static Login login(String json) throws IOException {
        try {
            return new Login(new JSONObject(json));
        } catch (JSONException e) {
            throw new IOException("the helper sent something unexpected");
        }
    }

    private static String json(String key, String value) {
        try {
            return new JSONObject().put(key, value).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private String get(String path) throws IOException {
        return checked(Http.call(base + path, HelperAuth.headers(token, access), null, TIMEOUT_MS));
    }

    private String post(String path, String body) throws IOException {
        return checked(Http.call(base + path, HelperAuth.headers(token, access), body, TIMEOUT_MS));
    }

    private static String checked(Http r) throws IOException {
        if (HelperAuth.loginRedirect(r.status)) throw new IOException(HelperAuth.LOGIN_NEEDED);
        if (r.status < 400) return r.body;
        String text = "";
        try {
            text = new JSONObject(r.body).optString("error");
        } catch (JSONException ignored) {
            // not JSON: fall back to the status below
        }
        // Access refuses a bad login with its own non-JSON page, so a bare 401/403 means the login is the problem
        if (text.isEmpty() && (r.status == 401 || r.status == 403)) throw new IOException(HelperAuth.LOGIN_NEEDED);
        throw new IOException(text.isEmpty() ? "the helper answered " + r.status : text);
    }
}
