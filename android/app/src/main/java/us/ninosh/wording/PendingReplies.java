package us.ninosh.wording;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The inline-reply buttons of other apps' message notifications, kept in memory so a drafted reply can go out through
 * the app's own button once the user taps Send. Nothing is written to disk, so a restart forgets them, and a reply
 * for a conversation that moved on simply fails.
 */
final class PendingReplies {
    private static final int MAX = 20;
    private static final Map<Integer, Notification.Action> held = new LinkedHashMap<Integer, Notification.Action>() {
        @Override
        protected boolean removeEldestEntry(Map.Entry<Integer, Notification.Action> eldest) {
            return size() > MAX;
        }
    };
    private static int next;

    private PendingReplies() {}

    /** The first button of {@code n} that takes typed text, or null. */
    static Notification.Action replyAction(Notification n) {
        if (n.actions == null) return null;
        for (Notification.Action a : n.actions) {
            RemoteInput[] inputs = a.getRemoteInputs();
            if (inputs == null || a.actionIntent == null) continue;
            for (RemoteInput in : inputs) if (in.getAllowFreeFormInput()) return a;
        }
        return null;
    }

    static synchronized int hold(Notification.Action action) {
        held.put(++next, action);
        return next;
    }

    /** Fires the app's own reply button with {@code text}. False when the notification is gone or the app refused. */
    static boolean send(Context ctx, int id, String text) {
        Notification.Action action;
        synchronized (PendingReplies.class) {
            action = held.get(id);
        }
        if (action == null) return false;
        for (RemoteInput in : action.getRemoteInputs()) {
            if (!in.getAllowFreeFormInput()) continue;
            Intent fill = new Intent();
            Bundle results = new Bundle();
            results.putCharSequence(in.getResultKey(), text);
            RemoteInput.addResultsToIntent(action.getRemoteInputs(), fill, results);
            try {
                action.actionIntent.send(ctx, 0, fill);
                return true;
            } catch (PendingIntent.CanceledException e) {
                return false;
            }
        }
        return false;
    }
}
