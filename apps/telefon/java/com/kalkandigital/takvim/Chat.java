package com.kalkandigital.takvim;

import java.security.MessageDigest;

/** Bildirimden grup ve mesaj kimliği çıkarma. Android'e bağlı değildir (bilgisayarda denenir). */
final class Chat {
  private Chat() {}

  /** WhatsApp okunmamış sayısını ada ekler: "Villa Mavi (3 mesaj)". Adın kendi parantezine dokunulmaz. */
  static String title(CharSequence raw) {
    if (raw == null) return "";
    return raw.toString()
        .replaceAll("[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]", "")
        .replaceAll("(?i)\\s*\\(\\d+ (?:yeni |okunmamış |new |neue )?(?:mesaj|message|messages|nachricht|nachrichten)\\)\\s*:?\\s*$", "")
        .trim();
  }

  /**
   * Grubun kimliği; grup değilse null. Güncel WhatsApp bildirimde kendi kimliğini verir (…@g.us), Mac programının
   * gönderdiğiyle aynıdır. Vermezse grubun adından üretilir.
   */
  static String groupId(String shortcut, boolean isGroup, String title) {
    if (shortcut != null && shortcut.endsWith("@g.us")) return shortcut;
    if (shortcut != null && shortcut.contains("@")) return null;
    if (!isGroup || title.isEmpty()) return null;
    return "ad-" + hash(title).substring(0, 24) + "@g.us";
  }

  /** Aynı mesaj bildirim her yenilendiğinde tekrar gelir; kimliği hep aynı kalmalı. */
  static String messageId(String group, long time, String sender, String text) {
    return group + ":t" + time + "-" + hash(sender + "\n" + text).substring(0, 12);
  }

  static String cut(String s, int max) {
    if (s.length() <= max) return s;
    return s.substring(0, Character.isHighSurrogate(s.charAt(max - 1)) ? max - 1 : max);
  }

  static String hash(String s) {
    try {
      byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes("UTF-8"));
      StringBuilder b = new StringBuilder();
      for (byte x : d) b.append(String.format("%02x", x & 0xff));
      return b.toString();
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
}
