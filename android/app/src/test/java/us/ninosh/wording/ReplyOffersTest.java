package us.ninosh.wording;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.app.Notification;

import org.junit.Test;

public class ReplyOffersTest {
    @Test
    public void offersForAnOrdinaryMessageWithAReplyBox() {
        assertTrue(ReplyOffers.wants(false, 0, true, "see you at 7?", true));
    }

    @Test
    public void neverOffersWithoutAReplyBoxOrWhenDraftsAreOff() {
        assertFalse(ReplyOffers.wants(false, 0, false, "hi", true));
        assertFalse(ReplyOffers.wants(false, 0, true, "hi", false));
    }

    @Test
    public void neverAnswersItsOwnOfferSummariesOrOngoingNotifications() {
        assertFalse(ReplyOffers.wants(true, 0, true, "hi", true));
        assertFalse(ReplyOffers.wants(false, Notification.FLAG_GROUP_SUMMARY, true, "3 new messages", true));
        assertFalse(ReplyOffers.wants(false, Notification.FLAG_ONGOING_EVENT, true, "Playing", true));
    }

    @Test
    public void blankTextGetsNoOffer() {
        assertFalse(ReplyOffers.wants(false, 0, true, "  ", true));
        assertFalse(ReplyOffers.wants(false, 0, true, null, true));
    }
}
