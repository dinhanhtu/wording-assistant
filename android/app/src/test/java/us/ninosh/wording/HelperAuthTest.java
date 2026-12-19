package us.ninosh.wording;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.junit.Test;

import java.io.IOException;

public class HelperAuthTest {
    @Test
    public void sendsBothCredentialsWhenBothAreKnown() {
        assertArrayEquals(new String[] {"X-Reply-Token", "t", "cf-access-token", "jwt"}, HelperAuth.headers("t", "jwt"));
        assertArrayEquals(new String[] {"cf-access-token", "jwt"}, HelperAuth.headers("", "jwt"));
        assertArrayEquals(new String[] {"X-Reply-Token", "t"}, HelperAuth.headers("t", ""));
    }

    @Test
    public void aRedirectIsTheLoginPageNotAnAnswer() {
        assertTrue(HelperAuth.loginRedirect(302));
        assertFalse(HelperAuth.loginRedirect(200));
        assertFalse(HelperAuth.loginRedirect(401));
        try {
            ModelClient.parseHelper(302, "<html>sign in</html>");
            fail("a login redirect must not parse as a model answer");
        } catch (IOException e) {
            assertEquals(HelperAuth.LOGIN_NEEDED, e.getMessage());
        }
        try {
            ModelClient.parseHelper(403, "<html>Forbidden</html>");
            fail();
        } catch (IOException e) {
            assertEquals(HelperAuth.LOGIN_NEEDED, e.getMessage());
        }
    }

    @Test
    public void readsTheAccessCookieOutOfTheCookieString() {
        assertEquals("a.b.c", AccessLogin.cookieValue("x=1; CF_Authorization=a.b.c; y=2", "CF_Authorization"));
        assertNull(AccessLogin.cookieValue("CF_AuthorizationX=1; x=2", "CF_Authorization"));
        assertNull(AccessLogin.cookieValue("CF_Authorization=", "CF_Authorization"));
        assertNull(AccessLogin.cookieValue(null, "CF_Authorization"));
    }

    @Test
    public void hostIsLowercasedAndEmptyWhenNotAUrl() {
        assertEquals("help.ninosh.us", ModelConfig.hostOf("https://Help.Ninosh.us"));
        assertEquals("", ModelConfig.hostOf("not a url"));
    }
}
