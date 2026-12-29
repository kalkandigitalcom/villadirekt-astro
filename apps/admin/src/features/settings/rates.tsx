import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { QueryView } from "../../components/states.tsx";
import { Button, Modal, TextField } from "../../components/ui.tsx";
import { del, get, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { Box } from "./shared.tsx";

interface Rate {
  currency: string;
  rate: string;
  source: "manual" | "tcmb";
  fetchedAt: string;
  tcmbRate: string | null;
  tcmbFetchedAt: string | null;
  manual: boolean;
}
interface Past {
  id: string;
  currency: string;
  rate: string;
  source: string;
  fetchedAt: string;
}
const NAMES = [
  ["EUR", "€", "Euro"],
  ["USD", "$", "Dolar"],
  ["GBP", "£", "Sterlin"],
] as const;
const nameOf = (c: string) => NAMES.find(([k]) => k === c)?.[2] ?? c;
const tl = (r: string) =>
  Number(r).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const SHOWN = 8;

/** Elle girilen kur varken Merkez Bankası görevi onu değiştirmez; kaldırılınca son Merkez Bankası kuruna dönülür. */
export function RatesTab() {
  const can = useCan();
  const q = useQuery({
    queryKey: ["exchange-rates"],
    queryFn: () => get<{ current: Rate[]; history: Past[] }>("/exchange-rates"),
  });
  const [edit, setEdit] = useState<Rate | null>(null);
  const clear = useAction((c: string) => del(`/exchange-rates/${c}/manual`), {
    success: "Merkez Bankası kuru kullanılıyor.",
    invalidate: [["exchange-rates"]],
  });
  return (
    <QueryView query={q}>
      {(d) => (
        <>
          <Box
            icon="swap"
            title="Bugünkü kurlar"
            text="Merkez Bankası kuru her gün kendiliğinden alınır. İsterseniz kendi kurunuzu yazın."
          >
            <ul className="st-rates">
              {NAMES.map(([c, sign, name]) => {
                const r = d.current.find((x) => x.currency === c);
                return (
                  <li
                    key={c}
                    aria-label={name}
                    className={!r ? "is-none" : r.manual ? "is-own" : ""}
                  >
                    <div className="st-rate-top">
                      <b aria-hidden>{sign}</b>
                      <span>{!r ? "Kur yok" : r.manual ? "Elle girildi" : "Merkez Bankası"}</span>
                    </div>
                    <p className="st-rate">
                      {r ? (
                        <>
                          {tl(r.rate)} <small>TL</small>
                        </>
                      ) : (
                        "Yok"
                      )}
                    </p>
                    <p>
                      {!r
                        ? `1 ${name} kaç TL bilinmiyor, sitede bu birimle fiyat gösterilemez.`
                        : !r.manual
                          ? `1 ${name}, ${formatDateTime(r.tcmbFetchedAt ?? r.fetchedAt)}`
                          : r.tcmbRate
                            ? `Merkez Bankası: ${tl(r.tcmbRate)} TL`
                            : "Merkez Bankası kuru henüz alınmadı"}
                    </p>
                    {can("settings.update") ? (
                      <div className="fq-actions">
                        <button
                          type="button"
                          className="is-edit"
                          aria-label={`${name}: kuru elle gir`}
                          onClick={() => setEdit(r ?? ({ currency: c } as Rate))}
                        >
                          <Icon name="edit" size={17} />
                          Elle gir
                        </button>
                        {r?.manual ? (
                          <button
                            type="button"
                            disabled={!r.tcmbRate || clear.isPending}
                            onClick={() => clear.mutate(c)}
                          >
                            Merkez Bankası’na dön
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Box>
          <History items={d.history} />
          {edit ? <RateDialog rate={edit} onClose={() => setEdit(null)} /> : null}
        </>
      )}
    </QueryView>
  );
}

function History({ items }: { items: Past[] }) {
  const [c, setC] = useState<string>("EUR");
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const rows = items.filter((x) => x.currency === c);
  return (
    <Box
      icon="clock"
      title="Önceki kurlar"
      action={
        <div className="st-seg" role="group" aria-label="Para birimi">
          {NAMES.map(([k, , name]) => (
            <button key={k} type="button" aria-pressed={k === c} onClick={() => setC(k)}>
              {name}
            </button>
          ))}
        </div>
      }
    >
      {rows.length ? (
        <ul className="st-past">
          {(all ? rows : rows.slice(0, SHOWN)).map((h, i) => {
            const before = rows[i + 1];
            const diff = before ? Number(h.rate) - Number(before.rate) : 0;
            return (
              <li key={h.id}>
                <time dateTime={h.fetchedAt}>{formatDateTime(h.fetchedAt)}</time>
                <b>{tl(h.rate)} TL</b>
                <span className={diff > 0 ? "is-up" : diff < 0 ? "is-down" : ""}>
                  {diff ? (
                    <>
                      <Icon
                        name={diff > 0 ? "arrow-up" : "arrow-down"}
                        size={14}
                        label={diff > 0 ? "arttı" : "azaldı"}
                      />
                      {tl(String(Math.abs(diff)))}
                    </>
                  ) : null}
                </span>
                <small>{h.source === "manual" ? "Elle girildi" : "Merkez Bankası"}</small>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">{nameOf(c)} için kayıt yok.</p>
      )}
      {!all && rows.length > SHOWN ? (
        <button type="button" className="st-reset st-more" onClick={() => setAll(true)}>
          Tümünü göster ({rows.length})
        </button>
      ) : null}
    </Box>
  );
}

function RateDialog({ rate: r, onClose }: { rate: Rate; onClose: () => void }) {
  const [rate, setRate] = useState("");
  const [note, setNote] = useState("");
  const name = nameOf(r.currency);
  const m = useAction(
    () =>
      put(`/exchange-rates/${r.currency}`, { rate: rate.replace(",", "."), note: note || null }),
    {
      success: "Kur kaydedildi.",
      invalidate: [["exchange-rates"]],
      onSuccess: onClose,
    },
  );
  return (
    <Modal
      open
      title={`${name} kurunu elle gir`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={m.isPending}
            disabled={!rate.trim()}
            onClick={() => m.mutate(undefined)}
          >
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label={`1 ${name} kaç TL?`}
          inputMode="decimal"
          data-autofocus
          value={rate}
          error={m.fieldErrors["rate"]}
          hint={r.tcmbRate ? `Merkez Bankası kuru: ${tl(r.tcmbRate)} TL` : undefined}
          onChange={(e) => setRate(e.target.value)}
        />
        <TextField
          label="Not (isteğe bağlı)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <p className="muted">
          Siz geri dönene kadar bu kur kullanılır. Kayıtlı rezervasyonların tutarı değişmez.
        </p>
      </div>
    </Modal>
  );
}
