import { useState } from "react";
import { Download } from "lucide-react";
import type { Meta, RangeWarning, SimRecord } from "../lib/api";
import { SERIES_HEX, fmt, label, unit } from "../lib/format";

export function TrajectoryTable({ meta, records, scenarios, warnings = [], filename = "traiettoria" }: {
  meta: Meta;
  records: SimRecord[];
  scenarios: string[];
  warnings?: RangeWarning[];
  filename?: string;
}) {
  const [only, setOnly] = useState<string>("tutti");
  const cols = [...meta.actions, ...meta.state, ...meta.groups.derived];
  const predictedWarn = new Set(warnings.filter((w) => w.predicted).map((w) => `${w.scenario}|${w.step}|${w.column}`));
  const rows = records
    .filter((r) => only === "tutti" || r.scenario === only)
    .sort((a, b) => scenarios.indexOf(a.scenario as string) - scenarios.indexOf(b.scenario as string) || a.step - b.step);

  const exportCsv = () => {
    const head = ["scenario", "passo", "ore", ...cols.map((c) => `${c} (${unit(meta, c)})`)];
    const lines = rows.map((r) => [r.scenario, r.step, r.hours, ...cols.map((c) => r[c])].join(";"));
    const blob = new Blob([[head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${filename}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="card" aria-label="Traiettoria in unità fisiche">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
        <h3 className="text-[15px] font-bold text-ink">Traiettoria in unità fisiche</h3>
        <select
          className="ml-auto rounded-full border border-line bg-white px-3 py-1 text-[13px]"
          value={only}
          onChange={(e) => setOnly(e.target.value)}
          aria-label="Strategia mostrata"
        >
          <option value="tutti">Tutte le strategie</option>
          {scenarios.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <button className="btn-quiet py-1" onClick={exportCsv}>
          <Download size={14} aria-hidden /> Esporta CSV
        </button>
      </div>
      <div className="max-h-[420px] overflow-auto pb-3">
        <table className="w-full min-w-[980px] text-[13.5px]">
          <thead className="sticky top-0 bg-[#eeeeed]">
            <tr className="text-right text-[12px] text-ink-2">
              <th className="px-3 py-2 text-left font-semibold">Strategia</th>
              <th className="px-2 py-2 font-semibold">Intervallo</th>
              <th className="px-2 py-2 font-semibold">Ore</th>
              {cols.map((c) => (
                <th key={c} className="px-2 py-2 font-semibold">
                  <span>{label(meta, c, true)}</span>
                  <br />
                  {unit(meta, c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.scenario}-${r.step}`} className="border-t border-line/70 text-right num">
                <td className="px-3 py-1.5 text-left">
                  <span className="flex items-center gap-2 text-ink-3">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: SERIES_HEX[scenarios.indexOf(r.scenario as string)] }} aria-hidden />
                    <span className="truncate">{r.scenario}</span>
                  </span>
                </td>
                <td className="px-2 py-1.5 text-ink-3">{r.step}</td>
                <td className="px-2 py-1.5 text-ink-3">{fmt(r.hours, "gap_h")}</td>
                {cols.map((c) => {
                  const warn = predictedWarn.has(`${r.scenario}|${r.step}|${c}`);
                  return (
                    <td
                      key={c}
                      className={`px-2 py-1.5 ${warn ? "bg-warn-soft text-warn-ink" : "text-ink-3"}`}
                      title={warn ? "Stato previsto fuori dall'intervallo osservato" : undefined}
                    >
                      {fmt(r[c] as number, c)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
