import { useState } from "react";
import { Building2, Lock, Server } from "lucide-react";
import type { Results } from "../../lib/api";
import { fmt } from "../../lib/format";

type Partition = {
  sizes: number[]; patients: (number | null)[]; alpha: number | null; strata: string | null; seed: number | null;
  nWeights: number; slots: number; nCipher: number; uploadMb: number; downloadMb: number; latency: number | null;
  totalCkks: number | null; totalPlain: number | null; poly: number; coeff: number[];
};

const num = (x: string | undefined) => (x === undefined ? null : Number(x));

// Ripartizione dei pazienti tra gli ospedali simulati.
function readPartition(res: Results | null): Partition {
  const cfg = (res?.config ?? {}) as {
    partition?: { client_sizes?: number[]; dirichlet_alpha?: number; strata?: string }; random_seed?: number;
    model?: { n_params?: number }; ckks?: { slots?: number; poly_modulus_degree?: number; coeff_mod_bit_sizes?: number[] };
  };
  const costs = (res?.ckks_costs ?? null) as { columns: string[]; rows: string[][] } | null;
  const col = costs ? Math.max(1, costs.columns.indexOf("square")) : 1;
  const cost = (label: string) => num(costs?.rows.find((r) => r[0].startsWith(label))?.[col]);
  const sizes = cfg.partition?.client_sizes ?? [6844, 24240, 36831, 9106, 7633];
  const pp = (res?.partition_patients ?? null) as Record<string, number> | null;
  const nWeights = cfg.model?.n_params ?? 20613;
  const slots = cfg.ckks?.slots ?? 4096;
  return {
    sizes,
    patients: sizes.map((_, i) => (pp ? pp[String(i)] ?? null : null)),
    alpha: cfg.partition?.dirichlet_alpha ?? null,
    strata: cfg.partition?.strata ?? null,
    seed: cfg.random_seed ?? null,
    nWeights, slots, nCipher: Math.ceil(nWeights / slots),
    uploadMb: cost("upload per client") ?? 1.41,
    downloadMb: cost("download per client") ?? 0.79,
    latency: cost("latenza CKKS"),
    totalCkks: cost("comunicazione totale CKKS"),
    totalPlain: cost("comunicazione totale in chiaro"),
    poly: cfg.ckks?.poly_modulus_degree ?? 8192,
    coeff: cfg.ckks?.coeff_mod_bit_sizes ?? [60, 40, 60],
  };
}

/** Server al centro, ospedali attorno con area proporzionale ai dati. */
function PartitionGraph({ p, selected, onSelect }: { p: Partition; selected: number | null; onSelect: (i: number | null) => void }) {
  const W = 800, H = 500, cx = W / 2, cy = H / 2 + 12;
  const total = p.sizes.reduce((a, b) => a + b, 0);
  const max = Math.max(...p.sizes);
  const nodes = p.sizes.map((n, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / p.sizes.length;
    return { x: cx + 290 * Math.cos(a), y: cy + 165 * Math.sin(a), r: 22 + 26 * Math.sqrt(n / max), n, share: n / total };
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img"
      aria-label={`Ripartizione dei dati di addestramento tra ${p.sizes.length} ospedali e il server aggregatore`}>
      {nodes.map((n, i) => (
        <line key={`e${i}`} x1={cx} y1={cy} x2={n.x} y2={n.y} stroke={selected === i ? "#161a16" : "#a3aaa3"} strokeWidth={selected === i ? 2 : 1.5} strokeDasharray="4 6" />
      ))}
      <g className="cursor-pointer" onClick={() => onSelect(selected === -1 ? null : -1)}>
        <circle cx={cx} cy={cy} r={54} fill="#151815" stroke={selected === -1 ? "#8a928a" : "none"} strokeWidth={4} />
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize={15} fontWeight={600} fill="#fff" pointerEvents="none">Server</text>
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize={11.5} fill="rgba(255,255,255,0.8)" pointerEvents="none">aggregatore</text>
      </g>
      {nodes.map((n, i) => {
        const below = n.y >= cy;
        const ly = below ? n.y + n.r + 20 : n.y - n.r - 40;
        return (
          <g key={`h${i}`} className="cursor-pointer" onClick={() => onSelect(selected === i ? null : i)}>
            <title>{`Ospedale ${i + 1}: ${fmt(n.n, undefined, 0)} transizioni${p.patients[i] !== null ? `, ${fmt(p.patients[i]!, undefined, 0)} pazienti` : ""}`}</title>
            <circle cx={n.x} cy={n.y} r={n.r} fill={selected === i ? "#151815" : "#ffffff"} stroke="#1c1c1c" strokeWidth={1.5} />
            <text x={n.x} y={n.y + 6} textAnchor="middle" fontSize={16} fontWeight={700} fill={selected === i ? "#ffffff" : "#151815"} pointerEvents="none">{fmt(n.share * 100, undefined, 0)}%</text>
            <text x={n.x} y={ly} textAnchor="middle" fontSize={13.5} fontWeight={600} fill="#161a16">Ospedale {i + 1}</text>
            <text x={n.x} y={ly + 16} textAnchor="middle" fontSize={11.5} fill="#59625a">
              {p.patients[i] !== null ? `${fmt(p.patients[i]!, undefined, 0)} pazienti · ` : ""}{fmt(n.n, undefined, 0)} transizioni
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// Apprendimento federato: ripartizione dei pazienti tra gli ospedali e costi dell'aggregazione cifrata.
export function FederationSection({ res }: { res: Results | null }) {
  const p = readPartition(res);
  const total = p.sizes.reduce((a, b) => a + b, 0);
  const [selected, setSelected] = useState<number | null>(null);

  return (
    <div className="grid grid-cols-12 gap-5">
      {/* Colonne della stessa altezza: il grafo resta centrato, l'ultima scheda a destra si allunga. */}
      <section className="card col-span-12 flex flex-col p-5 xl:col-span-8" aria-labelledby="ripartizione">
        <h2 id="ripartizione" className="text-[22px] leading-tight font-semibold text-ink">Ripartizione tra {p.sizes.length} ospedali</h2>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-[680px]">
            <PartitionGraph p={p} selected={selected} onSelect={setSelected} />
          </div>
        </div>
      </section>

      <div className="col-span-12 flex flex-col gap-5 xl:col-span-4">
        <section className="card p-5" aria-labelledby="dettaglio">
          {selected === null ? (
            <>
              <h2 id="dettaglio" className="card-title">La federazione</h2>
              <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2 text-justify">
                I pazienti del training set di MIMIC-IV sono ripartiti tra {p.sizes.length} ospedali simulati, ciascuno con
                pazienti propri. La ripartizione è non uniforme (Dirichlet α = {fmt(p.alpha ?? 0.5, undefined, 1)} per fascia di
                compliance): ogni ospedale vede una popolazione diversa, come nella realtà.
              </p>
              <ul className="mt-3 divide-y divide-line">
                {p.sizes.map((n, i) => (
                  <li key={i}>
                    <button className="flex w-full items-center gap-3 py-2 px-2 text-left text-[13.5px] hover:bg-white/50" onClick={() => setSelected(i)}>
                      <Building2 size={15} className="text-ink-3" aria-hidden />
                      <span className="flex-1 text-ink">Ospedale {i + 1}</span>
                      <span className="num text-ink-2">{fmt(n, undefined, 0)} transizioni</span>
                      <span className="num w-[44px] text-right font-semibold text-ink">{fmt((n / total) * 100, undefined, 0)}%</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : selected === -1 ? (
            <>
              <h2 id="dettaglio" className="card-title flex items-center gap-2"><Server size={16} aria-hidden /> Server aggregatore</h2>
              <dl className="mt-3 space-y-2 text-[13.5px]">
                <div><dt className="text-ink-3">Possiede</dt><dd className="text-ink">Solo il contesto pubblico CKKS, senza chiave segreta.</dd></div>
                <div><dt className="text-ink-3">Calcola</dt><dd className="text-ink">La media pesata FedAvg sui cifrati: somme e prodotti per gli scalari nᵢ/n.</dd></div>
                <div><dt className="text-ink-3">Non vede mai</dt><dd className="text-ink">I pesi dei singoli ospedali, il modello aggregato, alcun dato dei pazienti.</dd></div>
                {p.latency !== null && (
                  <div><dt className="text-ink-3">Costo per round</dt><dd className="num text-ink">{fmt(p.latency * 1000, undefined, 0)} ms di operazioni CKKS</dd></div>
                )}
              </dl>
              <p className="mt-3 text-[12.5px] text-ink-3">Modello di minaccia: server honest-but-curious, che esegue il protocollo ma potrebbe cercare di dedurre informazioni.</p>
            </>
          ) : (
            <>
              <h2 id="dettaglio" className="card-title flex items-center gap-2"><Building2 size={16} aria-hidden /> Ospedale {selected + 1}</h2>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-[13.5px]">
                <div><dt className="text-ink-3">Transizioni</dt><dd className="num text-[18px] font-semibold text-ink">{fmt(p.sizes[selected], undefined, 0)}</dd></div>
                <div><dt className="text-ink-3">Pazienti</dt><dd className="num text-[18px] font-semibold text-ink">{p.patients[selected] !== null ? fmt(p.patients[selected]!, undefined, 0) : "—"}</dd></div>
                <div className="col-span-2"><dt className="text-ink-3">Peso nella media, nᵢ/n</dt>
                  <dd className="num text-ink">{fmt(p.sizes[selected] / total, undefined, 3)}</dd></div>
              </dl>
              <div className="mt-3 space-y-2 text-[13px]">
                <p className="flex items-start gap-2 rounded-xl bg-pleura px-3 py-2 text-ink-2">
                  <Lock size={14} className="mt-0.5 shrink-0" aria-hidden />
                  Invia a ogni round solo i pesi aggiornati, cifrati: {p.nCipher} cifrati, {fmt(p.uploadMb, undefined, 2)} MB.
                </p>
                <p className="rounded-xl bg-pleura px-3 py-2 text-ink-2">Non invia mai i dati dei pazienti, che restano nell'ospedale.</p>
              </div>
              <button className="btn-quiet mt-3 py-1.5 text-[13px]" onClick={() => setSelected(null)}>Tutti gli ospedali</button>
            </>
          )}
        </section>

        <section className="card flex-1 p-5" aria-labelledby="costi-fl">
          <h2 id="costi-fl" className="card-title">CKKS nell'aggregazione</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
            <div><dt className="text-ink-3">Parametri</dt><dd className="num text-ink">N = {fmt(p.poly, undefined, 0)}, [{p.coeff.join(", ")}]</dd></div>
            <div><dt className="text-ink-3">Pesi per cifrato</dt><dd className="num text-ink">{fmt(p.slots, undefined, 0)} slot</dd></div>
            <div><dt className="text-ink-3">Upload per round</dt><dd className="num text-ink">{fmt(p.uploadMb, undefined, 2)} MB / ospedale</dd></div>
            <div><dt className="text-ink-3">Download per round</dt><dd className="num text-ink">{fmt(p.downloadMb, undefined, 2)} MB / ospedale</dd></div>
            {p.totalCkks !== null && p.totalPlain !== null && (
              <div className="col-span-2"><dt className="text-ink-3">Comunicazione totale</dt>
                <dd className="num text-ink">{fmt(p.totalCkks, undefined, 1)} MB cifrata contro {fmt(p.totalPlain, undefined, 1)} MB in chiaro (×{fmt(p.totalCkks / p.totalPlain, undefined, 1)})</dd></div>
            )}
          </dl>
        </section>
      </div>
    </div>
  );
}
