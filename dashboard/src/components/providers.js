"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AuthProvider } from "@/features/auth/auth-provider";
import { CompanyAuthProvider } from "@/features/company-auth/company-auth-provider";

export function Providers({ children, dir = "ltr" }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            // Don't retry normal API errors (4xx) — only network glitches
            retry: (count, error) => (error?.status === 0 || error?.status >= 500) && count < 2,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      {/* Cleany's team and partner companies sign in to the same dashboard, each with its own API */}
      <AuthProvider>
        <CompanyAuthProvider>{children}</CompanyAuthProvider>
      </AuthProvider>
      <Toaster dir={dir} position={dir === "rtl" ? "bottom-left" : "bottom-right"} richColors closeButton />
    </QueryClientProvider>
  );
}
