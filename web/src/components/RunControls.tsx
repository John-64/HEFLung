import { ArrowRight, Check, Loader2, Lock, RotateCcw, XCircle } from "lucide-react";
import { useStore } from "../lib/store";
import { fmtSeconds } from "../lib/format";
import { runProgress } from "./EncryptedProgress";

const PHASE_TEXT: Record<string, string> = {
  "in coda": "In attesa di avvio",
  "generazione delle chiavi": "Generazione delle chiavi CKKS",
  "invio del contesto pubblico": "Invio del contesto pubblico al server",
  "standardizzazione e cifratura": "Cifratura dello stato del paziente",
  "invio dei cifrati": "Invio dei cifrati al server",
  "valutazione omomorfica sul server": "Il server calcola sui dati cifrati",
  "ricezione e decifratura": "Decifratura della risposta",
};

// Avvio del calcolo cifrato e avanzamento, in fondo alla scheda delle strategie.
export function RunControls() {
  const { meta, scenarios, run, runActive, runError, startEncrypted } = useStore();
  if (!meta) return null;
  const names = scenarios.map((s) => s.name.trim());
  const duplicate = new Set(names).size !== names.length || names.some((n) => !n);
  const steps = Math.max(...scenarios.map((s) => s.steps.length), 0);
  const blocked = !meta.client.ready
    ? "Generazione delle chiavi CKKS in corso…"
    : duplicate
      ? "Ogni strategia deve avere un nome diverso."
      : steps > meta.limits.max_encrypted_steps
        ? `Al massimo ${meta.limits.max_encrypted_steps} intervalli per strategia.`
        : null;
  const p = run ? runProgress(run) : 0;

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-ink">
            <Lock size={15} aria-hidden /> Calcolo cifrato con CKKS
          </p>
          <p className="mt-0.5 text-[13px] text-ink-3">
            Lo stato del paziente lascia l'ospedale solo cifrato: il server calcola la previsione senza poterla leggere.{" "}
            {steps} {steps === 1 ? "richiesta" : "richieste"} al server per {scenarios.length} {scenarios.length === 1 ? "strategia" : "strategie"}.
          </p>
        </div>
        <button className="btn-run group" disabled={runActive || !!blocked} onClick={() => void startEncrypted()}>
          {runActive ? <Loader2 size={17} className="animate-spin" aria-hidden /> : run ? <RotateCcw size={17} aria-hidden /> : <Lock size={17} aria-hidden />}
          {runActive ? "Calcolo in corso…" : run ? "Ripeti il calcolo cifrato" : "Avvia il calcolo cifrato"}
          {!runActive && <ArrowRight size={17} className="transition-transform duration-200 group-hover:translate-x-1" aria-hidden />}
        </button>
      </div>
      {blocked && <p className="mt-2 text-[12.5px] text-ink-2">{blocked}</p>}
      {runError && <p className="mt-2 text-[13px] text-critical">{runError}</p>}

      {run && (
        <div className="mt-3 rounded-2xl bg-white/70 p-3.5" aria-live="polite">
          <p className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
            {runActive && <Loader2 size={15} className="animate-spin" aria-hidden />}
            {run.status === "completata" && <Check size={15} aria-hidden />}
            {run.status === "errore" && <XCircle size={15} aria-hidden />}
            {run.status === "completata"
              ? `Completato in ${fmtSeconds(run.elapsed_s)}`
              : run.status === "errore"
                ? "Calcolo interrotto"
                : `Intervallo ${Math.max(run.step, 1)} di ${run.n_steps}`}
            {runActive && <span className="font-normal text-ink-2">· {PHASE_TEXT[run.phase] ?? run.phase}</span>}
          </p>
          {run.error && <p className="mt-1 text-[12.5px] text-critical">{run.error}</p>}
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-pleura" role="progressbar" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={Math.round(p * 100)} aria-label="Avanzamento del calcolo cifrato">
            <div className="h-full rounded-full bg-night transition-[width] duration-500" style={{ width: `${p * 100}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
