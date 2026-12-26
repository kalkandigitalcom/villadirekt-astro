import type { HomepageVilla, HomepageVillasView } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Badge, Button, TextField } from "../components/ui.tsx";
import type { VillaRow } from "../features/villas/villa-list.tsx";
import { get, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import "../homepage-villas.css";

/**
 * Anasayfadaki "Villalar" bölümü: otomatik (sıra numarası) ya da elle seçim. Solda seçilenler (sürükleyerek veya
 * oklarla sıralanır), sağda yayındaki villalarda arama. Değişiklikler "Kaydet"e basınca siteye yansır.
 */
export const Route = createFileRoute("/_app/ana-sayfa-villalari")({
  component: guarded(["content.view"], HomepageVillasPage),
});

const HIDDEN = {
  draft: "Taslak, sitede görünmez",
  deleted: "Silinmiş, sitede görünmez",
  region: "Bölgesi pasif, sitede görünmez",
} as const;

function HomepageVillasPage() {
  const q = useQuery({
    queryKey: ["homepage-villas"],
    queryFn: () => get<HomepageVillasView>("/homepage-villas"),
    // Arka planda yenileme, kaydedilmemiş sıralamayı silmesin.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: "always",
  });
  return (
    <>
      <PageHeader
        title="Ana sayfa villaları"
        subtitle="Sitenin ana sayfasındaki “Villalar” bölümünde hangi villalar, hangi sırayla çıksın?"
      />
      <QueryView query={q}>{(data) => <Editor key={q.dataUpdatedAt} initial={data} />}</QueryView>
    </>
  );
}

function Editor({ initial }: { initial: HomepageVillasView }) {
  const canEdit = useCan()("content.update");
  const [mode, setMode] = useState(initial.mode);
  const [items, setItems] = useState(initial.items);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const ids = items.map((v) => v.id);
  const dirty = mode !== initial.mode || ids.join() !== initial.items.map((v) => v.id).join();
  const save = useAction(
    () =>
      put<HomepageVillasView>("/homepage-villas", {
        mode,
        // Bu arada silinen villa kayda engel olmasın.
        villaIds: items.filter((v) => v.hidden !== "deleted").map((v) => v.id),
      }),
    { success: "Ana sayfa villaları kaydedildi.", invalidate: [["homepage-villas"]] },
  );
  useBlocker({
    shouldBlockFn: () =>
      dirty && !save.isPending && !confirm("Kaydedilmemiş değişiklikler var. Çıkılsın mı?"),
    enableBeforeUnload: () => dirty,
  });
  const moveTo = (id: string, to: number) =>
    setItems((list) => {
      const from = list.findIndex((v) => v.id === id);
      const next = [...list];
      const [it] = next.splice(from, 1);
      if (!it || to < 0 || to > next.length) return list;
      next.splice(to, 0, it);
      return next;
    });
  const full = items.length >= initial.max;

  return (
    <div className="hv">
      <fieldset className="hv-modes" disabled={!canEdit}>
        <legend className="sr-only">Villalar nasıl seçilsin?</legend>
        {(
          [
            ["auto", "Otomatik", "Yayındaki villalardan “Sıra” numarası en küçük 12 tanesi çıkar."],
            ["manual", "Ben seçeyim", "Yalnız aşağıda seçtikleriniz, verdiğiniz sırayla çıkar."],
          ] as const
        ).map(([value, label, text]) => (
          <label key={value} className={mode === value ? "is-on" : undefined}>
            <input
              type="radio"
              name="hv-mode"
              checked={mode === value}
              onChange={() => setMode(value)}
            />
            <span>
              <strong>{label}</strong>
              <small>{text}</small>
            </span>
          </label>
        ))}
      </fieldset>

      {mode === "manual" ? (
        <div className="hv-cols">
          <section className="hv-panel" aria-labelledby="hv-chosen">
            <header>
              <h2 id="hv-chosen">Ana sayfada çıkacaklar</h2>
              <span className="muted">
                {items.length} / {initial.max}
              </span>
            </header>
            {items.length === 0 ? (
              <EmptyState title="Henüz villa seçmediniz">
                Yandaki listeden villa ekleyin. Seçim boş kalırsa “Villalar” bölümü sitede görünmez.
              </EmptyState>
            ) : (
              <ol className="hv-list">
                {items.map((v, i) => (
                  <li
                    key={v.id}
                    className={[
                      "hv-row",
                      dragId === v.id ? "is-dragging" : "",
                      overId === v.id && dragId !== v.id ? "is-over" : "",
                      v.hidden ? "is-off" : "",
                    ].join(" ")}
                    draggable={canEdit}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", v.title);
                      setDragId(v.id);
                    }}
                    onDragEnd={() => (setDragId(null), setOverId(null))}
                    onDragOver={(e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      if (overId !== v.id) setOverId(v.id);
                    }}
                    onDrop={(e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      moveTo(dragId, i);
                      setDragId(null);
                      setOverId(null);
                    }}
                  >
                    <span className="hv-num">{i + 1}</span>
                    <Photo url={v.coverUrl} />
                    <div className="hv-text">
                      <strong>{v.title}</strong>
                      <small>{v.regionName ?? "Bölge seçilmemiş"}</small>
                      {v.hidden ? <Badge tone="danger">{HIDDEN[v.hidden]}</Badge> : null}
                      {!v.hidden && v.missingLocales.length ? (
                        <Badge tone="warning">
                          {v.missingLocales.map((l) => l.toUpperCase()).join(", ")} başlığı yok, o
                          dilde çıkmaz
                        </Badge>
                      ) : null}
                    </div>
                    {canEdit ? (
                      <span className="hv-acts">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${v.title}: yukarı taşı`}
                          disabled={i === 0}
                          onClick={() => moveTo(v.id, i - 1)}
                        >
                          <Icon name="arrow-up" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${v.title}: aşağı taşı`}
                          disabled={i === items.length - 1}
                          onClick={() => moveTo(v.id, i + 1)}
                        >
                          <Icon name="arrow-down" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${v.title}: çıkar`}
                          onClick={() => setItems((l) => l.filter((x) => x.id !== v.id))}
                        >
                          Çıkar
                        </Button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </section>
          {canEdit ? (
            <Picker
              chosen={new Set(ids)}
              full={full}
              max={initial.max}
              onAdd={(v) => setItems((l) => [...l, v])}
            />
          ) : null}
        </div>
      ) : null}

      {canEdit ? (
        <div className="hv-save">
          <span className="muted">{dirty ? "Kaydedilmemiş değişiklik var." : "Kayıtlı."}</span>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={!dirty}
            onClick={() => save.mutate(undefined)}
          >
            Kaydet
          </Button>
        </div>
      ) : null}
    </div>
  );
}

const Photo = ({ url }: { url: string | null }) =>
  url ? (
    <img className="hv-photo" src={url} alt="" loading="lazy" draggable={false} />
  ) : (
    <span className="hv-photo" aria-hidden="true" />
  );

/** Yayındaki villalarda arama; ekleyince soldaki listenin sonuna gelir. */
function Picker({
  chosen,
  full,
  max,
  onAdd,
}: {
  chosen: ReadonlySet<string>;
  full: boolean;
  max: number;
  onAdd: (v: HomepageVilla) => void;
}) {
  const [search, setSearch] = useState("");
  const term = useDeferredValue(search.trim());
  const q = useQuery({
    queryKey: ["villas", "homepage-picker", term],
    queryFn: () =>
      get<{ items: VillaRow[]; total: number }>(
        `/villas?${new URLSearchParams({ status: "active", limit: "20", ...(term ? { search: term } : {}) }).toString()}`,
      ),
    placeholderData: (prev) => prev,
  });
  return (
    <section className="hv-panel" aria-labelledby="hv-add">
      <header>
        <h2 id="hv-add">Villa ekle</h2>
      </header>
      <TextField
        label="Villa ara"
        type="search"
        placeholder="Villa adı yazın"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {full ? (
        <p className="muted">En çok {max} villa seçilebilir. Eklemek için birini çıkarın.</p>
      ) : null}
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Villa bulunamadı">Yalnız yayındaki villalar listelenir.</EmptyState>
        }
      >
        {(d) => (
          <>
            <ul className="hv-list">
              {d.items.map((v) => {
                const title = v.title ?? v.realTitle ?? "Adsız villa";
                return (
                  <li key={v.id} className="hv-row">
                    <Photo url={v.coverUrl} />
                    <div className="hv-text">
                      <strong>{title}</strong>
                      <small>{v.regionName ?? "Bölge seçilmemiş"}</small>
                    </div>
                    {chosen.has(v.id) ? (
                      <Badge tone="success">Eklendi</Badge>
                    ) : (
                      <Button
                        size="sm"
                        aria-label={`${title}: ekle`}
                        disabled={full}
                        onClick={() =>
                          onAdd({
                            id: v.id,
                            title,
                            regionName: v.regionName,
                            coverUrl: v.coverUrl,
                            hidden: null,
                            missingLocales: [],
                          })
                        }
                      >
                        Ekle
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {d.total > d.items.length ? (
              <p className="muted">
                {d.total} villadan ilk {d.items.length} tanesi. Aradığınızı bulmak için adını yazın.
              </p>
            ) : null}
          </>
        )}
      </QueryView>
    </section>
  );
}
