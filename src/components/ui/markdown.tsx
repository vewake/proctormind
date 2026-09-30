import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/** Renders trusted markdown (problem statements, report narrative) with the prose-pm styles. */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("prose-pm", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}
