import { DateField, DateRangeField } from "../components/date-picker.tsx";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { EmptyState, ErrorState, LoadingState } from "../components/states.tsx";
import { ThemeSwitcher } from "../components/theme-switcher.tsx";
import { ToastProvider, useToast } from "../components/toast.tsx";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  KeyValue,
  Modal,
  Pagination,
  SelectField,
  Tabs,
  TextAreaField,
  TextField,
} from "../components/ui.tsx";
import { initTheme, useTheme } from "../lib/theme.ts";
import "./fonts.css";
import "./tokens.css";
import "../styles.css";

/**
 * Bileşen vitrini — YALNIZ GELİŞTİRME: `vite` geliştirme sunucusunda /tasarim.html adresinden açılır, üretim
 * derlemesine girmez (derleme girdisi yalnız index.html). API'ye istek atmaz, oturum gerektirmez. Buradaki
 * metinler bileşen görünümünü göstermek içindir; panelde gerçek veri yerine kullanılmaz.
 */
initTheme();

const SWATCHES = [
  ["--kd-bg", "Zemin"],
  ["--kd-panel-solid", "Panel"],
  ["--kd-text", "Metin"],
  ["--kd-muted", "İkincil metin"],
  ["--kd-blue", "Elektrik mavisi"],
  ["--kd-teal", "Turkuaz"],
  ["--kd-orange", "Turuncu vurgu"],
  ["--kd-ok", "Başarılı"],
  ["--kd-warn", "Uyarı"],
  ["--kd-danger", "Hata"],
] as const;

function Showcase() {
  const { pref, resolved } = useTheme();
  const toast = useToast();
  const [tab, setTab] = useState<"a" | "b" | "c">("a");
  const [modal, setModal] = useState(false);
  const [check, setCheck] = useState(true);
  const [offset, setOffset] = useState(0);
  return (
    <main className="content" style={{ marginLeft: 0, paddingTop: 32, marginInline: "auto" }}>
      <div className="page-header">
        <div>
          <p className="nav-title" style={{ margin: "0 0 6px" }}>
            Yalnız geliştirme · T1 tasarım altyapısı
          </p>
          <h1>Bileşen vitrini</h1>
          <p className="subtitle">
            Tercih: <strong>{pref}</strong> · Uygulanan tema: <strong>{resolved}</strong>
          </p>
        </div>
        <div className="page-actions">
          <ThemeSwitcher />
          <ThemeSwitcher compact />
        </div>
      </div>

      <div className="stack">
        <Card title="Yazı tipleri">
          <div className="stack" style={{ gap: 8 }}>
            <h1>Sora 650 — Rezervasyon özeti</h1>
            <h2>Sora 600 — Kart başlığı</h2>
            <p style={{ margin: 0 }}>
              Inter 400 — Gövde metni: Çağrı, Şule, İpek, Ömür, Güneş ve Ağaç. 0123456789 ₺ € £
            </p>
            <p className="muted" style={{ margin: 0 }}>
              Inter ikincil metin · <span className="code">kod/örnek-01</span>
            </p>
          </div>
        </Card>

        <Card title="Renk belirteçleri">
          <div
            className="grid grid-4"
            style={{ gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))" }}
          >
            {SWATCHES.map(([v, label]) => (
              <div key={v} className="row" style={{ flexWrap: "nowrap" }}>
                <span
                  aria-hidden
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    background: `var(${v})`,
                    border: "1px solid var(--kd-line-strong)",
                    flex: "none",
                  }}
                />
                <span>
                  <strong style={{ display: "block", fontSize: ".85rem" }}>{label}</strong>
                  <span className="muted code" style={{ fontSize: ".72rem" }}>
                    {v}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </Card>

        <div className="grid grid-2">
          <Card title="Butonlar">
            <div className="stack" style={{ gap: 12 }}>
              <div className="row">
                <Button variant="primary">Kaydet</Button>
                <Button>İkincil</Button>
                <Button variant="ghost">Vazgeç</Button>
                <Button variant="danger">Sil</Button>
              </div>
              <div className="row">
                <Button variant="primary" size="sm">
                  Küçük
                </Button>
                <Button size="sm">Küçük</Button>
                <Button variant="primary" busy>
                  Kaydediliyor
                </Button>
                <Button disabled>Devre dışı</Button>
              </div>
            </div>
          </Card>
          <Card title="Durum rozetleri">
            <div className="row">
              <Badge tone="success">Onaylandı</Badge>
              <Badge tone="warning">Beklemede</Badge>
              <Badge tone="danger">İptal</Badge>
              <Badge tone="info">Yeni</Badge>
              <Badge tone="neutral">Taslak</Badge>
            </div>
          </Card>
        </div>

        <Card title="Form alanları">
          <div className="grid grid-3">
            <TextField label="Misafir adı" placeholder="Ad Soyad" required />
            <TextField label="E-posta" defaultValue="hatali@" error="Geçerli bir e-posta girin" />
            <TextField label="Telefon" hint="Ülke koduyla, örn. +90" />
            <SelectField
              label="Durum"
              options={[
                { value: "a", label: "Tümü" },
                { value: "b", label: "Onaylı" },
              ]}
            />
            <ShowcaseDate />
            <TextField label="Devre dışı" disabled defaultValue="Değiştirilemez" />
          </div>
          <div className="grid grid-2" style={{ marginTop: 16 }}>
            <TextAreaField label="Not" placeholder="İç not…" />
            <div className="stack" style={{ gap: 10, justifyContent: "center" }}>
              <Checkbox label="E-posta bildirimi gönder" checked={check} onChange={setCheck} />
              <Checkbox
                label="Devre dışı seçenek"
                checked={false}
                onChange={() => undefined}
                disabled
              />
            </div>
          </div>
          <div className="form-actions">
            <Button variant="ghost">Vazgeç</Button>
            <Button variant="primary">Kaydet</Button>
          </div>
        </Card>

        <div className="stack" style={{ gap: 10 }}>
          <div className="alert alert-info">
            Bilgi: değişiklikler kaydedildikten sonra sitede görünür.
          </div>
          <div className="alert alert-warning">
            Uyarı: bu villa için fiyat tanımlanmamış tarihler var.
          </div>
          <div className="alert alert-error" role="note">
            Hata: işlem tamamlanamadı, tekrar deneyin.
          </div>
        </div>

        <Card title="Sekmeler, tablo ve sayfalama">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "a", label: "Genel" },
              { value: "b", label: "Fiyatlar" },
              { value: "c", label: "Görseller" },
            ]}
          />
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Kolon</th>
                  <th>Durum</th>
                  <th className="num">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {["Satır A", "Satır B", "Satır C"].map((r, i) => (
                  <tr key={r} className="clickable" tabIndex={0}>
                    <td data-label="Kolon">{r}</td>
                    <td data-label="Durum">
                      <Badge tone={i === 0 ? "success" : i === 1 ? "warning" : "neutral"}>
                        {i === 0 ? "Onaylandı" : i === 1 ? "Beklemede" : "Taslak"}
                      </Badge>
                    </td>
                    <td data-label="Tutar" className="num">
                      —
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination offset={offset} limit={20} total={64} onChange={setOffset} />
        </Card>

        <div className="grid grid-2">
          <Card title="Anahtar–değer">
            <KeyValue
              items={[
                ["Giriş", "—"],
                ["Çıkış", "—"],
                ["Kanal", <Badge key="k">Web sitesi</Badge>],
              ]}
            />
          </Card>
          <Card title="Yükleniyor iskeleti">
            <div className="stack" style={{ gap: 10 }}>
              <span className="skeleton" style={{ width: "60%" }} />
              <span className="skeleton" />
              <span className="skeleton" style={{ width: "80%" }} />
            </div>
          </Card>
        </div>

        <div className="grid grid-3">
          <LoadingState />
          <EmptyState
            title="Henüz rezervasyon yok"
            action={<Button size="sm">Yeni rezervasyon</Button>}
          >
            İlk rezervasyon oluşturulduğunda burada listelenir.
          </EmptyState>
          <ErrorState error={new Error("Sunucuya ulaşılamadı.")} onRetry={() => undefined} />
        </div>

        <Card title="Modal ve bildirim">
          <div className="row">
            <Button variant="primary" onClick={() => setModal(true)}>
              Modalı aç
            </Button>
            <Button onClick={() => toast("success", "Kaydedildi.")}>Başarılı bildirim</Button>
            <Button onClick={() => toast("error", "İşlem tamamlanamadı.")}>Hata bildirimi</Button>
            <Button onClick={() => toast("info", "Bilgi bildirimi.")}>Bilgi bildirimi</Button>
          </div>
        </Card>
      </div>

      <Modal
        open={modal}
        title="Rezervasyonu iptal et"
        onClose={() => setModal(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModal(false)}>
              Vazgeç
            </Button>
            <Button variant="danger" onClick={() => setModal(false)}>
              İptal et
            </Button>
          </>
        }
      >
        <p style={{ margin: 0 }}>Bu bir bileşen örneğidir; hiçbir kayıt değişmez.</p>
      </Modal>
    </main>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <ToastProvider>
        <Showcase />
      </ToastProvider>
    </StrictMode>,
  );

/** Vitrin: ortak tarih seçici örnekleri (yalnız geliştirme sayfası). */
function ShowcaseDate() {
  const [d, setD] = useState("");
  const [r, setR] = useState({ from: "", to: "" });
  return (
    <>
      <DateField label="Tarih" value={d} onChange={setD} />
      <DateRangeField
        fromLabel="Başlangıç"
        toLabel="Bitiş"
        from={r.from}
        to={r.to}
        onChange={setR}
      />
    </>
  );
}
