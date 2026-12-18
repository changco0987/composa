import { api } from "@composa/api-client";
import { useParams } from "react-router";
import { AssetGrid } from "../features/assets/index.ts";
import { ComponentCatalog, ComponentDetailView } from "../features/components/index.ts";
import { DocBody, DocList } from "../features/docs/index.ts";
import { TokensEditor } from "../features/tokens/index.ts";
import { useRelease } from "../shared/api/hooks.ts";
import { ErrorBox, Loading, PageTitle } from "../shared/ui.tsx";

function useSnapshot() {
  const { id, n } = useParams() as { id: string; n: string };
  const q = useRelease(id, Number(n));
  return { id, n: Number(n), snapshot: q.data?.snapshot, loading: q.isLoading, error: q.error };
}

export function ReleaseTokens() {
  const { snapshot, loading, error } = useSnapshot();
  if (loading) return <Loading />;
  if (error || !snapshot) return <ErrorBox error={error ?? new Error("Release not found")} />;
  return <div><PageTitle>Tokens</PageTitle><TokensEditor doc={snapshot.tokens} readOnly /></div>;
}

export function ReleaseComponents() {
  const { snapshot, loading, error } = useSnapshot();
  if (loading) return <Loading />;
  if (error || !snapshot) return <ErrorBox error={error ?? new Error("Release not found")} />;
  return <div><PageTitle>Components</PageTitle><ComponentCatalog components={snapshot.components} doc={snapshot.tokens} styles={snapshot.styles} hrefFor={(c) => encodeURIComponent(c.name)} /></div>;
}

export function ReleaseComponent() {
  const { snapshot, loading, error } = useSnapshot();
  const name = useParams().name!;
  if (loading) return <Loading />;
  if (error || !snapshot) return <ErrorBox error={error ?? new Error("Release not found")} />;
  const c = snapshot.components.find((x) => x.name === name);
  if (!c) return <ErrorBox error={new Error("Component not found")} />;
  return <div><PageTitle back={{ to: "..", label: "Components" }}>{c.name}</PageTitle><ComponentDetailView component={c} doc={snapshot.tokens} styles={snapshot.styles} /></div>;
}

export function ReleaseDocs() {
  const { snapshot, loading, error } = useSnapshot();
  if (loading) return <Loading />;
  if (error || !snapshot) return <ErrorBox error={error ?? new Error("Release not found")} />;
  return <div><PageTitle>Docs</PageTitle><DocList pages={snapshot.docs} hrefFor={(d) => d.slug} /></div>;
}

export function ReleaseDoc() {
  const { snapshot, loading, error } = useSnapshot();
  const slug = useParams().slug!;
  if (loading) return <Loading />;
  if (error || !snapshot) return <ErrorBox error={error ?? new Error("Release not found")} />;
  const d = snapshot.docs.find((x) => x.slug === slug);
  if (!d) return <ErrorBox error={new Error("Page not found")} />;
  return <div><PageTitle back={{ to: "..", label: "Docs" }}>{d.title}</PageTitle><DocBody page={d} /></div>;
}

export function ReleaseAssets() {
  const { id, n, snapshot, loading, error } = useSnapshot();
  if (loading) return <Loading />;
  if (error || !snapshot) return <ErrorBox error={error ?? new Error("Release not found")} />;
  return <div><PageTitle>Assets</PageTitle><AssetGrid assets={snapshot.assets} urlFor={(a) => api.releases.assetUrl(id, n, a.sha256)} /></div>;
}
