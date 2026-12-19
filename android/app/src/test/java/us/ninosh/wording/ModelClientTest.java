package us.ninosh.wording;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.json.JSONObject;
import org.junit.Test;

import java.io.IOException;

public class ModelClientTest {
    @Test
    public void requestCarriesTheModelAndBothMessages() throws Exception {
        JSONObject o = new JSONObject(ModelClient.request("gpt-4o-mini", "be brief", "hello"));
        assertEquals("gpt-4o-mini", o.getString("model"));
        assertEquals("system", o.getJSONArray("messages").getJSONObject(0).getString("role"));
        assertEquals("hello", o.getJSONArray("messages").getJSONObject(1).getString("content"));
    }

    @Test
    public void aLongSelectionIsCutNotRejected() throws Exception {
        String sent = new JSONObject(ModelClient.request("m", "s", "x".repeat(Prompts.MAX_CHARS + 500)))
                .getJSONArray("messages").getJSONObject(1).getString("content");
        assertEquals(Prompts.MAX_CHARS, sent.length());
    }

    @Test
    public void parsesTheFirstChoiceTrimmed() throws Exception {
        assertEquals("Xin chào", ModelClient.parse(200, "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":\"  Xin chào\\n\"}}]}"));
    }

    @Test
    public void anOpenAiStyleErrorShowsItsMessage() {
        assertFailure(401, "{\"error\":{\"message\":\"Incorrect API key provided\",\"type\":\"invalid_request_error\"}}", "Incorrect API key provided");
    }

    @Test
    public void aPlainStringErrorAndABodylessErrorStillExplainThemselves() {
        assertFailure(429, "{\"error\":\"rate limited\"}", "rate limited");
        assertFailure(502, "<html>bad gateway</html>", "502");
    }

    @Test
    public void anEmptyOrOddAnswerIsAFailureNotAnEmptyResult() {
        assertFailure(200, "{\"choices\":[]}", "nothing");
        assertFailure(200, "{\"choices\":[{\"message\":{\"content\":\"  \"}}]}", "nothing");
        assertFailure(200, "not json", "unexpected");
    }

    private static void assertFailure(int status, String json, String expected) {
        try {
            ModelClient.parse(status, json);
            fail("expected a failure");
        } catch (IOException e) {
            assertTrue(e.getMessage(), e.getMessage().contains(expected));
        }
    }
}
