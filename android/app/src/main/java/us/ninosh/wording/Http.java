package us.ninosh.wording;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** One blocking HTTP call with auth headers. Run it off the main thread. Redirects are not followed. */
final class Http {
    final int status;
    final String body;

    private Http(int status, String body) {
        this.status = status;
        this.body = body;
    }

    /** {@code headers} are name, value pairs. {@code body} null makes it a plain GET; otherwise a JSON POST. */
    static Http call(String url, String[] headers, String body, int readTimeoutMs) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(10_000);
            c.setReadTimeout(readTimeoutMs);
            c.setInstanceFollowRedirects(false); // an Access login page must not be mistaken for the answer
            for (int i = 0; i + 1 < headers.length; i += 2) c.setRequestProperty(headers[i], headers[i + 1]);
            if (body != null) {
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8));
            }
            int status = c.getResponseCode();
            return new Http(status, read(status < 400 ? c.getInputStream() : c.getErrorStream()));
        } finally {
            c.disconnect();
        }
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
