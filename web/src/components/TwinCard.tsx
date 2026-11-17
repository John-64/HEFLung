import { useState } from "react";
import { Link } from "react-router-dom";
import { Pencil } from "lucide-react";
import { useStore } from "../lib/store";
import type { Meta, RangeWarning, Row, SimRecord } from "../lib/api";
import { SERIES_HEX, SERIES_LETTERS, fmt, fmtSigned, label, unit } from "../lib/format";

type TimelinePoint = { hours: number; value: number; warning?: RangeWarning };
type Point = { pip: number; pplat: number; peep: number; vt: number; rr: number };

const hoursText = (h: number) => `${fmt(h, "gap_h", h % 1 ? 1 : 0)} h`;
const fromStart = (v: Row): Point => ({ pip: v.pip, pplat: v.pplat, peep: v.peep_prev, vt: v.vt_prev, rr: v.rr_set_prev });
const fromRecord = (r: SimRecord): Point => ({
  pip: r.pip as number, pplat: r.pplat as number, peep: r.peep as number, vt: r.vt as number, rr: r.rr_set as number,
});

// Indicatori derivati dallo stato previsto; potenza meccanica con la formula semplificata di Gattinoni (2016).
const INDICATORS = [
  { key: "dp", label: "Pressione di guida", unit: "cmH₂O", max: 25, ref: 15, refNote: "Amato et al., 2015",
    value: (p: Point) => p.pplat - p.peep },
  { key: "mp", label: "Potenza meccanica", unit: "J/min", max: 30, ref: 17, refNote: "Serpa Neto et al., 2018",
    value: (p: Point) => 0.098 * p.rr * (p.vt / 1000) * (p.pip - (p.pplat - p.peep) / 2) },
];

// Valore di una variabile di stato in un riquadro di vetro, con il percorso dallo stato iniziale.
function StateBox({ meta, col, timeline, reference, stale }: {
  meta: Meta; col: string; timeline: TimelinePoint[]; reference?: TimelinePoint[]; stale: boolean;
}) {
  const r = meta.variables[col]?.range;
  const start = timeline[0];
  const current = timeline[timeline.length - 1];
  const predicted = timeline.length > 1;
  const warning = current.warning;
  return (
    <article className={`rounded-2xl bg-white/20 p-4 ring-1 backdrop-blur-sm ${warning ? "ring-warn" : "ring-white/30"}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[16px] leading-snug text-white/90">{label(meta, col)}</h3>
        {r && (
          <span className={`pill shrink-0 ${warning ? "bg-warn text-ink" : "bg-white/25 text-white"}`}
            title={`Intervallo osservato nel training set (percentili 1 e 99): ${fmt(r.p01, col)}–${fmt(r.p99, col)} ${unit(meta, col)}`}>
            {warning ? "Fuori range" : "Nel range"}
          </span>
        )}
      </div>
      <p className={`mt-2 flex items-baseline gap-1.5 ${stale && predicted ? "opacity-60" : ""}`}>
        <span className="num text-[34px] leading-none font-semibold tracking-[-0.02em] text-white">{fmt(current.value, col)}</span>
        <span className="text-[14px] text-white/75">{unit(meta, col)}</span>
      </p>
      <p className="mt-1.5 text-[13.5px] text-white/75">{predicted ? `Previsto a ${hoursText(current.hours)}` : "Stato iniziale"}</p>
      {predicted && (
        <ol className={`mt-3 space-y-1 border-t border-white/25 pt-2 ${stale ? "opacity-60" : ""}`}
          aria-label={reference ? `Percorso con differenza da ${SERIES_LETTERS[0]}` : "Percorso dallo stato iniziale"}>
          {timeline.map((p, k) => {
            const base = reference ? reference[k]?.value : start.value;
            const d = base === undefined ? NaN : p.value - base;
            const same = Number.isNaN(d) || fmt(Math.abs(d), col) === fmt(0, col);
            return (
              <li key={p.hours} className={`flex items-center gap-2 text-[12.5px] ${k === timeline.length - 1 ? "font-semibold text-white" : "text-white/80"}`}>
                <span className="w-[48px] shrink-0 font-normal text-white/65">{k === 0 ? "Iniziale" : `+${hoursText(p.hours)}`}</span>
                <span className="num">{fmt(p.value, col)}</span>
                {k > 0 && (
                  <span className="pill ml-auto min-w-[48px] justify-center bg-white/20 font-normal text-white">{same ? "=" : fmtSigned(d, col)}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </article>
  );
}

function Indicator({ label: name, unit: u, max, refValue, refNote, start, current, predicted }: {
  label: string; unit: string; max: number; refValue: number; refNote: string; start: number; current: number; predicted: boolean;
}) {
  const pos = (x: number) => `${Math.min(100, Math.max(0, (x / max) * 100))}%`;
  const over = current > refValue;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[14px] text-white/85">{name}</h3>
        {predicted && <span className="num text-[12px] text-white/70">da {fmt(start, undefined, 1)} ({fmtSigned(current - start, undefined, 1)})</span>}
      </div>
      <p className="mt-1 flex items-baseline gap-1.5">
        <span className="num text-[28px] leading-none font-semibold tracking-[-0.02em] text-white">{fmt(current, undefined, 1)}</span>
        <span className="text-[14px] text-white/75">{u}</span>
      </p>
      <div className="relative mt-3 h-2.5 rounded-full bg-white/25" role="img" aria-label={`${fmt(current, undefined, 1)} ${u}, riferimento ${refValue} ${u}`}>
        <div className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none ${over ? "bg-warn" : "bg-white"}`}
          style={{ width: pos(current) }} />
        <div className="absolute -top-1.5 -bottom-1.5 w-0.5 rounded bg-ink" style={{ left: pos(refValue) }} title={`Riferimento: ${refNote}`} />
      </div>
      <p className="mt-1.5 text-[11.5px] text-white/70">Riferimento {refValue} {u} ({refNote})</p>
    </div>
  );
}

// Digital Twin del paziente: stato respiratorio previsto per la strategia selezionata e indicatori derivati.
export function TwinCard() {
  const { meta, values, startWarnings, run, stale, displayName } = useStore();
  const [shown, setShown] = useState(0);
  if (!meta || !values) return null;

  const warned = new Map(startWarnings.map((w) => [w.column, w]));
  const hasData = !!run && run.steps.length > 0;
  const shownIdx = hasData ? Math.min(shown, run.scenarios.length - 1) : 0;
  const pathOf = (i: number): SimRecord[] =>
    hasData ? run.records.filter((r) => r.scenario === run.scenarios[i] && r.step > 0).sort((a, b) => a.step - b.step) : [];
  const path = pathOf(shownIdx);
  const refPath = pathOf(0);

  const predictedWarning = (col: string, step: number) =>
    run?.warnings.find((w) => w.predicted && w.column === col && w.scenario === run.scenarios[shownIdx] && w.step === step);
  const timelineFor = (col: string): TimelinePoint[] => [
    { hours: 0, value: values[col], warning: warned.get(col) },
    ...path.map((r) => ({ hours: r.hours, value: r[col] as number, warning: predictedWarning(col, r.step) })),
  ];
  // Percorso di A, base delle differenze per le altre strategie.
  const referenceFor = (col: string): TimelinePoint[] | undefined =>
    shownIdx > 0
      ? [{ hours: 0, value: values[col] }, ...path.map((r) => {
          const ref = refPath.find((x) => x.step === r.step);
          return { hours: r.hours, value: ref ? (ref[col] as number) : NaN };
        })]
      : undefined;

  const start = fromStart(values);
  const last = path.length ? fromRecord(path[path.length - 1]) : start;
  const lastHours = path.length ? path[path.length - 1].hours : 0;
  const hoursIn = values.hours_from_icu_admission;

  return (
    <section className="card-twin col-span-12 p-6 text-white" aria-labelledby="digital-twin">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="digital-twin" className="text-[30px] leading-tight font-semibold tracking-[-0.01em]">Digital Twin di {displayName}</h2>
          <p className="mt-1 text-[15px] font-light text-white/90">
            {hasData
              ? `Stato respiratorio previsto ${fmt(lastHours, "gap_h", 0)} ore dopo, a ${fmt(hoursIn + lastHours, undefined, 0)} ore dall'ingresso in terapia intensiva.`
              : `Stato respiratorio attuale, a ${fmt(hoursIn, undefined, 0)} ore dall'ingresso in terapia intensiva.`}
          </p>
        </div>
        <Link to="/" className="inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-4 py-2.5 text-[14px] font-semibold text-ink shadow-sm transition-colors hover:bg-white/85"
          title="Modifica lo stato di partenza">
          <Pencil size={15} aria-hidden /> Modifica il paziente
        </Link>
      </div>

      {hasData && run.scenarios.length > 1 && (
        <div className="mt-4 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Strategia mostrata">
          {run.scenarios.map((name, i) => (
            <button key={name} role="radio" aria-checked={i === shownIdx} onClick={() => setShown(i)}
              className={`flex items-center gap-1.5 rounded-full py-1 pr-3 pl-1 text-[13px] font-medium transition-colors ${
                i === shownIdx ? "bg-white text-ink" : "bg-white/15 text-white hover:bg-white/25"}`}>
              <span className="grid size-5 place-items-center rounded-full text-[10.5px] font-bold text-white" style={{ background: SERIES_HEX[i] }} aria-hidden>
                {SERIES_LETTERS[i]}
              </span>
              {name}
            </button>
          ))}
        </div>
      )}

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {meta.groups.state.map((col) => (
          <StateBox key={col} meta={meta} col={col} timeline={timelineFor(col)} reference={referenceFor(col)} stale={stale} />
        ))}
      </div>

      {meta.groups.state.includes("pplat") && (
        <div className="mt-6 grid gap-x-8 gap-y-5 border-t border-white/25 pt-5 md:grid-cols-2">
          {INDICATORS.map((ind) => (
            <Indicator key={ind.key} label={ind.label} unit={ind.unit} max={ind.max} refValue={ind.ref} refNote={ind.refNote}
              start={ind.value(start)} current={ind.value(last)} predicted={path.length > 0} />
          ))}
        </div>
      )}
    </section>
  );
}
