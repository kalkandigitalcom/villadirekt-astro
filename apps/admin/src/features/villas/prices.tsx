import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmptyState, QueryView } from "../../components/states.tsx";
import { DataTable } from "../../components/table.tsx";
import { Badge, Button, Card, Modal, SelectField, TextField } from "../../components/ui.tsx";
import { del, get, post, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { formatDate, formatMoney, minorToAmount, parseAmount } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";

interface Period {
  id: string;
  firstNight: string;
  lastNight: string;
  checkOut: string;
  nights: number;
}
interface PriceRow extends Period {
  nightlyMinor: number;
  currency: string;
}
interface DiscountRow extends Period {
  kind: "percent" | "fixed";
  percentBp: number | null;
  fixedMinor: number | null;
  fixedCurrency: string | null;
}
interface Overview {
  prices: PriceRow[];
  discounts: DiscountRow[];
  coverage: {
    from: string;
    to: string;
    unpriced: { firstNight: string; lastNight: string; nights: number }[];
  };
}

/**
 * Fiyat ve indirim dönemleri. "Çakışırsa reddet" (varsayılan) veya "üzerine yaz" (aralıktaki dönemler
 * kırpılır/bölünür; ayrı izin). Eksik geceler aralık olarak gösterilir.
 */
export function VillaPrices({ villaId, currency }: { villaId: string; currency: string }) {
  const can = useCan();
  const q = useQuery({
    queryKey: ["prices", villaId],
    queryFn: () => get<Overview>(`/villas/${villaId}/prices`),
  });
  const [edit, setEdit] = useState<PriceRow | "new" | null>(null);
  const [discount, setDiscount] = useState(false);
  const inv = [
    ["prices", villaId],
    ["villa", villaId],
  ];
  const delPrice = useAction((id: string) => del(`/villas/${villaId}/prices/${id}`), {
    success: "Fiyat dönemi silindi.",
    invalidate: inv,
  });
  const delDiscount = useAction((id: string) => del(`/villas/${villaId}/discounts/${id}`), {
    success: "İndirim silindi.",
    invalidate: inv,
  });
  return (
    <QueryView query={q}>
      {(o) => (
        <div className="stack">
          {o.coverage.unpriced.length ? (
            <div className="alert alert-warning">
              Fiyatsız geceler ({formatDate(o.coverage.from)} – {formatDate(o.coverage.to)}):{" "}
              {o.coverage.unpriced
                .map((u) => `${formatDate(u.firstNight)}–${formatDate(u.lastNight)} (${u.nights})`)
                .join(", ")}
            </div>
          ) : (
            <div className="alert alert-info">Önümüzdeki 12 ayın tüm geceleri fiyatlı.</div>
          )}
          <Card
            title="Fiyat dönemleri"
            actions={
              can("prices.create") ? (
                <Button size="sm" variant="primary" onClick={() => setEdit("new")}>
                  Dönem ekle
                </Button>
              ) : null
            }
          >
            {o.prices.length === 0 ? (
              <EmptyState title="Fiyat dönemi yok" />
            ) : (
              <DataTable
                rows={o.prices}
                rowKey={(p) => p.id}
                columns={[
                  {
                    key: "range",
                    header: "Dönem (ilk – son gece)",
                    render: (p) => `${formatDate(p.firstNight)} – ${formatDate(p.lastNight)}`,
                  },
                  {
                    key: "nights",
                    header: "Gece",
                    align: "right",
                    render: (p) => p.nights,
                    hideOnMobile: true,
                  },
                  {
                    key: "price",
                    header: "Gecelik",
                    align: "right",
                    render: (p) => formatMoney(p.nightlyMinor, p.currency),
                  },
                  {
                    key: "act",
                    header: "İşlem",
                    render: (p) => (
                      <span className="row">
                        {can("prices.update") ? (
                          <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>
                            Düzenle
                          </Button>
                        ) : null}
                        {can("prices.delete") ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              confirm("Fiyat dönemi silinsin mi?") && delPrice.mutate(p.id)
                            }
                          >
                            Sil
                          </Button>
                        ) : null}
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </Card>
          <Card
            title="İndirimler ve özel fiyatlar"
            actions={
              can("prices.create") ? (
                <Button size="sm" onClick={() => setDiscount(true)}>
                  İndirim ekle
                </Button>
              ) : null
            }
          >
            {o.discounts.length === 0 ? (
              <EmptyState title="İndirim yok" />
            ) : (
              <DataTable
                rows={o.discounts}
                rowKey={(d) => d.id}
                columns={[
                  {
                    key: "range",
                    header: "Dönem",
                    render: (d) => `${formatDate(d.firstNight)} – ${formatDate(d.lastNight)}`,
                  },
                  {
                    key: "kind",
                    header: "Tür",
                    render: (d) =>
                      d.kind === "percent" ? (
                        <Badge tone="info">%{(d.percentBp ?? 0) / 100}</Badge>
                      ) : (
                        <Badge>
                          Özel gecelik {formatMoney(d.fixedMinor, d.fixedCurrency ?? "TRY")}
                        </Badge>
                      ),
                  },
                  {
                    key: "act",
                    header: "İşlem",
                    render: (d) =>
                      can("prices.delete") ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            confirm("İndirim silinsin mi?") && delDiscount.mutate(d.id)
                          }
                        >
                          Sil
                        </Button>
                      ) : null,
                  },
                ]}
              />
            )}
          </Card>
          {edit ? (
            <PriceDialog
              villaId={villaId}
              row={edit === "new" ? null : edit}
              currency={currency}
              onClose={() => setEdit(null)}
            />
          ) : null}
          {discount ? (
            <DiscountDialog
              villaId={villaId}
              currency={currency}
              onClose={() => setDiscount(false)}
            />
          ) : null}
        </div>
      )}
    </QueryView>
  );
}

function PriceDialog({
  villaId,
  row,
  currency,
  onClose,
}: {
  villaId: string;
  row: PriceRow | null;
  currency: string;
  onClose: () => void;
}) {
  const can = useCan();
  const [f, setF] = useState({
    firstNight: row?.firstNight ?? "",
    lastNight: row?.lastNight ?? "",
    amount: row ? minorToAmount(row.nightlyMinor) : "",
    currency: row?.currency ?? currency,
    mode: "strict",
  });
  const [err, setErr] = useState<string | null>(null);
  const m = useAction(
    (body: object) =>
      row
        ? put(`/villas/${villaId}/prices/${row.id}`, body)
        : post(`/villas/${villaId}/prices`, body),
    {
      success: "Fiyat kaydedildi.",
      invalidate: [
        ["prices", villaId],
        ["villa", villaId],
      ],
      onSuccess: onClose,
    },
  );
  const submit = () => {
    const amount = parseAmount(f.amount);
    if (!amount) return setErr("Tutar geçersiz.");
    setErr(null);
    m.mutate({
      firstNight: f.firstNight,
      lastNight: f.lastNight,
      nightlyAmount: amount,
      currency: f.currency,
      ...(row ? {} : { mode: f.mode }),
    });
  };
  return (
    <Modal
      open
      title={row ? "Fiyat dönemini düzenle" : "Fiyat dönemi ekle"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={submit}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        {err ? (
          <div className="alert alert-error" role="alert">
            {err}
          </div>
        ) : null}
        {m.error && !Object.keys(m.fieldErrors).length ? (
          <div className="alert alert-error" role="alert">
            {m.error.message}
          </div>
        ) : null}
        <div className="grid grid-2">
          <TextField
            label="İlk gece"
            type="date"
            value={f.firstNight}
            error={m.fieldErrors["firstNight"]}
            onChange={(e) => setF({ ...f, firstNight: e.target.value })}
          />
          <TextField
            label="Son gece"
            type="date"
            value={f.lastNight}
            error={m.fieldErrors["lastNight"]}
            onChange={(e) => setF({ ...f, lastNight: e.target.value })}
          />
          <TextField
            label="Gecelik tutar"
            inputMode="decimal"
            value={f.amount}
            error={m.fieldErrors["nightlyAmount"]}
            onChange={(e) => setF({ ...f, amount: e.target.value })}
          />
          <SelectField
            label="Para birimi"
            value={f.currency}
            onChange={(e) => setF({ ...f, currency: e.target.value })}
            options={["TRY", "EUR", "USD", "GBP"].map((c) => ({ value: c, label: c }))}
          />
        </div>
        {!row ? (
          <SelectField
            label="Mevcut dönemlerle çakışırsa"
            value={f.mode}
            onChange={(e) => setF({ ...f, mode: e.target.value })}
            options={[
              { value: "strict", label: "Reddet (güvenli)" },
              ...(can("prices.update")
                ? [{ value: "overwrite", label: "Üzerine yaz (aralıktaki dönemler kırpılır)" }]
                : []),
            ]}
          />
        ) : null}
      </div>
    </Modal>
  );
}

function DiscountDialog({
  villaId,
  currency,
  onClose,
}: {
  villaId: string;
  currency: string;
  onClose: () => void;
}) {
  const [f, setF] = useState({
    firstNight: "",
    lastNight: "",
    kind: "percent",
    percent: "",
    amount: "",
    currency,
  });
  const [err, setErr] = useState<string | null>(null);
  const m = useAction((body: object) => post(`/villas/${villaId}/discounts`, body), {
    success: "İndirim kaydedildi.",
    invalidate: [["prices", villaId]],
    onSuccess: onClose,
  });
  const submit = () => {
    setErr(null);
    if (f.kind === "percent") {
      const p = Number(f.percent.replace(",", "."));
      if (!(p > 0 && p <= 100)) return setErr("Yüzde 0,01–100 arası olmalı.");
      m.mutate({ firstNight: f.firstNight, lastNight: f.lastNight, kind: "percent", percent: p });
    } else {
      const a = parseAmount(f.amount);
      if (!a) return setErr("Tutar geçersiz.");
      m.mutate({
        firstNight: f.firstNight,
        lastNight: f.lastNight,
        kind: "fixed",
        fixedAmount: a,
        fixedCurrency: f.currency,
      });
    }
  };
  return (
    <Modal
      open
      title="İndirim / özel fiyat"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={submit}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        {err ? (
          <div className="alert alert-error" role="alert">
            {err}
          </div>
        ) : null}
        <div className="grid grid-2">
          <TextField
            label="İlk gece"
            type="date"
            value={f.firstNight}
            error={m.fieldErrors["firstNight"]}
            onChange={(e) => setF({ ...f, firstNight: e.target.value })}
          />
          <TextField
            label="Son gece"
            type="date"
            value={f.lastNight}
            error={m.fieldErrors["lastNight"]}
            onChange={(e) => setF({ ...f, lastNight: e.target.value })}
          />
          <SelectField
            label="Tür"
            value={f.kind}
            onChange={(e) => setF({ ...f, kind: e.target.value })}
            options={[
              { value: "percent", label: "Yüzde indirim" },
              { value: "fixed", label: "Özel gecelik fiyat" },
            ]}
          />
          {f.kind === "percent" ? (
            <TextField
              label="Yüzde"
              inputMode="decimal"
              value={f.percent}
              onChange={(e) => setF({ ...f, percent: e.target.value })}
            />
          ) : (
            <TextField
              label="Gecelik tutar"
              inputMode="decimal"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
