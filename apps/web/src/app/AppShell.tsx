import { KeyRound, LogOut, Menu, Settings, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useLogout, useMe } from "../features/auth/index.ts";
import { Avatar } from "../shared/Avatar.tsx";
import { ScrollToTopButton } from "../shared/ScrollToTop.tsx";
import { ThemeToggle } from "../shared/ThemeToggle.tsx";
import { SearchButton } from "./SearchPalette.tsx";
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
  const keysLink = "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors hover:bg-neutral-100";
  return (
    <div className="min-h-dvh">
      <header ref={header} className="sticky top-0 z-30 border-b border-neutral-200 bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6">
          <Wordmark />
          <div className="hidden items-center gap-1 md:flex">
            <SearchButton />
            <ThemeToggle />
            {me.data?.isAdmin && <NavLink to="/admin" className={({ isActive }) => `${keysLink} ${isActive ? "bg-neutral-100" : ""}`}><ShieldCheck size={14} />Admin</NavLink>}
            <NavLink to="/account/api-keys" className={({ isActive }) => `${keysLink} ${isActive ? "bg-neutral-100" : ""}`}><KeyRound size={14} />API keys</NavLink>
            {me.data && (
              <NavLink to="/account/settings" aria-label="Account settings" title="Account settings"
                className={({ isActive }) => `${keysLink} max-w-40 shrink lg:max-w-56 ${isActive ? "bg-neutral-100" : ""}`}>
                <Avatar userId={me.data.id} name={me.data.displayName} version={me.data.avatarVersion} size={26} />
                <span className="truncate text-neutral-600">{me.data.displayName}</span>
              </NavLink>
            )}
            <Button variant="ghost" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={16} /></Button>
          </div>
          <div className="md:hidden"><SearchButton compact /></div>
          <Button ref={toggle} variant="ghost" className="md:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((o) => !o)}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </Button>
        </div>
        {open && (
          <nav id="mobile-menu" aria-label="Account" className="animate-slide-down border-t border-neutral-200 bg-canvas px-4 pb-4 pt-2 md:hidden">
            {me.data && (
              <div className="flex items-center gap-3 py-2">
                <Avatar userId={me.data.id} name={me.data.displayName} version={me.data.avatarVersion} size={36} />
                <div className="min-w-0 text-sm"><p className="truncate font-medium">{me.data.displayName}</p><p className="truncate text-neutral-500">{me.data.email}</p></div>
              </div>
            )}
            <div className="flex flex-col gap-1">
              <Link to="/account/settings" className={keysLink} onClick={() => setOpen(false)}><Settings size={14} />Account settings</Link>
              <Link to="/account/api-keys" className={keysLink} onClick={() => setOpen(false)}><KeyRound size={14} />API keys</Link>
              {me.data?.isAdmin && <Link to="/admin" className={keysLink} onClick={() => setOpen(false)}><ShieldCheck size={14} />Admin</Link>}
              <ThemeToggle />
              <Button onClick={signOut} className="mt-1 justify-center"><LogOut size={14} />Sign out</Button>
            </div>
          </nav>
        )}
      </header>
      <main tabIndex={-1} className="mx-auto max-w-[1200px] px-4 py-6 outline-none sm:px-6 sm:py-10">
        <div key={pageKey(pathname)} className="animate-in"><Outlet /></div>
      </main>
      <ScrollToTopButton />
    </div>
  );
}
