import { AlertTriangle, Calculator } from "lucide-react";
import { Fragment } from "react";
import { useStore } from "../lib/store";
import { digitsFor, fmt, heightFromPbw, HEIGHT_LIMITS, label, unit } from "../lib/format";
import { NumberInput } from "./NumberInput";

// Colonne gestite automaticamente (intervalli, stato precedente).
const AUTOMATIC = new Set(["gap_h", "lag_gap_h", "has_lag"]);
const SETTING_NAMES: Record<string, string> = { peep_prev: "PEEP", vt_prev: "Volume corrente", rr_set_prev: "Frequenza respiratoria" };

// Formule degli indici derivati, come nello schema del dataset.
const FORMULAS: Record<string, { text: string; values: (v: Record<string, number>) => string }> = {
  cdyn: {
    text: "Vt osservato ÷ (PIP − PEEP)",
    values: (v) => `${fmt(v.vt_obs, "vt_obs")} ÷ (${fmt(v.pip, "pip")} − ${fmt(v.peep_prev, "peep")})`,
  },
  rr_eff: {
    text: "Volume minuto × 1000 ÷ Vt osservato",
    values: (v) => `${fmt(v.minute_volume, "minute_volume")} × 1000 ÷ ${fmt(v.vt_obs, "vt_obs")}`,
  },
  vt_per_pbw: {
    text: "Volume corrente impostato ÷ peso ideale",
    values: (v) => `${fmt(v.vt_prev, "vt")} ÷ ${fmt(v.pbw_kg, "pbw_kg")}`,
  },
};

/** Indici derivati ricalcolati dall'ospedale. */
export function DerivedIndices() {
  const { meta, values, prepared, startWarnings } = useStore();
  if (!meta || !values) return null;
  const warned = new Map(startWarnings.map((w) => [w.column, w]));
  return (
    <dl className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {[...meta.groups.derived, "vt_per_pbw"].map((col) => {
        const v = col === "vt_per_pbw" ? values.vt_prev / values.pbw_kg : prepared?.[col];
        const w = warned.get(col);
        const f = FORMULAS[col];
        const r = meta.variables[col]?.range;
        return (
          <div key={col} className="min-w-0 py-3 first:pt-0 last:pb-0 sm:px-5 sm:py-0 sm:first:pl-0 sm:last:pr-0">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="min-w-0 text-[13.5px] text-ink">{label(meta, col)}</dt>
              <dd className={`num flex shrink-0 items-center gap-1 text-[15px] font-semibold whitespace-nowrap ${w ? "text-warn-ink" : "text-ink"}`}
                title={w ? "Fuori dall'intervallo osservato nel training set" : undefined}>
                {w && <AlertTriangle size={13} aria-label="fuori dall'intervallo osservato" />}
                {fmt(v, col)} <span className="text-[12.5px] font-normal text-ink-3">{unit(meta, col)}</span>
              </dd>
            </div>
            {f && (
              <dd className="mt-0.5 truncate text-[11.5px] text-ink-3" title={`${f.text} = ${f.values(values)}`}>
                {f.text} <span className="num">= {f.values(values)}</span>
              </dd>
            )}
            {r && (
              <dd className="mt-1.5 flex items-center gap-2">
                <span className="num text-[12px] text-ink-3" title="Percentili 1 e 99 del training set">
                  Osservato {fmt(r.p01, col)}–{fmt(r.p99, col)}
                </span>
                {w
                  ? <span className="pill bg-night text-white">Fuori range</span>
                  : <span className="pill bg-white text-ink-2 ring-1 ring-line">Nel range</span>}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

/** Dati anagrafici e di ricovero, modificabili. */
export function DemographicsForm() {
  const { meta, values, startWarnings, setValue, setHeight } = useStore();
  if (!meta || !values) return null;
  const warned = new Map(startWarnings.map((w) => [w.column, w]));
  const cols = [...meta.groups.context, ...meta.groups.time.filter((c) => !AUTOMATIC.has(c))];
  const height = heightFromPbw(values.pbw_kg, values.is_male);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {cols.map((col) =>
        meta.variables[col]?.binary ? (
          <div key={col} className="flex flex-col gap-1.5 text-[13px] text-ink-2">
            Sesso
            <div className="flex rounded-xl border border-line bg-white p-1" role="radiogroup" aria-label="Sesso">
              {[{ v: 1, t: "Uomo" }, { v: 0, t: "Donna" }].map((o) => (
                <button key={o.v} type="button" role="radio" aria-checked={values[col] === o.v} onClick={() => setValue(col, o.v)}
                  className={`flex-1 rounded-lg px-3 py-1.25 text-[14px] ${values[col] === o.v ? "bg-night font-semibold text-white" : "text-ink-2"}`}>
                  {o.t}
                </button>
              ))}
            </div>
          </div>
        ) : col === "pbw_kg" ? (
          // Il peso ideale si ricava da altezza e sesso (formula ARDSNet).
          <Fragment key={col}>
            <label className="flex flex-col gap-1.5 text-[13px] text-ink-2">
              <span>
                Altezza <span className="text-ink-3">(cm)</span>
              </span>
              <NumberInput className="field py-2 text-left text-[15px]" value={height} digits={digitsFor("height_cm")} onCommit={setHeight} pencil
                title={`Tra ${HEIGHT_LIMITS.min} e ${HEIGHT_LIMITS.max} cm, come nel dataset`} />
            </label>
            <div className="flex flex-col gap-1.5 text-[13px] text-ink-2">
              <span id="pbw-label">
                {label(meta, col)} <span className="text-ink-3">({unit(meta, col)})</span>
              </span>
              <output
                aria-labelledby="pbw-label"
                title="ARDSNet: 50 (uomini) o 45,5 (donne) + 0,91 × (altezza − 152,4)"
                className={`num flex items-center justify-between rounded-xl border border-dashed px-2.5 py-2 text-[15px] ${
                  warned.has(col) ? "border-warn bg-warn-soft text-warn-ink" : "border-line-strong text-ink"
                }`}
              >
                {fmt(values[col], col)}
                <span className="flex items-center gap-1 text-[12px] text-ink-3">
                  <Calculator size={12} aria-hidden /> da altezza e sesso
                </span>
              </output>
            </div>
          </Fragment>
        ) : (
          <label key={col} className="flex flex-col gap-1.5 text-[13px] text-ink-2">
            <span>
              {col === "hours_from_icu_admission" ? "Ore dall'ingresso in ICU" : label(meta, col)}{" "}
              <span className="text-ink-3">({unit(meta, col)})</span>
            </span>
            <NumberInput className="field py-2 text-left text-[15px]" value={values[col]} digits={digitsFor(col)} onCommit={(v) => setValue(col, v)} pencil
              data-warn={warned.has(col)} title={warned.has(col) ? "Fuori dall'intervallo osservato nel training set" : undefined} />
          </label>
        ),
      )}
    </div>
  );
}

/** Valore modificabile con l'intervallo osservato nel training set. */
function FieldColumn({ col, name, onCommit, note, noteWarn }: { col: string; name?: string; onCommit: (v: number) => void; note?: string; noteWarn?: boolean }) {
  const { meta, values, startWarnings } = useStore();
  if (!meta || !values) return null;
  const r = meta.variables[col]?.range;
  const v = values[col];
  const w = startWarnings.find((x) => x.column === col);
  const pos = r ? Math.min(1, Math.max(0, (v - r.p01) / (r.p99 - r.p01))) : 0;
  const id = `field-${col}`;
  return (
    <div className="flex flex-col xl:px-5 xl:first:pl-0 xl:last:pr-0">
      <label htmlFor={id} className="flex min-h-[2.6rem] items-end pb-1.5 text-[13px] leading-snug text-ink-2">
        <span>
          {name ?? label(meta, col)} <span className="whitespace-nowrap text-ink-3">({unit(meta, col)})</span>
        </span>
      </label>
      <NumberInput id={id} className="field py-2 text-left text-[22px] font-semibold" value={v} digits={digitsFor(col)}
        onCommit={onCommit} pencil data-warn={!!w} title={w ? "Fuori dall'intervallo osservato nel training set" : undefined} />
      {r && (
        <>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="num text-[12px] whitespace-nowrap text-ink-3" title="Percentili 1 e 99 del training set">
              Osservato {fmt(r.p01, col)}–{fmt(r.p99, col)}
            </span>
            {w
              ? <span className="pill shrink-0 bg-night text-white">Fuori range</span>
              : <span className="pill shrink-0 bg-white text-ink-2 ring-1 ring-line">Nel range</span>}
          </div>
          <div className="bar-track mt-2" role="img" aria-label={`Posizione nell'intervallo osservato: ${Math.round(pos * 100)}%`}
            title="Posizione del valore tra i percentili 1 e 99 del training set">
            <div className="bar-fill" style={{ clipPath: `inset(0 ${100 - Math.max(pos * 100, 4)}% 0 0 round 9999px)` }} />
          </div>
        </>
      )}
      {note && (
        <span className={`mt-2 flex items-center gap-1 text-[12px] ${noteWarn ? "text-warn-ink" : "text-ink-3"}`}>
          {noteWarn && <AlertTriangle size={12} className="shrink-0" aria-label="fuori dall'intervallo osservato" />}
          {note}
        </span>
      )}
    </div>
  );
}

/** Impostazioni del ventilatore in vigore. */
export function VentilatorForm() {
  const { meta, values, startWarnings, setValue } = useStore();
  if (!meta || !values) return null;
  return (
    <div className="grid grid-cols-1 gap-y-6 sm:grid-cols-3 sm:gap-x-5 xl:gap-x-0 xl:divide-x xl:divide-line">
      {meta.groups.previous_actions.map((col) => (
        <FieldColumn key={col} col={col} name={SETTING_NAMES[col]} onCommit={(v) => setValue(col, v)}
          note={col === "vt_prev" ? `${fmt(values.vt_prev / values.pbw_kg, "vt_per_pbw")} mL/kg di peso ideale` : undefined}
          noteWarn={col === "vt_prev" && startWarnings.some((w) => w.column === "vt_per_pbw")} />
      ))}
    </div>
  );
}

// Arco SVG: angoli in gradi, in senso orario dalle ore 3.
function arc(cx: number, cy: number, r: number, from: number, to: number) {
  const p = (a: number) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
  const [x1, y1] = p(from);
  const [x2, y2] = p(to);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

const GAUGE_START = 120; // ore 7 circa
const GAUGE_SWEEP = 300; // apertura di 60 gradi in basso

/** Misure dell'ultimo controllo: l'arco indica la posizione nell'intervallo osservato. */
export function MeasuresGauges() {
  const { meta, values, startWarnings, setValue } = useStore();
  if (!meta || !values) return null;
  const warned = new Map(startWarnings.map((w) => [w.column, w]));
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 xl:grid-cols-5">
      {meta.groups.state.map((col) => {
        const r = meta.variables[col]?.range;
        const v = values[col];
        const w = warned.get(col);
        const pos = r ? Math.min(1, Math.max(0, (v - r.p01) / (r.p99 - r.p01))) : 0;
        const id = `gauge-${col}`;
        return (
          <div key={col} className="flex flex-col items-center text-center">
            <div className="relative size-[150px]">
              <svg viewBox="0 0 120 120" className="absolute inset-0 size-full" role="img"
                aria-label={r ? `Posizione nell'intervallo osservato: ${Math.round(pos * 100)}%` : undefined}>
                <path d={arc(60, 60, 52, GAUGE_START, GAUGE_START + GAUGE_SWEEP)} fill="none" stroke="#d6d7d4" strokeWidth="5" strokeLinecap="round" />
                {r && (
                  <path d={arc(60, 60, 52, GAUGE_START, GAUGE_START + GAUGE_SWEEP)} pathLength={100} fill="none" stroke={w ? "#b97800" : "#1c1c1c"}
                    strokeWidth="5" strokeLinecap="round" strokeDasharray={`${Math.max(pos * 100, 1.5)} 100`}
                    style={{ transition: "stroke-dasharray 500ms ease-out" }} />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
                <NumberInput id={id} value={v} digits={digitsFor(col)} onCommit={(x) => setValue(col, x)} pencil wrapClassName="inline-flex"
                  title={w ? "Fuori dall'intervallo osservato nel training set" : "Fare clic per modificare il valore"}
                  className={`w-[96px] cursor-text rounded-xl border bg-white/70 py-1 pl-2.5 text-center text-[22px] font-semibold transition-colors hover:border-line-strong focus:border-ink focus:bg-white focus:ring-3 focus:ring-ink/10 focus:outline-none ${
                    w ? "border-warn text-warn-ink" : "border-line text-ink"
                  }`} />
                <span className="text-[12px] text-ink-3">{unit(meta, col)}</span>
              </div>
            </div>
            <label htmlFor={id} className="mt-1 min-h-[2.5em] text-[13.5px] leading-snug text-ink">{label(meta, col)}</label>
            {r && (
              <span className="mt-1 flex items-center gap-1.5">
                <span className="num text-[11.5px] text-ink-3" title="Percentili 1 e 99 del training set">
                  {fmt(r.p01, col)}–{fmt(r.p99, col)}
                </span>
                {w
                  ? <span className="pill bg-night text-white">Fuori range</span>
                  : <span className="pill bg-white text-ink-2 ring-1 ring-line">Nel range</span>}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
