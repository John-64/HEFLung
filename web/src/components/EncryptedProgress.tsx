import { Check, Loader2, XCircle } from "lucide-react";
import type { EncryptedRun } from "../lib/api";
import { fmtSeconds } from "../lib/format";

// Fasi del protocollo per ciascun passo.
const PHASES = [
  { key: "standardizzazione e cifratura", who: "ospedale", text: "Standardizza gli ingressi e li cifra per colonne" },
  { key: "invio dei cifrati", who: "rete", text: "Invia i cifrati al fornitore del modello" },
  { key: "valutazione omomorfica sul server", who: "server", text: "Il server valuta fθ sui cifrati" },
  { key: "ricezione e decifratura", who: "ospedale", text: "Riceve le uscite cifrate, decifra e somma sₖ" },
];

export function runProgress(run: EncryptedRun): number {
  if (run.status === "completata") return 1;
  const done = run.steps.length;
  const frac = run.server && run.phase === "valutazione omomorfica sul server" && run.server.total
    ? run.server.done / run.server.total
    : run.phase === "ricezione e decifratura" ? 1 : 0;
  return Math.min(1, (done + frac * 0.98) / Math.max(run.n_steps, 1));
}

function eta(run: EncryptedRun): number | null {
  const s = run.server;
  if (!s || !s.total || !s.elapsed_s || s.done / s.total < 0.03 || run.phase !== "valutazione omomorfica sul server") return null;
  const perStep = (s.elapsed_s / s.done) * s.total;
  const remainingThis = perStep - s.elapsed_s;
  return remainingThis + perStep * (run.n_steps - run.step);
}

export function EncryptedProgress({ run }: { run: EncryptedRun }) {
  const active = run.status === "in corso" || run.status === "in coda";
  const p = runProgress(run);
  const phaseIdx = PHASES.findIndex((ph) => ph.key === run.phase);
  const remaining = eta(run);

  return (
    <div className="card px-4 py-3" aria-live="polite">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="flex items-center gap-2 text-[14px] font-bold text-ink">
          {active && <Loader2 size={15} className="animate-spin" aria-hidden />}
          {run.status === "completata" && <Check size={15} aria-hidden />}
          {run.status === "errore" && <XCircle size={15} aria-hidden />}
          {run.status === "completata"
            ? "Simulazione cifrata completata"
            : run.status === "errore"
              ? "Simulazione cifrata interrotta"
              : `Intervallo ${Math.max(run.step, 1)} di ${run.n_steps}`}
        </span>
        <span className="text-[13px] text-ink-2">
          {active ? run.phase : `${run.scenarios.length} ${run.scenarios.length === 1 ? "strategia" : "strategie"} nello stesso batch`}
          {active && run.setup && run.phase === "cifratura e invio del modello" && ` (una tantum, ${Math.round((run.setup.done / Math.max(run.setup.total, 1)) * 100)}%)`} · {fmtSeconds(run.elapsed_s)}
          {remaining !== null && ` · circa ${fmtSeconds(remaining)} rimanenti`}
        </span>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[#d6d7d4]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)} aria-label="Avanzamento della simulazione cifrata">
        <div className="h-full rounded-full bg-[#1c1c1c] transition-[width] duration-500" style={{ width: `${p * 100}%` }} />
      </div>
      {run.error && <p className="mt-2 text-[13.5px] text-critical">{run.error}</p>}
      {active && (
        <ol className="mt-3 grid gap-2 sm:grid-cols-4">
          {PHASES.map((ph, i) => {
            const state = i < phaseIdx ? "done" : i === phaseIdx ? "now" : "next";
            return (
              <li
                key={ph.key}
                className={`rounded-md border px-3 py-2 text-[13px] leading-snug ${
                  state === "now" ? "border-ink bg-panel text-ink" : state === "done" ? "border-transparent text-ink-2" : "border-transparent text-ink-3"
                }`}
              >
                <span className="mb-0.5 block text-[12px] text-ink-3">
                  {i + 1}. {ph.who === "server" ? "Server del fornitore" : ph.who === "rete" ? "Rete" : "Ospedale"}
                </span>
                {ph.text}
                {state === "now" && ph.key === "valutazione omomorfica sul server" && run.server && (
                  <span className="mt-1 block text-[12px] text-ink-2 num">
                    {run.server.stage} · {Math.round((run.server.done / Math.max(run.server.total, 1)) * 100)}%
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
