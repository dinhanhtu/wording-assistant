package us.ninosh.wording;

/** What each action asks the model to do. */
final class Prompts {
    enum Kind { TRANSLATE, IMPROVE, REPLY }

    static final int MAX_CHARS = 4000;

    private Prompts() {}

    static String system(Kind kind, String language) {
        switch (kind) {
            case TRANSLATE:
                return "You are a translator. Translate the user's text into " + language + ".\n"
                        + (language.equalsIgnoreCase("English") ? ""
                                : "If the text is already " + language + ", translate it into natural English instead.\n")
                        + "Keep names, numbers, code, links and line breaks. Reply with the translation only, no quotes or notes.";
            case IMPROVE:
                return "You improve wording. Fix grammar, spelling and clarity in the user's text, keeping its meaning, tone and language.\n"
                        + "Reply with the revised text only, no quotes or notes.";
            default:
                return "You draft replies. The user's text is a message they received. Write a short, friendly reply in the same language as the message.\n"
                        + "Reply with the draft only, no quotes or notes.";
        }
    }

    /** Text past {@link #MAX_CHARS} is cut so one long selection cannot make the request fail. */
    static String clip(String text) {
        return text.length() > MAX_CHARS ? text.substring(0, MAX_CHARS) : text;
    }
}
