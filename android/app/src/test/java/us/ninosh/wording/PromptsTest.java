package us.ninosh.wording;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PromptsTest {
    @Test
    public void translateNamesTheUsersLanguageAndFallsBackToEnglish() {
        String s = Prompts.system(Prompts.Kind.TRANSLATE, "Vietnamese");
        assertTrue(s.contains("into Vietnamese"));
        assertTrue(s.contains("already Vietnamese, translate it into natural English"));
    }

    @Test
    public void translatingIntoEnglishHasNoEnglishFallbackToContradictIt() {
        assertFalse(Prompts.system(Prompts.Kind.TRANSLATE, "English").contains("instead"));
    }

    @Test
    public void improveKeepsTheLanguageAndReplyAnswersInTheMessagesLanguage() {
        assertTrue(Prompts.system(Prompts.Kind.IMPROVE, "French").contains("language"));
        assertTrue(Prompts.system(Prompts.Kind.REPLY, "French").contains("same language as the message"));
    }
}
