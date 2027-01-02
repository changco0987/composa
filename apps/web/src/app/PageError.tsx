import { Button } from "../shared/ui.tsx";

/** Shown instead of a page that crashed, most often because part of the app couldn't be downloaded (offline, or a new version was deployed). */
export function PageError() {
  return (
    <div className="mx-auto w-full max-w-md animate-in px-2 py-16 sm:px-6">
      <div role="alert">
        <h1 className="display text-[22px] leading-tight sm:text-[30px]">This page stopped working</h1>
        <p className="mt-4 text-base leading-relaxed text-neutral-600">Reload to try again. This can happen when your connection drops or Composa has just been updated.</p>
      </div>
      <div className="mt-8 flex justify-end">
        <Button variant="primary" className="min-w-32 justify-center" onClick={() => location.reload()}>Reload</Button>
      </div>
    </div>
  );
}
