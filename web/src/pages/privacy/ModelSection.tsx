import { Check, X } from "lucide-react";
import { fmt } from "../../lib/format";
import type { Meta } from "../../lib/api";

// Rete valutata sui cifrati, parametri CKKS e verifiche degli artefatti.
export function ModelSection({ meta }: { meta: Meta }) {
  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Architecture meta={meta} />
        <Checks meta={meta} />
      </div>
      <Ckks meta={meta} />
    </div>
  );
}

function Architecture({ meta }: { meta: Meta }) {
  const w = meta.model.widths;
  const max = Math.max(...w);
  return (
    <section className="card px-5 py-4">
      <h2 className="section-title">Rete di transizione</h2>
      <p className="mt-1 text-[14px] text-ink-2">
        ŝ<sub>k+1</sub> = s<sub>k</sub> + f<sub>θ</sub>(x), con attivazione quadratica σ(z) = z², valutabile in CKKS.
        {" "}{meta.model.n_params.toLocaleString("it-IT")} parametri.
      </p>
      <div className="mt-5 flex items-end gap-2" aria-label={`Larghezze degli strati: ${w.join(", ")}`}>
        {w.map((n, i) => (
          <div key={i} className="flex flex-1 items-end gap-2">
            <div className="flex flex-1 flex-col items-center">
              <div
                className={`w-full max-w-[64px] rounded ${i === 0 || i === w.length - 1 ? "bg-ink-3" : "bg-ink"}`}
                style={{ height: `${24 + (n / max) * 96}px` }}
              />
              <p className="num mt-2 text-[15px] text-ink">{n}</p>
              <p className="text-center text-[12px] text-ink-3">
                {i === 0 ? "ingressi" : i === w.length - 1 ? "uscite (Δ stato)" : `nascosto ${i}, z²`}
              </p>
            </div>
            {i < w.length - 1 && <span className="mb-[64px] text-ink-3" aria-hidden>→</span>}
          </div>
        ))}
      </div>
    </section>
  );
}

function Checks({ meta }: { meta: Meta }) {
  return (
    <section className="card px-5 py-4">
      <h2 className="section-title">Verifiche all'avvio</h2>
      <ul className="mt-3 space-y-1.5">
        {meta.checks.map((c) => (
          <li key={c.verifica} className="flex items-start gap-2.5 text-[14px]">
            {c.esito ? <Check size={16} className="mt-0.5 text-ink" aria-label="superata" /> : <X size={16} className="mt-0.5 text-critical" aria-label="non superata" />}
            <span className="flex-1 text-ink">{c.verifica}</span>
            <span className="text-[13px] text-ink-3">{c.dettaglio}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Ckks({ meta }: { meta: Meta }) {
  const c = meta.ckks;
  const items = [
    { k: "Grado del polinomio N", v: c.poly_modulus_degree.toLocaleString("it-IT") },
    { k: "Moduli dei coefficienti", v: `[${c.coeff_mod_bit_sizes.join(", ")}] bit` },
    { k: "Modulo complessivo", v: `${c.coeff_mod_bit_sizes.reduce((a, b) => a + b, 0)} bit` },
    { k: "Scala Δ", v: `2${sup(c.global_scale_bits)}` },
    { k: "Slot per cifrato", v: (c.slots ?? c.poly_modulus_degree / 2).toLocaleString("it-IT") },
    { k: "Profondità moltiplicativa", v: String(c.coeff_mod_bit_sizes.length - 2) },
    { k: "Chiavi di Galois", v: c.galois_keys ? "sì" : "non necessarie" },
  ];
  const ranges = Object.entries(meta.intermediate_max_abs);
  const maxR = Math.max(...ranges.map(([, v]) => v), 1);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="card px-5 py-4">
        <h2 className="section-title">Parametri CKKS</h2>
        <p className="mt-1 text-[14px] text-ink-2">{meta.packing}</p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[14px]">
          {items.map((i) => (
            <div key={i.k} className="contents">
              <dt className="text-ink-2">{i.k}</dt>
              <dd className="num text-ink">{i.v}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="card px-5 py-4">
        <h2 className="section-title">Valori intermedi massimi</h2>
        <p className="mt-1 text-[14px] text-ink-2">
          Con moduli esterni da 60 bit e scala 2{sup(c.global_scale_bits)} restano circa 20 bit per la parte intera: i valori
          devono restare ben sotto 2²⁰.
        </p>
        <ul className="mt-3 space-y-1.5">
          {ranges.map(([k, v]) => (
            <li key={k} className="grid grid-cols-[150px_1fr_56px] items-center gap-3 text-[13.5px]">
              <span className="text-ink-2">{k}</span>
              <span className="h-2.5 rounded-sm bg-[#d6d7d4]">
                <span className="block h-full rounded-sm bg-[#1c1c1c]" style={{ width: `${(v / maxR) * 100}%` }} />
              </span>
              <span className="num text-right">{fmt(v, undefined, 2)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function sup(n: number): string {
  const d = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  return String(n).split("").map((c) => d[Number(c)] ?? c).join("");
}
