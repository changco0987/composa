import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Docs are shared with every reader: external images would leak each reader's IP and visit time to whoever hosts them.
function SafeImg({ src, alt }: { src?: string | Blob; alt?: string }) {
  if (typeof src === "string" && (src.startsWith("/api/") || src.startsWith("data:image/"))) return <img src={src} alt={alt ?? ""} />;
  return <span className="text-neutral-500">[image: {alt || "external image not shown"}]</span>;
}

/** No rehype-raw: raw HTML in the markdown is not rendered. */
export function Markdown({ children }: { children: string }) {
  return <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ img: SafeImg }}>{children}</ReactMarkdown></div>;
}
