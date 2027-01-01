package com.kalkandigital.takvim;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Tek ekran: durum kartı ve sırayla yapılacak üç adım. */
public final class MainActivity extends Activity {
  private static final int NAVY = 0xFF0B1B3F, BLUE = 0xFF1D46C9, MUTED = 0xFF4A5578, WHITE = 0xFFFFFFFF;
  private static final int OK = 0xFF0F7A41, WARN = 0xFFB25A00, BAD = 0xFFB42318;
  private final Handler ui = new Handler();
  private Engine engine;
  private LinearLayout page;
  private String drawn = "";

  private final Runnable tick =
      new Runnable() {
        @Override
        public void run() {
          draw(false);
          ui.postDelayed(this, 1500);
        }
      };

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    engine = Engine.get(this);
    page = new LinearLayout(this);
    page.setOrientation(LinearLayout.VERTICAL);
    page.setPadding(dp(20), dp(24), dp(20), dp(40));
    ScrollView s = new ScrollView(this);
    s.addView(page);
    setContentView(s);
  }

  @Override
  protected void onResume() {
    super.onResume();
    Listener.wake(this);
    if (!engine.key().isEmpty()) {
      engine.schedule();
      engine.sync();
    }
    draw(true);
    ui.postDelayed(tick, 1500);
  }

  @Override
  protected void onPause() {
    ui.removeCallbacks(tick);
    super.onPause();
  }

  private boolean battery() {
    return ((PowerManager) getSystemService(Context.POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName());
  }

  /** Durum değişmediyse ekran yeniden çizilmez (anahtar yazılırken silinmesin). */
  private void draw(boolean force) {
    final boolean linked = !engine.key().isEmpty();
    final boolean allowed = Listener.allowed(this);
    final boolean battery = battery();
    long ok = engine.prefs.getLong("ok", 0);
    long ago = ok == 0 ? -1 : (System.currentTimeMillis() - ok) / 60000;
    String now =
        linked + "|" + allowed + "|" + battery + "|" + engine.code + "|" + ago + "|" + engine.watched() + "|"
            + engine.seen() + "|" + engine.waiting() + "|" + Listener.running();
    if (!force && now.equals(drawn)) return;
    drawn = now;
    page.removeAllViews();
    page.addView(text("Takvim Bağlantısı", 26, NAVY, true));
    page.addView(gap(text("Villa gruplarına yazılan tarihleri panelinize gönderir. Gruplara hiçbir şey yazmaz, kişisel yazışmalarınızı göndermez.", 16, MUTED, false), 6));

    int tone = WARN;
    String state, detail;
    if (!linked) {
      state = "Henüz bağlanmadı";
      detail = "Aşağıdaki adımları sırayla yapın.";
    } else if (engine.code == 401) {
      tone = BAD;
      state = "Panel bu anahtarı tanımıyor";
      detail = "Panelden yeni telefon ekleyip çıkan anahtarı 1. adıma yapıştırın.";
    } else if (!allowed) {
      state = "Bildirim izni bekleniyor";
      detail = "2. adımı yapmadan mesajlar okunamaz.";
    } else if (engine.code == 200) {
      tone = OK;
      state = "Çalışıyor";
      detail =
          engine.watched() > 0
              ? engine.watched() + " grup villaya bağlı, mesajları panele gidiyor."
              : engine.seen() > 0
                  ? "Panelde gruplarınızı villalarına bağlayın. Görülen grup: " + engine.seen()
                  : "Bir villa grubuna mesaj gelince grup panelde görünür.";
    } else {
      tone = engine.code == -1 ? WARN : BAD;
      state = engine.code == -1 ? "Panele bağlanıyor" : "Panele ulaşılamıyor";
      detail = engine.code == -1 ? "Birkaç saniye sürer." : "İnterneti kontrol edin. Mesajlar kaybolmaz, bağlantı gelince gider.";
    }
    LinearLayout card = box(tone, 22);
    card.addView(text(state, 21, WHITE, true));
    card.addView(gap(text(detail, 16, WHITE, false), 4));
    if (linked && ago >= 0)
      card.addView(gap(text("Son bağlantı: " + (ago < 1 ? "az önce" : ago < 60 ? ago + " dakika önce" : ago / 60 + " saat önce"), 14, WHITE, false), 10));
    if (engine.waiting() > 0) card.addView(gap(text("Gönderilmeyi bekleyen mesaj: " + engine.waiting(), 14, WHITE, false), 4));
    page.addView(gap(card, 20));

    LinearLayout one = step("1. Anahtarı girin", linked && engine.code != 401);
    if (linked && engine.code != 401) {
      one.addView(gap(text("Panel: " + Uri.parse(engine.panel()).getHost(), 15, MUTED, false), 6));
      one.addView(
          gap(
              button(
                  "Bağlantıyı kaldır",
                  false,
                  new View.OnClickListener() {
                    @Override
                    public void onClick(View v) {
                      askDisconnect();
                    }
                  }),
              12));
    } else {
      one.addView(gap(text("Panelde WhatsApp Kapatmaları > Bağlantı ve gruplar > Telefon ekle deyin, çıkan anahtarı kopyalayıp buraya yapıştırın.", 15, MUTED, false), 6));
      final EditText key = field("Anahtar", "", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
      final EditText panel = field("Panel adresi", engine.panel(), InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
      one.addView(gap(key, 12));
      one.addView(gap(panel, 8));
      one.addView(
          gap(
              button(
                  "Bağlan",
                  true,
                  new View.OnClickListener() {
                    @Override
                    public void onClick(View v) {
                      connect(key, panel);
                    }
                  }),
              12));
    }
    page.addView(gap(one, 14));

    LinearLayout two = step("2. Bildirimleri okumasına izin verin", allowed);
    if (!allowed) {
      two.addView(gap(text("Açılan listede Takvim Bağlantısı'nı açın. Yalnız WhatsApp grup bildirimleri okunur.", 15, MUTED, false), 6));
      two.addView(gap(button("İzin ver", true, open(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"))), 12));
      two.addView(gap(text("Düğme griyse ya da \"kısıtlanmış ayar\" yazarsa: aşağıdan uygulama bilgisini açın, sağ üstteki üç noktadan \"Kısıtlanmış ayarlara izin ver\" deyin, sonra yeniden deneyin.", 14, MUTED, false), 12));
      two.addView(gap(button("Uygulama bilgisini aç", false, open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self()))), 8));
    }
    page.addView(gap(two, 14));

    LinearLayout three = step("3. Pil kısıtlamasını kaldırın", battery);
    if (!battery) {
      three.addView(gap(text("Yoksa telefon uyurken programı durdurabilir ve mesaj geç gelir.", 15, MUTED, false), 6));
      three.addView(gap(button("Kısıtlamayı kaldır", true, open(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, self()))), 12));
    }
    page.addView(gap(three, 14));

    LinearLayout tips = box(WHITE, 22);
    tips.addView(text("Mesaj kaçmaması için", 18, NAVY, true));
    String[] rules = {
      "Bu telefon açık ve internete bağlı kalsın.",
      "WhatsApp'ta bildirimler ve grup bildirimleri açık olsun. Kilit ekranında içerik gizliyse de çalışır.",
      "Bir grubun sohbeti ekranda açıkken gelen mesajın bildirimi çıkmaz, o mesaj panele gitmez. Panelde Mesaj yapıştır ile ekleyin.",
      "Xiaomi, Huawei, Oppo ve Vivo'da uygulamanın otomatik başlatma iznini de açın."
    };
    for (String r : rules) tips.addView(gap(text(r, 15, MUTED, false), 8));
    page.addView(gap(tips, 14));
  }

  private void connect(EditText key, EditText panel) {
    String k = key.getText().toString().replaceAll("\\s", "");
    String p = panel.getText().toString().trim().replaceAll("/+$", "");
    if (!p.contains("://")) p = "https://" + p;
    Uri u = Uri.parse(p);
    if (!k.matches("vwa_[A-Za-z0-9_-]{43}")) {
      key.setError("Bu bir bağlantı anahtarı değil. Panelden yeniden kopyalayın.");
      return;
    }
    if (!"https".equals(u.getScheme()) || u.getHost() == null || !u.getHost().contains(".")) {
      panel.setError("Panel adresini kontrol edin.");
      return;
    }
    engine.connect("https://" + u.getAuthority(), k);
    getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
    draw(true);
  }

  private void askDisconnect() {
    new AlertDialog.Builder(this)
        .setTitle("Bağlantı kaldırılsın mı?")
        .setMessage("Bu telefon panele mesaj göndermez olur. Takviminiz değişmez.")
        .setNegativeButton("Vazgeç", null)
        .setPositiveButton(
            "Kaldır",
            new DialogInterface.OnClickListener() {
              @Override
              public void onClick(DialogInterface d, int w) {
                engine.disconnect();
                draw(true);
              }
            })
        .show();
  }

  private Uri self() {
    return Uri.parse("package:" + getPackageName());
  }

  private View.OnClickListener open(final Intent i) {
    return new View.OnClickListener() {
      @Override
      public void onClick(View v) {
        try {
          startActivity(i);
        } catch (Exception e) {
          startActivity(new Intent(Settings.ACTION_SETTINGS));
        }
      }
    };
  }

  private int dp(int v) {
    return Math.round(v * getResources().getDisplayMetrics().density);
  }

  private TextView text(String s, int size, int color, boolean bold) {
    TextView t = new TextView(this);
    t.setText(s);
    t.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
    t.setTextColor(color);
    t.setLineSpacing(0, 1.15f);
    if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
    return t;
  }

  private GradientDrawable shape(int color, int radius) {
    GradientDrawable g = new GradientDrawable();
    g.setColor(color);
    g.setCornerRadius(dp(radius));
    return g;
  }

  private LinearLayout box(int color, int radius) {
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(LinearLayout.VERTICAL);
    l.setPadding(dp(18), dp(18), dp(18), dp(18));
    l.setBackground(shape(color, radius));
    return l;
  }

  private LinearLayout step(String title, boolean done) {
    LinearLayout l = box(WHITE, 22);
    l.addView(text(title, 18, NAVY, true));
    if (done) l.addView(gap(text("Tamam", 15, OK, true), 4));
    return l;
  }

  private EditText field(String hint, String value, int type) {
    EditText e = new EditText(this);
    e.setHint(hint);
    e.setInputType(type);
    e.setText(value);
    e.setTextColor(NAVY);
    e.setBackground(shape(0xFFEEF3FC, 14));
    e.setPadding(dp(14), dp(14), dp(14), dp(14));
    return e;
  }

  private Button button(String s, boolean main, View.OnClickListener l) {
    Button b = new Button(this);
    b.setText(s);
    b.setAllCaps(false);
    b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
    b.setTypeface(Typeface.DEFAULT_BOLD);
    b.setTextColor(main ? WHITE : BLUE);
    b.setBackground(shape(main ? BLUE : 0xFFE1E9FF, 999));
    b.setGravity(Gravity.CENTER);
    b.setMinHeight(dp(52));
    b.setStateListAnimator(null);
    b.setOnClickListener(l);
    return b;
  }

  private <T extends View> T gap(T v, int top) {
    LinearLayout.LayoutParams p =
        new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    p.topMargin = dp(top);
    v.setLayoutParams(p);
    return v;
  }
}
