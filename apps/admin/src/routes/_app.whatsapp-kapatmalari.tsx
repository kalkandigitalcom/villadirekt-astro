import type { WhatsappList, WhatsappRequestRow, WhatsappSetup } from "@villa/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { StatusTabs } from "../components/filters.tsx";
import { ConfirmDialog } from "../components/confirm.tsx";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Button, Pagination } from "../components/ui.tsx";
import { DecideDialog, PasteDialog } from "../features/whatsapp/dialogs.tsx";
import { WhatsappIntro } from "../features/whatsapp/intro.tsx";
import { deviceState, WhatsappSetupView } from "../features/whatsapp/setup.tsx";
import { del, get, post, qs } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { rangeTr } from "../lib/dates.ts";
import { formatDate, formatDateTime } from "../lib/format.ts";
import { live } from "../features/notifications/data.ts";
import { useAction } from "../lib/mutation.ts";
import "../content.css";
import "../settings.css";
import "../closures.css";
import "../whatsapp.css";

/**
 * WHATSAPP KAPATMALARI — villa gruplarına yazılan "5-10 Temmuz kapatalım" mesajları, okunan tarihle yan yana onay
 * bekler. Onaylanmadan takvim değişmez. `bolum=baglanti`: cihaz ve grup eşleştirme.
 */
export const Route = createFileRoute("/_app/whatsapp-kapatmalari")({
  validateSearch: z.object({ bolum: z.enum(["baglanti"]).optional() }),
  component: guarded(["availability.view"], WhatsappPage),
});

type Tab = "pending" | "done" | "ignored";
const LIMIT = 100;

const WANTS: Record<WhatsappRequestRow["kind"], string> = {
  close: "Kapatma",
  open: "Yeniden açma",
  option: "Opsiyon",
  unclear: "Anlaşılamadı",
  ignore: "Kapatma değil",
};
const bulk = (r: WhatsappRequestRow) =>
  r.kind === "close" && r.sure && r.calendar !== null && r.calendar !== "reservation";

/** Takvimin o günlerdeki hali ve kullanıcının dikkat edeceği şey. */
function calendarNote(r: WhatsappRequestRow): { text: string; tone: "ok" | "warn" | "bad" } | null {
  if (r.status !== "pending") return null;
  if (!r.firstNight) return { text: "Mesajdaki tarih belli değil, siz seçin.", tone: "warn" };
  if (r.calendar === "reservation")
    return { text: "Bu tarihlerde sizin rezervasyonunuz var.", tone: "bad" };
  if (!r.sure) return { text: "Tarih açık yazılmamış, mesajla karşılaştırın.", tone: "warn" };
  if (r.kind === "open")
    return r.calendar === "free"
      ? { text: "Bu günler takvimde zaten açık.", tone: "ok" }
      : { text: "Açılırsa misafirler rezervasyon yapabilir.", tone: "warn" };
  if (r.kind === "option")
    return { text: "Kesin değil, kapatıp kapatmamak size kalmış.", tone: "warn" };
  if (r.calendar === "closed") return { text: "Bu günler takvimde zaten kapalı.", tone: "ok" };
  if (r.calendar === "partly")
    return { text: "Bir kısmı zaten kapalı, kalanı kapanır.", tone: "ok" };
  return { text: "Takvimde boş.", tone: "ok" };
}
const RESULT: Partial<Record<WhatsappRequestRow["status"], string>> = {
  applied: "Takvime işlendi",
  dismissed: "Geçildi",
  undone: "Geri alındı",
};

const introKey = (userId: string) => `wa-intro:${userId}`;
function introHidden(userId: string) {
  try {
    return localStorage.getItem(introKey(userId)) === "hidden";
  } catch {
    return false;
  }
}

function WhatsappPage() {
  const { bolum } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const me = useMe().data;
  const allowed = me?.whatsappCalendar?.allowed ?? false;
  const userId = me?.user.id ?? "";
  const [intro, setIntro] = useState(() => !introHidden(userId));
  const showIntro = (on: boolean) => {
    setIntro(on);
    try {
      localStorage.setItem(introKey(userId), on ? "open" : "hidden");
    } catch {
      /* depolama yoksa yalnız bu oturumda */
    }
  };
  const can = useCan();
  const [pasting, setPasting] = useState(false);
  const setup = useQuery({
    queryKey: ["whatsapp", "setup"],
    queryFn: () => get<WhatsappSetup>("/whatsapp/setup"),
    enabled: allowed,
    ...live(15_000),
  });
  if (!allowed)
    return (
      <>
        <PageHeader title="WhatsApp kapatmaları" />
        <WhatsappIntro
          allowed={false}
          paired={false}
          onSetup={() => undefined}
          onHide={() => undefined}
        />
      </>
    );
  const link = setup.data ? deviceState(setup.data) : null;
  return (
    <>
      <PageHeader
        title="WhatsApp kapatmaları"
        subtitle="Villa gruplarına yazılan tarihler burada onayınızı bekler. Siz onaylamadan takvim değişmez."
        actions={
          can("availability.create") ? (
            <Button onClick={() => setPasting(true)}>
              <Icon name="copy" size={17} /> Mesaj yapıştır
            </Button>
          ) : null
        }
      />
      <div className="tk">
        <div className="wa-top">
          <div className="st-seg" role="group" aria-label="Bölüm">
            <button
              type="button"
              aria-pressed={!bolum}
              onClick={() => void navigate({ search: {} })}
            >
              Mesajlar
            </button>
            <button
              type="button"
              aria-pressed={bolum === "baglanti"}
              onClick={() => void navigate({ search: { bolum: "baglanti" } })}
            >
              Bağlantı ve gruplar
            </button>
          </div>
          {bolum || intro ? null : (
            <button type="button" className="tk-sort" onClick={() => showIntro(true)}>
              <Icon name="help" size={17} /> Nasıl çalışır?
            </button>
          )}
          {link ? (
            <p className={`wa-link is-${link.tone}`} role="status">
              <Icon name={link.tone === "ok" ? "check" : "alert"} size={17} />
              {link.text}
            </p>
          ) : null}
        </div>
        {bolum ? (
          <QueryView query={setup}>{(d) => <WhatsappSetupView data={d} />}</QueryView>
        ) : (
          <>
            {intro ? (
              <WhatsappIntro
                allowed
                paired={setup.data?.groups.some((g) => g.villaId) ?? false}
                onSetup={() => void navigate({ search: { bolum: "baglanti" } })}
                onHide={() => showIntro(false)}
              />
            ) : null}
            <Requests setup={setup.data} />
          </>
        )}
      </div>
      {pasting ? <PasteDialog onClose={() => setPasting(false)} /> : null}
    </>
  );
}

function Requests({ setup }: { setup: WhatsappSetup | undefined }) {
  const can = useCan();
  const canClose = can("availability.create");
  const canOpen = can("availability.delete");
  const [tab, setTab] = useState<Tab>("pending");
  const [offset, setOffset] = useState(0);
  const [deciding, setDeciding] = useState<WhatsappRequestRow | null>(null);
  const q = useQuery({
    queryKey: ["whatsapp", "requests", tab, offset],
    queryFn: () =>
      get<WhatsappList>(`/whatsapp/requests${qs({ status: tab, limit: LIMIT, offset })}`),
    placeholderData: keepPreviousData,
    ...live(5_000),
  });
  const inv = { invalidate: [["whatsapp", "requests"], ["calendar"]] };
  const apply = useAction(
    (r: WhatsappRequestRow) =>
      post(`/whatsapp/requests/${r.id}/apply`, {
        action: r.kind === "open" ? "open" : "close",
        firstNight: r.firstNight,
        checkOut: r.checkOut,
      }),
    { success: "Takvime işlendi.", ...inv },
  );
  const all = useAction(
    (ids: string[]) =>
      post<{ applied: number; left: number }>("/whatsapp/requests/apply-all", { ids }),
    {
      success: (r) =>
        r.left
          ? `${r.applied} mesaj takvime işlendi, ${r.left} tanesi çakıştığı için bekliyor.`
          : `${r.applied} mesaj takvime işlendi.`,
      ...inv,
    },
  );
  const dismiss = useAction((id: string) => post(`/whatsapp/requests/${id}/dismiss`), {
    success: "Geçildi, takvim değişmedi.",
    ...inv,
  });
  const undo = useAction((id: string) => post(`/whatsapp/requests/${id}/undo`), {
    success: "Geri alındı, mesaj yeniden onay bekliyor.",
    ...inv,
  });
  const [deleting, setDeleting] = useState<WhatsappRequestRow | null>(null);
  const remove = useAction((id: string) => del(`/whatsapp/requests/${id}`), {
    success: "Mesaj silindi.",
    ...inv,
    onSuccess: () => setDeleting(null),
  });
  const busy = apply.isPending || all.isPending || dismiss.isPending || undo.isPending;
  const counts = q.data?.counts;
  const ready = tab === "pending" ? (q.data?.items ?? []).filter(bulk) : [];
  const paired = setup?.groups.some((g) => g.villaId);
  return (
    <>
      <div className="wa-top">
        <StatusTabs<Tab>
          label="Durum"
          value={tab}
          onChange={(v) => (setTab(v ?? "pending"), setOffset(0))}
          options={[
            { value: "pending", label: "Onay bekleyen", count: counts?.pending },
            { value: "done", label: "Sonuçlanan", count: counts?.done },
            { value: "ignored", label: "Kapatma olmayan", count: counts?.ignored },
          ]}
        />
        {canClose && ready.length > 1 ? (
          <Button
            variant="primary"
            busy={all.isPending}
            disabled={busy}
            onClick={() => all.mutate(ready.map((r) => r.id))}
          >
            Tarihi açık {ready.length} kapatmayı onayla
          </Button>
        ) : null}
      </div>
      {tab === "ignored" ? (
        <p className="wa-hint">
          Soru ve sohbet mesajları. Takvime dokunmazlar, 14 gün sonra silinirler. Kapatma olan varsa
          tarihini siz seçebilirsiniz.
        </p>
      ) : null}
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          tab !== "pending" ? (
            <EmptyState title="Mesaj yok" />
          ) : setup && !paired ? (
            <EmptyState
              title="Önce grupları bağlayın"
              action={
                <Link
                  to="/whatsapp-kapatmalari"
                  search={{ bolum: "baglanti" }}
                  className="btn btn-primary btn-md"
                >
                  Bağlantı ve gruplar
                </Link>
              }
            >
              Mac’inizi ya da telefonunuzu bağlayıp her WhatsApp grubunun hangi villaya ait olduğunu
              seçin.
            </EmptyState>
          ) : (
            <EmptyState title="Bekleyen mesaj yok">
              Villa gruplarına tarih yazıldığında burada görünür.
            </EmptyState>
          )
        }
      >
        {(d) => (
          <div>
            <ul className="wa-list" aria-label="Mesajlar">
              {d.items.map((r) => {
                const name = r.villaTitle ?? "Villa";
                const note = calendarNote(r);
                const open = r.status === "pending" || r.status === "ignored";
                const may = r.kind === "open" ? canOpen && canClose : canClose;
                const sr = <span className="sr-only">: {name}</span>;
                return (
                  <li key={r.id}>
                    <figure className="wa-msg">
                      <figcaption>
                        <strong>{r.sender ?? "Gönderen yazmıyor"}</strong>
                        <span>{formatDateTime(r.sentAt)}</span>
                      </figcaption>
                      <blockquote>{r.body}</blockquote>
                      <small>{r.groupName ?? "Elle yapıştırıldı"}</small>
                    </figure>
                    <div className="wa-plan">
                      <h2>{name}</h2>
                      {r.firstNight && r.checkOut ? (
                        <div className="tk-dates">
                          <strong>{rangeTr(r.firstNight, r.checkOut)}</strong>
                          <p>
                            {r.nights} gece, {formatDate(r.checkOut)} çıkış günü
                          </p>
                        </div>
                      ) : null}
                      <p className="wa-tags">
                        <span className={`wa-kind is-${r.kind}`}>{WANTS[r.kind]}</span>
                        {note ? (
                          <span className={`wa-note is-${note.tone}`}>{note.text}</span>
                        ) : null}
                        {RESULT[r.status] ? (
                          <span className="wa-note">
                            {r.status === "applied" && r.kind === "close" && !r.canUndo
                              ? "Zaten kapalıydı, takvim değişmedi"
                              : RESULT[r.status]}
                            {r.decidedBy ? `, ${r.decidedBy}` : ""}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <div className="fq-actions wa-acts">
                      {open && may ? (
                        <>
                          {r.firstNight &&
                          r.status === "pending" &&
                          r.calendar !== "reservation" ? (
                            <button
                              type="button"
                              className="is-draft"
                              disabled={busy}
                              onClick={() =>
                                r.kind === "open" && r.calendar !== "free"
                                  ? setDeciding(r)
                                  : apply.mutate(r)
                              }
                            >
                              <Icon name="check" size={17} />
                              {r.kind === "open"
                                ? r.calendar === "free"
                                  ? "Tamam"
                                  : "Yeniden aç"
                                : r.calendar === "closed"
                                  ? "Tamam"
                                  : "Takvimi kapat"}
                              {sr}
                            </button>
                          ) : null}
                          <button type="button" className="is-edit" onClick={() => setDeciding(r)}>
                            <Icon name="calendar" size={17} />
                            {r.firstNight ? "Tarihi düzelt" : "Tarih seç"}
                            {sr}
                          </button>
                        </>
                      ) : null}
                      {r.status === "pending" && canClose && !r.pasted ? (
                        <button
                          type="button"
                          className="is-del"
                          disabled={busy}
                          onClick={() => dismiss.mutate(r.id)}
                        >
                          <Icon name="x" size={17} /> Geç{sr}
                        </button>
                      ) : null}
                      {r.canUndo && canClose ? (
                        <button
                          type="button"
                          className="is-edit"
                          disabled={busy}
                          onClick={() => undo.mutate(r.id)}
                        >
                          {r.status === "applied" ? "Geri al" : "Onaya geri gönder"}
                          {sr}
                        </button>
                      ) : null}
                      {r.pasted && canClose ? (
                        <button type="button" className="is-del" onClick={() => setDeleting(r)}>
                          <Icon name="trash" size={17} /> Sil{sr}
                        </button>
                      ) : null}
                      <Link
                        to="/takvim"
                        search={{
                          villaId: r.villaId,
                          ...(r.firstNight ? { month: r.firstNight.slice(0, 7) } : {}),
                        }}
                      >
                        Takvime bak{sr}
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Pagination offset={offset} limit={LIMIT} total={d.total} onChange={setOffset} />
          </div>
        )}
      </QueryView>
      {deleting ? (
        <ConfirmDialog
          title="Mesaj silinsin mi?"
          action="Sil"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate(deleting.id)}
          onClose={() => setDeleting(null)}
        >
          <p>
            Yapıştırdığınız mesaj bu listeden kalkar.{" "}
            {deleting.canUndo && deleting.status === "applied"
              ? "Kapattığı tarihler kapalı kalır. Açmak istiyorsanız önce Geri al deyin."
              : "Takvim değişmez."}
          </p>
        </ConfirmDialog>
      ) : null}
      {deciding ? (
        <DecideDialog row={deciding} canOpen={canOpen} onClose={() => setDeciding(null)} />
      ) : null}
    </>
  );
}
