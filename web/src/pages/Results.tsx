import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { SERIES_DASH } from "../lib/chartStyle";
import { SERIES_HEX } from "../lib/format";
import { api, type Results, type Table } from "../lib/api";
import { useStore } from "../lib/store";
import { PageHeader } from "../components/PageHeader";
import { CsvTable } from "../components/CsvTable";
import { ModelInputs } from "../components/ModelInputs";

// Curve di validazione: serie numeriche trovate in histories.json.
function collectSeries(obj: unknown, path: string[] = [], out: { name: string; values: number[] }[] = []) {
  if (Array.isArray(obj) && obj.length && obj.every((x) => typeof x === "number")) {
    out.push({ name: path.join(" · "), values: obj as number[] });
  } else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) collectSeries(v, [...path, k], out);
  }
  return out;
}

// Nomi leggibili delle chiavi di histories.json.
const NAMES: Record<string, string> = {
  centralized: "Centralizzato", fedavg: "FedAvg in chiaro", fedavg_ckks: "FedAvg CKKS",
  relu: "Attivazione ReLU", square: "Attivazione quadratica",
};
const nice = (key: string) => NAMES[key] ?? key;
const value = (v: number) => v.toLocaleString("it-IT", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

function HistoryTooltip({ active, payload, label, names }: {
  active?: boolean; payload?: { dataKey: string; value: number }[]; label?: number; names: string[];
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-white px-3 py-2 text-[12px] shadow-lg ring-1 ring-line">
      <p className="mb-1 text-ink-3">Epoca o round {label}</p>
      {payload.map((p) => {
        const j = Number(p.dataKey.slice(1));
        return (
          <p key={p.dataKey} className="flex items-center gap-2">
            <span className="size-2 rounded-full" style={{ background: SERIES_HEX[j] }} aria-hidden />
            <span className="text-ink-2">{names[j]}</span>
            <span className="num ml-auto pl-3 font-semibold text-ink">{value(p.value)}</span>
          </p>
        );
      })}
    </div>
  );
}

function Histories({ data }: { data: unknown }) {
  const series = collectSeries(data);
  const groups = new Map<string, { name: string; values: number[] }[]>();
  for (const s of series) {
    const metric = s.name.split(" · ").slice(-1)[0];
    groups.set(metric, [...(groups.get(metric) ?? []), s]);
  }
  if (!series.length) return null;
  return (
    <section className="card px-5 py-4">
      <h2 className="text-[15px] font-bold">Curve di validazione</h2>
      <p className="mb-3 text-[13px] text-ink-2">Errore sul validation set a ogni epoca (centralizzato) o round (federato), da histories.json.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {[...groups.entries()].map(([metric, list]) => {
          const shown = list.slice(0, 4);
          const names = shown.map((s) => nice(s.name.split(" · ").slice(0, -1).join(" · ") || s.name));
          const n = Math.max(...shown.map((s) => s.values.length));
          const rows = Array.from({ length: n }, (_, i) => Object.fromEntries([["x", i + 1], ...shown.map((s, j) => [`s${j}`, s.values[i]])]));
          return (
            <figure key={metric} className="rounded-2xl border border-line p-4">
              <figcaption className="text-[15px] font-semibold text-ink">{nice(metric)}</figcaption>
              <div className="mt-1 mb-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
                {names.map((name, j) => (
                  <span key={name} className="flex items-center gap-1.5">
                    <svg width="20" height="6" aria-hidden>
                      <line x1="1" y1="3" x2="19" y2="3" stroke={SERIES_HEX[j]} strokeWidth="2" strokeLinecap="round" strokeDasharray={SERIES_DASH[j]} />
                    </svg>
                    {name}
                  </span>
                ))}
              </div>
              <div className="h-[200px]">
                <ResponsiveContainer>
                  <LineChart data={rows} margin={{ top: 6, right: 8, left: -10, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(22,26,22,0.08)" vertical={false} />
                    <XAxis dataKey="x" tickLine={false} minTickGap={16} tick={{ fontSize: 11, fill: "#8a928a" }} axisLine={false} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#8a928a" }} width={56} domain={["auto", "auto"]}
                      tickFormatter={(v: number) => v.toLocaleString("it-IT", { maximumFractionDigits: 3 })} />
                    <Tooltip isAnimationActive={false} content={<HistoryTooltip names={names} />} cursor={{ stroke: "#8a928a", strokeDasharray: "3 3" }} />
                    {shown.map((s, j) => (
                      <Line key={s.name} dataKey={`s${j}`} name={names[j]} stroke={SERIES_HEX[j]} strokeWidth={2} strokeDasharray={SERIES_DASH[j]}
                        strokeLinecap="round" dot={false} activeDot={{ r: 4, strokeWidth: 0, fill: SERIES_HEX[j] }} isAnimationActive={false} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </figure>
          );
        })}
      </div>
    </section>
  );
}

export function ResultsPage() {
  const { meta } = useStore();
  const [res, setRes] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.results().then(setRes).catch((e: Error) => setError(e.message));
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Risultati sperimentali"
        subtitle="Accuratezza, curve di validazione e ingressi del modello, come prodotti dai notebook dello studio."
      />
      {error && <p className="text-critical">{error}</p>}
      {res && res.available.length === 0 && (
        <div className="card px-5 py-4 text-[14.5px] text-ink-2">
          Nessun file dei risultati trovato in <code className="font-mono break-all">{String(res.folder)}</code>. Copiare da{" "}
          <code className="font-mono">MyDrive/federated_ckks/</code> i file: {res.missing.join(", ")}.
        </div>
      )}
      {res && res.available.length > 0 && res.missing.length > 0 && (
        <p className="text-[13.5px] text-ink-3">
          Letti da <code className="font-mono break-all">{String(res.folder)}</code>; mancano: {res.missing.join(", ")}.
        </p>
      )}
      {res &&
        ["test_results", "inference_accuracy"].map(
          (k) => res[k] ? <CsvTable key={k} name={k} table={res[k] as Table} /> : null,
        )}
      {res?.histories ? <Histories data={res.histories} /> : null}
      {meta && <ModelInputs meta={meta} />}
    </div>
  );
}
