package us.ninosh.wording;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * The OAuth half of the settings: the address and token of the user's own PC helper, a model to ask for, and the
 * sign-in to providers (Claude, Gemini, Alibaba…) that runs on that PC. The phone only relays the login page and the
 * code the page gives back; no OAuth credential ever reaches this app.
 */
final class OAuthPanel extends LinearLayout {
    private interface Job<T> {
        T run() throws IOException;
    }

    private final Activity act;
    private final EditText url;
    private final EditText token;
    private final EditText model;
    private final TextView note;
    private final Handler ui = new Handler(Looper.getMainLooper());

    OAuthPanel(Activity act) {
        super(act);
        this.act = act;
        setOrientation(VERTICAL);
        android.content.SharedPreferences p = ModelConfig.prefs(act);
        addView(Ui.text(act, R.string.oauth_intro));
        url = Ui.field(act, this, R.string.helper_url_hint, p.getString("hurl", ""), InputType.TYPE_TEXT_VARIATION_URI);
        token = Ui.field(act, this, R.string.helper_token_hint, p.getString("htoken", ""), InputType.TYPE_TEXT_VARIATION_PASSWORD);
        model = Ui.field(act, this, R.string.helper_model_hint, p.getString("hmodel", ""), InputType.TYPE_CLASS_TEXT);
        LinearLayout row = new LinearLayout(act);
        row.addView(Ui.button(act, R.string.sign_in, this::providers));
        row.addView(Ui.button(act, R.string.pick_model, this::models));
        addView(row);
        addView(Ui.button(act, R.string.access_login, this::accessLogin));
        note = Ui.text(act, 0);
        addView(note);
    }

    String helperUrl() {
        return url.getText().toString();
    }

    String helperToken() {
        return token.getText().toString();
    }

    String modelId() {
        return model.getText().toString();
    }

    private HelperApi api() {
        String checked = ModelConfig.checkUrl(helperUrl());
        if (checked == null) {
            note.setText(R.string.bad_url);
            return null;
        }
        String access = ModelConfig.accessFor(act, checked);
        if (helperToken().trim().isEmpty() && access.isEmpty()) {
            note.setText(R.string.needs_token);
            return null;
        }
        return new HelperApi(checked, helperToken().trim(), access);
    }

    private void accessLogin() {
        String checked = ModelConfig.checkUrl(helperUrl());
        if (checked == null) {
            note.setText(R.string.bad_url);
            return;
        }
        AccessLogin.show(act, checked, jwt -> {
            ModelConfig.saveAccess(act, checked, jwt);
            note.setText(R.string.access_login_done);
        });
    }

    private void providers() {
        HelperApi api = api();
        if (api == null) return;
        run(api::providers, list -> {
            String[] names = new String[list.size()];
            for (int i = 0; i < names.length; i++) {
                HelperApi.Provider p = list.get(i);
                names[i] = act.getString(p.loggedIn ? R.string.provider_in : R.string.provider_out, p.label);
            }
            new AlertDialog.Builder(act).setTitle(R.string.providers_title)
                    .setItems(names, (d, which) -> signIn(api, list.get(which)))
                    .setNegativeButton(R.string.later, null).show();
        }, null);
    }

    private void models() {
        HelperApi api = api();
        if (api == null) return;
        run(api::models, ids -> {
            List<String> items = new ArrayList<>();
            items.add(act.getString(R.string.model_default));
            items.addAll(ids);
            new AlertDialog.Builder(act).setTitle(R.string.models_title)
                    .setItems(items.toArray(new String[0]), (d, which) -> model.setText(which == 0 ? "" : items.get(which)))
                    .setNegativeButton(R.string.later, null).show();
        }, null);
    }

    private void signIn(HelperApi api, HelperApi.Provider provider) {
        run(() -> api.start(provider.id), first -> showLogin(api, first), null);
    }

    private void showLogin(HelperApi api, HelperApi.Login first) {
        LinearLayout box = new LinearLayout(act);
        box.setOrientation(VERTICAL);
        int pad = Ui.dp(act, 16);
        box.setPadding(pad, pad, pad, 0);
        TextView info = Ui.text(act, 0);
        box.addView(info);
        EditText answer = Ui.field(act, box, R.string.login_answer_hint, "", InputType.TYPE_CLASS_TEXT);
        boolean[] open = {true};
        AlertDialog dialog = new AlertDialog.Builder(act).setTitle(R.string.login_title).setView(box)
                .setNeutralButton(R.string.login_open, null)
                .setPositiveButton(R.string.send, null)
                .setNegativeButton(R.string.login_cancel, null).create();
        dialog.setOnDismissListener(d -> open[0] = false);
        dialog.show();
        String[] pageUrl = {""};
        // The buttons are wired after show() so tapping them does not close the dialog.
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> openPage(pageUrl[0]));
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String text = answer.getText().toString();
            answer.setText("");
            run(() -> api.answer(first.id, text), l -> { }, null);
        });
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v -> {
            dialog.dismiss();
            run(() -> api.cancel(first.id), l -> note.setText(R.string.login_cancelled), null);
        });
        Runnable[] tick = new Runnable[1];
        Consumer<HelperApi.Login> show = l -> {
            if (!open[0]) return;
            pageUrl[0] = l.url;
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setEnabled(!l.url.isEmpty());
            if (l.done) {
                dialog.dismiss();
                note.setText(l.succeeded() ? act.getString(R.string.login_done) : act.getString(R.string.failed, l.error));
                return;
            }
            String ask = l.prompt.isEmpty() ? act.getString(R.string.login_wait) : l.prompt;
            info.setText(l.instructions.isEmpty() ? ask : l.instructions + "\n\n" + ask);
            ui.postDelayed(tick[0], 1500);
        };
        tick[0] = () -> {
            if (open[0]) run(() -> api.poll(first.id), show, dialog::dismiss);
        };
        show.accept(first);
    }

    private void openPage(String page) {
        Uri u = Uri.parse(page);
        if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) act.startActivity(new Intent(Intent.ACTION_VIEW, u));
    }

    /** Runs {@code job} off the main thread, then {@code ok} on it; a failure goes to the note and then {@code fail}. */
    private <T> void run(Job<T> job, Consumer<T> ok, Runnable fail) {
        note.setText(R.string.working);
        new Thread(() -> {
            try {
                T result = job.run();
                act.runOnUiThread(() -> {
                    note.setText("");
                    ok.accept(result);
                });
            } catch (IOException e) {
                act.runOnUiThread(() -> {
                    note.setText(act.getString(R.string.failed, e.getMessage()));
                    if (fail != null) fail.run();
                });
            }
        }).start();
    }
}
