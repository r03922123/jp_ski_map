"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { I18nProvider } from "@/lib/i18n";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // ask even when offline: the service worker and the answers kept on the device
        // reply (the default waits for a connection, so the panel spun instead)
        defaultOptions: {
          queries: {
            networkMode: "offlineFirst",
            gcTime: 10 * 60_000,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>{children}</I18nProvider>
    </QueryClientProvider>
  );
}
