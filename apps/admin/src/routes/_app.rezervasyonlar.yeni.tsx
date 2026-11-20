import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { ReservationForm, type ReservationBody } from "../features/reservations/form.tsx";
import type { Reservation } from "../features/reservations/types.ts";
import { post } from "../lib/api.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/rezervasyonlar/yeni")({
  component: guarded(["reservations.create"], NewReservationPage),
});

function NewReservationPage() {
  const navigate = useNavigate();
  const create = useAction((body: ReservationBody) => post<Reservation>("/reservations", body), {
    success: (r) => `${r.code} oluşturuldu.`,
    invalidate: [["reservations"], ["dashboard"]],
    onSuccess: (r) => void navigate({ to: "/rezervasyonlar/$id", params: { id: r.id } }),
  });
  return (
    <RequirePermission perms={["reservations.create"]}>
      <PageHeader
        title="Yeni rezervasyon"
        back={{ to: "/rezervasyonlar", label: "Rezervasyonlar" }}
      />
      <ReservationForm
        submitLabel="Rezervasyonu oluştur"
        busy={create.isPending}
        fieldErrors={create.fieldErrors}
        onSubmit={(b) => create.mutate(b)}
      />
    </RequirePermission>
  );
}
