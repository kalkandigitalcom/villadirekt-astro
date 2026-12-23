/* global window, document */
/*
 * Boyamadan önce tema: <head> içinde eşzamanlı yüklenir (ayrı dosya — CSP'de inline betik gerekmez).
 * src/lib/theme.ts ile aynı kuralı uygular: son tercih → yoksa Gece; "system" işletim sistemini izler.
 */
(function () {
  var pref = "dark";
  try {
    var v = window.localStorage.getItem("kd-admin-theme:last");
    if (v === "dark" || v === "light" || v === "system") pref = v;
  } catch {
    /* depolama kapalı */
  }
  var resolved = pref;
  if (pref === "system") {
    var q = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
    resolved = q && !q.matches ? "light" : "dark";
  }
  var root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-pref", pref);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolved === "light" ? "#EEF3FB" : "#050B1F");
})();
