import { Navigate, Outlet, useLocation } from "react-router";
import { Loading } from "../../../shared/ui.tsx";
import { useMe } from "../api/queries.ts";

export function RequireAuth() {
  const me = useMe();
  const loc = useLocation();
  if (me.isLoading) return <Loading />;
  if (!me.data) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <Outlet />;
}
