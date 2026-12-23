/**
 * GİRİŞ SAHNESİ: Kalkan koyu. Tek WebGL2 tuvali; dış dosya, görsel veya kütüphane yok.
 *
 * Yamaç (villalar, ağaçlar, havuzlar) bir kez Canvas 2D ile çizilip iki dokuya aktarılır: gündüz rengi ve ışık
 * maskesi (kırmızı: pencere, yeşil: yanma sırası, mavi: havuz). Gökyüzü, sıradağlar, deniz ve yansıma gölgelendiricide
 * hesaplanır. Gece/Gündüz değişince güneş gerçekten batar/doğar; form doldukça villaların ışıkları yanar.
 *
 * Panel ana sayfasında aynı sahne bu gece dolu olan villa sayısı kadar ışıkla kullanılır (features/dashboard/bay.tsx).
 *
 * WebGL2 yoksa hiçbir şey çizilmez, CSS'teki degrade zemin kalır. "Hareketi azalt" ayarında tek kare çizilir.
 */
export interface Coast {
  /** 0 gece, 1 gündüz. */
  setDay(day: number): void;
  /** Yanan pencerelerin oranı (0–1). */
  setLights(level: number): void;
  setPointer(x: number, y: number): void;
  /** Giriş başarılı: kamera villalara yaklaşır. */
  enter(): Promise<void>;
  destroy(): void;
}

/* ───────────── Yamaç dokusu ───────────── */

/** Yamaçtaki villa sayısı (çizim sabit tohumlu; test tarayıcıda, paintHillside sonunda denetlenir). */
export const COAST_VILLAS = 50;
/** Işık sırası: her villanın kendi basamağı var, böylece n villa istenince tam n villa yanar. */
const FIRST_LIGHT = 0.04;
const LIGHT_SPAN = 0.9;
const LIGHT_GAIN = 1.08;
/** Tam olarak `villas` villanın yandığı ışık düzeyi (`setLights` için); yamaçtakinden çoksa hepsi. */
export const lightsFor = (villas: number) =>
  (FIRST_LIGHT + (Math.min(villas, COAST_VILLAS) / COAST_VILLAS) * LIGHT_SPAN - 0.002) / LIGHT_GAIN;

/** Doku, sahnede 1.5 × 0.75 birimi kaplar (birim: sahne yüksekliği). */
const TEX_W = 2048;
const TEX_H = 1024;
const PX = TEX_W / 1.5;

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tepe çizgisi: x sağ kenardan sola (0 → 1.5 birim), dönen değer kıyıdan yükseklik. */
function ridge(x: number) {
  const t = Math.max(0, 1 - x / 1.32);
  const slope = 0.6 * Math.pow(t, 1.35);
  const bumps =
    0.022 * Math.sin(x * 9 + 1) + 0.012 * Math.sin(x * 23 + 2) + 0.005 * Math.sin(x * 61);
  return Math.max(0, slope + bumps * Math.min(1, t * 4));
}

function paintHillside() {
  const make = () => {
    const c = document.createElement("canvas");
    c.width = TEX_W;
    c.height = TEX_H;
    return c;
  };
  const day = make();
  const glow = make();
  const d = day.getContext("2d");
  const g = glow.getContext("2d");
  if (!d || !g) return null;
  const rand = rng(1482);
  // Yanma sırası ayrı tohumla karıştırılır; çizimin rastgeleliğini değiştirmez.
  const ranks = Array.from({ length: COAST_VILLAS }, (_, i) => i);
  const shuffle = rng(77);
  for (let i = ranks.length - 1; i > 0; i--) {
    const j = Math.floor(shuffle() * (i + 1));
    [ranks[i], ranks[j]] = [ranks[j] ?? 0, ranks[i] ?? 0];
  }
  // Öndeki villalar (son çizilenler, önü kapanmayanlar) önce yanar: az ışıkta sayı net okunur.
  const order = Array.from({ length: COAST_VILLAS }, (_, i) => i).sort(
    (a, b) =>
      Number(b >= COAST_VILLAS / 2) - Number(a >= COAST_VILLAS / 2) ||
      (ranks[a] ?? 0) - (ranks[b] ?? 0),
  );
  const step = new Map(order.map((villa, i) => [villa, i]));
  let built = 0;
  const X = (x: number) => TEX_W - x * PX;
  const Y = (y: number) => TEX_H - y * PX;
  g.fillStyle = "#000";
  g.fillRect(0, 0, TEX_W, TEX_H);

  // Arazi
  const outline = () => {
    d.beginPath();
    d.moveTo(TEX_W, TEX_H);
    for (let px = TEX_W; px >= 0; px -= 3) d.lineTo(px, Y(ridge((TEX_W - px) / PX)));
    d.lineTo(0, TEX_H);
    d.closePath();
  };
  outline();
  const base = d.createLinearGradient(0, Y(0.62), 0, TEX_H);
  base.addColorStop(0, "#8b9a86");
  base.addColorStop(0.45, "#76876a");
  base.addColorStop(0.92, "#8d8a6c");
  base.addColorStop(1, "#cdbf9f");
  d.fillStyle = base;
  d.fill();
  d.save();
  outline();
  d.clip();
  // Maki ve kaya: yukarıda küçük, aşağıda büyük lekeler
  const shrubs = ["#5f7356", "#6c7f5f", "#4f654c", "#9a9f86", "#b3ac90", "#566b50"];
  for (let i = 0; i < 9000; i++) {
    const x = rand() * 1.5;
    const y = Math.pow(rand(), 1.1) * ridge(x);
    const r = (0.0016 + (0.62 - y) * 0.0062 * rand()) * PX;
    d.globalAlpha = 0.25 + rand() * 0.45;
    d.fillStyle = shrubs[Math.floor(rand() * shrubs.length)] ?? "#5f7356";
    d.beginPath();
    d.ellipse(X(x), Y(y), r * 1.5, r, 0, 0, 7);
    d.fill();
  }
  // Yol: kıvrılarak çıkan açık çizgi
  d.globalAlpha = 0.5;
  d.strokeStyle = "#d9cfb4";
  d.lineWidth = 3;
  d.beginPath();
  for (let i = 0; i <= 160; i++) {
    const t = i / 160;
    const x = 0.62 + 0.42 * Math.sin(t * 9.5) * (1 - t * 0.55) - 0.2 * t;
    const y = 0.012 + t * 0.4;
    if (i) d.lineTo(X(x), Y(y));
    else d.moveTo(X(x), Y(y));
  }
  d.stroke();
  d.globalAlpha = 1;
  d.restore();

  const cypress = (x: number, y: number, h: number) => {
    const px = X(x);
    const py = Y(y);
    const hh = h * PX;
    d.fillStyle = "#3c5540";
    d.beginPath();
    d.ellipse(px, py - hh / 2, hh * 0.13, hh / 2, 0, 0, 7);
    d.fill();
    d.fillStyle = "rgba(20,40,34,.35)";
    d.beginPath();
    d.ellipse(px + hh * 0.05, py - hh / 2, hh * 0.08, hh / 2, 0, 0, 7);
    d.fill();
  };
  const tree = (x: number, y: number, r: number) => {
    const px = X(x);
    const py = Y(y);
    const rr = r * PX;
    for (let k = 0; k < 5; k++) {
      d.fillStyle = k < 2 ? "#4a6249" : "#5f7a57";
      d.beginPath();
      d.arc(px + (rand() - 0.5) * rr * 1.5, py - rr * (0.4 + rand() * 0.7), rr * 0.62, 0, 7);
      d.fill();
    }
  };

  const windowAt = (x: number, y: number, w: number, h: number, order: number) => {
    d.fillStyle = "#33475a";
    d.fillRect(x, y, w, h);
    d.fillStyle = "rgba(190,226,240,.45)";
    d.fillRect(x, y, w, h * 0.4);
    g.fillStyle = `rgb(255,${Math.round(order * 255)},0)`;
    g.fillRect(x, y, w, h);
  };

  /** Beyaz küp villa: bir ya da iki kat, teras, bazen havuz. */
  const villa = (x: number, y: number, s: number) => {
    const w = s * PX * (1.05 + rand() * 0.5);
    const h = s * PX * 0.46;
    const px = X(x) - w / 2;
    const py = Y(y);
    rand(); // (eski sıra değeri) çizim dizisi aynı kalsın
    const lamp = FIRST_LIGHT + ((step.get(built++) ?? 0) / COAST_VILLAS) * LIGHT_SPAN;
    const jitter = (0.6 / COAST_VILLAS) * LIGHT_SPAN;
    const two = rand() > 0.35;
    // Teras duvarı ve gölge
    d.fillStyle = "#c9bd9f";
    d.fillRect(px - w * 0.12, py, w * 1.3, h * 0.28);
    d.fillStyle = "rgba(40,50,40,.28)";
    d.fillRect(px - w * 0.12, py + h * 0.28, w * 1.3, h * 0.1);
    // Önünde ışık maskesini kapat (arkadaki villanın penceresi üstünden parlamasın)
    g.fillStyle = "#000";
    g.fillRect(px - w * 0.12, py - (two ? h * 1.9 : h), w * 1.3, (two ? h * 1.9 : h) + h * 0.38);
    const block = (bx: number, by: number, bw: number, bh: number) => {
      d.fillStyle = "#fbfaf5";
      d.fillRect(bx, by, bw, bh);
      d.fillStyle = "#cfd6dc"; // gölgeli yan yüz (güneş solda)
      d.fillRect(bx + bw * 0.82, by, bw * 0.18, bh);
      d.fillStyle = "#ffffff";
      d.fillRect(bx - bw * 0.02, by - bh * 0.08, bw * 1.04, bh * 0.1);
    };
    block(px, py - h, w, h);
    const n = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < n; i++)
      windowAt(
        px + w * (0.07 + (i * 0.72) / n),
        py - h * 0.74,
        (w * 0.56) / n,
        h * 0.66,
        Math.min(1, lamp + 0.004 + rand() * jitter),
      );
    if (two) {
      const left = rand() > 0.5;
      const uw = w * 0.6;
      const ux = left ? px : px + w * 0.4;
      block(ux, py - h * 1.88, uw, h * 0.86);
      windowAt(
        ux + uw * 0.1,
        py - h * 1.66,
        uw * 0.62,
        h * 0.58,
        Math.min(1, lamp + 0.004 + jitter),
      );
    }
    if (s > 0.03 && rand() > 0.3) {
      const qx = px + w * 0.04;
      const qy = py + h * 0.03;
      d.fillStyle = "#35bfd3";
      d.fillRect(qx, qy, w * 0.74, h * 0.15);
      d.fillStyle = "rgba(255,255,255,.55)";
      d.fillRect(qx, qy, w * 0.74, h * 0.03);
      g.fillStyle = "#0000ff";
      g.fillRect(qx, qy, w * 0.74, h * 0.15);
    }
    if (rand() > 0.55) cypress(x + s * 0.85, y - s * 0.05, s * (0.9 + rand() * 0.6));
    if (rand() > 0.35) tree(x - s * 0.8, y - s * 0.12, s * 0.3);
  };

  // Teraslar: uzaktan (yukarı) yakına çizilir
  const rows = 13;
  for (let r = rows; r >= 0; r--) {
    const y = 0.03 + Math.pow(r / rows, 1.12) * 0.46;
    const s = 0.058 - (r / rows) * 0.036;
    for (let x = 0.03 + rand() * 0.05; x < 1.25; x += s * (1.9 + rand() * 1.9)) {
      const top = ridge(x);
      if (y > top - 0.05) break;
      if (rand() > 0.84 - (x / 1.25) * 0.2) continue;
      villa(x, y + (rand() - 0.5) * s * 0.35, s * (0.85 + rand() * 0.3));
    }
  }
  // Kıyı: açık kaya çizgisi ve iskele fenerleri
  for (let x = 0; x < 1.3; x += 0.006) {
    d.fillStyle = rand() > 0.5 ? "#d9ceb2" : "#b9ae92";
    d.beginPath();
    d.ellipse(X(x), TEX_H - 1, 5 + rand() * 8, 3 + rand() * 6, 0, 0, 7);
    d.fill();
  }
  for (let x = 0.08; x < 1.16; x += 0.047) {
    rand();
    g.fillStyle = "rgb(255,0,0)"; // fenerler hep yanar
    g.fillRect(X(x) - 2, Y(0.02), 4, 4);
  }
  if (built !== COAST_VILLAS) console.warn("auth-coast: villa sayısı", built);
  return { day, glow };
}

/* ───────────── Gölgelendirici ───────────── */

const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime, uDay, uLit, uZoom; uniform vec2 uPtr;
uniform sampler2D uHill, uGlow;
out vec4 o;

const float HORIZON = .335;
const float SHORE = .235;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++){ s += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }

// Gece → alacakaranlık → gündüz
vec3 tri(vec3 n, vec3 k, vec3 d){ return uDay < .5 ? mix(n, k, smoothstep(0., .5, uDay)) : mix(k, d, smoothstep(.5, 1., uDay)); }
float dusk(){ return 1. - smoothstep(0., .42, abs(uDay - .5)); }

// Güneş/ay: geniş ekranda formla yamaç arasında; dikey ekranda formun altındaki boş gökte
float orbX(float w){ return w * mix(.20, .47, smoothstep(1.1, 1.5, w)); }
float orbTop(float w){ return mix(.60, .80, smoothstep(1.1, 1.5, w)); }
vec2 sunPos(float w){ return vec2(orbX(w), mix(HORIZON - .16, orbTop(w), smoothstep(.12, 1., uDay))); }
vec2 moonPos(float w){ return vec2(orbX(w), mix(orbTop(w), HORIZON - .2, smoothstep(0., .6, uDay))); }

vec3 sky(vec2 q, float w, float disc){
  float t = clamp((q.y - HORIZON) / .75, 0., 1.);
  vec3 top = tri(vec3(.012,.030,.085), vec3(.105,.120,.330), vec3(.330,.640,.930));
  vec3 mid = tri(vec3(.030,.085,.205), vec3(.560,.300,.470), vec3(.640,.840,.975));
  vec3 low = tri(vec3(.070,.200,.330), vec3(1.00,.560,.310), vec3(.930,.975,.995));
  vec3 c = mix(low, mid, smoothstep(0., .34, t));
  c = mix(c, top, smoothstep(.22, 1., t));
  // Güneş
  vec2 s = sunPos(w); float ds = length(q - s);
  float up = smoothstep(.05, .3, uDay);
  c += up * vec3(1.,.72,.42) * exp(-ds * 5.) * mix(.75, .30, smoothstep(.5, 1., uDay));
  c += up * vec3(1.,.90,.72) * exp(-ds * ds * 420.) * mix(.55, .26, smoothstep(.5, 1., uDay));
  c = mix(c, vec3(1.), disc * up * smoothstep(.034, .027, ds));
  // Ay
  vec2 m = moonPos(w); float dm = length(q - m); float night = 1. - smoothstep(.1, .5, uDay);
  c += night * vec3(.42,.62,.95) * (exp(-dm * 9.) * .34 + exp(-dm * 2.6) * .10);
  float crater = .86 + .2 * fbm(q * 46.);
  c = mix(c, vec3(.93,.96,1.) * crater, disc * night * smoothstep(.0345, .0325, dm));
  // Yıldızlar
  vec2 g = q * 92.; vec2 id = floor(g); float h = hash(id);
  float tw = .65 + .35 * sin(uTime * (1. + h * 2.) + h * 40.);
  float st = smoothstep(.11, .0, length(fract(g) - .5 - (vec2(hash(id + 3.), hash(id + 9.)) - .5) * .7)) * step(.93, h);
  c += night * st * tw * smoothstep(.03, .4, t) * mix(.45, 1.1, hash(id + 5.));
  // İnce bulut şeritleri (gündüz ve alacakaranlık)
  float cl = smoothstep(.52, .86, fbm(vec2(q.x * 1.5 - uTime * .004, q.y * 8.)));
  c = mix(c, tri(vec3(.05,.11,.22), vec3(1.,.63,.50), vec3(1.)), cl * .36 * smoothstep(.0, .25, t) * smoothstep(.95, .4, t) * smoothstep(-.4, .5, uDay));
  return c;
}

// Uzak Toroslar: üç katman, uzaklaştıkça havaya karışır
vec3 ranges(vec3 c, vec2 q, float w){
  vec3 haze = tri(vec3(.050,.135,.245), vec3(.800,.440,.400), vec3(.780,.900,.960));
  vec3 rock = tri(vec3(.018,.045,.105), vec3(.200,.140,.260), vec3(.330,.490,.560));
  for (int i = 0; i < 3; i++){
    float k = float(i);
    float x = q.x - uPtr.x * .004 * (k + 1.);
    float amp = .150 - k * .034;
    float yy = HORIZON + amp * (.30 + 1.15 * fbm(vec2(x * (1.7 + k * .9) + k * 13.7 + 2.3, k * 4.))) * mix(.55, 1.2, smoothstep(0., w, x + k * .25)) - .045 * (1. - k * .1);
    float a = smoothstep(yy + .0016, yy - .0016, q.y);
    c = mix(c, mix(haze, rock, .20 + k * .27) + (1. - clamp((yy - q.y) * 14., 0., 1.)) * .012, a);
  }
  return c;
}

vec4 hillUv(vec2 q, float w){
  vec2 r = vec2(1. - (w + .02 - q.x) / 1.5, (q.y - SHORE) / .75);
  float inside = step(0., r.x) * step(r.x, 1.) * step(0., r.y) * step(r.y, 1.);
  return vec4(r.x, 1. - r.y, inside, 0.);
}

vec3 lampColor = vec3(1., .74, .40);

// Villaların bulunduğu yamaç; b: bulanıklık (yansıma için)
vec4 hill(vec2 q, float w, float b){
  q.x -= uPtr.x * .016; q.y -= uPtr.y * .004;
  vec4 h = hillUv(q, w);
  if (h.z < .5) return vec4(0.);
  vec4 a = texture(uHill, h.xy, b);
  vec3 g = texture(uGlow, h.xy, b).rgb;
  vec3 halo = texture(uGlow, h.xy, b + 3.2).rgb * .55 + texture(uGlow, h.xy, b + 5.).rgb * 1.2;
  float dark = 1. - smoothstep(.30, .88, uDay);
  float on = smoothstep(-.004, .004, uLit * 1.08 - g.g / max(g.r, .02));
  vec3 light = tri(vec3(.050,.085,.165), vec3(.62,.42,.46), vec3(1.03,1.02,1.0));
  // Yamaçtaki vadiler: ışık soldan
  float relief = .80 + .42 * fbm(vec2(q.x * 5.5 - q.y * 2.5, q.y * 2.6) + 4.);
  vec3 c = a.rgb * light * mix(relief, 1., smoothstep(.72, .95, a.b));
  // Ay ışığı beyaz duvarlarda
  c += a.rgb * a.rgb * tri(vec3(.030,.055,.10), vec3(.16,.06,.02), vec3(0.));
  c = mix(c, mix(vec3(1.,.66,.30), vec3(1.,.84,.56), noise(q * 70.)), clamp(g.r * on * dark, 0., 1.));
  c += vec3(1.,.50,.18) * halo.r * uLit * uLit * dark * 1.9 * (1. - g.r * on);
  c += vec3(.10,.72,.86) * (g.b * .85 + halo.b * .5) * dark * smoothstep(.1, .6, uLit);
  // Sabah pusu kıyıya doğru
  c = mix(c, tri(vec3(.050,.140,.240), vec3(.95,.56,.42), vec3(.90,.97,1.)), .14 * (1. - h.y) + .05);
  return vec4(c, a.a);
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  float U = min(uRes.y, uRes.x * .92);
  float w = uRes.x / U;
  vec2 q = frag / U;
  // Giriş: villalara yaklaşma
  vec2 focus = vec2(w - .48, SHORE + .19);
  q = focus + (q - focus) / uZoom;

  vec3 c;
  if (q.y > HORIZON) {
    c = ranges(sky(q, w, 1.), q, w);
  } else {
    // Deniz: ufka yaklaştıkça sıkışan dalgalar
    float d = HORIZON - q.y;
    vec2 wp = vec2((q.x - orbX(w)) * 4.6 / (d + .10), 9.5 / (d + .11));
    float n = noise(wp + vec2(uTime * .22, uTime * .55)) + .5 * noise(wp * vec2(2.3, 2.1) - vec2(uTime * .3, uTime * .8));
    float ripple = n / 1.5 - .5;
    vec2 m = vec2(q.x + ripple * .018 * smoothstep(0., .1, d), HORIZON + d * 1.55 + ripple * .10 * smoothstep(0., .12, d));
    vec3 refl = ranges(sky(m, w, 0.), m, w);
    vec3 deep = tri(vec3(.008,.030,.070), vec3(.150,.130,.260), vec3(.090,.560,.690));
    vec3 shallow = tri(vec3(.012,.060,.105), vec3(.230,.200,.330), vec3(.420,.830,.860));
    float fres = mix(.86, .34, smoothstep(0., .26, d)); fres = mix(fres, fres * .72, smoothstep(.5, 1., uDay));
    c = mix(mix(shallow, deep, smoothstep(.0, .2, d)), refl, fres);
    c += ripple * tri(vec3(.012,.024,.040), vec3(.10,.05,.05), vec3(.050,.060,.060));
    // Ay/güneş yolu
    float path = exp(-pow((q.x - orbX(w)) / (.028 + d * .42), 2.));
    float spark = smoothstep(.60, .92, noise(wp * vec2(2.6, 1.9) + vec2(uTime * .4, uTime * 1.1)) * .62 + n * .33);
    c += path * tri(vec3(.045,.075,.125), vec3(.42,.20,.09), vec3(.10,.10,.08));
    c += path * spark * tri(vec3(.52,.68,.92), vec3(1.25,.66,.34), vec3(.60,.60,.52)) * smoothstep(.0, .02, d);
    // Villaların yansıması
    if (q.y < SHORE + .002) {
      float dd = SHORE - q.y;
      vec2 rq = vec2(q.x + ripple * (.010 + dd * .16), SHORE + dd * 1.12 + ripple * .02);
      vec4 r = hill(rq, w, 1.6 + dd * 9.);
      c = mix(c, r.rgb, r.a * mix(.62, .16, smoothstep(0., .22, dd)) * mix(1., .55, smoothstep(.5, 1., uDay)));
      // Suya uzayan sıcak ışık
      float dark = 1. - smoothstep(.30, .88, uDay);
      vec4 lu = hillUv(vec2(q.x + ripple * .05, SHORE + dd * .9 + .02), w);
      c += lampColor * texture(uGlow, lu.xy, 5.2).r * lu.z * uLit * dark * (.55 + ripple * 1.6) * exp(-dd * 7.);
    }
  }
  if (q.y > SHORE) { vec4 h = hill(q, w, 0.); c = mix(c, h.rgb, h.a); }

  // Renk bandını kıran ince titreme
  c += (hash(frag + fract(uTime)) - .5) / 160.;
  o = vec4(c, 1.);
}`;

/* ───────────── Çalıştırma ───────────── */

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function mountCoast(
  canvas: HTMLCanvasElement,
  opts: { day: number; lights: number; still: boolean; fps?: number },
): Coast | null {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false });
  if (!gl) return null;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
    console.warn("auth-coast", gl.getShaderInfoLog(s));
    return null;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram();
  const art = paintHillside();
  if (!vs || !fs || !prog || !art) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, "p");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const upload = (unit: number, name: string, src: HTMLCanvasElement) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(prog, name), unit);
  };
  upload(0, "uHill", art.day);
  upload(1, "uGlow", art.glow);
  const loc = (n: string) => gl.getUniformLocation(prog, n);
  const u = {
    res: loc("uRes"),
    time: loc("uTime"),
    day: loc("uDay"),
    lit: loc("uLit"),
    zoom: loc("uZoom"),
    ptr: loc("uPtr"),
  };

  let day = { from: opts.day, to: opts.day, at: -1e9 };
  let lit = opts.still ? opts.lights : 0;
  let litTo = opts.lights;
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  let zoomAt = 0;
  let quality = 1;
  let raf = 0;
  let last = 0;
  let slow = 0;
  let dead = false;
  const DAY_MS = 2200;
  const start = performance.now();
  const dayNow = (now: number) =>
    day.from + (day.to - day.from) * ease(Math.min(1, (now - day.at) / DAY_MS));

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75) * quality;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  };
  const draw = (now: number) => {
    resize();
    gl.uniform2f(u.res, canvas.width, canvas.height);
    gl.uniform1f(u.time, opts.still ? 8 : (now - start) / 1000);
    gl.uniform1f(u.day, opts.still ? day.to : dayNow(now));
    gl.uniform1f(u.lit, lit);
    const z = zoomAt ? Math.min(1, (now - zoomAt) / 1100) : 0;
    gl.uniform1f(u.zoom, 1 + 1.6 * z * z * z);
    gl.uniform2f(u.ptr, ptr.x, ptr.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const frame = (now: number) => {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    // Sürekli açık duran ekranlarda (panel) kare hızı sınırlanır
    if (opts.fps && last && now - last < 1000 / opts.fps - 2) return;
    const dt = last ? now - last : 16;
    last = now;
    // Zayıf ekran kartı: art arda yavaş karelerde çözünürlük düşer
    if (dt < 250)
      slow = dt > (opts.fps ? 1600 / opts.fps : 26) ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 24 && quality > 0.45) {
      quality *= 0.75;
      slow = 0;
    }
    const k = 1 - Math.exp(-dt / 700);
    lit += (litTo - lit) * k;
    const kp = 1 - Math.exp(-dt / 260);
    ptr.x += (ptr.tx - ptr.x) * kp;
    ptr.y += (ptr.ty - ptr.y) * kp;
    draw(now);
  };
  const redraw = () => {
    if (opts.still && !dead) draw(performance.now());
  };
  let onScreen = true;
  const onVisibility = () => {
    cancelAnimationFrame(raf);
    last = 0;
    if (!opts.still && !dead && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    dead = true;
    cancelAnimationFrame(raf);
    canvas.style.visibility = "hidden";
  };
  // Sahne kaydırılıp görünmez olunca çizim durur
  const seen =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(([e]) => {
          const now = e?.isIntersecting ?? true;
          if (now === onScreen) return;
          onScreen = now;
          onVisibility();
        })
      : null;
  seen?.observe(canvas);
  canvas.addEventListener("webglcontextlost", onLost);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("resize", redraw);
  if (opts.still) draw(performance.now());
  else raf = requestAnimationFrame(frame);

  return {
    setDay(to) {
      const now = performance.now();
      if (to === day.to) return;
      day = { from: dayNow(now), to, at: now };
      redraw();
    },
    setLights(level) {
      litTo = level;
      if (opts.still) lit = level;
      redraw();
    },
    setPointer(x, y) {
      ptr.tx = x;
      ptr.ty = y;
    },
    enter() {
      if (opts.still || dead || document.hidden) return Promise.resolve();
      litTo = 1;
      zoomAt = performance.now();
      return new Promise((done) => setTimeout(done, 950));
    },
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      seen?.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", redraw);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
