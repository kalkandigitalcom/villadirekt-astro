import { createFileRoute } from "@tanstack/react-router";
import { SetPasswordForm } from "../components/set-password.tsx";

export const Route = createFileRoute("/davet")({
  component: () => <SetPasswordForm purpose="invite" />,
});
