import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { SearchBox } from "../components/filters.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Checkbox, Modal } from "../components/ui.tsx";
import {
  LocaleEditor,
  toLocaleValues,
  toTranslations,
  useEnabledLocales,
  type LocaleField,
  type LocaleValues,
} from "../features/content/locale-editor.tsx";
import { LocaleState } from "../features/content/locale-state.tsx";
import { del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useCardSort } from "../lib/card-sort.ts";
import { useAction } from "../lib/mutation.ts";
import { searchKey } from "../lib/search.ts";
import { Icon } from "../components/icon.tsx";
import "../catalog.css";
import "../content.css";

/**
 * Sık sorulan sorular. Sitede ana sayfada (açılır-kapanır liste + Google için FAQ yapısal verisi) bu sırayla
 * gösterilir; yalnız yayındaki ve o dilde çevirisi olan sorular. Soru/cevap düz metindir (satır sonları korunur).
 */
export const Route = createFileRoute("/_app/icerik/sss")({
  component: guarded(["content.view"], FaqPage),
});

interface FaqRow {
  id: string;
  isActive: boolean;
  question: string | null;
  answer: string | null;
  locales: string[];
  updatedAt: string;
}
interface FaqDetail {
  id: string;
  isActive: boolean;
  updatedAt: string;
  translations: Record<string, unknown>[];
}

const FIELDS: LocaleField[] = [
  { key: "question", label: "Soru", kind: "text", required: true, maxLength: 300 },
  {
    key: "answer",
    label: "Cevap",
    kind: "textarea",
    hint: "Yeni paragraf için bir satır boş bırakın.",
    rows: 8,
    maxLength: 4000,
  },
];

const useFaqs = () =>
  useQuery({
    queryKey: ["faqs"],
    queryFn: () => get<{ items: FaqRow[]; max: number }>("/faqs"),
    staleTime: 30_000,
  });

type Filter = "live" | "draft" | "missing" | null;

function FaqPage() {
  const can = useCan();
  const toast = useToast();
  const q = useFaqs();
  const { locales } = useEnabledLocales();
  const [edit, setEdit] = useState<FaqRow | "new" | null>(null);
  const [removing, setRemoving] = useState<FaqRow | null>(null);
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<Filter>(null);
  const [open, setOpen] = useState<string | null>(null);
  const inv = { invalidate: [["faqs"], ["faq"]] };
  const remove = useAction((id: string) => del(`/faqs/${id}`), {
    success: "Soru silindi.",
    ...inv,
    onSuccess: () => setRemoving(null),
  });
  const reorder = useAction((ids: string[]) => put("/faqs/order", { ids }), {
    success: "Sıra kaydedildi.",
    ...inv,
  });
  const send = (v: { id: string; on: boolean }) =>
    post(`/faqs/${v.id}/publish`, { isActive: v.on });
  const undo = useAction(send, { ...inv, success: "Geri alındı." });
  const publish = useAction(send, {
    ...inv,
    onSuccess: (_, v) =>
      toast("success", v.on ? "Soru sitede yayında." : "Soru siteden kaldırıldı.", {
        label: "Geri al",
        onClick: () => undo.mutate({ ...v, on: !v.on }),
      }),
  });
  const all = q.data?.items ?? [];
  const lacks = (r: FaqRow) => locales.filter((l) => !r.locales.includes(l));
  const is: Record<Exclude<Filter, null>, (r: FaqRow) => boolean> = {
    live: (r) => r.isActive,
    draft: (r) => !r.isActive,
    missing: (r) => lacks(r).length > 0,
  };
  const f = searchKey(term);
  const shown = all.filter(
    (r) =>
      (!filter || is[filter](r)) &&
      (!f || [r.question, r.answer].some((x) => x && searchKey(x).includes(f))),
  );
  const filtered = Boolean(f || filter);
  const sort = useCardSort(
    all.map((r) => r.id),
    can("content.update") && !filtered && !reorder.isPending
      ? (ids) => reorder.mutate(ids)
      : undefined,
  );
  const full = all.length >= (q.data?.max ?? Infinity);
  const chip = (value: Exclude<Filter, null>, label: string) => {
    const n = all.filter(is[value]).length;
    return n || filter === value ? (
      <button
        type="button"
        className="ct-chip"
        aria-pressed={filter === value}
        onClick={() => setFilter(filter === value ? null : value)}
      >
        {label} <b>{n}</b>
      </button>
    ) : null;
  };
  return (
    <>
      <PageHeader
        title="Sık sorulan sorular"
        subtitle="Ana sayfada bu sırayla görünür."
        actions={
          can("content.create") ? (
            <Button variant="primary" disabled={full} onClick={() => setEdit("new")}>
              <Icon name="plus" size={16} /> Yeni soru
            </Button>
          ) : null
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Henüz soru yok">
            Misafirlerin sık sorduğu konuları (giriş ve çıkış saati, depozito, evcil hayvan, ödeme)
            ekleyin.
          </EmptyState>
        }
      >
        {() => (
          <div className="fq">
            <div className="ct-tools">
              <SearchBox
                live
                label="Ara"
                placeholder="Soru veya cevapta ara"
                value={term}
                onCommit={(v) => setTerm(v ?? "")}
              />
              {chip("live", "Yayında")}
              {chip("draft", "Taslak")}
              {chip("missing", "Çevirisi eksik")}
            </div>
            {shown.length ? null : (
              <EmptyState title="Soru bulunamadı">Aramayı veya seçimi değiştirin.</EmptyState>
            )}
            <ol className="fq-list">
              {shown.map((r) => {
                const at = all.indexOf(r);
                const isOpen = open === r.id;
                return (
                  <li
                    key={r.id}
                    className={`fq-row ${r.isActive ? "" : "is-off"} ${isOpen ? "is-open" : ""} ${sort.classOf(r.id)}`}
                    {...(sort.enabled ? sort.props(r.id, at) : {})}
                  >
                    <div className="fq-pos">
                      {sort.enabled ? (
                        <button
                          type="button"
                          aria-label="Yukarı taşı"
                          disabled={at === 0}
                          onClick={() => sort.place(r.id, at - 1)}
                        >
                          <Icon name="arrow-up" size={16} />
                        </button>
                      ) : null}
                      <b>{at + 1}</b>
                      {sort.enabled ? (
                        <button
                          type="button"
                          aria-label="Aşağı taşı"
                          disabled={at === all.length - 1}
                          onClick={() => sort.place(r.id, at + 1)}
                        >
                          <Icon name="arrow-down" size={16} />
                        </button>
                      ) : null}
                    </div>
                    <div className="fq-main">
                      <button
                        type="button"
                        className="fq-q"
                        aria-expanded={isOpen}
                        onClick={() => setOpen(isOpen ? null : r.id)}
                      >
                        <span>{r.question ?? "(sorusuz)"}</span>
                        <Icon name="chevron-down" size={20} />
                      </button>
                      <p className="fq-a">{r.answer ?? ""}</p>
                      <LocaleState written={r.locales} />
                    </div>
                    <div className="fq-actions">
                      {can("content.publish") ? (
                        <button
                          type="button"
                          className={r.isActive ? "is-live" : "is-draft"}
                          disabled={publish.isPending}
                          title={r.isActive ? "Siteden kaldır" : "Siteye koy"}
                          onClick={() => publish.mutate({ id: r.id, on: !r.isActive })}
                        >
                          <Icon name={r.isActive ? "check" : "upload"} size={17} />
                          {r.isActive ? "Yayında" : "Yayına al"}
                        </button>
                      ) : (
                        <span className="fq-state">{r.isActive ? "Yayında" : "Taslak"}</span>
                      )}
                      {can("content.update") ? (
                        <button type="button" className="is-edit" onClick={() => setEdit(r)}>
                          <Icon name="edit" size={17} /> Düzenle
                        </button>
                      ) : null}
                      {can("content.delete") && (!r.isActive || can("content.publish")) ? (
                        <button
                          type="button"
                          className="is-del"
                          aria-label="Sil"
                          title="Sil"
                          onClick={() => setRemoving(r)}
                        >
                          <Icon name="trash" size={17} />
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
            {full ? <p className="muted">En çok {q.data?.max} soru eklenebilir.</p> : null}
          </div>
        )}
      </QueryView>
      {edit ? (
        <FaqDialog id={edit === "new" ? null : edit.id} onClose={() => setEdit(null)} />
      ) : null}
      {removing ? (
        <Modal
          open
          title="Soru silinsin mi?"
          onClose={() => setRemoving(null)}
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() => remove.mutate(removing.id)}
              >
                Kalıcı olarak sil
              </Button>
            </>
          }
        >
          <p>
            “{removing.question ?? ""}” bütün dilleriyle silinir ve geri alınamaz.
            {removing.isActive ? " Yalnızca siteden kaldırmak için “Yayında” düğmesine basın." : ""}
          </p>
        </Modal>
      ) : null}
    </>
  );
}

function FaqDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["faq", id],
    queryFn: () => get<FaqDetail>(`/faqs/${id ?? ""}`),
    enabled: !!id,
  });
  if (id && !q.data)
    return (
      <Modal open title="Soru" onClose={onClose}>
        <QueryView query={q}>{() => null}</QueryView>
      </Modal>
    );
  return <FaqForm id={id} initial={q.data ?? null} onClose={onClose} />;
}

function FaqForm({
  id,
  initial,
  onClose,
}: {
  id: string | null;
  initial: FaqDetail | null;
  onClose: () => void;
}) {
  const can = useCan();
  const { locales, ready: localesReady } = useEnabledLocales();
  const [values, setValues] = useState<LocaleValues>(() =>
    toLocaleValues(initial?.translations ?? [], FIELDS),
  );
  // Yeni soru: yayın yetkisi varsa yayında, yoksa taslak başlar.
  const [isActive, setActive] = useState(initial?.isActive ?? can("content.publish"));
  const [order, setOrder] = useState<string[]>([]);
  const save = useAction(
    () => {
      const { list, order: o } = toTranslations(values, locales, FIELDS);
      setOrder(o);
      const body = {
        isActive,
        translations: list,
        ...(initial ? { expectedUpdatedAt: initial.updatedAt } : {}),
      };
      return id ? put(`/faqs/${id}`, body) : post("/faqs", body);
    },
    {
      success: "Soru kaydedildi.",
      invalidate: [["faqs"], ["faq"]],
      onSuccess: onClose,
    },
  );
  return (
    <Modal
      open
      wide
      title={id ? "Soruyu düzenle" : "Yeni soru"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={!localesReady}
            onClick={() => save.mutate(undefined)}
          >
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className={`ce-live fq-live ${isActive ? "is-live" : ""}`}>
          <Checkbox
            label="Yayında"
            checked={isActive}
            disabled={!can("content.publish")}
            onChange={setActive}
          />
        </div>
        {save.fieldErrors["isActive"] ? (
          <p className="field-msg">{save.fieldErrors["isActive"]}</p>
        ) : null}
        <LocaleEditor
          fields={FIELDS}
          value={values}
          onChange={setValues}
          errors={save.fieldErrors}
          order={order}
        />
      </div>
    </Modal>
  );
}
