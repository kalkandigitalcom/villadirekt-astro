import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Icon, type IconName } from "../../components/icon.tsx";
import { EmptyState, QueryView } from "../../components/states.tsx";
import { useToast } from "../../components/toast.tsx";
import { Button, Modal, SelectField, TextField } from "../../components/ui.tsx";
import { del, get, patch, post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { PAYMENT_METHOD } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { useEnabledLocales } from "../content/locale-editor.tsx";
import { formLocale } from "../inquiries.tsx";
import { methodLabel, usePaymentMethods } from "../reservations/hooks.ts";
import type { PaymentMethodOption } from "../reservations/types.ts";
import { Box, DeleteDialog, Switch } from "./shared.tsx";

const PAY = [["payments"]];
const OFF = "Yalnız geçici olarak gizlemek isterseniz silmek yerine kapatın.";

/** Kart altındaki renkli işlemler: aç/kapat, düzenle, sil. */
function Actions({
  name,
  active,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  name: string;
  active: boolean;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const can = useCan();
  if (!can("payments.update") && !can("payments.delete")) return null;
  return (
    <div className="fq-actions">
      {can("payments.update") ? (
        <>
          <button
            type="button"
            className={active ? "is-live" : "is-draft"}
            aria-pressed={active}
            aria-label={active ? `${name} açık, kapat` : `${name} kapalı, aç`}
            disabled={busy}
            onClick={onToggle}
          >
            <Icon name={active ? "check" : "hide"} size={17} />
            {active ? "Açık" : "Aç"}
          </button>
          <button type="button" className="is-edit" onClick={onEdit}>
            <Icon name="edit" size={17} />
            Düzenle
          </button>
        </>
      ) : null}
      {can("payments.delete") ? (
        <button type="button" className="is-del" aria-label={`${name}: sil`} onClick={onDelete}>
          <Icon name="trash" size={17} />
        </button>
      ) : null}
    </div>
  );
}

function Add({ children, onClick }: { children: string; onClick: () => void }) {
  return useCan()("payments.create") ? (
    <Button variant="primary" onClick={onClick}>
      <Icon name="plus" size={17} />
      {children}
    </Button>
  ) : null;
}

/* ───────── Ödeme yöntemleri ───────── */

const METHOD_ICON: Record<string, IconName> = {
  credit_card: "card",
  bank_transfer: "bank",
  western_union: "globe",
  paypal: "mail",
  cash: "tag",
};
const METHOD_TEXT: Record<string, string> = {
  credit_card: "Gönderdiğiniz ödeme bağlantısından kartla öder.",
  bank_transfer: "Banka hesaplarınıza havale yapar.",
  western_union: "Western Union şubesinden alıcınıza yollar.",
  paypal: "PayPal hesabınıza öder.",
  cash: "Villaya gelince nakit öder.",
};

/** Kısmi kayıtta boş geçilen alanlar sunucuda sıfırlanır; değişmeyenler de gönderilir. */
const keep = (m: object) => {
  const sortOrder = (m as { sortOrder?: number }).sortOrder;
  return sortOrder === undefined ? {} : { sortOrder };
};

export function MethodsTab() {
  const q = usePaymentMethods();
  const [edit, setEdit] = useState<PaymentMethodOption | "new" | null>(null);
  const [gone, setGone] = useState<PaymentMethodOption | null>(null);
  const toggle = useAction(
    (m: PaymentMethodOption) =>
      patch(`/payments/methods/${m.id}`, { ...keep(m), isActive: !m.isActive }),
    { success: "Kaydedildi.", invalidate: PAY },
  );
  const remove = useAction((id: string) => del(`/payments/methods/${id}`), {
    success: "Ödeme yöntemi silindi.",
    invalidate: PAY,
    onSuccess: () => setGone(null),
  });
  return (
    <Box
      icon="card"
      title="Ödeme yöntemleri"
      text="Misafir rezervasyonda açık olanlardan birini seçer."
      action={<Add onClick={() => setEdit("new")}>Yeni yöntem</Add>}
    >
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="Ödeme yöntemi yok" />}
      >
        {(rows) => (
          <ul className="st-cards">
            {rows.map((m) => (
              <li key={m.id} className={m.isActive ? "" : "is-off"}>
                <span className="st-ic">
                  <Icon name={METHOD_ICON[m.type] ?? "card"} size={22} />
                </span>
                <h3>{methodLabel(m)}</h3>
                <p>{METHOD_TEXT[m.type] ?? PAYMENT_METHOD[m.type] ?? ""}</p>
                {m.type === "paypal" ? (
                  m.paypalEmail ? (
                    <p className="st-value">{m.paypalEmail}</p>
                  ) : (
                    <p className="st-warn">
                      PayPal adresi yazılmadı. Ödeme talebi gönderebilmek için adresi ekleyin.
                    </p>
                  )
                ) : null}
                <Actions
                  name={methodLabel(m)}
                  active={m.isActive}
                  busy={toggle.isPending}
                  onToggle={() => toggle.mutate(m)}
                  onEdit={() => setEdit(m)}
                  onDelete={() => setGone(m)}
                />
              </li>
            ))}
          </ul>
        )}
      </QueryView>
      {edit ? (
        <MethodDialog method={edit === "new" ? null : edit} onClose={() => setEdit(null)} />
      ) : null}
      {gone ? (
        <DeleteDialog
          title={`${methodLabel(gone)} silinsin mi?`}
          busy={remove.isPending}
          onClose={() => setGone(null)}
          onConfirm={() => remove.mutate(gone.id)}
        >
          Daha önce kullanıldıysa silinemez. {OFF}
        </DeleteDialog>
      ) : null}
    </Box>
  );
}

/** Türün sitedeki dillerde hazır adı (elle yazılmadıysa bu kaydedilir). */
const METHOD_NAMES: Record<string, Record<string, string>> = {
  credit_card: { tr: "Kredi kartı", en: "Credit card", de: "Kreditkarte" },
  bank_transfer: { tr: "Havale / EFT", en: "Bank transfer", de: "Überweisung" },
  western_union: { tr: "Western Union", en: "Western Union", de: "Western Union" },
  paypal: { tr: "PayPal", en: "PayPal", de: "PayPal" },
  cash: { tr: "Nakit", en: "Cash", de: "Barzahlung" },
};

function MethodDialog({
  method,
  onClose,
}: {
  method: PaymentMethodOption | null;
  onClose: () => void;
}) {
  const { locales, defaultLocale, ready } = useEnabledLocales();
  const [f, setF] = useState({
    type: method?.type ?? "bank_transfer",
    isActive: method?.isActive ?? true,
    paypalEmail: method?.paypalEmail ?? "",
    names: Object.fromEntries((method?.translations ?? []).map((t) => [t.locale, t.name])),
  });
  // Yazılmayan ad, türün o dildeki adıdır: hiçbir dili elle doldurmak gerekmez.
  const nameIn = (l: string) => f.names[l] ?? METHOD_NAMES[f.type]?.[l] ?? "";
  const body = () => ({
    ...(method ? keep(method) : {}),
    type: f.type,
    isActive: f.isActive,
    paypalEmail: f.type === "paypal" ? f.paypalEmail.trim() || null : null,
    translations: locales
      .map((locale) => ({ locale, name: nameIn(locale).trim() }))
      .filter((t) => t.name),
  });
  const m = useAction(
    () =>
      method ? patch(`/payments/methods/${method.id}`, body()) : post("/payments/methods", body()),
    { success: "Kaydedildi.", invalidate: PAY, onSuccess: onClose },
  );
  return (
    <Dialog
      title={method ? "Ödeme yöntemini düzenle" : "Yeni ödeme yöntemi"}
      busy={m.isPending}
      ready={ready}
      onSave={() => m.mutate(undefined)}
      onClose={onClose}
    >
      <SelectField
        label="Tür"
        value={f.type}
        onChange={(e) => setF({ ...f, type: e.target.value })}
        options={Object.entries(PAYMENT_METHOD).map(([value, label]) => ({ value, label }))}
      />
      {f.type === "paypal" ? (
        <TextField
          label="PayPal e-posta adresi"
          type="email"
          value={f.paypalEmail}
          error={m.fieldErrors["paypalEmail"]}
          hint="Paranın geleceği PayPal hesabı. Rezervasyonda “Ödeme talebi gönder”e basınca bu adres, Euro tutarı ve rezervasyon kodu misafire e-postayla gider."
          onChange={(e) => setF({ ...f, paypalEmail: e.target.value })}
        />
      ) : null}
      <div className="st-fields">
        {locales.map((l) => (
          <TextField
            key={l}
            label={`Sitedeki adı (${formLocale(l)})`}
            value={nameIn(l)}
            required={l === defaultLocale}
            error={
              l === defaultLocale
                ? (m.fieldErrors["translations.0.name"] ?? m.fieldErrors["translations"])
                : undefined
            }
            onChange={(e) => setF({ ...f, names: { ...f.names, [l]: e.target.value } })}
          />
        ))}
      </div>
      <Switch
        label="Misafir seçebilsin"
        checked={f.isActive}
        onChange={(v) => setF({ ...f, isActive: v })}
      />
    </Dialog>
  );
}

function Dialog({
  title,
  busy,
  ready = true,
  onSave,
  onClose,
  children,
}: {
  title: string;
  busy: boolean;
  ready?: boolean;
  onSave: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!ready} busy={busy} onClick={onSave}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">{children}</div>
    </Modal>
  );
}

/* ───────── Banka ve Western Union ───────── */

interface BankAccount {
  id: string;
  bankName: string;
  accountHolder: string;
  iban: string;
  currency: string;
  isActive: boolean;
  paymentMethodId: string | null;
  notes: string | null;
  sortOrder?: number;
}
interface WuAccount {
  id: string;
  recipientName: string;
  country: string | null;
  city: string | null;
  phone?: string | null;
  instructions?: string | null;
  isActive: boolean;
}
const CURRENCY: Record<string, string> = {
  TRY: "TL hesabı",
  EUR: "Euro hesabı",
  USD: "Dolar hesabı",
  GBP: "Sterlin hesabı",
};
/** Okunur IBAN: dörder dörder. */
const spaced = (iban: string) =>
  iban
    .replace(/\s+/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();

const bankBody = (b: BankAccount) => ({
  bankName: b.bankName,
  accountHolder: b.accountHolder,
  iban: b.iban,
  currency: b.currency,
  paymentMethodId: b.paymentMethodId,
  notes: b.notes,
  isActive: b.isActive,
  ...keep(b),
});
const wuBody = (w: WuAccount) => ({
  recipientName: w.recipientName,
  country: w.country || null,
  city: w.city || null,
  phone: w.phone || null,
  instructions: w.instructions || null,
  isActive: w.isActive,
});

export function AccountsTab() {
  const toast = useToast();
  const banks = useQuery({
    queryKey: ["payments", "banks"],
    queryFn: async () => (await get<{ items: BankAccount[] }>("/payments/bank-accounts")).items,
  });
  const wu = useQuery({
    queryKey: ["payments", "wu"],
    queryFn: async () => (await get<{ items: WuAccount[] }>("/payments/western-union")).items,
  });
  const [bank, setBank] = useState<BankAccount | "new" | null>(null);
  const [person, setPerson] = useState<WuAccount | "new" | null>(null);
  const [gone, setGone] = useState<{ path: string; name: string } | null>(null);
  const toggle = useAction(
    ({ path, body }: { path: string; body: { isActive: boolean } }) =>
      patch(path, { ...body, isActive: !body.isActive }),
    { success: "Kaydedildi.", invalidate: PAY },
  );
  const remove = useAction((path: string) => del(path), {
    success: "Silindi.",
    invalidate: PAY,
    onSuccess: () => setGone(null),
  });
  const copy = (iban: string) =>
    navigator.clipboard.writeText(iban.replace(/\s+/g, "")).then(
      () => toast("success", "IBAN kopyalandı."),
      () => toast("error", "Kopyalanamadı, IBAN’ı elle seçip kopyalayın."),
    );
  return (
    <>
      <Box
        icon="bank"
        title="Banka hesapları"
        text="Havale seçen misafire ödeme talebiyle birlikte açık olan bütün hesaplar yazılır."
        action={<Add onClick={() => setBank("new")}>Hesap ekle</Add>}
      >
        <QueryView
          query={banks}
          isEmpty={(d) => d.length === 0}
          empty={<EmptyState title="Banka hesabı yok" />}
        >
          {(rows) => (
            <ul className="st-cards is-wide">
              {rows.map((b) => (
                <li key={b.id} className={b.isActive ? "" : "is-off"}>
                  <span className="st-tag">{CURRENCY[b.currency] ?? b.currency}</span>
                  <h3>{b.bankName}</h3>
                  <p>{b.accountHolder}</p>
                  <div className="st-iban">
                    <span>{spaced(b.iban)}</span>
                    {b.iban.includes("*") ? null : (
                      <button
                        type="button"
                        aria-label={`${b.bankName}: IBAN’ı kopyala`}
                        onClick={() => void copy(b.iban)}
                      >
                        <Icon name="copy" size={17} />
                        Kopyala
                      </button>
                    )}
                  </div>
                  <Actions
                    name={b.bankName}
                    active={b.isActive}
                    busy={toggle.isPending}
                    onToggle={() =>
                      toggle.mutate({ path: `/payments/bank-accounts/${b.id}`, body: bankBody(b) })
                    }
                    onEdit={() => setBank(b)}
                    onDelete={() =>
                      setGone({ path: `/payments/bank-accounts/${b.id}`, name: b.bankName })
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </Box>
      <Box
        icon="globe"
        title="Western Union"
        text="Parayı şubeden teslim alacak kişi. Açık olanlar misafire ödeme talebinde yazılır."
        action={<Add onClick={() => setPerson("new")}>Alıcı ekle</Add>}
      >
        <QueryView
          query={wu}
          isEmpty={(d) => d.length === 0}
          empty={<EmptyState title="Alıcı yok" />}
        >
          {(rows) => (
            <ul className="st-cards is-wide">
              {rows.map((w) => (
                <li key={w.id} className={w.isActive ? "" : "is-off"}>
                  <h3>{w.recipientName}</h3>
                  <p>{[w.city, w.country].filter(Boolean).join(", ") || "Yer yazılmadı"}</p>
                  {w.phone ? <p>{w.phone}</p> : null}
                  <Actions
                    name={w.recipientName}
                    active={w.isActive}
                    busy={toggle.isPending}
                    onToggle={() =>
                      toggle.mutate({ path: `/payments/western-union/${w.id}`, body: wuBody(w) })
                    }
                    onEdit={() => setPerson(w)}
                    onDelete={() =>
                      setGone({ path: `/payments/western-union/${w.id}`, name: w.recipientName })
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </Box>
      {bank ? (
        <BankDialog account={bank === "new" ? null : bank} onClose={() => setBank(null)} />
      ) : null}
      {person ? (
        <WuDialog account={person === "new" ? null : person} onClose={() => setPerson(null)} />
      ) : null}
      {gone ? (
        <DeleteDialog
          title={`${gone.name} silinsin mi?`}
          busy={remove.isPending}
          onClose={() => setGone(null)}
          onConfirm={() => remove.mutate(gone.path)}
        >
          Misafire artık gösterilmez. {OFF}
        </DeleteDialog>
      ) : null}
    </>
  );
}

function BankDialog({ account, onClose }: { account: BankAccount | null; onClose: () => void }) {
  const [f, setF] = useState<BankAccount>(
    account ?? {
      id: "",
      bankName: "",
      accountHolder: "",
      iban: "",
      currency: "TRY",
      isActive: true,
      paymentMethodId: null,
      notes: null,
    },
  );
  const body = () => bankBody(f);
  const m = useAction(
    () =>
      account
        ? patch(`/payments/bank-accounts/${account.id}`, body())
        : post("/payments/bank-accounts", body()),
    { success: "Hesap kaydedildi.", invalidate: PAY, onSuccess: onClose },
  );
  return (
    <Dialog
      title={account ? "Banka hesabını düzenle" : "Banka hesabı ekle"}
      busy={m.isPending}
      onSave={() => m.mutate(undefined)}
      onClose={onClose}
    >
      <div className="st-fields">
        <TextField
          label="Banka"
          value={f.bankName}
          error={m.fieldErrors["bankName"]}
          onChange={(e) => setF({ ...f, bankName: e.target.value })}
        />
        <TextField
          label="Hesap sahibi"
          value={f.accountHolder}
          error={m.fieldErrors["accountHolder"]}
          onChange={(e) => setF({ ...f, accountHolder: e.target.value })}
        />
      </div>
      <TextField
        label="IBAN"
        placeholder="TR00 0000 0000 0000 0000 0000 00"
        autoCapitalize="characters"
        value={f.iban}
        error={m.fieldErrors["iban"]}
        onChange={(e) => setF({ ...f, iban: e.target.value.toUpperCase() })}
      />
      <SelectField
        label="Para birimi"
        value={f.currency}
        onChange={(e) => setF({ ...f, currency: e.target.value })}
        options={Object.entries(CURRENCY).map(([value, label]) => ({ value, label }))}
      />
      <Switch
        label="Misafire yazılsın"
        checked={f.isActive}
        onChange={(v) => setF({ ...f, isActive: v })}
      />
    </Dialog>
  );
}

function WuDialog({ account, onClose }: { account: WuAccount | null; onClose: () => void }) {
  const [f, setF] = useState<WuAccount>(
    account ?? { id: "", recipientName: "", country: "", city: "", phone: "", isActive: true },
  );
  const m = useAction(
    () =>
      account
        ? patch(`/payments/western-union/${account.id}`, wuBody(f))
        : post("/payments/western-union", wuBody(f)),
    { success: "Alıcı kaydedildi.", invalidate: PAY, onSuccess: onClose },
  );
  return (
    <Dialog
      title={account ? "Western Union alıcısını düzenle" : "Western Union alıcısı ekle"}
      busy={m.isPending}
      onSave={() => m.mutate(undefined)}
      onClose={onClose}
    >
      <TextField
        label="Alıcının adı soyadı"
        hint="Kimlikte yazdığı gibi olmalı, yoksa şube parayı vermez."
        value={f.recipientName}
        error={m.fieldErrors["recipientName"]}
        onChange={(e) => setF({ ...f, recipientName: e.target.value })}
      />
      <div className="st-fields">
        <TextField
          label="Ülke"
          value={f.country ?? ""}
          onChange={(e) => setF({ ...f, country: e.target.value })}
        />
        <TextField
          label="Şehir"
          value={f.city ?? ""}
          onChange={(e) => setF({ ...f, city: e.target.value })}
        />
      </div>
      <TextField
        label="Telefon"
        type="tel"
        value={f.phone ?? ""}
        onChange={(e) => setF({ ...f, phone: e.target.value })}
      />
    </Dialog>
  );
}
