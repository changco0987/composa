import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { router } from "./app/router.tsx";
import { queryClient } from "./shared/queryClient.ts";
import { applyMotion } from "./shared/motion.ts";
import { applyTheme } from "./shared/theme.ts";
import { Toaster } from "./shared/toast.tsx";
import "./index.css";

applyTheme();
applyMotion();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
);
