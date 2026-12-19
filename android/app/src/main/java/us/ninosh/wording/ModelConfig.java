package us.ninosh.wording;

import android.content.Context;
import android.content.SharedPreferences;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/**
 * The model the user brought: an OpenAI-compatible base URL, their own key, a model name and the language to translate
 * into. It lives in this app's private storage only; nothing in the app ships a key or signs anyone in.
 */
final class ModelConfig {
    private static final String PREFS = "wording";

    final String baseUrl;
    final String apiKey;
    final String model;
    final String language;

    ModelConfig(String baseUrl, String apiKey, String model, String language) {
        this.baseUrl = baseUrl;
        this.apiKey = apiKey;
        this.model = model;
        this.language = language;
    }

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** The saved model, or null until a URL, key and model name are all set. A local model may use any key, but not none. */
    static ModelConfig saved(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String url = checkUrl(p.getString("url", ""));
        String key = p.getString("key", "").trim();
        String model = p.getString("model", "").trim();
        if (url == null || key.isEmpty() || model.isEmpty()) return null;
        return new ModelConfig(url, key, model, p.getString("language", defaultLanguage()));
    }

    static void save(Context ctx, String url, String key, String model, String language) {
        prefs(ctx).edit().putString("url", url.trim()).putString("key", key.trim())
                .putString("model", model.trim()).putString("language", language.trim()).apply();
    }

    static String defaultLanguage() {
        return Locale.getDefault().getDisplayLanguage(Locale.ENGLISH);
    }

    /**
     * The base URL without a trailing slash, or null when it is not usable. https is always fine; plain http only for a
     * model on this phone or the user's own network, so a key never crosses the internet in the clear.
     */
    static String checkUrl(String raw) {
        if (raw == null) return null;
        String s = raw.trim().replaceAll("/+$", "");
        try {
            URI u = new URI(s);
            String host = u.getHost();
            if (host == null) return null;
            if ("https".equals(u.getScheme())) return s;
            return "http".equals(u.getScheme()) && isPrivateHost(host.toLowerCase(Locale.ROOT)) ? s : null;
        } catch (URISyntaxException e) {
            return null;
        }
    }

    private static boolean isPrivateHost(String h) {
        if (h.equals("localhost") || h.endsWith(".local") || h.endsWith(".lan") || h.indexOf('.') < 0) return true;
        String[] p = h.split("\\.");
        if (p.length != 4) return false;
        try {
            int a = Integer.parseInt(p[0]);
            int b = Integer.parseInt(p[1]);
            return a == 127 || a == 10 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31)
                    || (a == 100 && b >= 64 && b <= 127); // 100.64/10 is Tailscale's range
        } catch (NumberFormatException e) {
            return false;
        }
    }
}
