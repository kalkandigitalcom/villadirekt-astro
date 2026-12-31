import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Button } from "../components/ui.tsx";
import { ReservationForm, type ReservationBody } from "../features/reservations/form.tsx";
import type { ReservationDetail } from "../features/reservations/types.ts";
import { ApiError, get, put } from "../lib/api.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/rezervasyonlar/$id/duzenle")({
  /** ?adim=fiyat: detaydaki "Gelen ödemeyi yaz" doğrudan ödeme bölümünü açar. */
  validateSearch: (s: Record<string, unknown>): { adim?: "fiyat" } =>
    s["adim"] === "fiyat" ? { adim: "fiyat" } : {},
  component: guarded(["reservations.update"], EditReservationPage),
});

function EditReservationPage() {
  const { id } = Route.useParams();
  const { adim } = Route.useSearch();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["reservation", id],
    queryFn: () => get<ReservationDetail>(`/reservations/${id}`),
  });
  const save = useAction(
    (body: ReservationBody) => put<ReservationDetail>(`/reservations/${id}`, body),
    {
      success: "Rezervasyon kaydedildi.",
      invalidate: [["reservations"], ["reservation", id], ["calendar"]],
      onSuccess: () => void navigate({ to: "/rezervasyonlar/$id", params: { id } }),
    },
  );
  const conflict =
    save.error instanceof ApiError &&
    save.error.isConflict &&
    /değiştirildi/.test(save.error.message);
  return (
    <RequirePermission perms={["reservations.update"]}>
      <QueryView query={q}>
        {(r) => (
          <>
            <PageHeader
              title={`${r.code} düzenle`}
              back={{ to: `/rezervasyonlar/${id}`, label: r.code }}
            />
            {conflict ? (
              <div className="alert alert-warning row" role="alert">
                Bu rezervasyon siz düzenlerken başka biri tarafından değiştirildi.
                Değişikliklerinizi kaybetmemek için önce not alın, sonra yenileyin.
                <Button
                  size="sm"
                  onClick={() => {
                    save.reset();
                    void q.refetch();
                  }}
                >
                  Güncel hâlini yükle
                </Button>
              </div>
            ) : null}
            <ReservationForm
              key={r.revision}
              initial={r}
              startStep={adim ?? "bilgi"}
              submitLabel="Kaydet"
              busy={save.isPending}
              fieldErrors={save.fieldErrors}
              onSubmit={(b) => save.mutate(b)}
            />
          </>
        )}
      </QueryView>
    </RequirePermission>
  );
}
