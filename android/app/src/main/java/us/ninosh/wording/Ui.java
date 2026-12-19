package us.ninosh.wording;

import android.content.Context;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The few programmatic views the settings screen is made of. */
final class Ui {
    private Ui() {}

    static EditText field(Context ctx, LinearLayout parent, int hint, String value, int type) {
        EditText e = new EditText(ctx);
        e.setHint(hint);
        e.setText(value);
        e.setSingleLine();
        e.setInputType(InputType.TYPE_CLASS_TEXT | type);
        parent.addView(e);
        return e;
    }

    /** A paragraph; pass 0 for an empty one to fill in later. */
    static TextView text(Context ctx, int res) {
        TextView t = new TextView(ctx);
        if (res != 0) t.setText(res);
        t.setPadding(0, dp(ctx, 8), 0, dp(ctx, 8));
        return t;
    }

    static Button button(Context ctx, int label, Runnable onTap) {
        Button b = new Button(ctx);
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener(v -> onTap.run());
        return b;
    }

    static int dp(Context ctx, int v) {
        return (int) (v * ctx.getResources().getDisplayMetrics().density);
    }
}
