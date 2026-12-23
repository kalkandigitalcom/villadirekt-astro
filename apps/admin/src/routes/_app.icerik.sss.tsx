import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Badge, Button, Checkbox, Modal } from "../components/ui.tsx";
import {
  LocaleEditor,
  toLocaleValues,
  toTranslations,
  useEnabledLocales,
  type LocaleField,
  type LocaleValues,
} from "../features/content/locale-editor.tsx";
import { del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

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
    hint: "Düz metin. Boş satır yeni paragraf olur.",
    maxLength: 4000,
  },
];

const useFaqs = () =>
  useQuery({
    queryKey: ["faqs"],
    queryFn: () => get<{ items: FaqRow[]; max: number }>("/faqs"),
    staleTime: 30_000,
  });

function FaqPage() {
  const can = useCan();
  const q = useFaqs();
  const { locales } = useEnabledLocales();
  const [edit, setEdit] = useState<FaqRow | "new" | null>(null);
  const remove = useAction((id: string) => del(`/faqs/${id}`), {
    success: "Soru silindi.",
    invalidate: [["faqs"]],
  });
  const reorder = useAction((ids: string[]) => put("/faqs/order", { ids }), {
    success: "Sıra kaydedildi.",
    invalidate: [["faqs"]],
  });
  const move = (rows: FaqRow[], idx: number, dir: -1 | 1) => {
    const ids = rows.map((r) => r.id);
    const j = idx + dir;
    [ids[idx], ids[j]] = [ids[j] as string, ids[idx] as string];
    reorder.mutate(ids);
  };
  const full = (q.data?.items.length ?? 0) >= (q.data?.max ?? Infinity);
  return (
    <>
      <PageHeader
        title="Sık sorulan sorular"
        subtitle="Sitede ana sayfada bu sırayla gösterilir; Google'a SSS olarak da bildirilir."
        actions={
          can("content.create") ? (
            <Button variant="primary" disabled={full} onClick={() => setEdit("new")}>
              Yeni soru
            </Button>
          ) : null
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Henüz soru yok">
            Misafirlerin sık sorduğu konuları (giriş-çıkış saati, depozito, evcil hayvan, ödeme…)
            ekleyin; ana sayfada açılır liste olarak görünür.
          </EmptyState>
        }
      >
        {({ items: rows }) => (
          <div className="stack">
            <dl className="mini-stats">
              <div>
                <dt>Soru</dt>
                <dd>{rows.length}</dd>
              </div>
              <div>
                <dt>Yayında</dt>
                <dd>{rows.filter((r) => r.isActive).length}</dd>
              </div>
              <div>
                <dt>Taslak</dt>
                <dd>{rows.filter((r) => !r.isActive).length}</dd>
              </div>
            </dl>
            <ol className="faq-list">
              {rows.map((r, idx) => {
                const missing = locales.filter((l) => !r.locales.includes(l));
                return (
                  <li key={r.id} className={`faq-row ${r.isActive ? "" : "is-off"}`}>
                    <span className="faq-num" aria-hidden="true">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="faq-body">
                      <strong className="faq-q">{r.question ?? "—"}</strong>
                      <p className="faq-a">{r.answer ?? ""}</p>
                      <div className="faq-meta">
                        {r.isActive ? <Badge tone="success">Yayında</Badge> : <Badge>Taslak</Badge>}
                        {missing.length ? (
                          <Badge tone="warning">
                            {missing.map((l) => l.toUpperCase()).join(", ")} çevirisi yok
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    <span className="faq-actions">
                      {can("content.update") ? (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Yukarı taşı"
                            disabled={idx === 0 || reorder.isPending}
                            onClick={() => move(rows, idx, -1)}
                          >
                            <Icon name="arrow-up" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Aşağı taşı"
                            disabled={idx === rows.length - 1 || reorder.isPending}
                            onClick={() => move(rows, idx, 1)}
                          >
                            <Icon name="arrow-down" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>
                            Düzenle
                          </Button>
                        </>
                      ) : null}
                      {can("content.delete") ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            confirm(`"${r.question ?? ""}" silinsin mi?`) && remove.mutate(r.id)
                          }
                        >
                          Sil
                        </Button>
                      ) : null}
                    </span>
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
        <Checkbox
          label="Yayında (sitede görünür)"
          checked={isActive}
          disabled={!can("content.publish")}
          onChange={setActive}
        />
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
