import type { Meta, Row, ScenarioDef, Step } from "./api";

const DIGITS: Record<string, number> = {
  age: 0,
  vt: 0,
  vt_obs: 0,
  rr_set: 0,
  peep: 1,
  pip: 1,
  pplat: 1,
  paw_mean: 1,
  minute_volume: 1,
  cdyn: 1,
  rr_eff: 1,
  weight_kg: 1,
  pbw_kg: 1,
  height_cm: 0,
  hours_from_icu_admission: 1,
  gap_h: 1,
  vt_per_pbw: 1,
};

// Peso corporeo ideale ARDSNet, come nel dataset: 50 (uomini) o 45,5 (donne) + 0,91 * (altezza in cm - 152,4).
const pbwBase = (isMale: number) => (isMale >= 0.5 ? 50 : 45.5);
export const pbwFromHeight = (heightCm: number, isMale: number) => pbwBase(isMale) + 0.91 * (heightCm - 152.4);
export const heightFromPbw = (pbwKg: number, isMale: number) => 152.4 + (pbwKg - pbwBase(isMale)) / 0.91;
export const HEIGHT_LIMITS = { min: 120, max: 220 };

const base = (col: string) => col.replace(/_(lag|prev)$/, "");

export const digitsFor = (col: string) => DIGITS[base(col)] ?? 2;

export function fmt(value: number | undefined | null, col?: string, digits?: number): string {
  if (value === undefined || value === null || Number.isNaN(value)) return "–";
  const d = digits ?? (col ? (DIGITS[base(col)] ?? 2) : 2);
  return value.toLocaleString("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d });
}

/** Valore con segno esplicito, per le differenze. */
export function fmtSigned(value: number | undefined | null, col?: string, digits?: number): string {
  if (value === undefined || value === null || Number.isNaN(value)) return "–";
  const abs = fmt(Math.abs(value), col, digits);
  if (abs === fmt(0, col, digits)) return abs;
  return `${value > 0 ? "+" : "−"}${abs}`;
}

export function fmtBytes(bytes: number | undefined | null): string {
  if (!bytes && bytes !== 0) return "–";
  if (bytes >= 1e6) return `${(bytes / 1e6).toLocaleString("it-IT", { maximumFractionDigits: 2 })} MB`;
  if (bytes >= 1e3) return `${(bytes / 1e3).toLocaleString("it-IT", { maximumFractionDigits: 1 })} kB`;
  return `${bytes} B`;
}

export function fmtSeconds(s: number | undefined | null): string {
  if (s === undefined || s === null) return "–";
  if (s < 1) return `${(s * 1000).toLocaleString("it-IT", { maximumFractionDigits: 0 })} ms`;
  if (s < 90) return `${s.toLocaleString("it-IT", { maximumFractionDigits: 1 })} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s - m * 60)} s`;
}

export function fmtSci(x: number): string {
  if (x === 0) return "0";
  const exp = Math.floor(Math.log10(Math.abs(x)));
  const mant = x / 10 ** exp;
  return `${mant.toLocaleString("it-IT", { maximumFractionDigits: 1 })}·10${superscript(exp)}`;
}

function superscript(n: number): string {
  const map: Record<string, string> = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  return String(n)
    .split("")
    .map((c) => map[c] ?? c)
    .join("");
}

// Unità degli artefatti rese in italiano.
const UNIT_IT: Record<string, string> = { years: "anni", year: "anni", hours: "h", hour: "h", "breaths/min": "atti/min" };

export function unit(meta: Meta | null, col: string): string {
  const u = meta?.variables[col]?.unit ?? "";
  return (UNIT_IT[u] ?? u).replace("H2O", "H₂O");
}

export function label(meta: Meta | null, col: string, short = false): string {
  const v = meta?.variables[col];
  return v ? (short ? v.short : v.label) : col;
}

// Scenari predefiniti -------------------------------------------------------------------------------

let counter = 0;
export const newId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

// Durata di ogni intervallo: 4 ore, la cadenza tipica dei controlli in MIMIC-IV.
export const STEP_HOURS = 4;

// Oltre questo numero di controlli l'errore accumulato rende la traiettoria poco affidabile (solo avviso).
export const RELIABLE_INTERVALS = 3;

function currentSettings(row: Row): Step {
  return { peep: row.peep_prev, vt: row.vt_prev, rr_set: row.rr_set_prev, gap_h: STEP_HOURS };
}

export type Preset = { key: string; name: string; description: string; build: (row: Row, n: number) => Step[] };

const repeat = (n: number, step: Step) => Array.from({ length: n }, () => ({ ...step }));

/** Riferimento del confronto: impostazioni in vigore mantenute. */
export const REFERENCE: Preset = {
  key: "invariate",
  name: "Impostazioni invariate",
  description: "Mantiene le impostazioni in vigore: è il riferimento con cui confrontare le altre strategie.",
  build: (row, n) => repeat(n, currentSettings(row)),
};

/** Strategia che cambia una sola impostazione e la mantiene per tutti i controlli. */
function vary(key: string, name: string, what: string, change: (s: Step) => Step): Preset {
  return {
    key,
    name,
    description: `Varia soltanto ${what} per tutti i controlli, lasciando invariato il resto: mostra quanto la previsione dipende da questa impostazione.`,
    build: (row, n) => repeat(n, change(currentSettings(row))),
  };
}

const roundVt = (vt: number) => Math.round(vt / 10) * 10;

// Strategie del menu "Aggiungi strategia": analisi di sensibilità, una impostazione alla volta.
export const PRESETS: Preset[] = [
  vary("peep+2", "PEEP +2 cmH₂O", "la PEEP (+2 cmH₂O)", (s) => ({ ...s, peep: s.peep + 2 })),
  vary("peep-2", "PEEP −2 cmH₂O", "la PEEP (−2 cmH₂O)", (s) => ({ ...s, peep: Math.max(0, s.peep - 2) })),
  vary("vt+10", "Volume corrente +10%", "il volume corrente (+10%)", (s) => ({ ...s, vt: roundVt(s.vt * 1.1) })),
  vary("vt-10", "Volume corrente −10%", "il volume corrente (−10%)", (s) => ({ ...s, vt: roundVt(s.vt * 0.9) })),
  vary("fr+2", "Frequenza +2 atti/min", "la frequenza respiratoria (+2 atti/min)", (s) => ({ ...s, rr_set: s.rr_set + 2 })),
  vary("fr-2", "Frequenza −2 atti/min", "la frequenza respiratoria (−2 atti/min)", (s) => ({ ...s, rr_set: Math.max(1, s.rr_set - 2) })),
  {
    key: "personalizzata",
    name: "Strategia personalizzata",
    description: "Parte dalle impostazioni in vigore: ogni valore si modifica direttamente nella tabella.",
    build: (row, n) => repeat(n, currentSettings(row)),
  },
];

const presetByKey = (key?: string) => [REFERENCE, ...PRESETS].find((p) => p.key === key);

export function fromPreset(p: Preset, row: Row, n: number, name = p.name): ScenarioDef {
  return { id: newId(), name, description: p.description, steps: p.build(row, n), preset: p.key, reference: p === REFERENCE };
}

export function defaultScenarios(row: Row): ScenarioDef[] {
  return [fromPreset(REFERENCE, row, 1), fromPreset(PRESETS[0], row, 1)];
}

const sameSteps = (a: Step[], b: Step[]) => JSON.stringify(a) === JSON.stringify(b);

/**
 * La prima strategia è sempre il riferimento e tutte hanno lo stesso numero di controlli. Le predefinite non
 * modificate si ricostruiscono; le altre ripetono l'ultimo controllo o perdono gli ultimi.
 */
export function alignScenarios(list: ScenarioDef[], row: Row, previous?: Row): ScenarioDef[] {
  const found = list.find((s) => s.reference);
  const ref = found ?? fromPreset(REFERENCE, row, Math.max(1, ...list.map((s) => s.steps.length)));
  const n = ref.steps.length;
  const rest = list.filter((s) => s !== found);
  const aligned = rest.map((s) => {
    const steps = s.steps.map((st) => ({ ...st, gap_h: STEP_HOURS }));
    if (steps.length === n) return { ...s, steps };
    const p = presetByKey(s.preset);
    if (p && sameSteps(steps, p.build(previous ?? row, steps.length))) return { ...s, steps: p.build(row, n) };
    return { ...s, steps: Array.from({ length: n }, (_, k) => ({ ...steps[Math.min(k, steps.length - 1)] })) };
  });
  return [{ ...ref, name: REFERENCE.name, steps: REFERENCE.build(row, n) }, ...aligned];
}

export const SERIES_HEX = ["#6e6e6e", "#4F7A52", "#2a78d6", "#eda100"];
export const SERIES_LETTERS = ["A", "B", "C", "D"];