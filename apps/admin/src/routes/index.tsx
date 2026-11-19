import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  component: DashboardPage,
});

function DashboardPage() {
  return (
    <main>
      <h1>Yönetim Paneli</h1>
      <p>Yeni admin iskeleti.</p>
    </main>
  );
}
