package us.ninosh.wording;

import java.util.ArrayList;
import java.util.List;

/**
 * How a request proves itself to the user's PC helper: its token, and/or the Cloudflare Access login when the helper
 * sits behind one. Both are sent when both are known, because the Access edge reads only its own header and the helper
 * only the token.
 */
final class HelperAuth {
    static final String LOGIN_NEEDED = "Cloudflare login needed or expired: use Cloudflare login to sign in again.";

    private HelperAuth() {}

    /** Header name/value pairs for {@link Http#call}. */
    static String[] headers(String token, String access) {
        List<String> h = new ArrayList<>();
        if (token != null && !token.isEmpty()) {
            h.add("X-Reply-Token");
            h.add(token);
        }
        if (access != null && !access.isEmpty()) {
            h.add("cf-access-token");
            h.add(access);
        }
        return h.toArray(new String[0]);
    }

    /** Access answers an unauthenticated request with a redirect to its login page. */
    static boolean loginRedirect(int status) {
        return status >= 300 && status < 400;
    }
}
