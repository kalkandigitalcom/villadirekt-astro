import { createFileRoute } from "@tanstack/react-router";
import { SetPasswordForm } from "../components/set-password.tsx";

export const Route = createFileRoute("/sifre-sifirla")({
  component: () => <SetPasswordForm purpose="reset" />,
});
