import type { HomepageVilla, HomepageVillasView } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import { z } from "zod";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Tabs, TextField } from "../components/ui.tsx";
import { LeaveGuard, SaveBar } from "../features/settings/shared.tsx";
import type { VillaRow } from "../features/villas/villa-list.tsx";
import { get, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import "../homepage-villas.css";

/**
 * Anasayfadaki "Villalar" ve "İndirimli villalar" bölümleri (sekme): otomatik ya da elle seçim. Solda seçilenler
 * (sürükleyerek veya oklarla sıralanır), sağda eklenebilecek villalar; otomatikte şu an çıkanların önizlemesi; indirimli bölümde yalnız yaklaşan indirimi
 * olanlar listelenir. Değişiklikler "Kaydet"e basınca siteye yansır.
 */
export const Route = createFileRoute("/_app/ana-sayfa-villalari")({
  validateSearch: z.object({ bolum: z.enum(["indirimli"]).optional().catch(undefined) }),
  component: guarded(["content.view"], HomepageVillasPage),
});

const HIDDEN = {
  draft: "Taslak, sitede görünmez",
  deleted: "Silinmiş, sitede görünmez",
  region: "Bölgesi pasif, sitede görünmez",
  no_discount: "Yaklaşan indirimi yok, sitede görünmez",
} as const;

type Section = "villas" | "deals";
const SECTIONS: Record<Section, { api: string; auto: string; manual: string; empty: string }> = {
  villas: {
    api: "/homepage-villas",
    auto: "Yayındaki villalardan “Sıra” numarası en küçük 12 tanesi çıkar.",
    manual: "Yalnız aşağıda seçtikleriniz, verdiğiniz sırayla çıkar.",
    empty: "Yandaki listeden villa ekleyin. Seçim boş kalırsa “Villalar” bölümü sitede görünmez.",
  },
  deals: {
    api: "/homepage-villas/deals",
    auto: "İndirim tarihi en yakın olan 12 villa çıkar.",
    manual:
      "Yalnız aşağıda seçtikleriniz çıkar. İndirimi biten villa siteden kendiliğinden kalkar.",
    empty:
      "Yandaki listeden villa ekleyin. Seçim boş kalırsa “İndirimli villalar” bölümü sitede görünmez.",
  },
};

const discountText = (d: NonNullable<HomepageVilla["discount"]>) =>
  `${d.percent ? `%${d.percent} indirim` : "Özel fiyat"}: ${formatDate(d.firstNight)} – ${formatDate(d.lastNight)}`;

function HomepageVillasPage() {
  const section: Section = Route.useSearch().bolum ? "deals" : "villas";
  const navigate = Route.useNavigate();
  const q = useQuery({
    queryKey: ["homepage-villas", section],
    queryFn: () => get<HomepageVillasView>(SECTIONS[section].api),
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
        subtitle="Sitenin ana sayfasında hangi villalar, hangi sırayla çıksın?"
      />
      <Tabs<Section>
        value={section}
        onChange={(v) =>
          void navigate({ search: v === "deals" ? { bolum: "indirimli" as const } : {} })
        }
        tabs={[
          { value: "villas", label: "Villalar" },
          { value: "deals", label: "İndirimli villalar" },
        ]}
      />
      <QueryView query={q}>
        {(data) => (
          <Editor key={`${section}:${q.dataUpdatedAt}`} section={section} initial={data} />
        )}
      </QueryView>
    </>
  );
}

const LANG: Record<string, string> = { tr: "Türkçe", de: "Almanca", en: "İngilizce" };

function Editor({ section, initial }: { section: Section; initial: HomepageVillasView }) {
  const texts = SECTIONS[section];
  const canEdit = useCan()("content.update");
  const [mode, setMode] = useState(initial.mode);
  const [items, setItems] = useState(initial.items);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const ids = items.map((v) => v.id);
  const dirty = mode !== initial.mode || ids.join() !== initial.items.map((v) => v.id).join();
  const save = useAction(
    () =>
      put<HomepageVillasView>(texts.api, {
        mode,
        // Bu arada silinen villa kayda engel olmasın.
        villaIds: items.filter((v) => v.hidden !== "deleted").map((v) => v.id),
      }),
    { success: "Ana sayfa villaları kaydedildi.", invalidate: [["homepage-villas"]] },
  );
  const moveTo = (id: string, to: number) =>
    setItems((list) => {
      const from = list.findIndex((v) => v.id === id);
      const next = [...list];
      const [it] = next.splice(from, 1);
      if (!it || to < 0 || to > next.length) return list;
      next.splice(to, 0, it);
      return next;
    });
  const drop = () => {
    setDragId(null);
    setOverId(null);
  };
  const full = items.length >= initial.max;
  const visible = items.filter((v) => !v.hidden).length;

  return (
    <div className="hv">
      <fieldset className="hv-modes" disabled={!canEdit}>
        <legend className="sr-only">Villalar nasıl seçilsin?</legend>
        {(
          [
            ["auto", "sparkle", "Otomatik", texts.auto],
            ["manual", "edit", "Ben seçeyim", texts.manual],
          ] as const
        ).map(([value, icon, label, text]) => (
          <label key={value} className={mode === value ? "is-on" : undefined}>
            <input
              type="radio"
              name="hv-mode"
              className="sr-only"
              checked={mode === value}
              onChange={() => setMode(value)}
            />
            <i aria-hidden>
              <Icon name={mode === value ? "check" : icon} size={22} />
            </i>
            <span>
              <strong>{label}</strong>
              <small>{text}</small>
            </span>
          </label>
        ))}
      </fieldset>

      {mode === "auto" ? (
        <section className="hv-panel" aria-labelledby="hv-auto">
          <header>
            <h2 id="hv-auto">Şu an çıkan villalar</h2>
            {canEdit && initial.auto.length ? (
              <button
                type="button"
                className="hv-start"
                onClick={() => {
                  setItems(initial.auto);
                  setMode("manual");
                }}
              >
                <Icon name="edit" size={17} /> Bu listeyi kendim düzenleyeyim
              </button>
            ) : null}
          </header>
          {initial.auto.length ? (
            <ol className="hv-grid">
              {initial.auto.map((v, i) => (
                <li key={v.id} className="hv-card">
                  <Photo url={v.coverUrl} n={i + 1} />
                  <Info v={v} />
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState title={section === "deals" ? "İndirimli villa yok" : "Yayında villa yok"}>
              {section === "deals"
                ? "Villanın fiyatlar bölümünden indirim girince burada ve sitede kendiliğinden çıkar."
                : "Bir villayı yayına alınca burada ve sitede kendiliğinden çıkar."}
            </EmptyState>
          )}
        </section>
      ) : (
        <div className={`hv-cols ${canEdit ? "" : "is-view"}`}>
          <section className="hv-panel" aria-labelledby="hv-chosen">
            <header>
              <h2 id="hv-chosen">Ana sayfada çıkacaklar</h2>
              <p>
                {visible} villa görünür, en çok {initial.max} seçebilirsiniz
              </p>
            </header>
            {items.length === 0 ? (
              <EmptyState title="Henüz villa seçmediniz">{texts.empty}</EmptyState>
            ) : (
              <>
                {canEdit && items.length > 1 ? (
                  <p className="hv-hint">
                    Sırayı değiştirmek için kartı sürükleyin ya da oklara basın.
                  </p>
                ) : null}
                <ol className="hv-grid">
                  {items.map((v, i) => (
                    <li
                      key={v.id}
                      className={[
                        "hv-card",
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
                      onDragEnd={drop}
                      onDragOver={(e) => {
                        if (!dragId) return;
                        e.preventDefault();
                        if (overId !== v.id) setOverId(v.id);
                      }}
                      onDrop={(e) => {
                        if (!dragId) return;
                        e.preventDefault();
                        moveTo(dragId, i);
                        drop();
                      }}
                    >
                      <Photo url={v.coverUrl} n={i + 1} />
                      <Info v={v} />
                      {canEdit ? (
                        <div className="hv-acts">
                          <button
                            type="button"
                            aria-label={`${v.title}: öne al`}
                            disabled={i === 0}
                            onClick={() => moveTo(v.id, i - 1)}
                          >
                            <Icon name="chevron-left" size={19} />
                          </button>
                          <button
                            type="button"
                            aria-label={`${v.title}: arkaya al`}
                            disabled={i === items.length - 1}
                            onClick={() => moveTo(v.id, i + 1)}
                          >
                            <Icon name="chevron-right" size={19} />
                          </button>
                          <button
                            type="button"
                            className="is-del"
                            aria-label={`${v.title}: çıkar`}
                            onClick={() => setItems((l) => l.filter((x) => x.id !== v.id))}
                          >
                            Çıkar
                          </button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>
          {canEdit ? (
            <Picker
              section={section}
              chosen={new Set(ids)}
              full={full}
              max={initial.max}
              onAdd={(v) => setItems((l) => [...l, v])}
            />
          ) : null}
        </div>
      )}

      {canEdit ? (
        <form
          className="hv-form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(undefined);
          }}
        >
          <SaveBar
            dirty={dirty}
            busy={save.isPending}
            onUndo={() => {
              setMode(initial.mode);
              setItems(initial.items);
            }}
          />
        </form>
      ) : null}
      <LeaveGuard dirty={dirty && !save.isPending} />
    </div>
  );
}

const Photo = ({ url, n }: { url: string | null; n?: number }) => (
  <span className="hv-photo">
    {url ? (
      <img src={url} alt="" loading="lazy" draggable={false} />
    ) : (
      <Icon name="home" size={24} />
    )}
    {n ? <b>{n}</b> : null}
  </span>
);

function Info({ v }: { v: HomepageVilla }) {
  return (
    <div className="hv-text">
      <strong>{v.title}</strong>
      <small>{v.regionName ?? "Bölge seçilmemiş"}</small>
      {v.discount ? <small className="hv-deal">{discountText(v.discount)}</small> : null}
      {v.hidden ? <small className="hv-warn is-bad">{HIDDEN[v.hidden]}</small> : null}
      {!v.hidden && v.missingLocales.length ? (
        <small className="hv-warn">
          {v.missingLocales.map((l) => LANG[l] ?? l).join(" ve ")} başlığı yok, o dilde çıkmaz
        </small>
      ) : null}
    </div>
  );
}

/**
 * Eklenebilecek villalar; ekleyince soldaki listenin sonuna gelir. Villalar: yayındakilerde sunucuda arama.
 * İndirimliler: yaklaşan indirimi olanların tamamı gelir, ada göre burada süzülür.
 */
function Picker({
  section,
  chosen,
  full,
  max,
  onAdd,
}: {
  section: Section;
  chosen: ReadonlySet<string>;
  full: boolean;
  max: number;
  onAdd: (v: HomepageVilla) => void;
}) {
  const [search, setSearch] = useState("");
  const term = useDeferredValue(search.trim());
  const villas = useQuery({
    queryKey: ["villas", "homepage-picker", term],
    queryFn: async () => {
      const page = await get<{ items: VillaRow[]; total: number }>(
        `/villas?${new URLSearchParams({ status: "active", limit: "20", ...(term ? { search: term } : {}) }).toString()}`,
      );
      return {
        total: page.total,
        items: page.items.map((v): HomepageVilla => ({
          id: v.id,
          title: v.realTitle ?? v.title ?? "Adsız villa",
          regionName: v.regionName,
          coverUrl: v.coverUrl,
          hidden: null,
          missingLocales: [],
        })),
      };
    },
    placeholderData: (prev) => prev,
    enabled: section === "villas",
  });
  const deals = useQuery({
    queryKey: ["homepage-villas", "deal-candidates"],
    queryFn: () => get<{ items: HomepageVilla[] }>("/homepage-villas/deals/candidates"),
    refetchOnMount: "always",
    enabled: section === "deals",
    select: ({ items }) => {
      const needle = term.toLocaleLowerCase("tr");
      const found = items.filter((v) => v.title.toLocaleLowerCase("tr").includes(needle));
      return { items: found, total: found.length };
    },
  });
  return (
    <section className="hv-panel hv-picker" aria-labelledby="hv-add">
      <header>
        <h2 id="hv-add">{section === "deals" ? "İndirimli villa ekle" : "Villa ekle"}</h2>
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
        query={section === "deals" ? deals : villas}
        isEmpty={(d) => d.items.length === 0}
        empty={
          section === "deals" ? (
            <EmptyState title={term ? "Villa bulunamadı" : "İndirimli villa yok"}>
              Yalnız yayındaki ve yaklaşan indirimi olan villalar listelenir. İndirimi villanın
              fiyatlar bölümünden girebilirsiniz.
            </EmptyState>
          ) : (
            <EmptyState title="Villa bulunamadı">Yalnız yayındaki villalar listelenir.</EmptyState>
          )
        }
      >
        {(d) => (
          <>
            <ul className="hv-list">
              {d.items.map((v) => (
                <li key={v.id} className="hv-row">
                  <Photo url={v.coverUrl} />
                  <Info v={v} />
                  {chosen.has(v.id) ? (
                    <span className="hv-in">
                      <Icon name="check" size={17} /> Eklendi
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="hv-add"
                      aria-label={`${v.title}: ekle`}
                      disabled={full}
                      onClick={() => onAdd(v)}
                    >
                      <Icon name="plus" size={17} /> Ekle
                    </button>
                  )}
                </li>
              ))}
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
