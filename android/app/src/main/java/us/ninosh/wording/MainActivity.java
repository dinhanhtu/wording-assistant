package us.ninosh.wording;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.io.IOException;

/** Settings: the model the user brings, a test button, and the opt-in for reply drafts. There is no sign-in. */
public final class MainActivity extends Activity {
    private EditText url;
    private EditText key;
    private EditText model;
    private EditText language;
    private TextView status;
    private TextView access;
    private Switch drafts;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        ModelConfig saved = ModelConfig.saved(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(16);
        root.setPadding(pad, pad, pad, pad);

        root.addView(text(R.string.intro));
        url = field(root, R.string.url_hint, ModelConfig.prefs(this).getString("url", ""), InputType.TYPE_TEXT_VARIATION_URI);
        key = field(root, R.string.key_hint, ModelConfig.prefs(this).getString("key", ""), InputType.TYPE_TEXT_VARIATION_PASSWORD);
        model = field(root, R.string.model_hint, ModelConfig.prefs(this).getString("model", ""), InputType.TYPE_CLASS_TEXT);
        language = field(root, R.string.language_hint,
                saved != null ? saved.language : ModelConfig.prefs(this).getString("language", ModelConfig.defaultLanguage()), InputType.TYPE_CLASS_TEXT);

        LinearLayout buttons = new LinearLayout(this);
        buttons.addView(button(R.string.save, this::save));
        buttons.addView(button(R.string.test, this::test));
        root.addView(buttons);
        status = text(0);
        root.addView(status);

        root.addView(text(R.string.privacy));
        drafts = new Switch(this);
        drafts.setText(R.string.drafts_switch);
        drafts.setChecked(ModelConfig.prefs(this).getBoolean(MessageListener.KEY_DRAFTS, false));
        drafts.setOnCheckedChangeListener((b, on) -> setDrafts(on));
        root.addView(drafts);
        access = text(0);
        root.addView(access);
        root.addView(button(R.string.open_access, () -> startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))));

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        access.setText(MessageListener.granted(this) ? R.string.access_on : R.string.access_off);
    }

    private boolean save() {
        String checked = ModelConfig.checkUrl(url.getText().toString());
        if (checked == null) {
            status.setText(R.string.bad_url);
            return false;
        }
        ModelConfig.save(this, checked, key.getText().toString(), model.getText().toString(), language.getText().toString());
        status.setText(ModelConfig.saved(this) == null ? getString(R.string.incomplete) : getString(R.string.saved));
        return ModelConfig.saved(this) != null;
    }

    private void test() {
        if (!save()) return;
        ModelConfig cfg = ModelConfig.saved(this);
        status.setText(R.string.working);
        new Thread(() -> {
            String msg;
            try {
                msg = getString(R.string.test_ok, ModelClient.complete(cfg, "Reply with the single word: ok", "ping"));
            } catch (IOException e) {
                msg = getString(R.string.failed, e.getMessage());
            }
            String shown = msg;
            runOnUiThread(() -> status.setText(shown));
        }).start();
    }

    private void setDrafts(boolean on) {
        if (on && ModelConfig.saved(this) == null) {
            drafts.setChecked(false);
            Toast.makeText(this, R.string.no_model, Toast.LENGTH_LONG).show();
            return;
        }
        ModelConfig.prefs(this).edit().putBoolean(MessageListener.KEY_DRAFTS, on).apply();
        if (!on) return;
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {android.Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
        if (!MessageListener.granted(this)) {
            new AlertDialog.Builder(this)
                    .setTitle(R.string.access_title)
                    .setMessage(R.string.access_body)
                    .setPositiveButton(R.string.open_access, (d, w) -> startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)))
                    .setNegativeButton(R.string.later, null)
                    .show();
        }
    }

    private EditText field(LinearLayout parent, int hint, String value, int type) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setText(value);
        e.setSingleLine();
        e.setInputType(InputType.TYPE_CLASS_TEXT | type);
        parent.addView(e);
        return e;
    }

    private TextView text(int res) {
        TextView t = new TextView(this);
        if (res != 0) t.setText(res);
        t.setPadding(0, dp(8), 0, dp(8));
        return t;
    }

    private Button button(int label, Runnable onTap) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener((View v) -> onTap.run());
        return b;
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }
}
