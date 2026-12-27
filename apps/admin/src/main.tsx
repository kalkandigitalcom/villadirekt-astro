import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { createAppRouter, createQueryClient } from "./router.tsx";
import "./design/fonts.css";
import "./design/tokens.css";
import "./buttons.css";
import "./styles.css";
import { initButtonLight } from "./lib/button-light.ts";
import { initTheme } from "./lib/theme.ts";

initTheme();
initButtonLight();

const queryClient = createQueryClient();
const router = createAppRouter(queryClient);

const root = document.getElementById("root");
if (!root) throw new Error("#root bulunamadı");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
