package us.ninosh.wording;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.IOException;

/**
 * "Wording" in the text-selection menu of other apps: translate, improve or draft a reply to the selected text with
 * the user's own model. Replace puts the result back when the field is editable; Copy always works.
 */
public class ActionActivity extends Activity {
    static final String EXTRA_REPLY_ID = "reply_id";

    private ModelConfig model;
    private String source = "";
    private TextView status;
    private EditText result;
    private Button apply;
    private int run; // a later tap makes an earlier, slower answer stale

    /** Set by {@link ReplyDraftActivity}: the text came from a notification and Send answers it. */
    int replyId() {
        return -1;
    }

    /** Replace only exists for the selection menu, and only when the field accepts the new text. */
    private boolean canReplace() {
        Intent in = getIntent();
        return Intent.ACTION_PROCESS_TEXT.equals(in.getAction()) && !in.getBooleanExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, false);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        model = ModelConfig.saved(this);
        CharSequence picked = getIntent().getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
        if (picked == null) picked = getIntent().getCharSequenceExtra(Intent.EXTRA_TEXT);
        source = picked == null ? "" : picked.toString().trim();
        if (model == null || source.isEmpty()) {
            Toast.makeText(this, model == null ? R.string.no_model : R.string.no_text, Toast.LENGTH_LONG).show();
            if (model == null) startActivity(new Intent(this, MainActivity.class));
            finish();
            return;
        }
        setContentView(build());
        if (replyId() >= 0) run(Prompts.Kind.REPLY);
    }

    private View build() {
        LinearLayout root = column();
        int pad = dp(16);
        root.setPadding(pad, pad, pad, pad);

        TextView original = new TextView(this);
        original.setText(source);
        original.setMaxLines(6);
        original.setTextIsSelectable(true);
        root.addView(original);

        LinearLayout kinds = row();
        kinds.addView(button(R.string.translate, () -> run(Prompts.Kind.TRANSLATE)));
        kinds.addView(button(R.string.improve, () -> run(Prompts.Kind.IMPROVE)));
        kinds.addView(button(R.string.reply, () -> run(Prompts.Kind.REPLY)));
        root.addView(kinds);

        status = new TextView(this);
        root.addView(status);
        result = new EditText(this);
        result.setVisibility(View.GONE);
        result.setMinLines(3);
        root.addView(result);

        LinearLayout actions = row();
        actions.addView(button(R.string.copy, this::copy));
        apply = button(replyId() >= 0 ? R.string.send : R.string.replace, this::apply);
        apply.setVisibility(View.GONE);
        if (replyId() >= 0 || canReplace()) actions.addView(apply);
        actions.addView(button(android.R.string.cancel, this::finish));
        root.addView(actions);
        return root;
    }

    private void run(Prompts.Kind kind) {
        int mine = ++run;
        status.setText(R.string.working);
        result.setVisibility(View.GONE);
        apply.setVisibility(View.GONE);
        new Thread(() -> {
            String out = null;
            String error = null;
            try {
                out = ModelClient.complete(model, Prompts.system(kind, model.language), source);
            } catch (IOException e) {
                error = e.getMessage();
            }
            String text = out;
            String failure = error;
            runOnUiThread(() -> {
                if (mine != run || isDestroyed()) return;
                if (text == null) {
                    status.setText(getString(R.string.failed, failure));
                    return;
                }
                status.setText("");
                result.setText(text);
                result.setVisibility(View.VISIBLE);
                apply.setVisibility(View.VISIBLE);
            });
        }).start();
    }

    private void copy() {
        getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Wording", result.getText()));
        Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show();
    }

    private void apply() {
        String text = result.getText().toString();
        if (replyId() >= 0) {
            boolean sent = PendingReplies.send(this, replyId(), text);
            Toast.makeText(this, sent ? R.string.sent : R.string.send_failed, Toast.LENGTH_LONG).show();
            if (sent) finish();
            return;
        }
        setResult(RESULT_OK, new Intent().putExtra(Intent.EXTRA_PROCESS_TEXT, text));
        finish();
    }

    private LinearLayout column() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    private LinearLayout row() {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        return r;
    }

    private Button button(int label, Runnable onTap) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        b.setOnClickListener(v -> onTap.run());
        return b;
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }
}
