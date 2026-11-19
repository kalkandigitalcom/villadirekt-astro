import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { createAppRouter, createQueryClient } from "../src/router.tsx";

// jsdom scrollTo uygulamaz; router'ın kaydırma geri yüklemesi için sessiz bir taklit.
window.scrollTo = () => {};

describe("admin router (iskelet doğrulaması)", () => {
  it("kök adreste paneli render eder", async () => {
    const queryClient = createQueryClient();
    const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ["/"] }));
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Yönetim Paneli" })).toBeTruthy();
  });
});
