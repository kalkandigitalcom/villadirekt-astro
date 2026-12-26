import type { HomepageVilla, HomepageVillasView } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import { z } from "zod";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Badge, Button, Tabs, TextField } from "../components/ui.tsx";
import type { VillaRow } from "../features/villas/villa-list.tsx";
import { get, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import "../homepage-villas.css";

/**
 * Anasayfadaki "Villalar" ve "İndirimli villalar" bölümleri (sekme): otomatik ya da elle seçim. Solda seçilenler
 * (sürükleyerek veya oklarla sıralanır), sağda eklenebilecek villalar; indirimli bölümde yalnız yaklaşan indirimi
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
    empty: "{texts.empty}",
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
            ["auto", "Otomatik", texts.auto],
            ["manual", "Ben seçeyim", texts.manual],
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
                      {v.discount ? (
                        <small className="hv-deal">{discountText(v.discount)}</small>
                      ) : null}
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
              section={section}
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
          title: v.title ?? v.realTitle ?? "Adsız villa",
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
    <section className="hv-panel" aria-labelledby="hv-add">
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
                  <div className="hv-text">
                    <strong>{v.title}</strong>
                    <small>{v.regionName ?? "Bölge seçilmemiş"}</small>
                    {v.discount ? (
                      <small className="hv-deal">{discountText(v.discount)}</small>
                    ) : null}
                  </div>
                  {chosen.has(v.id) ? (
                    <Badge tone="success">Eklendi</Badge>
                  ) : (
                    <Button
                      size="sm"
                      aria-label={`${v.title}: ekle`}
                      disabled={full}
                      onClick={() => onAdd(v)}
                    >
                      Ekle
                    </Button>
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
