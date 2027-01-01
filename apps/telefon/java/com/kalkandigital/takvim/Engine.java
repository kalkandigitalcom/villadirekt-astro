package com.kalkandigital.takvim;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.PowerManager;
import org.json.JSONObject;

/** Kuyruğu tutan ve panele gönderen tek iş parçacığı. */
final class Engine {
  static final String DEFAULT_PANEL = "https://panel.villadirekt.com";
  private static final long HOUR = 3600000L;
  private static Engine instance;

  final SharedPreferences prefs;
  private final Context app;
  private final Handler worker;
  private final Queue queue;
  private long retry = 15000;
  private long lastGroups;
  private volatile long lastTry;
  /** 0: henüz denenmedi, 200: bağlı, 401: anahtar geçersiz, diğer: ulaşılamadı. */
  volatile int code = -1;

  static synchronized Engine get(Context c) {
    if (instance == null) instance = new Engine(c.getApplicationContext());
    return instance;
  }

  private Engine(Context c) {
    app = c;
    prefs = c.getSharedPreferences("takvim", Context.MODE_PRIVATE);
    queue = Queue.load(prefs.getString("queue", null));
    HandlerThread t = new HandlerThread("takvim");
    t.start();
    worker = new Handler(t.getLooper());
  }

  String key() {
    return prefs.getString("key", "");
  }

  String panel() {
    return prefs.getString("panel", DEFAULT_PANEL);
  }

  void connect(String panel, String key) {
    prefs.edit().putString("panel", panel).putString("key", key).putLong("ok", 0).apply();
    code = -1;
    lastGroups = 0;
    schedule();
    sync();
  }

  void disconnect() {
    prefs.edit().remove("key").putLong("ok", 0).apply();
    code = -1;
  }

  /** Uygulama kapalıyken de 15 dakikada bir panele "buradayım" denir. */
  void schedule() {
    JobScheduler s = (JobScheduler) app.getSystemService(Context.JOB_SCHEDULER_SERVICE);
    s.schedule(
        new JobInfo.Builder(1, new ComponentName(app, Beat.class))
            .setPeriodic(15 * 60000L)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true)
            .build());
  }

  /** WhatsApp bildiriminden okunan grup mesajları. */
  void received(final String id, final String name, final long[] times, final String[] senders, final String[] texts) {
    worker.post(
        new Runnable() {
          @Override
          public void run() {
            if (key().isEmpty()) return;
            boolean fresh = queue.group(id, name);
            for (int i = 0; i < times.length; i++) fresh |= queue.message(id, times[i], senders[i], texts[i]);
            if (fresh) save();
            // Bağlı olmayan grup yazınca da arada bir sorulur: panelde yeni bağlanmış olabilir.
            if (fresh || System.currentTimeMillis() - lastTry > 60000) run.run();
          }
        });
  }

  void sync() {
    worker.post(run);
  }

  private void save() {
    try {
      prefs.edit().putString("queue", queue.save()).commit();
    } catch (Exception e) {
      // Kaydedilemezse bellektekiyle sürer.
    }
  }

  private final Runnable run =
      new Runnable() {
        @Override
        public void run() {
          worker.removeCallbacks(this);
          String key = key();
          if (key.isEmpty() || code == 401 && System.currentTimeMillis() - lastTry < 5000) return;
          PowerManager pm = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
          PowerManager.WakeLock lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "takvim:gonder");
          lock.acquire(60000);
          try {
            if (System.currentTimeMillis() - lastGroups > HOUR) {
              queue.resendGroups();
              lastGroups = System.currentTimeMillis();
            }
            boolean rescan = false;
            for (int i = 0; i < 100; i++) {
              lastTry = System.currentTimeMillis();
              JSONObject body = queue.next();
              Panel.Reply r = Panel.sync(panel(), key, body);
              code = r.code;
              rescan |= queue.done(body, r);
              if (r.code == 400 || r.code == 413) continue;
              if (r.code != 200) break;
              prefs.edit().putLong("ok", System.currentTimeMillis()).apply();
              if (!queue.pending()) break;
            }
            save();
            if (code == 200) {
              retry = 15000;
              if (rescan) Listener.rescan();
            } else if (code != 401) {
              lastGroups = 0;
              worker.postDelayed(this, retry);
              retry = Math.min(retry * 2, 600000);
            }
          } catch (Exception e) {
            code = 0;
          } finally {
            if (lock.isHeld()) lock.release();
          }
        }
      };

  int waiting() {
    return queue.waiting();
  }

  int watched() {
    return queue.watched();
  }

  int seen() {
    return queue.seen();
  }
}
