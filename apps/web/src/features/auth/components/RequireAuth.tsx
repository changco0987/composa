import { LoaderCircle } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router";
import { Button, Loading } from "../../../shared/ui.tsx";
import { useMe } from "../api/queries.ts";

export function RequireAuth() {
  const me = useMe();
  const loc = useLocation();
  if (me.data === null) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (me.data) return <Outlet />;
  // No answer isn't "signed out": the session may be fine, and the sign-in page would strand them there.
  // Once a check has failed, its message stays up during retries instead of flashing the skeleton.
  if (me.isLoading && !me.errorUpdatedAt) return <Loading />;
  return <Unreachable retrying={me.isFetching} onRetry={() => me.refetch({ cancelRefetch: false })} />;
}

// A corner of colour and radius tokens, as steps up to the right.
const TONES = ["fill-brand", "fill-brand/20", "fill-neutral-200", "fill-brand/50"];
const TILES = Array.from({ length: 16 }, (_, i) => ({ x: i % 4, y: Math.floor(i / 4) })).filter(({ x, y }) => x + y > 2);

function Unreachable({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center px-6 py-16">
      <svg aria-hidden viewBox="0 0 320 320" className="absolute bottom-0 right-0 w-44 sm:w-72 [@media(max-height:560px)]:hidden">
        {TILES.map(({ x, y }) => (
          <rect key={`${x}-${y}`} x={x * 80 + 4} y={y * 80 + 4} width={72} height={72} rx={(x + y * 2) % 3 === 0 ? 36 : 10}
            className={`${TONES[(x + y * 2) % TONES.length]} animate-fade`} style={{ animationDelay: `${x * 120}ms` }} />
        ))}
      </svg>
      <div className="relative w-full max-w-md animate-in">
        <div role="alert">
          <h1 className="display text-[30px] leading-[1.1] sm:text-[42px]">Can't reach Composa</h1>
          <p className="mt-4 text-base leading-relaxed text-neutral-600">The server isn't answering, or your connection dropped. Try again in a moment to open this page.</p>
        </div>
        <div className="mt-8 flex justify-end">
          <Button variant="primary" className="min-w-32 justify-center" aria-label={retrying ? "Trying again" : undefined} onClick={onRetry}>{retrying ? <LoaderCircle size={18} className="animate-spin" /> : "Try again"}</Button>
        </div>
      </div>
    </main>
  );
}
