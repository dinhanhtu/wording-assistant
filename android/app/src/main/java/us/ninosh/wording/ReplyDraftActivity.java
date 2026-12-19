package us.ninosh.wording;

/**
 * The offer notification's screen: the same panel as the selection menu, opened on a message notification. It is a
 * separate, unexported class so that no other app can hand it a reply id and text to send.
 */
public final class ReplyDraftActivity extends ActionActivity {
    @Override
    int replyId() {
        return getIntent().getIntExtra(EXTRA_REPLY_ID, -1);
    }
}
