package us.ninosh.wording;

import android.app.Activity;
import android.app.AlertDialog;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.function.Consumer;

/**
 * The Cloudflare Access login of a helper that sits behind one: its own login page in a WebView, until Access sets its
 * session cookie, which is then kept and sent to that helper. Access's one-time PIN works here; Google refuses to sign
 * in inside a WebView, so a Google identity provider does not.
 */
final class AccessLogin {
    private static final String COOKIE = "CF_Authorization";

    private AccessLogin() {}

    static void show(Activity act, String helperUrl, Consumer<String> onLogin) {
        WebView web = new WebView(act);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        AlertDialog dialog = new AlertDialog.Builder(act)
                .setTitle(R.string.access_login_title)
                .setView(web)
                .setNegativeButton(R.string.login_cancel, null)
                .create();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String page) {
                String jwt = cookieValue(CookieManager.getInstance().getCookie(helperUrl), COOKIE);
                if (jwt == null) return;
                CookieManager.getInstance().flush();
                dialog.dismiss();
                onLogin.accept(jwt);
            }
        });
        dialog.setOnDismissListener(d -> web.destroy());
        web.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(act, 420)));
        web.loadUrl(helperUrl + "/");
        dialog.show();
    }

    /** One cookie's value out of a {@code Cookie}-style string, or null. */
    static String cookieValue(String cookies, String name) {
        if (cookies == null) return null;
        for (String part : cookies.split(";")) {
            String p = part.trim();
            if (p.startsWith(name + "=") && p.length() > name.length() + 1) return p.substring(name.length() + 1);
        }
        return null;
    }
}
