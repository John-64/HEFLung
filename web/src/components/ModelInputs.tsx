import { fmt, label, unit } from "../lib/format";
import type { Meta } from "../lib/api";

const GROUP_TITLES: Record<string, string> = {
  context: "Contesto",
  time: "Tempo",
  previous_state: "Stato precedente",
  previous_actions: "Impostazioni in vigore",
  actions: "Impostazioni applicate",
  state: "Stato corrente",
  derived: "Indici derivati",
};

// Ingressi del modello nell'ordine di model_config.json, con gli intervalli osservati nel training set.
export function ModelInputs({ meta }: { meta: Meta }) {
  return (
    <section className="card">
      <div className="border-b border-line px-5 py-4">
        <h2 className="section-title">Ingressi del modello</h2>
        <p className="mt-1 text-[13.5px] text-ink-2">
          Ordine degli ingressi come in model_config.json, con gli intervalli osservati nel training set usati per gli avvisi.
        </p>
      </div>
      <div className="overflow-x-auto pb-3">
        <table className="w-full min-w-[720px] text-[13.5px]">
          <thead>
            <tr className="text-right text-[12px] text-ink-2">
              <th className="px-5 py-2 text-left font-semibold">#</th>
              <th className="px-3 py-2 text-left font-semibold">Colonna</th>
              <th className="px-3 py-2 text-left font-semibold">Descrizione</th>
              <th className="px-3 py-2 text-left font-semibold">Gruppo</th>
              <th className="px-3 py-2 font-semibold">p1</th>
              <th className="px-3 py-2 font-semibold">p50</th>
              <th className="px-3 py-2 font-semibold">p99</th>
              <th className="px-5 py-2 text-left font-semibold">Unità</th>
            </tr>
          </thead>
          <tbody>
            {meta.features.map((f, i) => {
              const group = Object.entries(meta.groups).find(([, cols]) => cols.includes(f))?.[0];
              const r = meta.variables[f]?.range;
              return (
                <tr key={f} className="border-t border-line/70 text-ink-3">
                  <td className="num px-5 py-1.5">{i}</td>
                  <td className="px-3 py-1.5 font-mono text-[12.5px]">{f}</td>
                  <td className="px-3 py-1.5">{label(meta, f)}</td>
                  <td className="px-3 py-1.5">{group ? GROUP_TITLES[group] ?? group : ""}</td>
                  <td className="num px-3 py-1.5 text-right">{r ? fmt(r.p01, f) : "–"}</td>
                  <td className="num px-3 py-1.5 text-right">{r?.p50 !== undefined ? fmt(r.p50, f) : "–"}</td>
                  <td className="num px-3 py-1.5 text-right">{r ? fmt(r.p99, f) : "–"}</td>
                  <td className="px-5 py-1.5">{unit(meta, f)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
