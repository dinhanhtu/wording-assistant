package us.ninosh.wording;

import android.app.Notification;

/** Which notifications of other apps get a "Draft a reply" offer. */
final class ReplyOffers {
    private ReplyOffers() {}

    /**
     * Only a real message with a reply box, from another app, once a model is set and the user turned drafts on.
     * Ongoing and grouped-summary notifications repeat what the individual ones already say, and the offer must not
     * answer its own offer.
     */
    static boolean wants(boolean ownApp, int flags, boolean hasReplyBox, String text, boolean enabled) {
        if (ownApp || !enabled || !hasReplyBox) return false;
        if ((flags & (Notification.FLAG_GROUP_SUMMARY | Notification.FLAG_ONGOING_EVENT)) != 0) return false;
        return text != null && !text.trim().isEmpty();
    }
}
