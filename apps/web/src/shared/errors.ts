import { ApiError } from "@composa/api-client";
import { toast } from "./toast.tsx";

/** 409 → conflict toast with Reload (unsaved text stays in the editor); anything else → message toast. */
export function handleMutationError(e: unknown, reload?: () => void) {
  if (e instanceof ApiError && e.status === 409 && e.problem?.title === "Edit conflict") {
    toast("Someone else saved this first. Reload to see their changes.", { label: "Reload", onClick: reload ?? (() => location.reload()) });
  } else {
    toast(e instanceof Error ? e.message : "Something went wrong");
  }
}
