package com.kalkandigital.takvim;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** Panele gönderme. Anahtar yalnız başlıkta gider. */
final class Panel {
  static final class Reply {
    int code;
    JSONObject body;
  }

  private Panel() {}

  /** Ulaşılamazsa code = 0. */
  static Reply sync(String base, String key, JSONObject body) {
    Reply r = new Reply();
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL(base + "/api/admin/v1/whatsapp/device/sync").openConnection();
      c.setConnectTimeout(15000);
      c.setReadTimeout(20000);
      c.setInstanceFollowRedirects(false);
      c.setRequestMethod("POST");
      c.setDoOutput(true);
      c.setRequestProperty("Content-Type", "application/json");
      c.setRequestProperty("Origin", base);
      c.setRequestProperty("Authorization", "Bearer " + key);
      byte[] out = body.toString().getBytes("UTF-8");
      c.setFixedLengthStreamingMode(out.length);
      OutputStream o = c.getOutputStream();
      o.write(out);
      o.close();
      int code = c.getResponseCode();
      if (code == 200) {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        InputStream in = c.getInputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0 && b.size() < 1000000) b.write(buf, 0, n);
        r.body = new JSONObject(b.toString("UTF-8"));
      }
      r.code = code;
    } catch (Exception e) {
      r.code = 0;
    } finally {
      if (c != null) c.disconnect();
    }
    return r;
  }
}
