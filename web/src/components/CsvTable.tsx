import type { Table } from "../lib/api";

// first: nome della prima colonna quando il CSV la lascia vuota (colonna indice di pandas).
const TITLES: Record<string, { title: string; note: string; first?: string }> = {
  test_results: { title: "Accuratezza sul test set", note: "RMSE in unità fisiche per scenario di addestramento e variante di attivazione.", first: "Modello" },
  inference_accuracy: { title: "Accuratezza dell'inferenza cifrata", note: "Persistenza, inferenza in chiaro e inferenza cifrata sul test set.", first: "Variabile" },
  inference_summary: { title: "Costi dell'inferenza cifrata", note: "Errore introdotto da CKKS, tempi e volumi di comunicazione.", first: "Grandezza" },
  inference_batches: { title: "Dettaglio per batch", note: "Il costo non dipende dal numero di transizioni nel batch." },
  ckks_costs: { title: "Aggregazione cifrata nel federated learning", note: "Tempi e comunicazione per round e per client.", first: "Grandezza" },
};

function isNumeric(v: string) {
  return v !== "" && !Number.isNaN(Number(v));
}

function formatCell(v: string) {
  if (!isNumeric(v)) return v;
  const n = Number(v);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e6)) return n.toExponential(2).replace(".", ",");
  return n.toLocaleString("it-IT", { maximumFractionDigits: abs < 10 ? 4 : 2 });
}

export function CsvTable({ name, table }: { name: string; table: Table }) {
  const t = TITLES[name] ?? { title: name, note: "" };
  return (
    <section className="card">
      <div className="border-b border-line px-5 py-4">
        <h2 className="text-[15px] font-bold">{t.title}</h2>
        {t.note && <p className="text-[13px] text-ink-2">{t.note}</p>}
      </div>
      <div className="overflow-x-auto pb-3">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="text-[12px] text-ink-2">
              {table.columns.map((c, i) => (
                <th key={i} className={`px-4 py-2 font-semibold ${i ? "text-right" : "text-left"}`}>{i === 0 && !c ? t.first ?? "" : c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i} className="border-t border-line/70">
                {r.map((v, j) => (
                  <td key={j} className={`px-4 py-1.5 text-ink-3 ${j ? "num text-right" : ""}`}>{formatCell(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
