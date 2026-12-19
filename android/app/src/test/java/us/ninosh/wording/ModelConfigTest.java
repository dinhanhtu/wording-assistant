package us.ninosh.wording;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class ModelConfigTest {
    @Test
    public void httpsIsAcceptedAndATrailingSlashDropped() {
        assertEquals("https://api.openai.com/v1", ModelConfig.checkUrl(" https://api.openai.com/v1/ "));
    }

    @Test
    public void plainHttpOnlyForAModelOnThePhoneOrTheOwnNetwork() {
        assertEquals("http://localhost:11434/v1", ModelConfig.checkUrl("http://localhost:11434/v1"));
        assertEquals("http://192.168.1.5:8080/v1", ModelConfig.checkUrl("http://192.168.1.5:8080/v1"));
        assertEquals("http://172.20.0.2/v1", ModelConfig.checkUrl("http://172.20.0.2/v1"));
        assertEquals("http://100.89.17.83:1234/v1", ModelConfig.checkUrl("http://100.89.17.83:1234/v1"));
        assertEquals("http://mybox.local/v1", ModelConfig.checkUrl("http://mybox.local/v1"));
    }

    @Test
    public void aKeyNeverGoesOverPlainHttpToTheInternet() {
        assertNull(ModelConfig.checkUrl("http://api.openai.com/v1"));
        assertNull(ModelConfig.checkUrl("http://172.32.0.1/v1")); // just outside 172.16/12
        assertNull(ModelConfig.checkUrl("http://100.128.0.1/v1")); // just outside 100.64/10
        assertNull(ModelConfig.checkUrl("http://8.8.8.8/v1"));
    }

    @Test
    public void garbageIsRefused() {
        assertNull(ModelConfig.checkUrl(""));
        assertNull(ModelConfig.checkUrl(null));
        assertNull(ModelConfig.checkUrl("api.openai.com/v1"));
        assertNull(ModelConfig.checkUrl("ftp://example.com"));
    }
}
