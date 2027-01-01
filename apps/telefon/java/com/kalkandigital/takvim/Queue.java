package com.kalkandigital.takvim;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Gönderilecekler. Yalnız panelde villaya bağlanmış grupların mesajı tutulur; diğer grupların sadece adı bilinir.
 * Kişisel yazışmalar buraya hiç girmez.
 */
final class Queue {
  static final int BATCH = 12;
  private static final int MAX = 1000;
  /** Panelin izlediği gruplar: kimlik → bu andan sonrası (ms). */
  private final Map<String, Long> watch = new HashMap<String, Long>();
  private final LinkedHashMap<String, String> groups = new LinkedHashMap<String, String>();
  private final Set<String> freshGroups = new LinkedHashSet<String>();
  private final LinkedHashMap<String, JSONObject> messages = new LinkedHashMap<String, JSONObject>();
  private final LinkedHashSet<String> sent = new LinkedHashSet<String>();
  private int batch = BATCH;

  static SimpleDateFormat iso() {
    SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
    f.setTimeZone(TimeZone.getTimeZone("UTC"));
    return f;
  }

  /** Yeni ya da adı değişmiş grupsa true. */
  boolean group(String id, String name) {
    String n = Chat.cut(name, 80);
    if (n.equals(groups.get(id))) return false;
    groups.remove(id);
    groups.put(id, n);
    freshGroups.add(id);
    while (groups.size() > 250) {
      String first = groups.keySet().iterator().next();
      groups.remove(first);
      freshGroups.remove(first);
    }
    return true;
  }

  boolean message(String group, long time, String sender, String text) {
    Long since = watch.get(group);
    if (since == null || time < since || text.trim().isEmpty()) return false;
    String id = Chat.messageId(group, time, sender, text);
    if (sent.contains(id) || messages.containsKey(id)) return false;
    try {
      messages.put(
          id,
          new JSONObject()
              .put("id", id)
              .put("groupId", group)
              .put("sender", Chat.cut(sender, 100))
              .put("text", Chat.cut(text, 900))
              .put("sentAt", iso().format(new Date(time))));
    } catch (JSONException e) {
      return false;
    }
    while (messages.size() > MAX) messages.remove(messages.keySet().iterator().next());
    return true;
  }

  int waiting() {
    return messages.size();
  }

  int watched() {
    return watch.size();
  }

  int seen() {
    return groups.size();
  }

  boolean pending() {
    return !messages.isEmpty() || !freshGroups.isEmpty();
  }

  /** Panel yenilendiyse (bilgiler silinmiş olabilir) bütün grup adları yeniden gönderilir. */
  void resendGroups() {
    freshGroups.addAll(groups.keySet());
  }

  JSONObject next() throws JSONException {
    JSONArray g = new JSONArray();
    for (String id : freshGroups) g.put(new JSONObject().put("id", id).put("name", groups.get(id)));
    JSONArray m = new JSONArray();
    for (JSONObject x : messages.values()) {
      if (m.length() >= batch) break;
      m.put(x);
    }
    return new JSONObject().put("groups", g).put("messages", m);
  }

  /** Panel yanıtını işler; izlenen gruplar değiştiyse true (bekleyen bildirimler yeniden okunmalı). */
  boolean done(JSONObject body, Panel.Reply r) throws JSONException {
    JSONArray m = body.getJSONArray("messages");
    if (r.code == 400 || r.code == 413) {
      // Panelin okuyamadığı tek mesaj diğerlerini bekletmesin.
      if (batch > 1) batch = 1;
      else {
        drop(m);
        batch = BATCH;
        freshGroups.clear();
      }
      return false;
    }
    if (r.code != 200) return false;
    batch = BATCH;
    drop(m);
    freshGroups.clear();
    Map<String, Long> next = watchOf(r.body.getJSONArray("watch"));
    boolean changed = !next.keySet().equals(watch.keySet());
    watch.clear();
    watch.putAll(next);
    return changed;
  }

  private void drop(JSONArray m) throws JSONException {
    for (int i = 0; i < m.length(); i++) {
      String id = m.getJSONObject(i).getString("id");
      messages.remove(id);
      sent.add(id);
    }
    while (sent.size() > 2000) sent.remove(sent.iterator().next());
  }

  private static Map<String, Long> watchOf(JSONArray a) throws JSONException {
    Map<String, Long> out = new HashMap<String, Long>();
    for (int i = 0; i < a.length(); i++) {
      JSONObject x = a.getJSONObject(i);
      try {
        out.put(x.getString("id"), iso().parse(x.getString("since")).getTime());
      } catch (java.text.ParseException e) {
        // Okunamayan tarih: grup bu turda izlenmez.
      }
    }
    return out;
  }

  String save() throws JSONException {
    JSONArray w = new JSONArray();
    for (Map.Entry<String, Long> e : watch.entrySet())
      w.put(new JSONObject().put("id", e.getKey()).put("since", iso().format(new Date(e.getValue()))));
    JSONArray g = new JSONArray();
    for (Map.Entry<String, String> e : groups.entrySet())
      g.put(new JSONObject().put("id", e.getKey()).put("name", e.getValue()));
    JSONArray m = new JSONArray();
    for (JSONObject x : messages.values()) m.put(x);
    List<String> last = new ArrayList<String>(sent);
    return new JSONObject()
        .put("watch", w)
        .put("groups", g)
        .put("messages", m)
        .put("sent", new JSONArray(last.subList(Math.max(0, last.size() - 300), last.size())))
        .toString();
  }

  static Queue load(String saved) {
    Queue q = new Queue();
    if (saved == null) return q;
    try {
      JSONObject o = new JSONObject(saved);
      q.watch.putAll(watchOf(o.getJSONArray("watch")));
      JSONArray g = o.getJSONArray("groups");
      for (int i = 0; i < g.length(); i++)
        q.groups.put(g.getJSONObject(i).getString("id"), g.getJSONObject(i).getString("name"));
      JSONArray m = o.getJSONArray("messages");
      for (int i = 0; i < m.length(); i++) q.messages.put(m.getJSONObject(i).getString("id"), m.getJSONObject(i));
      JSONArray s = o.getJSONArray("sent");
      for (int i = 0; i < s.length(); i++) q.sent.add(s.getString(i));
    } catch (JSONException e) {
      return new Queue();
    }
    return q;
  }
}
