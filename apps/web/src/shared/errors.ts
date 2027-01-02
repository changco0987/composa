import { ApiError } from "@composa/api-client";
import { toast } from "./toast.tsx";

/** 409 → conflict toast with Reload; signed out → toast with Sign in (unsaved text stays in the editor for both); anything else → message toast. */
export function handleMutationError(e: unknown, reload?: () => void) {
  if (e instanceof ApiError && e.status === 409 && e.problem?.title === "Edit conflict") {
    toast("Someone else saved this first. Reload to see their changes.", { label: "Reload", onClick: reload ?? (() => location.reload()) });
  } else if (e instanceof ApiError && e.status === 401) {
    // A new tab: leaving this page would lose the unsaved text. The sign-in cookie is shared, so saving then works.
    toast(e.message, { label: "Sign in", onClick: () => window.open("/login", "_blank", "noopener") });
  } else {
    toast(e instanceof Error ? e.message : "Something went wrong");
  }
}
