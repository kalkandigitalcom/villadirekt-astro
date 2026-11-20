import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Modal, Pagination, SelectField, TextField } from "../components/ui.tsx";
import { flattenRegions, useRegions } from "../features/villas/hooks.ts";
import { get, post, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

const Search = z.object({
  search: z.string().optional(),
  regionId: z.string().optional(),
  status: z.enum(["all", "active", "draft", "deleted"]).optional(),
  sort: z.enum(["manual", "updated_desc", "title_asc"]).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const Route = createFileRoute("/_app/villalar/")({
  validateSearch: Search,
  component: guarded(["villas.view"], VillasPage),
});

interface VillaRow {
  id: string;
  realTitle: string | null;
  title: string | null;
  isActive: boolean;
  deletedAt: string | null;
  updatedAt: string;
  regionName: string | null;
  maxGuests: number | null;
  imageCount: number;
  coverUrl: string | null;
}
const LIMIT = 50;

function VillasPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const regions = useRegions(can("regions.view"));
  const [creating, setCreating] = useState(false);
  const set = (p: Partial<z.infer<typeof Search>>) =>
    void navigate({ search: (prev) => ({ ...prev, ...p, offset: p.offset ?? 0 }) });
  const q = useQuery({
    queryKey: ["villas", "list", s],
    queryFn: () =>
      get<{ items: VillaRow[]; total: number }>(`/villas${qs({ ...s, limit: LIMIT })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <RequirePermission perms={["villas.view"]}>
      <PageHeader
        title="Villalar"
        actions={
          can("villas.create") ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              Yeni villa
            </Button>
          ) : null
        }
      />
      <div className="filters" role="search">
        <TextField
          label="Ara"
          placeholder="Villa adı"
          defaultValue={s.search ?? ""}
          onKeyDown={(e) =>
            e.key === "Enter" && set({ search: (e.target as HTMLInputElement).value || undefined })
          }
          onBlur={(e) =>
            e.target.value !== (s.search ?? "") && set({ search: e.target.value || undefined })
          }
        />
        <SelectField
          label="Durum"
          value={s.status ?? "all"}
          onChange={(e) => set({ status: e.target.value as never })}
          options={[
            { value: "all", label: "Tümü" },
            { value: "active", label: "Yayında" },
            { value: "draft", label: "Taslak" },
            { value: "deleted", label: "Silinmiş" },
          ]}
        />
        <SelectField
          label="Sıralama"
          value={s.sort ?? "manual"}
          onChange={(e) => set({ sort: e.target.value as never })}
          options={[
            { value: "manual", label: "Site sırası" },
            { value: "updated_desc", label: "Son değişen" },
            { value: "title_asc", label: "Ada göre (A–Z)" },
          ]}
        />
        {regions.data ? (
          <SelectField
            label="Bölge (alt bölgeler dahil)"
            value={s.regionId ?? ""}
            onChange={(e) => set({ regionId: e.target.value || undefined })}
            options={[
              { value: "", label: "Tümü" },
              ...flattenRegions(regions.data).map((r) => ({ value: r.id, label: r.label })),
            ]}
          />
        ) : null}
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="Villa bulunamadı" />}
      >
        {({ items: rows, total }) => (
          <>
            <p className="muted">{total} villa</p>
            <DataTable
              rows={rows}
              rowKey={(v) => v.id}
              caption="Villa listesi"
              onRowClick={(v) => void navigate({ to: "/villalar/$id", params: { id: v.id } })}
              columns={[
                {
                  key: "img",
                  header: "",
                  render: (v) =>
                    v.coverUrl ? (
                      <img
                        src={v.coverUrl}
                        alt=""
                        width={64}
                        height={48}
                        style={{ objectFit: "cover", borderRadius: 4 }}
                      />
                    ) : (
                      <span className="muted">—</span>
                    ),
                  hideOnMobile: true,
                },
                {
                  key: "name",
                  header: "Villa",
                  render: (v) => (
                    <span>
                      <strong>{v.realTitle ?? v.title}</strong>
                      {v.title && v.title !== v.realTitle ? (
                        <span className="muted"> · {v.title}</span>
                      ) : null}
                    </span>
                  ),
                },
                { key: "region", header: "Bölge", render: (v) => v.regionName ?? "—" },
                {
                  key: "state",
                  header: "Durum",
                  render: (v) =>
                    v.deletedAt ? (
                      <Badge tone="danger">Silinmiş</Badge>
                    ) : v.isActive ? (
                      <Badge tone="success">Yayında</Badge>
                    ) : (
                      <Badge>Taslak</Badge>
                    ),
                },
                {
                  key: "cap",
                  header: "Kapasite",
                  align: "right",
                  render: (v) => v.maxGuests ?? "—",
                  hideOnMobile: true,
                },
                {
                  key: "img2",
                  header: "Görsel",
                  align: "right",
                  render: (v) => v.imageCount,
                  hideOnMobile: true,
                },
                {
                  key: "upd",
                  header: "Güncelleme",
                  render: (v) => formatDateTime(v.updatedAt),
                  hideOnMobile: true,
                },
              ]}
            />
            <Pagination
              offset={s.offset ?? 0}
              limit={LIMIT}
              total={total}
              onChange={(offset) => set({ offset })}
            />
          </>
        )}
      </QueryView>
      {creating ? <CreateVillaDialog onClose={() => setCreating(false)} /> : null}
    </RequirePermission>
  );
}

function CreateVillaDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const can = useCan();
  const regions = useRegions(can("regions.view"));
  const [realTitle, setRealTitle] = useState("");
  const [title, setTitle] = useState("");
  const [regionId, setRegionId] = useState("");
  const m = useAction(
    () =>
      post<{ id: string }>("/villas", {
        realTitle,
        regionId: regionId || null,
        translations: [{ locale: "tr", title: title || realTitle }],
      }),
    {
      success: "Villa taslağı oluşturuldu.",
      invalidate: [["villas"]],
      onSuccess: (v) => void navigate({ to: "/villalar/$id", params: { id: v.id } }),
    },
  );
  return (
    <Modal
      open
      title="Yeni villa"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Oluştur
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label="İç ad (müşteriye gösterilmez)"
          value={realTitle}
          error={m.fieldErrors["realTitle"]}
          onChange={(e) => setRealTitle(e.target.value)}
          required
        />
        <TextField
          label="Sitedeki ad (Türkçe)"
          value={title}
          error={m.fieldErrors["translations.0.title"]}
          onChange={(e) => setTitle(e.target.value)}
        />
        <SelectField
          label="Bölge"
          value={regionId}
          onChange={(e) => setRegionId(e.target.value)}
          options={[
            { value: "", label: "Seçilmedi" },
            ...flattenRegions(regions.data ?? []).map((r) => ({ value: r.id, label: r.label })),
          ]}
        />
      </div>
    </Modal>
  );
}
