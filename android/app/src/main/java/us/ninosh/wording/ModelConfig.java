package us.ninosh.wording;

import android.content.Context;
import android.content.SharedPreferences;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/**
 * The model the user brought, in one of two modes. Key mode: an OpenAI-compatible base URL, their own key and a model
 * name. OAuth mode: the URL and token of the user's own PC helper (which holds the OAuth logins) and an optional model
 * id. Plus the language to translate into. It lives in this app's private storage only; nothing in the app ships a key.
 */
final class ModelConfig {
    private static final String PREFS = "wording";

    final String baseUrl;
    final String apiKey;
    final String model;
    final String language;
    /** True in OAuth mode: {@code baseUrl} is the helper, {@code apiKey} its token, {@code model} optional. */
    final boolean viaHelper;
    /** OAuth mode only: the Cloudflare Access login for the helper, or empty. */
    final String access;

    ModelConfig(String baseUrl, String apiKey, String model, String language, boolean viaHelper, String access) {
        this.baseUrl = baseUrl;
        this.apiKey = apiKey;
        this.model = model;
        this.language = language;
        this.viaHelper = viaHelper;
        this.access = access;
    }

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean oauthMode(Context ctx) {
        return "oauth".equals(prefs(ctx).getString("mode", "key"));
    }

    /**
     * The saved model of the active mode, or null until it is complete: URL, key and model name in key mode (a local
     * model may use any key, but not none); helper URL and token in OAuth mode.
     */
    static ModelConfig saved(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String language = p.getString("language", defaultLanguage());
        if (oauthMode(ctx)) {
            String url = checkUrl(p.getString("hurl", ""));
            String token = p.getString("htoken", "").trim();
            String access = url == null ? "" : accessFor(ctx, url);
            return url == null || (token.isEmpty() && access.isEmpty()) ? null
                    : new ModelConfig(url, token, p.getString("hmodel", "").trim(), language, true, access);
        }
        String url = checkUrl(p.getString("url", ""));
        String key = p.getString("key", "").trim();
        String model = p.getString("model", "").trim();
        if (url == null || key.isEmpty() || model.isEmpty()) return null;
        return new ModelConfig(url, key, model, language, false, "");
    }

    /** Saves the key-mode fields and makes key mode the active one. */
    static void save(Context ctx, String url, String key, String model, String language) {
        prefs(ctx).edit().putString("mode", "key").putString("url", url.trim()).putString("key", key.trim())
                .putString("model", model.trim()).putString("language", language.trim()).apply();
    }

    /** Saves the OAuth-mode fields and makes OAuth mode the active one. The key-mode fields are kept. */
    static void saveOauth(Context ctx, String helperUrl, String token, String model, String language) {
        prefs(ctx).edit().putString("mode", "oauth").putString("hurl", helperUrl.trim()).putString("htoken", token.trim())
                .putString("hmodel", model.trim()).putString("language", language.trim()).apply();
    }

    /** Keeps a Cloudflare Access login, tied to the helper's host so it is never sent anywhere else. */
    static void saveAccess(Context ctx, String helperUrl, String jwt) {
        prefs(ctx).edit().putString("haccess", jwt).putString("haccesshost", hostOf(helperUrl)).apply();
    }

    /** The saved Access login if it belongs to this helper's host, else empty. */
    static String accessFor(Context ctx, String helperUrl) {
        SharedPreferences p = prefs(ctx);
        String host = hostOf(helperUrl);
        return !host.isEmpty() && host.equals(p.getString("haccesshost", "")) ? p.getString("haccess", "") : "";
    }

    static String hostOf(String url) {
        try {
            String h = new URI(url == null ? "" : url.trim()).getHost();
            return h == null ? "" : h.toLowerCase(Locale.ROOT);
        } catch (URISyntaxException e) {
            return "";
        }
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
