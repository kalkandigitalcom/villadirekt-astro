import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { SearchBox } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Modal, TextField } from "../components/ui.tsx";
import { initials } from "../features/inquiries.tsx";
import { useOwners, type OwnerRow } from "../features/villas/hooks.ts";
import { VillaScene } from "../features/villas/villa-scene.tsx";
import { del, errorMessage, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import { searchKey } from "../lib/search.ts";
import "../villas.css";
import "../regions.css";
import "../catalog.css";
import "../owners.css";

export const Route = createFileRoute("/_app/sahipler")({
  component: guarded(["owners.view"], OwnersPage),
});

const VILLAS_SHOWN = 3;
type Lack = "villa" | "iban" | "phone";
const LACKS: { key: Lack; label: string; test: (o: OwnerRow) => boolean }[] = [
  { key: "villa", label: "Villası yok", test: (o) => !o.villaCount },
  { key: "phone", label: "Telefonu yok", test: (o) => !o.phone },
  { key: "iban", label: "IBAN yok", test: (o) => !o.iban },
];
const fullName = (o: OwnerRow) => `${o.firstName ?? ""} ${o.lastName ?? ""}`.trim() || "Adsız";
const digits = (phone: string) => phone.replace(/[^\d+]/g, "");
/** WhatsApp yalnız ülke kodlu numarada (kodsuz numara yanlış kişiye gidebilir). */
const waNumber = (phone: string) =>
  /^(\+|00)/.test(phone.trim()) ? phone.replace(/^\s*00|\D/g, "") : "";

/** Mülk sahipleri. IBAN şifreli saklanır; listede maskeli, kopyalama ve düzenlemede açık (görüntüleme denetlenir). */
function OwnersPage() {
  const can = useCan();
  const q = useOwners();
  const [edit, setEdit] = useState<OwnerRow | "new" | null>(null);
  const [term, setTerm] = useState("");
  const [lack, setLack] = useState<Lack | null>(null);
  const rows = q.data ?? [];
  const f = searchKey(term.trim());
  const by = LACKS.find((l) => l.key === lack);
  const shown = rows.filter(
    (o) =>
      (!by || by.test(o)) &&
      (!f ||
        [fullName(o), o.phone, o.email, ...(o.villas ?? []).map((v) => v.name)].some(
          (x) => x && searchKey(x).includes(f),
        )),
  );
  const filtered = Boolean(term || lack);
  return (
    <RequirePermission perms={["owners.view"]}>
      <PageHeader
        title="Mülk sahipleri"
        subtitle={
          q.data?.length
            ? `${rows.length} kişi, ${rows.reduce((n, o) => n + (o.villaCount ?? 0), 0)} villa.`
            : "Villa sahipleri ve ödeme bilgileri."
        }
      />
      <QueryView query={q} isEmpty={() => false} empty={null}>
        {() => (
          <div className="ow">
            {rows.length ? (
              <div className="ct-tools">
                <SearchBox
                  live
                  label="Ara"
                  placeholder="Kişi, villa veya telefon ara"
                  value={term}
                  onCommit={(v) => setTerm(v ?? "")}
                />
                {LACKS.map((l) => {
                  const n = rows.filter(l.test).length;
                  return n || lack === l.key ? (
                    <button
                      key={l.key}
                      type="button"
                      className="ct-chip"
                      aria-pressed={lack === l.key}
                      onClick={() => setLack(lack === l.key ? null : l.key)}
                    >
                      {l.label} <b>{n}</b>
                    </button>
                  ) : null;
                })}
              </div>
            ) : (
              <p className="ct-hint">
                Önce kişiyi ekleyin, sonra villanın kendi sayfasında sahibi olarak seçin.
              </p>
            )}
            {filtered && !shown.length ? (
              <EmptyState title="Mülk sahibi bulunamadı">Aramayı veya süzgeci kaldırın.</EmptyState>
            ) : (
              <ul className="ow-grid">
                {shown.map((o, i) => (
                  <OwnerCard
                    key={o.id}
                    o={o}
                    index={i}
                    onEdit={can("owners.update") ? () => setEdit(o) : undefined}
                  />
                ))}
                {can("owners.create") && !filtered ? (
                  <li>
                    <button type="button" className="rg-add" onClick={() => setEdit("new")}>
                      <span>
                        <Icon name="plus" size={22} />
                      </span>
                      Yeni mülk sahibi
                    </button>
                  </li>
                ) : null}
              </ul>
            )}
          </div>
        )}
      </QueryView>
      {edit ? (
        <OwnerDialog owner={edit === "new" ? null : edit} onClose={() => setEdit(null)} />
      ) : null}
    </RequirePermission>
  );
}

function OwnerCard({
  o,
  index,
  onEdit,
}: {
  o: OwnerRow;
  index: number;
  onEdit: (() => void) | undefined;
}) {
  const [all, setAll] = useState(false);
  const name = fullName(o);
  const villas = o.villas ?? [];
  const wa = o.phone ? waNumber(o.phone) : "";
  return (
    <li className="ow-card" style={{ ["--i" as string]: Math.min(index, 12) }}>
      <div className="ow-head">
        <span className={`ow-avatar is-${hue(o.id)}`} aria-hidden>
          {initials(name)}
        </span>
        <span className="ow-who">
          <strong>{name}</strong>
          <span>{o.phone ?? o.email ?? "İletişim bilgisi yok"}</span>
        </span>
        {onEdit ? (
          <button
            type="button"
            className="ow-edit"
            aria-label={`${name}: düzenle`}
            title="Düzenle"
            onClick={onEdit}
          >
            <Icon name="edit" size={16} />
          </button>
        ) : null}
      </div>

      {villas.length ? (
        <ul className="ow-villas" aria-label={`${name} villaları`}>
          {(all ? villas : villas.slice(0, VILLAS_SHOWN)).map((v) => (
            <li key={v.id}>
              <Link to="/villalar/$id" params={{ id: v.id }}>
                <span className="ow-thumb">
                  {v.coverUrl ? (
                    <img src={v.coverUrl} alt="" loading="lazy" />
                  ) : (
                    <VillaScene id={v.id} bedrooms={2} />
                  )}
                </span>
                <span>{v.name ?? "Adsız villa"}</span>
                {v.isActive ? null : <small>Taslak</small>}
              </Link>
            </li>
          ))}
          {villas.length > VILLAS_SHOWN ? (
            <li>
              <button type="button" className="ow-more" onClick={() => setAll(!all)}>
                {all ? "Daha az göster" : `${villas.length - VILLAS_SHOWN} villa daha`}
              </button>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="ow-none">
          {o.villaCount
            ? `${o.villaCount} villası var.`
            : "Henüz villası yok. Villanın sayfasından sahibi olarak seçebilirsiniz."}
        </p>
      )}

      <Iban o={o} />
      {o.phone || o.email ? (
        <nav className="vl-actions vl-quick ow-quick" aria-label={`${name} iletişim`}>
          {o.phone ? (
            <a href={`tel:${digits(o.phone)}`} className="is-call">
              <Icon name="phone" /> Ara
            </a>
          ) : null}
          {wa ? (
            <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener" className="is-wa">
              <Icon name="chat" /> WhatsApp
            </a>
          ) : null}
          {o.email ? (
            <a href={`mailto:${o.email}`} className="is-cal">
              <Icon name="mail" /> E-posta
            </a>
          ) : null}
        </nav>
      ) : null}
    </li>
  );
}

/** Kişinin sabit rengi: kimliğinden türetilir. */
const hue = (id: string) => [...id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 997, 7) % 5;

/** Maskeli IBAN; kopyala düğmesi tamamını panoya alır (sunucuda denetim kaydına yazılır). */
function Iban({ o }: { o: OwnerRow }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!o.iban) return <p className="ow-iban is-none">IBAN girilmemiş</p>;
  const copy = async () => {
    setBusy(true);
    try {
      const full = get<OwnerRow>(`/owners/${o.id}`).then((x) => x.iban ?? "");
      // Safari panoya yazmayı yalnız dokunuş anında başlatılırsa kabul eder: söz verilen metin verilir.
      if (typeof ClipboardItem === "function" && navigator.clipboard?.write)
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": full.then((t) => new Blob([t], { type: "text/plain" })),
          }),
        ]);
      else await navigator.clipboard.writeText(await full);
      toast("success", `${fullName(o)} IBAN'ı kopyalandı.`);
    } catch (e) {
      toast(
        "error",
        e instanceof DOMException ? "Kopyalanamadı. Yeniden deneyin." : errorMessage(e),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <p className="ow-iban">
      <span>
        <small>IBAN</small>
        {o.iban}
      </span>
      <button
        type="button"
        disabled={busy}
        aria-label={`${fullName(o)}: IBAN kopyala`}
        onClick={() => void copy()}
      >
        <Icon name="copy" size={15} /> Kopyala
      </button>
    </p>
  );
}

function OwnerDialog({ owner, onClose }: { owner: OwnerRow | null; onClose: () => void }) {
  const can = useCan();
  const toast = useToast();
  const [f, setF] = useState({
    firstName: owner?.firstName ?? "",
    lastName: owner?.lastName ?? "",
    phone: owner?.phone ?? "",
    email: owner?.email ?? "",
    iban: "",
  });
  // Kayıtlı IBAN kendiliğinden açılmaz; açılmadan kaydedilirse değişmez.
  const [open, setOpen] = useState(!owner?.iban);
  const [asking, setAsking] = useState(false);
  const reveal = () =>
    get<OwnerRow>(`/owners/${owner?.id}`).then(
      (full) => {
        setF((x) => ({ ...x, iban: full.iban ?? "" }));
        setOpen(true);
      },
      (e: unknown) => toast("error", errorMessage(e)),
    );
  const m = useAction(
    () => {
      const body = {
        firstName: f.firstName,
        lastName: f.lastName,
        phone: f.phone || null,
        email: f.email || null,
        ...(open ? { iban: f.iban || null } : {}),
      };
      return owner ? put(`/owners/${owner.id}`, body) : post("/owners", body);
    },
    { success: "Kaydedildi.", invalidate: [["owners"]], onSuccess: onClose },
  );
  const remove = useAction(() => del(`/owners/${owner?.id}`), {
    success: "Mülk sahibi silindi.",
    invalidate: [["owners"]],
    onSuccess: onClose,
  });
  if (owner && asking)
    return (
      <Modal
        key="sil"
        open
        title={
          owner.villaCount
            ? `${fullName(owner)} şu an silinemez`
            : `${fullName(owner)} silinsin mi?`
        }
        onClose={() => setAsking(false)}
        footer={
          owner.villaCount ? (
            <Button onClick={() => setAsking(false)}>Tamam</Button>
          ) : (
            <>
              <Button onClick={() => setAsking(false)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() => remove.mutate(undefined)}
              >
                Sil
              </Button>
            </>
          )
        }
      >
        <p>
          {owner.villaCount
            ? `${owner.villaCount} villanın sahibi olarak seçili. Önce o villalarda sahibi değiştirin.`
            : "Telefonu, e-postası ve IBAN'ı da silinir. Bu işlem geri alınamaz."}
        </p>
      </Modal>
    );
  return (
    <Modal
      key="form"
      open
      title={owner ? fullName(owner) : "Yeni mülk sahibi"}
      onClose={onClose}
      footer={
        <>
          {owner && can("owners.delete") ? (
            <Button variant="ghost" className="ct-delete" onClick={() => setAsking(true)}>
              Sil
            </Button>
          ) : null}
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="grid grid-2">
          <TextField
            label="Ad"
            value={f.firstName}
            error={m.fieldErrors["firstName"]}
            onChange={(e) => setF({ ...f, firstName: e.target.value })}
          />
          <TextField
            label="Soyad"
            value={f.lastName}
            error={m.fieldErrors["lastName"]}
            onChange={(e) => setF({ ...f, lastName: e.target.value })}
          />
          <TextField
            label="Telefon"
            type="tel"
            hint="WhatsApp için ülke koduyla yazın: +90 555…"
            value={f.phone}
            error={m.fieldErrors["phone"]}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
          />
          <TextField
            label="E-posta"
            type="email"
            value={f.email}
            error={m.fieldErrors["email"]}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </div>
        {open ? (
          <TextField
            label="IBAN"
            value={f.iban}
            autoComplete="off"
            error={m.fieldErrors["iban"]}
            onChange={(e) => setF({ ...f, iban: e.target.value })}
          />
        ) : (
          <div className="ow-iban">
            <span>
              <small>IBAN</small>
              {owner?.iban}
            </span>
            <button type="button" onClick={() => void reveal()}>
              <Icon name="edit" size={15} /> Aç ve değiştir
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
