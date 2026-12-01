// Client HTTP verso l'ospedale: l'interfaccia non parla mai direttamente con il server del fornitore.

export type Range = { p01: number; p50?: number; p99: number };
export type Variable = { label: string; short: string; unit: string; range?: Range; binary: boolean };
export type Row = Record<string, number>;

export type Meta = {
  features: string[];
  state: string[];
  actions: string[];
  targets: string[];
  groups: Record<string, string[]>;
  variables: Record<string, Variable>;
  demo_patients: Record<string, Row>;
  model: { source_model: string; widths: number[]; n_params: number; encrypted_weights?: boolean; residual?: string };
  ckks: Record<string, unknown> & {
    poly_modulus_degree: number;
    coeff_mod_bit_sizes: number[];
    global_scale_bits: number;
    slots?: number;
  };
  packing?: string;
  intermediate_max_abs: Record<string, number>;
  checks: { verifica: string; esito: boolean; dettaglio: string }[];
  limits: {
    min_gap_h: number;
    max_gap_h: number;
    max_scenarios: number;
    max_encrypted_steps: number;
    estimated_step_s: number;
  };
  client: { ready: boolean; error: string | null };
};

export type Step = { peep: number; vt: number; rr_set: number; gap_h: number };
export type ScenarioDef = {
  id: string;
  name: string;
  description?: string;
  steps: Step[];
  /** Strategia di riferimento ("Impostazioni invariate"). */
  reference?: boolean;
  /** Strategia predefinita di origine. */
  preset?: string;
};

export type RangeWarning = {
  column: string;
  value: number;
  p01: number;
  p50?: number;
  p99: number;
  direction: "sotto" | "sopra";
  context: string;
  scenario?: string;
  step?: number;
  predicted?: boolean;
};

export type SimRecord = { scenario: string; step: number; hours: number } & Record<string, number | string>;

export type StepMetrics = {
  step: number;
  transitions: number;
  encrypt_s: number;
  ciphertexts_in: number;
  upload_bytes: number;
  plain_bytes: number;
  preview_in: string;
  sha256_in: string;
  upload_s: number;
  server_eval_s: number;
  download_bytes: number;
  ciphertexts_out: number;
  preview_out: string;
  decrypt_s: number;
  total_s: number;
  max_abs_err_std: number;
  mean_abs_err_std: number;
  comparison: ({ scenario: string } & Record<string, { cifrato: number; chiaro: number } | string>)[];
};

export type EncryptedRun = {
  id: string;
  status: "in coda" | "in corso" | "completata" | "errore";
  phase: string;
  step: number;
  n_steps: number;
  scenarios: string[];
  steps: StepMetrics[];
  records: SimRecord[];
  server: { done: number; total: number; stage: string; elapsed_s: number | null } | null;
  setup: { done: number; total: number } | null;
  model: { units: number; ciphertexts: number; bytes: number; encrypt_s: number; upload_s: number } | null;
  context: { bytes: number; upload_s: number; secret_key: boolean; sha256: string; context_id: string } | null;
  error: string | null;
  elapsed_s: number;
  warnings: RangeWarning[];
};

export type AuditEntry = {
  time: string;
  kind: string;
  bytes: number;
  sha256: string;
  preview_hex: string;
  ciphertexts?: number;
  total_bytes?: number;
  eval_s?: number;
  context_id?: string;
  secret_key?: boolean;
};

export type ModelStatus = {
  state: "attesa" | "da_caricare" | "caricamento" | "incompleto" | "caricato" | "sconosciuto";
  done: number;
  total: number;
};

export type ServerView = {
  reachable: boolean;
  model?: ModelStatus | null;
  url: string;
  error?: string;
  health: null | {
    status: string;
    model: { source_model: string; widths: number[]; n_params: number; units_per_evaluation: number };
    evaluations_running: number;
    contexts_loaded: number;
  };
  audit: AuditEntry[];
};

export type ObservationIn = { peep: number; vt: number; rr_set: number; gap_h: number; state: Row };
export type ObservationOut = { row: Row; measured: Row; predicted: Row; warnings: RangeWarning[] };

export type Table = { columns: string[]; rows: string[][] };
export type Results = { available: string[]; missing: string[]; folder: string } & Record<string, unknown>;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!resp.ok) {
    let detail = `${resp.status} ${resp.statusText}`;
    try {
      const body = await resp.json();
      if (typeof body.detail === "string") detail = body.detail;
      else if (Array.isArray(body.detail)) detail = body.detail.map((d: { msg: string }) => d.msg).join("; ");
    } catch {
      /* risposta non JSON */
    }
    throw new Error(detail);
  }
  return resp.json() as Promise<T>;
}

const body = (start: Row, scenarios: ScenarioDef[]) =>
  JSON.stringify({ start, scenarios: scenarios.map(({ name, steps }) => ({ name, steps })) });

export const api = {
  meta: () => request<Meta>("/api/meta"),
  prepare: (values: Row) =>
    request<{ row: Row; warnings: RangeWarning[] }>("/api/patient/prepare", {
      method: "POST",
      body: JSON.stringify({ values }),
    }),
  observe: (start: Row, o: ObservationIn) =>
    request<ObservationOut>("/api/patient/observe", { method: "POST", body: JSON.stringify({ start, ...o }) }),
  startEncrypted: (start: Row, scenarios: ScenarioDef[]) =>
    request<{ run_id: string }>("/api/encrypted-runs", { method: "POST", body: body(start, scenarios) }),
  encrypted: (id: string) => request<EncryptedRun>(`/api/encrypted-runs/${id}`),
  server: () => request<ServerView>("/api/server"),
  results: () => request<Results>("/api/results"),
};
