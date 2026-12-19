package us.ninosh.wording;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.json.JSONObject;
import org.junit.Test;

import java.io.IOException;
import java.util.List;

public class HelperApiTest {
    @Test
    public void providersKeepTheirSignedInState() throws Exception {
        List<HelperApi.Provider> list = HelperApi.parseProviders(
                "{\"providers\":[{\"id\":\"anthropic\",\"label\":\"Claude (Anthropic)\",\"loggedIn\":true},{\"id\":\"google-ai-ultra\"}]}");
        assertEquals(2, list.size());
        assertEquals("anthropic", list.get(0).id);
        assertTrue(list.get(0).loggedIn);
        assertEquals("google-ai-ultra", list.get(1).label); // no label: the id stands in
        assertFalse(list.get(1).loggedIn);
    }

    @Test
    public void modelsAreTheGatewayIds() throws Exception {
        assertEquals(List.of("a/x", "b/y"), HelperApi.parseModels("{\"object\":\"list\",\"data\":[{\"id\":\"a/x\"},{\"id\":\"b/y\"}]}"));
    }

    @Test
    public void anUnexpectedAnswerIsAnErrorNotAnEmptyList() {
        for (String bad : new String[] {"<html>", "{}", "{\"providers\":[{\"label\":\"no id\"}]}"}) {
            try {
                HelperApi.parseProviders(bad);
                fail("accepted " + bad);
            } catch (IOException expected) {
                assertTrue(expected.getMessage().contains("unexpected"));
            }
        }
    }

    @Test
    public void aLoginSessionSucceedsOnlyWhenDoneWithoutAFailure() throws Exception {
        HelperApi.Login waiting = new HelperApi.Login(new JSONObject(
                "{\"id\":\"s1\",\"running\":true,\"done\":false,\"status\":\"waiting\",\"url\":\"https://login.example/x\",\"prompt\":\"Paste the code\"}"));
        assertFalse(waiting.succeeded());
        assertEquals("https://login.example/x", waiting.url);
        assertEquals("Paste the code", waiting.prompt);
        assertTrue(new HelperApi.Login(new JSONObject("{\"id\":\"s1\",\"done\":true,\"status\":\"done\"}")).succeeded());
        HelperApi.Login failed = new HelperApi.Login(new JSONObject("{\"id\":\"s1\",\"done\":true,\"status\":\"error\",\"error\":\"timed out\"}"));
        assertFalse(failed.succeeded());
        assertEquals("timed out", failed.error);
    }
}
