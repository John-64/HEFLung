import type { ReactNode } from "react";
import { useStore } from "../lib/store";

// Intestazione comune delle pagine.
export function PageHeader({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  const { server } = useStore();
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3 lg:flex-nowrap">
      <div className="min-w-0 flex-1">
        <h1 className="text-[40px] leading-tight font-normal tracking-[-0.01em] text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-[16px] text-ink-2">{subtitle}</p>}
      </div>
      <div className={`card flex shrink-0 flex-wrap items-center gap-2 !rounded-[22px] px-2 py-1.5 sm:!rounded-full ${children ? "" : "lg:hidden"}`}>
        {children}
        <span
          className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] text-ink-2 lg:hidden"
          title={server?.url ? `Server del fornitore: ${server.url}` : undefined}
        >
          <span className={`size-2 rounded-full ${server?.reachable ? "bg-good" : "bg-critical"}`} aria-hidden />
          {server?.reachable ? "Server in linea" : "Server non raggiungibile"}
        </span>
        <span
          className="rounded-full bg-white px-3 py-1.5 text-[13px] text-ink-3 lg:hidden"
          title="Prototipo di ricerca, non validato clinicamente: le traiettorie hanno valore dimostrativo."
        >
          Prototipo di ricerca
        </span>
      </div>
    </header>
  );
}
