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
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.io.IOException;

/**
 * Settings: the model the user brings (their own key, or their own PC's OAuth sign-ins), a test button, and the opt-in
 * for reply drafts. There is no Wording account.
 */
public final class MainActivity extends Activity {
    private LinearLayout keyBox;
    private OAuthPanel oauth;
    private RadioButton oauthMode;
    private EditText url;
    private EditText key;
    private EditText model;
    private EditText language;
    private TextView status;
    private TextView privacy;
    private TextView access;
    private Switch drafts;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        android.content.SharedPreferences p = ModelConfig.prefs(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = Ui.dp(this, 16);
        root.setPadding(pad, pad, pad, pad);

        root.addView(Ui.text(this, R.string.intro));
        RadioGroup modes = new RadioGroup(this);
        modes.setOrientation(LinearLayout.HORIZONTAL);
        RadioButton keyMode = new RadioButton(this);
        keyMode.setText(R.string.mode_key);
        keyMode.setId(View.generateViewId());
        oauthMode = new RadioButton(this);
        oauthMode.setText(R.string.mode_oauth);
        oauthMode.setId(View.generateViewId());
        modes.addView(keyMode);
        modes.addView(oauthMode);
        root.addView(modes);

        keyBox = new LinearLayout(this);
        keyBox.setOrientation(LinearLayout.VERTICAL);
        url = Ui.field(this, keyBox, R.string.url_hint, p.getString("url", ""), InputType.TYPE_TEXT_VARIATION_URI);
        key = Ui.field(this, keyBox, R.string.key_hint, p.getString("key", ""), InputType.TYPE_TEXT_VARIATION_PASSWORD);
        model = Ui.field(this, keyBox, R.string.model_hint, p.getString("model", ""), InputType.TYPE_CLASS_TEXT);
        root.addView(keyBox);
        oauth = new OAuthPanel(this);
        root.addView(oauth);
        language = Ui.field(this, root, R.string.language_hint, p.getString("language", ModelConfig.defaultLanguage()), InputType.TYPE_CLASS_TEXT);

        LinearLayout buttons = new LinearLayout(this);
        buttons.addView(Ui.button(this, R.string.save, this::save));
        buttons.addView(Ui.button(this, R.string.test, this::test));
        root.addView(buttons);
        status = Ui.text(this, 0);
        root.addView(status);
        privacy = Ui.text(this, 0);
        root.addView(privacy);

        modes.setOnCheckedChangeListener((g, id) -> showMode(id == oauthMode.getId()));
        modes.check(ModelConfig.oauthMode(this) ? oauthMode.getId() : keyMode.getId());

        drafts = new Switch(this);
        drafts.setText(R.string.drafts_switch);
        drafts.setChecked(p.getBoolean(MessageListener.KEY_DRAFTS, false));
        drafts.setOnCheckedChangeListener((b, on) -> setDrafts(on));
        root.addView(drafts);
        access = Ui.text(this, 0);
        root.addView(access);
        root.addView(Ui.button(this, R.string.open_access, () -> startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))));

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        access.setText(MessageListener.granted(this) ? R.string.access_on : R.string.access_off);
    }

    private void showMode(boolean viaOauth) {
        keyBox.setVisibility(viaOauth ? View.GONE : View.VISIBLE);
        oauth.setVisibility(viaOauth ? View.VISIBLE : View.GONE);
        privacy.setText(viaOauth ? R.string.privacy_oauth : R.string.privacy);
        status.setText("");
    }

    private boolean save() {
        boolean viaOauth = oauthMode.isChecked();
        String checked = ModelConfig.checkUrl(viaOauth ? oauth.helperUrl() : url.getText().toString());
        if (checked == null) {
            status.setText(R.string.bad_url);
            return false;
        }
        if (viaOauth) {
            ModelConfig.saveOauth(this, checked, oauth.helperToken(), oauth.modelId(), language.getText().toString());
        } else {
            ModelConfig.save(this, checked, key.getText().toString(), model.getText().toString(), language.getText().toString());
        }
        boolean complete = ModelConfig.saved(this) != null;
        status.setText(complete ? R.string.saved : viaOauth ? R.string.incomplete_oauth : R.string.incomplete);
        return complete;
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
}
