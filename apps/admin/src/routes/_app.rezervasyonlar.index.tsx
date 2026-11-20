import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Pagination, SelectField, TextField } from "../components/ui.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import type { Reservation } from "../features/reservations/types.ts";
import { get, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDate, formatMoney, PAYMENT_STATE, RESERVATION_STATUS } from "../lib/format.ts";

const Search = z.object({
  status: z.enum(["pending", "confirmed", "rejected", "cancelled"]).optional(),
  villaId: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  search: z.string().optional(),
  source: z.enum(["public", "admin"]).optional(),
  offset: z.number().int().min(0).optional(),
});

export const Route = createFileRoute("/_app/rezervasyonlar/")({
  validateSearch: Search,
  component: guarded(["reservations.view"], ReservationsPage),
});

const LIMIT = 25;

function ReservationsPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const villas = useVillaOptions(can("villas.view"));
  const set = (patch: Partial<z.infer<typeof Search>>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch, offset: patch.offset ?? 0 }) });
  const q = useQuery({
    queryKey: ["reservations", s],
    queryFn: () =>
      get<{ items: Reservation[]; total: number }>(`/reservations${qs({ ...s, limit: LIMIT })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <RequirePermission perms={["reservations.view"]}>
      <PageHeader
        title="Rezervasyonlar"
        actions={
          can("reservations.create") ? (
            <Link to="/rezervasyonlar/yeni" className="btn btn-primary btn-md">
              Yeni rezervasyon
            </Link>
          ) : null
        }
      />
      <div className="filters" role="search">
        <SelectField
          label="Durum"
          value={s.status ?? ""}
          onChange={(e) => set({ status: (e.target.value || undefined) as never })}
          options={[
            { value: "", label: "Tümü" },
            ...Object.entries(RESERVATION_STATUS).map(([value, v]) => ({ value, label: v.label })),
          ]}
        />
        {villas.data ? (
          <SelectField
            label="Villa"
            value={s.villaId ?? ""}
            onChange={(e) => set({ villaId: e.target.value || undefined })}
            options={[
              { value: "", label: "Tümü" },
              ...villas.data.map((v) => ({ value: v.id, label: villaLabel(v) })),
            ]}
          />
        ) : null}
        <TextField
          label="Başlangıç"
          type="date"
          value={s.from ?? ""}
          onChange={(e) => set({ from: e.target.value || undefined })}
        />
        <TextField
          label="Bitiş"
          type="date"
          value={s.to ?? ""}
          onChange={(e) => set({ to: e.target.value || undefined })}
        />
        <SelectField
          label="Kaynak"
          value={s.source ?? ""}
          onChange={(e) => set({ source: (e.target.value || undefined) as never })}
          options={[
            { value: "", label: "Tümü" },
            { value: "public", label: "Site" },
            { value: "admin", label: "Panel" },
          ]}
        />
        <TextField
          label="Ara"
          placeholder={can("guests.view_pii") ? "Kod, ad, telefon, e-posta" : "Rezervasyon kodu"}
          defaultValue={s.search ?? ""}
          onKeyDown={(e) =>
            e.key === "Enter" && set({ search: (e.target as HTMLInputElement).value || undefined })
          }
          onBlur={(e) =>
            e.target.value !== (s.search ?? "") && set({ search: e.target.value || undefined })
          }
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Rezervasyon bulunamadı">Filtreleri değiştirmeyi deneyin.</EmptyState>
        }
      >
        {(d) => (
          <>
            <DataTable
              rows={d.items}
              rowKey={(r) => r.id}
              caption="Rezervasyon listesi"
              onRowClick={(r) => void navigate({ to: "/rezervasyonlar/$id", params: { id: r.id } })}
              columns={[
                { key: "code", header: "Kod", render: (r) => <strong>{r.code}</strong> },
                { key: "guest", header: "Misafir", render: (r) => r.guestName },
                {
                  key: "dates",
                  header: "Konaklama",
                  render: (r) =>
                    `${formatDate(r.checkIn)} – ${formatDate(r.checkOut)} (${r.nights} gece)`,
                },
                {
                  key: "status",
                  header: "Durum",
                  render: (r) => (
                    <span className="row">
                      <Badge tone={RESERVATION_STATUS[r.status]?.tone}>
                        {RESERVATION_STATUS[r.status]?.label}
                      </Badge>
                      {r.status === "pending" && r.expiresAt ? (
                        <Badge tone="info">
                          Son:{" "}
                          {new Date(r.expiresAt).toLocaleString("tr-TR", {
                            timeZone: "Europe/Istanbul",
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </Badge>
                      ) : null}
                    </span>
                  ),
                },
                {
                  key: "pay",
                  header: "Ödeme",
                  render: (r) => (
                    <Badge tone={PAYMENT_STATE[r.payment.state]?.tone}>
                      {PAYMENT_STATE[r.payment.state]?.label}
                    </Badge>
                  ),
                  hideOnMobile: true,
                },
                {
                  key: "total",
                  header: "Toplam",
                  align: "right",
                  render: (r) => formatMoney(r.totalTryMinor),
                },
                {
                  key: "source",
                  header: "Kaynak",
                  render: (r) => (r.source === "public" ? "Site" : "Panel"),
                  hideOnMobile: true,
                },
              ]}
            />
            <Pagination
              offset={s.offset ?? 0}
              limit={LIMIT}
              total={d.total}
              onChange={(offset) => set({ offset })}
            />
          </>
        )}
      </QueryView>
    </RequirePermission>
  );
}
