import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useJapanTable } from "@/lib/use-japan-table";
import { niseko } from "./japan-fixture";

afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

it("offline, a resort's ground has failed: its second try only waits for the connection", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
  onlineManager.setOnline(false);
  // as in Providers.tsx
  const client = new QueryClient({
    defaultOptions: { queries: { networkMode: "offlineFirst" } },
  });
  const { result } = renderHook(
    () =>
      useJapanTable({
        id: niseko.id,
        resorts: [niseko],
        snow: undefined,
        lines: [],
        linesWaiting: false,
        locale: "en",
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => expect(result.current.failed).toBe(true), {
    timeout: 4_000,
  });
});
