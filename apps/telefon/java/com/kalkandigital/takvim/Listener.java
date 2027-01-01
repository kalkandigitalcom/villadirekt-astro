package com.kalkandigital.takvim;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/** Yalnız WhatsApp'ın GRUP bildirimlerini okur. Hiçbir bildirime dokunmaz, yanıt yazmaz, okundu yapmaz. */
public final class Listener extends NotificationListenerService {
  private static volatile Listener live;

  static boolean allowed(Context c) {
    String on = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
    if (on == null) return false;
    for (String s : on.split(":")) {
      ComponentName n = ComponentName.unflattenFromString(s);
      if (n != null && n.getPackageName().equals(c.getPackageName())) return true;
    }
    return false;
  }

  static boolean running() {
    return live != null;
  }

  /** Telefon dinlemeyi durdurduysa yeniden bağlar. */
  static void wake(Context c) {
    if (live != null || !allowed(c)) return;
    try {
      NotificationListenerService.class
          .getMethod("requestRebind", ComponentName.class)
          .invoke(null, new ComponentName(c, Listener.class));
    } catch (Exception e) {
      // Sonraki turda yeniden denenir.
    }
  }

  /** Ekranda duran bildirimler yeniden okunur: program kapalıyken gelenler ve yeni bağlanan gruplar. */
  static void rescan() {
    Listener l = live;
    if (l == null) return;
    try {
      StatusBarNotification[] all = l.getActiveNotifications();
      if (all != null) for (StatusBarNotification n : all) l.read(n);
    } catch (Exception e) {
      // Dinleyici o an kopmuş olabilir.
    }
  }

  @Override
  public void onListenerConnected() {
    live = this;
    rescan();
    Engine.get(this).sync();
  }

  // Android 7+ çağırır; derleme kitaplığı daha eski olduğu için @Override yazılmaz.
  public void onListenerDisconnected() {
    live = null;
  }

  @Override
  public void onDestroy() {
    live = null;
    super.onDestroy();
  }

  @Override
  public void onNotificationPosted(StatusBarNotification n) {
    try {
      read(n);
    } catch (Exception e) {
      // Beklenmeyen bildirim biçimi programı durdurmasın.
    }
  }

  private void read(StatusBarNotification sbn) {
    String from = sbn.getPackageName();
    if (!"com.whatsapp".equals(from) && !"com.whatsapp.w4b".equals(from)) return;
    Notification n = sbn.getNotification();
    Bundle x = n.extras;
    if (x == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
    CharSequence raw = x.getCharSequence("android.conversationTitle");
    boolean isGroup = x.getBoolean("android.isGroupConversation", raw != null);
    if (raw == null) raw = x.getCharSequence("android.title");
    String title = Chat.title(raw);
    String id = Chat.groupId(shortcut(n), isGroup, title);
    if (id == null || title.isEmpty()) return;
    Parcelable[] list = x.getParcelableArray("android.messages");
    int count = list == null ? 0 : list.length;
    long[] times = new long[count];
    String[] senders = new String[count];
    String[] texts = new String[count];
    for (int i = 0; i < count; i++) {
      Bundle m = (Bundle) list[i];
      CharSequence text = m.getCharSequence("text");
      texts[i] = text == null ? "" : text.toString();
      times[i] = m.getLong("time");
      senders[i] = sender(m);
    }
    if (count == 0) {
      CharSequence text = x.getCharSequence("android.bigText", x.getCharSequence("android.text"));
      if (text == null) return;
      times = new long[] {n.when > 0 ? n.when : sbn.getPostTime()};
      senders = new String[] {""};
      texts = new String[] {text.toString()};
    }
    Engine.get(this).received(id, title, times, senders, texts);
  }

  private static String shortcut(Notification n) {
    try {
      return (String) Notification.class.getMethod("getShortcutId").invoke(n);
    } catch (Exception e) {
      return null;
    }
  }

  private static String sender(Bundle m) {
    CharSequence name = m.getCharSequence("sender");
    Object person = m.get("sender_person");
    if (name == null && person != null)
      try {
        name = (CharSequence) person.getClass().getMethod("getName").invoke(person);
      } catch (Exception e) {
        name = null;
      }
    // Android'de göndereni olmayan mesaj, telefonun sahibinin yazdığıdır.
    return name == null ? "Siz" : name.toString();
  }
}
