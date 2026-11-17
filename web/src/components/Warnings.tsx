import { useState } from "react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import type { Meta, RangeWarning } from "../lib/api";
import { fmt, label, unit } from "../lib/format";

// Valori fuori dai percentili 1-99 del training set.
export function Warnings({ meta, warnings }: { meta: Meta; warnings: RangeWarning[] }) {
  const [open, setOpen] = useState(false);
  if (!warnings.length) return null;
  const inputs = warnings.filter((w) => !w.predicted);
  const predicted = warnings.filter((w) => w.predicted);
  const summary = [
    inputs.length && `${inputs.length} ${inputs.length === 1 ? "valore impostato" : "valori impostati"}`,
    predicted.length && `${predicted.length} ${predicted.length === 1 ? "stato previsto" : "stati previsti"}`,
  ]
    .filter(Boolean)
    .join(" e ");
  return (
    <div className="rounded-[22px] border border-[#f3d48a] bg-warn-soft text-warn-ink">
      <button className="flex w-full items-start gap-3 px-4 py-3 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
        <span className="flex-1 text-[14px] leading-snug">
          <strong className="font-bold">Fuori dall'intervallo osservato:</strong> {summary}. Le previsioni lontane dai
          valori del training set sono poco affidabili.
        </span>
        <ChevronDown size={17} className={`mt-0.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <ul className="max-h-[220px] space-y-1 overflow-auto border-t border-[#e9c46a]/70 px-4 py-3 text-[13.5px]">
          {warnings.map((w, i) => (
            <li key={i} className="flex flex-wrap gap-x-2">
              <span className="text-warn-ink/80">{w.context}</span>
              <span>
                {label(meta, w.column)} {fmt(w.value, w.column)} {unit(meta, w.column)}, {w.direction} l'intervallo{" "}
                {fmt(w.p01, w.column)}–{fmt(w.p99, w.column)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
