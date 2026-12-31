import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "../../components/icon.tsx";
import { TextField } from "../../components/ui.tsx";
import { get } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import "../../rooms.css";

/** Yazılan yüzde ("12,5" / "12.5") → sayı; boş null, 0–100 dışı ya da sayı değilse undefined. */
export function percentOf(text: string): number | null | undefined {
  const s = text.trim().replace(",", ".");
  if (!s) return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s) || Number(s) > 100) return undefined;
  return Number(s);
}
export const percentText = (bp: number | null) =>
  bp === null ? "" : String(bp / 100).replace(".", ",");

const tl = (n: number) => `${Math.round(n).toLocaleString("tr-TR")} TL`;
const BAD = "0 ile 100 arasında bir sayı yazın.";

interface Values {
  minimumStayNights: number | null;
  prepaymentPercent: string;
  commissionPercent: string;
  tourismDocumentNumber: string | null;
}

function Part({
  icon,
  title,
  text,
  children,
}: {
  icon: IconName;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <section className="rs">
      <header>
        <span aria-hidden>
          <Icon name={icon} size={22} />
        </span>
        <div>
          <h3>{title}</h3>
          <p>{text}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

/** Villa formu, Rezervasyon adımı: her ayar kendi kutusunda, yüzdelerin yanında örnek hesap. */
export function ReservationStep({
  value: v,
  onChange,
  err,
}: {
  value: Values;
  onChange: (p: Partial<Values>) => void;
  err: (key: string) => string | undefined;
}) {
  const can = useCan();
  const site = useQuery({
    queryKey: ["settings"],
    queryFn: () => get<{ prepaymentPercent: number }>("/settings"),
    enabled: can("settings.view"),
  }).data?.prepaymentPercent;
  const siteText = site === undefined ? "" : ` (%${String(site).replace(".", ",")})`;
  const [own, setOwn] = useState(v.prepaymentPercent !== "");
  const pre = percentOf(v.prepaymentPercent);
  const used = own ? pre : site;
  const commission = percentOf(v.commissionPercent);
  const canCommission = can("owners.update");
  const nights = v.minimumStayNights;
  return (
    <div className="rs-grid">
      <Part icon="calendar" title="En az kaç gece?" text="Misafirin kalabileceği en kısa süre.">
        <div className="rm-count is-wide">
          <button
            type="button"
            aria-label="Bir gece azalt"
            disabled={!nights}
            onClick={() =>
              onChange({ minimumStayNights: nights && nights > 1 ? nights - 1 : null })
            }
          >
            <i aria-hidden />
          </button>
          <TextField
            label="Minimum gece"
            type="number"
            min={1}
            placeholder="Sınır yok"
            value={nights ?? ""}
            error={err("minimumStayNights")}
            onChange={(e) =>
              onChange({ minimumStayNights: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
          <button
            type="button"
            aria-label="Bir gece artır"
            onClick={() => onChange({ minimumStayNights: (nights ?? 0) + 1 })}
          >
            <Icon name="plus" size={19} />
          </button>
        </div>
        {nights && nights > 1 ? (
          <p className="rs-ex is-note">
            Daha kısa süre, yalnız iki rezervasyon arasındaki boşluğu tam doldurursa kabul edilir.
          </p>
        ) : null}
      </Part>

      <Part
        icon="card"
        title="Ön ödeme"
        text="Misafirin rezervasyonu onaylamak için ödediği kısım."
      >
        <div className="st-seg" role="group" aria-label="Ön ödeme oranı">
          <button
            type="button"
            aria-pressed={!own}
            onClick={() => {
              setOwn(false);
              onChange({ prepaymentPercent: "" });
            }}
          >
            Sitedeki oran{siteText}
          </button>
          <button type="button" aria-pressed={own} onClick={() => setOwn(true)}>
            Bu villaya özel
          </button>
        </div>
        {own ? (
          <div className="rs-pct">
            <TextField
              label="Ön ödeme oranı"
              inputMode="decimal"
              value={v.prepaymentPercent}
              error={err("prepaymentRateBp") ?? (pre === undefined || pre === 0 ? BAD : undefined)}
              onChange={(e) => onChange({ prepaymentPercent: e.target.value })}
            />
          </div>
        ) : null}
        {used ? (
          <p className="rs-ex">
            10.000 TL için <b>{tl(used * 100)}</b> ön ödeme
          </p>
        ) : null}
      </Part>

      <Part icon="chart" title="Komisyon" text="Mülk sahibiyle anlaştığınız oran.">
        <div className="rs-pct">
          <TextField
            label="Komisyon oranı"
            inputMode="decimal"
            value={v.commissionPercent}
            error={
              err("commissionRateBp") ??
              (commission === undefined || commission === null ? BAD : undefined)
            }
            disabled={!canCommission}
            hint={canCommission ? undefined : "Değiştirme yetkiniz yok."}
            onChange={(e) => onChange({ commissionPercent: e.target.value })}
          />
        </div>
        {commission ? (
          <p className="rs-ex">
            10.000 TL için <b>{tl(commission * 100)}</b> komisyon
          </p>
        ) : null}
      </Part>

      <Part icon="page" title="Turizm belgesi" text="Bakanlığın bu villaya verdiği numara.">
        <TextField
          label="Turizm belgesi numarası"
          placeholder="07-1234"
          value={v.tourismDocumentNumber ?? ""}
          error={err("tourismDocumentNumber")}
          onChange={(e) => onChange({ tourismDocumentNumber: e.target.value })}
        />
        {can("integrations.view") ? (
          <Link to="/entegrasyonlar" className="rs-link">
            Belge kontrolünü gör
            <Icon name="arrow-right" size={16} />
          </Link>
        ) : null}
      </Part>
    </div>
  );
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Çıkış ile yeni giriş arasında temizliğe kalan süre (aynı gün giriş-çıkış olduğunda). */
export function TurnoverNote({ checkIn, checkOut }: { checkIn: string; checkOut: string }) {
  if (!checkIn || !checkOut) return null;
  const gap = minutes(checkIn) - minutes(checkOut);
  if (gap <= 0)
    return (
      <p className="rs-gap is-bad" role="status">
        <Icon name="alert" size={18} />
        Çıkış saati girişten önce olmalı. Yoksa aynı gün gelen misafir, evdekiyle karşılaşır.
      </p>
    );
  const h = Math.floor(gap / 60);
  const m = gap % 60;
  return (
    <p className="rs-gap" role="status">
      <Icon name="clock" size={18} />
      <span>
        Aynı gün yeni misafir gelirse temizlik için{" "}
        <b>{[h && `${h} saat`, m && `${m} dakika`].filter(Boolean).join(" ")}</b> kalır.
      </span>
    </p>
  );
}
