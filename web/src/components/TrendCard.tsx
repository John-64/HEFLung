import { useMemo, useState, type ReactNode } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Meta, SimRecord } from "../lib/api";
import type { Observation } from "../lib/store";
import { SERIES_HEX, SERIES_LETTERS, STEP_HOURS, fmt, label, unit } from "../lib/format";
import { SERIES_DASH, SERIES_DASH_NAMES } from "../lib/chartStyle";

// Colori del grafico su scheda chiara; le serie usano il colore della strategia.
const INK = "#161a16";
const TICK = "#8a928a";
const GRID = "rgba(22,26,22,0.08)";
const CARD_BG = "#eeeeed";

type Props = { meta: Meta; records: SimRecord[]; scenarios: string[]; observed?: Observation[] };

function pivot(records: SimRecord[], scenarios: string[], key: string) {
  const byHour = new Map<number, Record<string, number>>();
  for (const r of records) {
    const h = Math.round(r.hours * 1000) / 1000;
    const row = byHour.get(h) ?? { hours: h };
    row[`s${scenarios.indexOf(r.scenario as string)}`] = r[key] as number;
    byHour.set(h, row);
  }
  return [...byHour.values()].sort((a, b) => a.hours - b.hours);
}

// Punti reali: stesso asse delle ore, nella serie "real".
function withObserved(data: Record<string, number>[], observed: Observation[], key: string) {
  const byHour = new Map(data.map((d) => [d.hours, { ...d }]));
  for (const o of observed) {
    const h = Math.round(o.input.gap_h * 1000) / 1000;
    const row = byHour.get(h) ?? { hours: h };
    row.real = o.measured[key];
    byHour.set(h, row);
  }
  return [...byHour.values()].sort((a, b) => a.hours - b.hours);
}

// Testo che si allarga o si restringe gradualmente, invece di cambiare larghezza di colpo.
function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <span aria-hidden={!open} className="inline-grid transition-[grid-template-columns,opacity] duration-300 ease-out motion-reduce:transition-none"
      style={{ gridTemplateColumns: open ? "1fr" : "0fr", opacity: open ? 1 : 0 }}>
      <span className="overflow-hidden whitespace-nowrap">{children}</span>
    </span>
  );
}

// Selettore a pillole; con "long" l'opzione attiva mostra il nome esteso.
function Segmented<T extends string>({ options, value, onChange, label: aria }: {
  options: { value: T; label: string; long?: string }[]; value: T; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={aria}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={`rounded-full px-3 py-1 text-[13px] font-medium transition-colors duration-300 ${
              active ? "bg-night text-white" : "bg-white text-ink-2 hover:bg-white/70"
            }`}
          >
            {o.long ? (
              <>
                <Reveal open={!active}>{o.label}</Reveal>
                <Reveal open={active}>{o.long}</Reveal>
              </>
            ) : o.label}
          </button>
        );
      })}
    </div>
  );
}

function Letter({ i, size = 4 }: { i: number; size?: 4 | 5 }) {
  return (
    <span className={`grid ${size === 5 ? "size-5 text-[10.5px]" : "size-4 text-[9px]"} shrink-0 place-items-center rounded-full font-bold text-white`}
      style={{ background: SERIES_HEX[i] }} aria-hidden>
      {SERIES_LETTERS[i]}
    </span>
  );
}

// Campione del tratto, per non affidarsi solo al colore.
function DashSample({ i }: { i: number }) {
  return (
    <svg width="22" height="6" aria-hidden className="shrink-0">
      <line x1="1" y1="3" x2="21" y2="3" stroke={SERIES_HEX[i]} strokeWidth="2" strokeLinecap="round" strokeDasharray={SERIES_DASH[i]} />
    </svg>
  );
}

function ChartTooltip({ active, payload, label: hours, col, meta, scenarios }: {
  active?: boolean; payload?: { dataKey: string; value: number; name: string }[]; label?: number;
  col: string; meta: Meta; scenarios: string[];
}) {
  const lines = (payload ?? []).filter((p) => (p.dataKey.startsWith("s") || p.dataKey === "real") && !p.name?.startsWith("area"));
  if (!active || !lines.length) return null;
  return (
    <div className="rounded-2xl bg-white/95 px-3.5 py-2.5 text-[13px] shadow-xl backdrop-blur">
      <p className="mb-1 text-ink-3">Ora {fmt(hours, "gap_h")}</p>
      {lines.map((p) => {
        if (p.dataKey === "real") {
          return (
            <p key="real" className="flex items-center gap-2">
              <span className="grid size-4 shrink-0 place-items-center" aria-hidden>
                <span className="size-2.5 rotate-45 border-2 border-ink bg-white" />
              </span>
              <span className="text-ink-2">Misura reale</span>
              <span className="num ml-auto pl-3 font-semibold text-ink">
                {fmt(p.value, col)} <span className="font-normal text-ink-3">{unit(meta, col)}</span>
              </span>
            </p>
          );
        }
        const i = Number(p.dataKey.slice(1));
        return (
          <p key={p.dataKey} className="flex items-center gap-2">
            <Letter i={i} />
            <span className="max-w-[180px] truncate text-ink-2">{scenarios[i]}</span>
            <span className="num ml-auto pl-3 font-semibold text-ink">
              {fmt(p.value, col)} <span className="font-normal text-ink-3">{unit(meta, col)}</span>
            </span>
          </p>
        );
      })}
    </div>
  );
}

// Indicatore del valore attuale sul punto di partenza.
function StartMarker({ cx, cy, text }: { cx?: number; cy?: number; text: string }) {
  if (cx === undefined || cy === undefined) return <g />;
  const w = text.length * 6.4 + 22;
  const x = Math.max(cx - 12, 2);
  return (
    <g pointerEvents="none">
      <circle cx={cx} cy={cy} r={4.5} fill={INK} />
      <path d={`M ${cx - 5} ${cy - 10} L ${cx + 5} ${cy - 10} L ${cx} ${cy - 16} Z`} fill={INK} />
      <rect x={x} y={cy - 42} width={w} height={22} rx={11} fill={INK} />
      <text x={x + w / 2} y={cy - 27} textAnchor="middle" fontSize="11.5" fill="#ffffff" fontWeight={600}>{text}</text>
    </g>
  );
}

// Etichetta dei percentili osservati.
function RangeLabel({ viewBox, text }: { viewBox?: { x: number; y: number; width: number }; text: string }) {
  if (!viewBox) return <g />;
  return (
    <text x={viewBox.x + viewBox.width - 4} y={viewBox.y - 5} textAnchor="end" fontSize="11" fill={TICK}>{text}</text>
  );
}

function Chart({ meta, records, scenarios, observed, col, height, step, maxHours }: Props & { col: string; height: number; step?: boolean; maxHours: number }) {
  const real = useMemo(() => (step || !observed ? [] : observed.filter((o) => o.measured[col] !== undefined)), [observed, col, step]);
  const data = useMemo(() => withObserved(pivot(records, scenarios, col), real, col), [records, scenarios, col, real]);
  const range = meta.variables[col]?.range;
  const values = [...records.map((r) => r[col] as number), ...real.map((o) => o.measured[col])];
  const lo = Math.min(...values), hi = Math.max(...values);
  // Margine proporzionale all'escursione, con un minimo piccolo: le variazioni modeste restano visibili.
  const pad = Math.max((hi - lo) * 0.25, 0.1);
  const span = hi - lo + 2 * pad;
  const tickDigits = span < 1 ? 2 : Math.abs(hi) >= 100 && span >= 5 ? 0 : 1;
  const start = data[0]?.s0;
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: step ? 6 : 34, right: 14, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`fill-${col}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES_HEX[0]} stopOpacity={0.14} />
              <stop offset="100%" stopColor={SERIES_HEX[0]} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID} vertical={false} />
          {range && !step && [range.p01, range.p99].map((y, k) =>
            y > lo - pad && y < hi + pad ? (
              <ReferenceLine key={k} y={y} stroke={TICK} strokeDasharray="2 4"
                label={<RangeLabel text={`${k ? "99°" : "1°"} percentile osservato, ${fmt(y, col)}`} />} />
            ) : null,
          )}
          <XAxis dataKey="hours" type="number" domain={[0, maxHours]} allowDecimals={false} tickLine={false} axisLine={false}
            ticks={Array.from({ length: Math.floor(maxHours / STEP_HOURS) + 1 }, (_, k) => k * STEP_HOURS)}
            tick={{ fontSize: 11.5, fill: TICK }} tickFormatter={(h: number) => `${fmt(h, undefined, 0)} h`} />
          <YAxis domain={[lo - pad, hi + pad]} tickLine={false} axisLine={false} width={50} tick={{ fontSize: 11.5, fill: TICK }}
            tickFormatter={(v: number) => fmt(v, col, tickDigits)} />
          <Tooltip content={<ChartTooltip col={col} meta={meta} scenarios={scenarios} />} cursor={{ stroke: TICK, strokeDasharray: "3 3" }}
            isAnimationActive={false} />
          {!step && scenarios.length > 0 && (
            <Area name="area0" dataKey="s0" type="monotone" stroke="none" fill={`url(#fill-${col})`} connectNulls isAnimationActive={false}
              activeDot={false} tooltipType="none" />
          )}
          {scenarios.map((s, i) => (
            <Line key={s} dataKey={`s${i}`} name={s} type={step ? "stepBefore" : "monotone"} stroke={SERIES_HEX[i]}
              strokeWidth={i === 0 ? 2.75 : 2.25} strokeDasharray={SERIES_DASH[i]} strokeLinecap="round"
              dot={step ? false : { r: 4, strokeWidth: 2, stroke: CARD_BG, fill: SERIES_HEX[i], strokeDasharray: "0" }}
              activeDot={{ r: 6, strokeWidth: 2, stroke: CARD_BG, fill: SERIES_HEX[i] }} connectNulls isAnimationActive={false} />
          ))}
          {real.length > 0 && (
            <Line dataKey="real" name="Misura reale" stroke="none" connectNulls={false} isAnimationActive={false}
              dot={(p: { cx?: number; cy?: number; index?: number; payload?: Record<string, number> }) =>
                p.payload?.real === undefined || p.cx === undefined || p.cy === undefined ? <g key={p.index} /> : (
                  <rect key={p.index} x={p.cx - 5} y={p.cy - 5} width={10} height={10} transform={`rotate(45 ${p.cx} ${p.cy})`}
                    fill="#ffffff" stroke={INK} strokeWidth={2} />
                )}
              activeDot={false} />
          )}
          {!step && start !== undefined && (
            <ReferenceDot x={0} y={start} r={0} ifOverflow="visible"
              shape={(p: { cx?: number; cy?: number }) => <StartMarker {...p} text={`Ora ${fmt(start, col)} ${unit(meta, col)}`} />} />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// Valore previsto di ogni strategia al primo e all'ultimo controllo.
function Summary({ meta, records, scenarios, col }: Props & { col: string }) {
  return (
    <div className="flex flex-wrap gap-2" aria-label="Valori previsti">
      {scenarios.map((s, i) => {
        const own = records.filter((r) => r.scenario === s);
        const next = own.find((r) => r.step === 1);
        const last = own[own.length - 1];
        if (!next) return null;
        const h = (x: number) => fmt(x, "gap_h", x % 1 ? 1 : 0);
        return (
          <div key={s} className="min-w-[160px] flex-1 rounded-2xl bg-white/80 px-3.5 py-2.5 sm:flex-none"
            title={`Linea ${SERIES_DASH_NAMES[i]}`}>
            <span className="flex items-center gap-1.5 text-[12px] text-ink-2">
              <Letter i={i} />
              <span className="max-w-[160px] truncate">{s}</span>
              <span className="ml-auto"><DashSample i={i} /></span>
            </span>
            <span className="num mt-0.5 block text-[15px] font-semibold text-ink">
              {fmt(next[col] as number, col)} <span className="text-[12px] font-normal text-ink-2">{unit(meta, col)} tra {h(next.hours)} h</span>
            </span>
            {last && last.step > 1 && (
              <span className="num block text-[12px] text-ink-2">
                {fmt(last[col] as number, col)} {unit(meta, col)} a {h(last.hours)} h
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function TrendCard({ meta, records, scenarios, observed, empty }: Props & { empty?: string }) {
  const vars = [...meta.state, "cdyn"];
  const [col, setCol] = useState(vars[0]);
  const [setting, setSetting] = useState(meta.actions[0]);
  const maxHours = Math.max(...records.map((r) => r.hours), ...(observed ?? []).map((o) => o.input.gap_h), STEP_HOURS);
  return (
    <section className="card p-5" aria-labelledby="andamento">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="andamento" className="text-[22px] leading-tight font-semibold text-ink">Andamento previsto</h2>
        <Segmented label="Variabile mostrata" value={col} onChange={setCol}
          options={vars.map((v) => ({ value: v, label: label(meta, v, true), long: `${label(meta, v)} (${unit(meta, v)})` }))} />
      </div>
      {empty ? (
        <div className="mt-4 grid h-[300px] place-items-center rounded-2xl border border-dashed border-line-strong bg-white/50 px-6 text-center text-[14px] text-ink-2">
          {empty}
        </div>
      ) : (
        <>
          <div className="mt-2">
            <Chart meta={meta} records={records} scenarios={scenarios} observed={observed} col={col} height={300} maxHours={maxHours} />
          </div>
          <Summary meta={meta} records={records} scenarios={scenarios} col={col} />
          {observed && observed.length > 0 && (
            <p className="mt-2 flex items-center gap-2 text-[12.5px] text-ink-2">
              <svg width="12" height="12" aria-hidden><rect x="2.5" y="2.5" width="7" height="7" transform="rotate(45 6 6)" fill="#fff" stroke={INK} strokeWidth="1.6" /></svg>
              Misure reali inserite nella pagina Paziente, confrontabili con l'andamento previsto.
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-[14px] font-semibold text-ink">
              Impostazione applicata <span className="font-normal text-ink-3">({unit(meta, setting)})</span>
            </p>
            <Segmented label="Impostazione mostrata" value={setting} onChange={setSetting} options={meta.actions.map((a) => ({ value: a, label: label(meta, a, true) }))} />
          </div>
          <Chart meta={meta} records={records} scenarios={scenarios} col={setting} height={130} step maxHours={maxHours} />
        </>
      )}
    </section>
  );
}
