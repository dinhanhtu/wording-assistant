package us.ninosh.wording;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.List;

/**
 * Reads other apps' message notifications (the user grants this in Settings, "Notification access", and turns it on in
 * the app) and answers each one that has a reply box with a quiet "Draft a reply" notification. The message text goes
 * to the user's model only after that offer is tapped; until then it stays in this process.
 */
public final class MessageListener extends NotificationListenerService {
    private static final String CHANNEL = "reply_drafts";
    private static final int OFFER_ID = 2;
    static final String KEY_DRAFTS = "drafts_on";

    @Override
    public void onListenerConnected() {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, getString(R.string.channel_drafts), NotificationManager.IMPORTANCE_LOW));
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        Notification n = sbn.getNotification();
        Notification.Action reply = PendingReplies.replyAction(n);
        String text = messageText(n);
        boolean on = ModelConfig.prefs(this).getBoolean(KEY_DRAFTS, false) && ModelConfig.saved(this) != null;
        if (!ReplyOffers.wants(getPackageName().equals(sbn.getPackageName()), n.flags, reply != null, text, on)) return;

        Bundle x = n.extras;
        CharSequence who = x.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE);
        if (who == null) who = x.getCharSequence(Notification.EXTRA_TITLE);
        int id = PendingReplies.hold(reply);
        Intent open = new Intent(this, ReplyDraftActivity.class)
                .putExtra(Intent.EXTRA_TEXT, text)
                .putExtra(ActionActivity.EXTRA_REPLY_ID, id);
        PendingIntent tap = PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification offer = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(getString(R.string.draft_offer))
                .setContentText(who) // the sender only: the message itself is not repeated on the lock screen
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .build();
        getSystemService(NotificationManager.class).notify(offerTag(sbn), OFFER_ID, offer);
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        if (!getPackageName().equals(sbn.getPackageName())) {
            getSystemService(NotificationManager.class).cancel(offerTag(sbn), OFFER_ID);
        }
    }

    private static String offerTag(StatusBarNotification sbn) {
        return "reply:" + sbn.getKey();
    }

    /** The newest message of a conversation, or the plain text of a one-off notification. */
    static String messageText(Notification n) {
        Bundle x = n.extras;
        Parcelable[] messages = x.getParcelableArray(Notification.EXTRA_MESSAGES);
        // Older Android has no public parser for these; its EXTRA_TEXT already shows the newest message.
        if (Build.VERSION.SDK_INT >= 30 && messages != null && messages.length > 0) {
            List<Notification.MessagingStyle.Message> list = Notification.MessagingStyle.Message.getMessagesFromBundleArray(messages);
            if (!list.isEmpty()) return String.valueOf(list.get(list.size() - 1).getText());
        }
        CharSequence big = x.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence text = big != null ? big : x.getCharSequence(Notification.EXTRA_TEXT);
        return text == null ? null : text.toString();
    }

    static boolean granted(Context ctx) {
        String all = Settings.Secure.getString(ctx.getContentResolver(), "enabled_notification_listeners");
        return all != null && all.contains(new ComponentName(ctx, MessageListener.class).flattenToString());
    }
}
