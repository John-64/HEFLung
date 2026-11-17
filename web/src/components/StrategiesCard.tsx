import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Clock, Copy, Lock, Minus, Plus, Trash2 } from "lucide-react";
import { useStore } from "../lib/store";
import { PRESETS, REFERENCE, SERIES_HEX, SERIES_LETTERS, RELIABLE_INTERVALS, STEP_HOURS, digitsFor, fmt, fromPreset, newId, unit } from "../lib/format";
import type { Meta, Row, ScenarioDef, Step } from "../lib/api";
import { NumberInput } from "./NumberInput";
import { RunControls } from "./RunControls";

const SETTINGS: { key: "peep" | "vt" | "rr_set"; head: string; short: string }[] = [
  { key: "peep", head: "PEEP", short: "PEEP" },
  { key: "vt", head: "Volume corrente", short: "Vt" },
  { key: "rr_set", head: "Frequenza", short: "FR" },
];
const hoursText = (h: number) => `${fmt(h, "gap_h", h % 1 ? 1 : 0)} h`;

function outOfRange(meta: Meta, key: string, value: number): string | null {
  const r = meta.variables[key]?.range;
  if (!r || (value >= r.p01 && value <= r.p99)) return null;
  return `Fuori dall'intervallo osservato nel training set (${fmt(r.p01, key)}–${fmt(r.p99, key)} ${unit(meta, key)})`;
}

// Cosa cambia una strategia rispetto alle impostazioni attuali.
function summary(meta: Meta, s: ScenarioDef, row: Row): string {
  const current: Record<string, number> = { peep: row.peep_prev, vt: row.vt_prev, rr_set: row.rr_set_prev };
  const parts = SETTINGS.flatMap((c) => {
    const seq = s.steps.map((st) => st[c.key]);
    if (seq.every((v) => v === current[c.key])) return [];
    const distinct = seq.filter((v, i) => i === 0 || v !== seq[i - 1]);
    return [`${c.short} ${distinct.map((v) => fmt(v, c.key)).join(" → ")} ${unit(meta, c.key)}`];
  });
  return parts.length ? parts.join(", ") : "Impostazioni attuali, senza modifiche";
}

export function StrategiesCard() {
  const { meta, values, scenarios, setScenarios } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  // Il menu si apre verso l'interno della scheda.
  const [menuLeft, setMenuLeft] = useState(false);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  if (!meta || !values) return null;
  const max = meta.limits.max_scenarios;
  const n = scenarios.find((x) => x.reference)?.steps.length ?? 1;
  const maxSteps = meta.limits.max_encrypted_steps;
  const setHorizon = (k: number) =>
    setScenarios(scenarios.map((x) => (x.reference ? { ...x, steps: REFERENCE.build(values, Math.min(maxSteps, Math.max(1, k))) } : x)));
  const update = (id: string, patch: Partial<ScenarioDef>) =>
    setScenarios(scenarios.map((s) => (s.id === id ? { ...s, ...patch, ...(patch.steps ? { preset: undefined } : {}) } : s)));
  const uniqueName = (base: string) => {
    let name = base;
    for (let k = 2; scenarios.some((s) => s.name === name); k++) name = `${base} (${k})`;
    return name.slice(0, 40);
  };

  return (
    <section ref={sectionRef} className="card p-5" aria-labelledby="strategie">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="strategie" className="card-title">Strategie da confrontare</h2>
          <p className="mt-0.5 text-[13px] text-ink-3">
            Regolazioni del ventilatore da confrontare sullo stesso paziente con le impostazioni invariate. Ogni controllo
            dura {STEP_HOURS} ore, il passo del dataset; tutte le strategie hanno lo stesso numero di
            controlli e viaggiano nella stessa richiesta cifrata.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-full bg-white p-1 ring-1 ring-line" role="group" aria-label="Numero di controlli">
            <button className="grid size-8 place-items-center rounded-full text-ink-2 hover:bg-pleura disabled:opacity-30" disabled={n <= 1}
              onClick={() => setHorizon(n - 1)} aria-label="Un controllo in meno">
              <Minus size={15} />
            </button>
            <span className="min-w-[118px] text-center text-[13.5px] text-ink" aria-live="polite">
              <span className="num font-semibold">{n}</span> {n === 1 ? "controllo" : "controlli"} <span className="text-ink-3">· {hoursText(n * STEP_HOURS)}</span>
            </span>
            <button className="grid size-8 place-items-center rounded-full text-ink-2 hover:bg-pleura disabled:opacity-30" disabled={n >= maxSteps}
              onClick={() => setHorizon(n + 1)} aria-label="Un controllo in più" title={`Al massimo ${maxSteps} controlli (HEFLUNG_MAX_ENCRYPTED_STEPS)`}>
              <Plus size={15} />
            </button>
          </div>
          <div className="relative" ref={menuRef}>
            <button
              className="btn-dark"
              disabled={scenarios.length >= max}
              aria-expanded={menu}
              onClick={(e) => {
                const b = e.currentTarget.getBoundingClientRect();
                const card = sectionRef.current?.getBoundingClientRect();
                setMenuLeft(!!card && b.right - 340 < card.left);
                setMenu(!menu);
              }}
            >
              <Plus size={15} aria-hidden /> Aggiungi strategia
            </button>
            {menu && (
              <ul className={`absolute z-50 mt-2 w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl border border-line bg-white p-1.5 shadow-xl ${menuLeft ? "left-0" : "right-0"}`}>
                {PRESETS.map((p) => (
                  <li key={p.key}>
                    <button
                      className="w-full rounded-xl px-3 py-2 text-left hover:bg-pleura"
                      onClick={() => {
                        const s = fromPreset(p, values, n, uniqueName(p.name));
                        setScenarios([...scenarios, s]);
                        setOpen(s.id);
                        setMenu(false);
                      }}
                    >
                      <span className="block text-[14px] font-semibold text-ink">{p.name}</span>
                      <span className="block text-[12.5px] leading-snug text-ink-3">{p.description}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {n > RELIABLE_INTERVALS && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] text-warn-ink">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
          Orizzonte di {hoursText(n * STEP_HOURS)}: oltre {RELIABLE_INTERVALS} controlli ({hoursText(RELIABLE_INTERVALS * STEP_HOURS)})
          l'errore accumulato rende la traiettoria poco attendibile.  
        </p>
      )}

      <ul className="mt-4 divide-y divide-line">
        {scenarios.map((s, i) => {
          const isOpen = open === s.id;
          const horizon = s.steps.reduce((a, x) => a + x.gap_h, 0);
          return (
            <li key={s.id} className="py-1">
              <div className="flex items-center gap-3 py-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-full text-[14px] font-bold text-white" style={{ background: SERIES_HEX[i] }} aria-hidden>
                  {SERIES_LETTERS[i]}
                </span>
                {s.reference ? (
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-[14.5px] font-semibold text-ink">
                      {s.name} <Lock size={13} className="shrink-0 text-ink-3" aria-label="riferimento, non modificabile" />
                    </span>
                    <span className="block truncate text-[13px] text-ink-3">
                      Riferimento del confronto: PEEP {fmt(values.peep_prev, "peep")}, Vt {fmt(values.vt_prev, "vt")}, FR {fmt(values.rr_set_prev, "rr_set")}, come in vigore
                    </span>
                  </span>
                ) : (
                  <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}>
                    <span className="block truncate text-[14.5px] font-semibold text-ink">{s.name}</span>
                    <span className="block truncate text-[13px] text-ink-3">{summary(meta, s, values)}</span>
                  </button>
                )}
                <span className="hidden items-center gap-1.5 text-[13px] text-ink-2 sm:flex">
                  <Clock size={14} className="text-ink-3" aria-hidden />
                  {hoursText(horizon)}
                </span>
                <button className="rounded-full p-2 text-ink-3 hover:bg-pleura hover:text-ink disabled:opacity-30" disabled={scenarios.length >= max}
                  onClick={() => {
                    const copy = { ...s, id: newId(), reference: false, preset: undefined, name: uniqueName(`${s.name} (copia)`), steps: s.steps.map((x) => ({ ...x })) };
                    setScenarios([...scenarios, copy]);
                    setOpen(copy.id);
                  }}
                  title="Duplica come strategia modificabile" aria-label={`Duplica ${s.name}`}>
                  <Copy size={15} />
                </button>
                {s.reference ? (
                  <span className="size-[31px]" aria-hidden />
                ) : (
                  <button className="rounded-full p-2 text-ink-3 hover:bg-pleura hover:text-critical"
                    onClick={() => setScenarios(scenarios.filter((x) => x.id !== s.id))} title="Rimuovi" aria-label={`Rimuovi ${s.name}`}>
                    <Trash2 size={15} />
                  </button>
                )}
                {s.reference ? (
                  <span className="size-[33px]" aria-hidden />
                ) : (
                  <button className="rounded-full p-2 text-ink-2 hover:bg-pleura" onClick={() => setOpen(isOpen ? null : s.id)} aria-label={isOpen ? "Chiudi" : "Modifica"}>
                    <ChevronDown size={17} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                )}
              </div>
              {isOpen && !s.reference && <StrategyEditor meta={meta} row={values} strategy={s} onChange={(patch) => update(s.id, patch)} />}
            </li>
          );
        })}
      </ul>
      <RunControls />
    </section>
  );
}

function StrategyEditor({ meta, row, strategy: s, onChange }: {
  meta: Meta; row: Row; strategy: ScenarioDef; onChange: (patch: Partial<ScenarioDef>) => void;
}) {
  const current: Record<string, number> = { peep: row.peep_prev, vt: row.vt_prev, rr_set: row.rr_set_prev };
  const setStep = (i: number, key: keyof Step, v: number) => onChange({ steps: s.steps.map((st, j) => (j === i ? { ...st, [key]: v } : st)) });
  return (
    <div className="mb-3 rounded-2xl bg-pleura/80 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`name-${s.id}`} className="text-[13px] text-ink-2">Nome</label>
        <input id={`name-${s.id}`} className="field max-w-[320px] text-left" value={s.name} maxLength={40} onChange={(e) => onChange({ name: e.target.value })} />
        {s.description && <p className="basis-full text-[12.5px] text-ink-3">{s.description}</p>}
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-[14px]">
          <thead>
            <tr className="text-[12.5px] text-ink-3">
              <th className="py-1.5 pr-2 text-left font-normal">Intervallo</th>
              {SETTINGS.map((c) => (
                <th key={c.key} className="px-2 py-1.5 text-right font-normal">{c.head} ({unit(meta, c.key)})</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.steps.map((st, i) => {
              const from = s.steps.slice(0, i).reduce((a, x) => a + x.gap_h, 0);
              return (
                <tr key={i} className="border-t border-line/80 align-top">
                  <td className="py-2 pr-2">
                    <span className="num block font-semibold text-ink">{fmt(from, "gap_h", from % 1 ? 1 : 0)}–{hoursText(from + st.gap_h)}</span>
                    <span className="mt-0.5 block text-[12px] text-ink-3">{i === 0 ? "prossimo controllo" : `${i + 1}° controllo`}</span>
                  </td>
                  {SETTINGS.map((c) => {
                    const v = st[c.key];
                    const delta = v - current[c.key];
                    const w = outOfRange(meta, c.key, v) ?? (c.key === "vt" ? outOfRange(meta, "vt_per_pbw", v / row.pbw_kg) : null);
                    return (
                      <td key={c.key} className="px-2 py-2 text-right">
                        <NumberInput
                          className={`field w-[104px] ${Math.abs(delta) > 1e-9 ? "!border-ink-3 !bg-white font-semibold" : ""}`}
                          value={v} digits={digitsFor(c.key)} onCommit={(x) => setStep(i, c.key, x)} data-warn={!!w} title={w ?? undefined} pencil wrapClassName="inline-flex align-top"
                          aria-label={`${c.head}, intervallo ${i + 1}`}
                        />
                        <span className="mt-0.5 flex min-h-[18px] items-center justify-end gap-1 text-[12px]">
                          {w && <AlertTriangle size={12} className="text-warn-ink" aria-label={w} />}
                          {Math.abs(delta) > 1e-9 && <span className="num font-semibold text-ink">{delta > 0 ? "+" : "−"}{fmt(Math.abs(delta), c.key)}</span>}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[12.5px] text-ink-3">
        In evidenza i valori diversi da quelli in vigore, con la differenza. Il numero di controlli si regola in alto e vale per tutte le strategie.
      </p>
    </div>
  );
}
