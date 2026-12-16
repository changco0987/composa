import { KeyRound, LogOut } from "lucide-react";
import { Link, Outlet, useNavigate } from "react-router";
import { useLogout, useMe } from "../features/auth/index.ts";
import { ThemeToggle } from "../shared/ThemeToggle.tsx";
import { Button } from "../shared/ui.tsx";

export function AppShell() {
  const me = useMe();
  const logout = useLogout();
  const nav = useNavigate();
  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-neutral-200 bg-surface px-4 py-2">
        <Link to="/" className="font-semibold">Composa</Link>
        <div className="flex items-center gap-3 text-sm">
          <ThemeToggle />
          <span>{me.data?.displayName}</span>
          <Link to="/account/api-keys" className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-neutral-200"><KeyRound size={14} />API keys</Link>
          <Button onClick={() => logout.mutate(undefined, { onSuccess: () => nav("/login") })}><LogOut size={14} />Sign out</Button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl p-4"><Outlet /></main>
    </div>
  );
}
