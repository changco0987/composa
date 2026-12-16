import { KeyRound, LogOut, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useLogout, useMe } from "../features/auth/index.ts";
import { ThemeToggle } from "../shared/ThemeToggle.tsx";
import { Button } from "../shared/ui.tsx";

export function Wordmark() {
  return (
    <Link to="/" className="flex items-center gap-2 text-[17px] font-medium tracking-tight">
      <span aria-hidden className="grid size-6 place-items-center rounded-md bg-brand text-[13px] font-semibold text-white transition-transform duration-300 hover:rotate-6">C</span>
      Composa
    </Link>
  );
}

/** Animation key: a whole page for most routes, but only the design system (not its section) under /ds/:id, whose layout animates its own sections. */
const pageKey = (path: string) => (path.startsWith("/ds/") ? path.split("/").slice(0, 3).join("/") : path);

export function AppShell() {
  const me = useMe();
  const logout = useLogout();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  // Escape or a tap outside the header closes the menu; Escape returns focus to the menu button.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); toggle.current?.focus(); } };
    const onDown = (e: PointerEvent) => { if (!header.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener("keydown", onKey);
    addEventListener("pointerdown", onDown);
    return () => { removeEventListener("keydown", onKey); removeEventListener("pointerdown", onDown); };
  }, [open]);

  const signOut = () => logout.mutate(undefined, { onSuccess: () => nav("/login") });
  const keysLink = "inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors hover:bg-neutral-100";
  return (
    <div className="min-h-dvh">
      <header ref={header} className="sticky top-0 z-30 border-b border-neutral-200 bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6">
          <Wordmark />
          <div className="hidden items-center gap-1 md:flex">
            <ThemeToggle />
            <NavLink to="/account/api-keys" className={({ isActive }) => `${keysLink} ${isActive ? "bg-neutral-100" : ""}`}><KeyRound size={14} />API keys</NavLink>
            <span className="mx-2 max-w-48 truncate text-sm text-neutral-500">{me.data?.displayName}</span>
            <Button onClick={signOut}><LogOut size={14} />Sign out</Button>
          </div>
          <Button ref={toggle} variant="ghost" className="md:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((o) => !o)}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </Button>
        </div>
        {open && (
          <nav id="mobile-menu" aria-label="Account" className="animate-slide-down border-t border-neutral-200 bg-canvas px-4 pb-4 pt-2 md:hidden">
            <p className="truncate py-2 text-sm text-neutral-500">Signed in as {me.data?.displayName}</p>
            <div className="flex flex-col gap-1">
              <Link to="/account/api-keys" className={keysLink} onClick={() => setOpen(false)}><KeyRound size={14} />API keys</Link>
              <ThemeToggle />
              <Button onClick={signOut} className="mt-1 justify-center"><LogOut size={14} />Sign out</Button>
            </div>
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-10">
        <div key={pageKey(pathname)} className="animate-in"><Outlet /></div>
      </main>
    </div>
  );
}
