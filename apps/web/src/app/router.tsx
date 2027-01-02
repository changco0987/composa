import { Navigate, createBrowserRouter, type RouteObject } from "react-router";
import { AccountSettingsPage, ApiKeysPage } from "../features/account/index.ts";
import { AdminLogPage, AdminUserPage, AdminUsersPage } from "../features/admin/index.ts";
import { AssetsPage } from "../features/assets/index.ts";
import { LoginPage, RegisterPage, RequireAuth } from "../features/auth/index.ts";
import { ComponentPage, ComponentsPage, StylesPage } from "../features/components/index.ts";
import { HomePage, SettingsPage } from "../features/design-systems/index.ts";
import { DocPage, DocsPage } from "../features/docs/index.ts";
import { ComparePage, ReleasesPage } from "../features/releases/index.ts";
import { PeoplePage, SharingPage } from "../features/sharing/index.ts";
import { TokensPage } from "../features/tokens/index.ts";
import { AppShell } from "./AppShell.tsx";
import { PageError } from "./PageError.tsx";
import { DsGate, DsIndex, ReleaseLayout, WorkspaceLayout } from "./DsLayouts.tsx";
import { ReleaseAssets, ReleaseComponent, ReleaseComponents, ReleaseDoc, ReleaseDocs, ReleaseTokens } from "./ReleaseViews.tsx";

export const routes: RouteObject[] = [{ errorElement: <PageError />, children: [
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  {
    element: <RequireAuth />,
    children: [{
      element: <AppShell />,
      // A crashed page keeps the header, so people can go elsewhere.
      children: [{ errorElement: <PageError />, children: [
        { path: "/", element: <HomePage /> },
        { path: "/account/api-keys", element: <ApiKeysPage /> },
        { path: "/account/settings", element: <AccountSettingsPage /> },
        { path: "/admin", element: <AdminUsersPage /> },
        { path: "/admin/users/:userId", element: <AdminUserPage /> },
        { path: "/admin/log", element: <AdminLogPage /> },
        {
          path: "/ds/:id",
          element: <DsGate />,
          children: [
            { index: true, element: <DsIndex /> },
            {
              path: "v/:n", element: <ReleaseLayout />,
              children: [
                { index: true, element: <Navigate to="tokens" replace /> },
                { path: "tokens", element: <ReleaseTokens /> },
                { path: "components", element: <ReleaseComponents /> },
                { path: "components/:name", element: <ReleaseComponent /> },
                { path: "docs", element: <ReleaseDocs /> },
                { path: "docs/:slug", element: <ReleaseDoc /> },
                { path: "assets", element: <ReleaseAssets /> },
                { path: "people", element: <PeoplePage /> },
              ],
            },
            {
              element: <WorkspaceLayout />,
              children: [
                { path: "tokens", element: <TokensPage /> },
                { path: "components", element: <ComponentsPage /> },
                { path: "components/styles", element: <StylesPage /> },
                { path: "components/:componentId", element: <ComponentPage /> },
                { path: "docs", element: <DocsPage /> },
                { path: "docs/:pageId", element: <DocPage /> },
                { path: "assets", element: <AssetsPage /> },
                { path: "releases", element: <ReleasesPage /> },
                { path: "compare", element: <ComparePage /> },
                { path: "sharing", element: <SharingPage /> },
                { path: "people", element: <PeoplePage /> },
                { path: "settings", element: <SettingsPage /> },
              ],
            },
          ],
        },
      ] }],
    }],
  },
  { path: "*", element: <Navigate to="/" replace /> },
] }];

export const router = createBrowserRouter(routes);
