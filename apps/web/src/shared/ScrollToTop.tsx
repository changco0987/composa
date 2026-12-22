import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

/** Smooth unless the person asked for less motion (OS setting, or the app's own "Reduce motion"). */
export function scrollToTop() {
  const reduce = document.documentElement.classList.contains("reduce-motion") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  // The button disappears at the top: keep keyboard focus near the start of the page instead of losing it.
  document.querySelector<HTMLElement>("main")?.focus({ preventScroll: true });
}

/** A "Back to top" button that appears once the page has scrolled about a screen down. */
export function ScrollToTopButton() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > window.innerHeight * 0.8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!shown) return null;
  return (
    <button type="button" onClick={scrollToTop} aria-label="Back to top" title="Back to top"
      className="fixed bottom-5 right-5 z-30 grid size-11 animate-fade place-items-center rounded-full border border-neutral-300 bg-surface text-neutral-700 shadow-md transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
      <ArrowUp size={18} aria-hidden />
    </button>
  );
}
