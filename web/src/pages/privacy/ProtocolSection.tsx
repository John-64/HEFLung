import { useState } from "react";
import { Building2, KeyRound, Server, ShieldCheck } from "lucide-react";
import { useStore } from "../../lib/store";
import type { EncryptedRun, Meta, ServerView, StepMetrics } from "../../lib/api";
import { EncryptedProgress } from "../../components/EncryptedProgress";
import { SERIES_HEX, fmt, fmtBytes, fmtSci, fmtSeconds, label, unit } from "../../lib/format";

// Inferenza cifrata: ruoli, avanzamento, costi, verifica di correttezza e registro del server.
export function ProtocolSection() {
  const { meta, run, runError, server } = useStore();
  if (!meta) return null;
  const last = run?.steps[run.steps.length - 1];

  return (
    <div className="space-y-5">
      <Parties meta={meta} run={run} last={last} server={server} />

      {runError && <p className="card px-4 py-3 text-[14px] text-critical">{runError}</p>}
      {run && <EncryptedProgress run={run} />}

      {run && run.steps.length > 0 && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <StepCosts steps={run.steps} />
          <Comparison meta={meta} run={run} />
        </div>
      )}

      <ServerLog server={server} />
    </div>
  );
}

function Parties({ meta, run, last, server }: { meta: Meta; run: EncryptedRun | null; last?: StepMetrics; server: ServerView | null }) {
  const nIn = meta.features.length, nOut = meta.targets.length;
  const messages = [
    {
      dir: "→",
      title: "Contesto pubblico",
      detail: "chiavi di rilinearizzazione, nessuna chiave segreta",
      size: run?.context ? fmtBytes(run.context.bytes) : "una volta per sessione",
    },
    {
      dir: "→",
      title: "Modello cifrato",
      detail: "un cifrato per peso e per bias, caricato una sola volta per chiave",
      size: run?.model ? fmtBytes(run.model.bytes) : "già caricato o al primo calcolo",
    },
    {
      dir: "→",
      title: `${nIn} cifrati in ingresso`,
      detail: "un ingresso standardizzato per cifrato, una transizione per slot",
      size: last ? fmtBytes(last.upload_bytes) : "dopo il calcolo",
    },
    {
      dir: "←",
      title: `${nOut} cifrati in uscita`,
      detail: "Enc(fθ(x)), una variabile di stato per cifrato",
      size: last ? fmtBytes(last.download_bytes) : "dopo il calcolo",
    },
  ];
  return (
    <section className="grid gap-0 overflow-hidden card lg:grid-cols-[1fr_1.15fr_1fr]" aria-label="Ruoli del protocollo">
      <div className="border-b border-line p-5 lg:border-r lg:border-b-0">
        <p className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <Building2 size={17} aria-hidden /> Ospedale · client
        </p>
        <ul className="mt-3 space-y-2 text-[14px] text-ink-2">
          <li>Dati del paziente in unità fisiche</li>
          <li>Pesi del modello, da cifrare per il server</li>
          <li className="flex items-center gap-2">
            <KeyRound size={14} className="text-ink" aria-hidden /> Chiave segreta CKKS (N = {meta.ckks.poly_modulus_degree.toLocaleString("it-IT")})
          </li>
          <li>Standardizzazione, cifratura, decifratura</li>
          <li>Connessione residua e indici derivati</li>
        </ul>
      </div>
      <div className="border-b border-line bg-white/40 p-5 lg:border-r lg:border-b-0">
        <p className="text-[13px] text-ink-3">Cosa attraversa la rete</p>
        <ul className="mt-2 space-y-2.5">
          {messages.map((m) => (
            <li key={m.title} className="flex gap-3">
              <span className="mt-0.5 w-5 shrink-0 text-center font-mono text-[15px] text-ink" aria-hidden>{m.dir}</span>
              <span className="flex-1 text-[14px] leading-snug">
                <span className="text-ink">{m.title}</span>
                <span className="block text-[12.5px] text-ink-3">{m.detail}</span>
              </span>
              <span className="num shrink-0 text-[13px] text-ink-2">{m.size}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="p-5">
        <p className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <Server size={17} aria-hidden /> Fornitore del modello · server
        </p>
        <ul className="mt-3 space-y-2 text-[14px] text-ink-2">
          <li>Pesi solo cifrati: {meta.model.widths.join(" → ")}</li>
          <li>Contesto pubblico, senza chiave segreta</li>
          <li>Strati lineari come prodotti tra cifrati e somme; attivazioni con .square()</li>
          <li className="flex items-center gap-2">
            <span className={`size-2 rounded-full ${server?.reachable ? "bg-ink" : "bg-critical"}`} aria-hidden />
            {server ? (server.reachable ? `In linea su ${server.url}` : `Non raggiungibile su ${server.url}`) : "Verifica in corso…"}
          </li>
        </ul>
      </div>
    </section>
  );
}

function StepCosts({ steps }: { steps: StepMetrics[] }) {
  const rows: { label: string; get: (s: StepMetrics) => string }[] = [
    { label: "Strategie nello stesso batch", get: (s) => String(s.transitions) },
    { label: "Cifratura (ospedale)", get: (s) => fmtSeconds(s.encrypt_s) },
    { label: "Upload dei cifrati", get: (s) => `${fmtBytes(s.upload_bytes)} (in chiaro ${fmtBytes(s.plain_bytes)})` },
    { label: "Valutazione omomorfica (server)", get: (s) => fmtSeconds(s.server_eval_s) },
    { label: "Download delle uscite", get: (s) => fmtBytes(s.download_bytes) },
    { label: "Decifratura (ospedale)", get: (s) => fmtSeconds(s.decrypt_s) },
    { label: "Scarto dal controllo locale (z)", get: (s) => fmtSci(s.max_abs_err_std) },
  ];
  return (
    <section className="card" aria-label="Costi per passo">
      <h2 className="border-b border-line px-5 py-4 text-[15px] font-bold">Costi di ogni intervallo cifrato</h2>
      <div className="overflow-x-auto pb-3">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="text-right text-[12px] text-ink-2">
              <th className="px-5 py-2 text-left font-semibold">Misura</th>
              {steps.map((s) => (
                <th key={s.step} className="px-4 py-2 font-semibold">Intervallo {s.step}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-line/70">
                <td className="px-5 py-1.5 text-ink-3">{r.label}</td>
                {steps.map((s) => (
                  <td key={s.step} className="num px-4 py-1.5 text-right text-ink-3">{r.get(s)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Comparison({ meta, run }: { meta: Meta; run: EncryptedRun }) {
  const [stepIdx, setStepIdx] = useState(run.steps.length - 1);
  const idx = Math.min(stepIdx, run.steps.length - 1);
  const s = run.steps[idx];
  return (
    <section className="card" aria-label="Confronto tra inferenza cifrata e in chiaro">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-[15px] font-bold">Verifica di correttezza</h2>
          <p className="text-[13px] text-ink-2">
            Previsione decifrata confrontata con un calcolo di controllo che l'ospedale esegue in locale sugli stessi ingressi.
          </p>
        </div>
        {run.steps.length > 1 && (
          <select className="ml-auto rounded-full border border-line bg-white px-3 py-1 text-[13px]" value={idx} onChange={(e) => setStepIdx(Number(e.target.value))} aria-label="Passo">
            {run.steps.map((x, i) => (
              <option key={x.step} value={i}>Intervallo {x.step}</option>
            ))}
          </select>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-[13.5px]">
          <thead>
            <tr className="text-right text-[12px] text-ink-2">
              <th className="px-5 py-2 text-left font-semibold">Variabile</th>
              <th className="px-3 py-2 text-left font-semibold">Strategia</th>
              <th className="px-3 py-2 font-semibold">Cifrato</th>
              <th className="px-3 py-2 font-semibold">Controllo locale</th>
              <th className="px-5 py-2 font-semibold">Scarto</th>
            </tr>
          </thead>
          <tbody>
            {meta.state.flatMap((v) =>
              s.comparison.map((c, i) => {
                const pair = c[v] as { cifrato: number; chiaro: number };
                return (
                  <tr key={`${v}-${c.scenario}`} className={`${i === 0 ? "border-t border-line" : ""}`}>
                    <td className="px-5 py-1 text-ink-3">{i === 0 ? `${label(meta, v, true)} (${unit(meta, v)})` : ""}</td>
                    <td className="px-3 py-1">
                      <span className="flex items-center gap-2 text-ink-3">
                        <span className="size-2 rounded-full" style={{ background: SERIES_HEX[run.scenarios.indexOf(c.scenario)] }} aria-hidden />
                        {c.scenario}
                      </span>
                    </td>
                    <td className="num px-3 py-1 text-right text-ink-3">{fmt(pair.cifrato, undefined, 4)}</td>
                    <td className="num px-3 py-1 text-right text-ink-3">{fmt(pair.chiaro, undefined, 4)}</td>
                    <td className="num px-5 py-1 text-right text-ink">{fmtSci(Math.abs(pair.cifrato - pair.chiaro))}</td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-5 py-2.5 text-[13px] text-ink-2">
        Scarto massimo su f<sub>θ</sub> in unità standardizzate: <span className="num text-ink">{fmtSci(s.max_abs_err_std)}</span>,
        medio <span className="num text-ink">{fmtSci(s.mean_abs_err_std)}</span> (atteso circa 10⁻⁴).
      </p>
    </section>
  );
}

function ServerLog({ server }: { server: ServerView | null }) {
  return (
    <section className="card" aria-label="Cosa vede il server">
      <div className="flex flex-wrap items-baseline gap-3 border-b border-line px-5 py-4">
        <h2 className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <ShieldCheck size={16} aria-hidden /> Cosa vede il server
        </h2>
        <p className="text-[13px] text-ink-2">
          Registro tenuto dal server stesso: dimensioni, impronte SHA-256 e i primi byte di ciò che riceve e invia.
        </p>
      </div>
      {!server?.reachable ? (
        <p className="px-5 py-4 text-[14px] text-ink-2">
          {server ? `Server non raggiungibile (${server.url}). Avviarlo con ./run.sh.` : "Lettura del registro…"}
        </p>
      ) : server.audit.length === 0 ? (
        <p className="px-5 py-4 text-[14px] text-ink-2">Il server non ha ancora ricevuto nulla in questa sessione.</p>
      ) : (
        <ul className="divide-y divide-line/70">
          {server.audit.map((e, i) => (
            <li key={i} className="grid gap-x-5 gap-y-1 px-5 py-3 md:grid-cols-[210px_minmax(0,1fr)]">
              <div className="text-[13.5px]">
                <p className="text-ink">{e.kind}</p>
                <p className="num text-[12.5px] text-ink-3">
                  {new Date(e.time).toLocaleTimeString("it-IT")} · {fmtBytes(e.total_bytes ?? e.bytes)}
                  {e.ciphertexts ? ` · ${e.ciphertexts} cifrati` : ""}
                  {e.eval_s ? ` · ${fmtSeconds(e.eval_s)}` : ""}
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[12.5px] leading-relaxed break-all text-ink-2">
                  {e.preview_hex ? e.preview_hex.match(/.{1,8}/g)?.join(" ") : "—"}
                  {e.preview_hex && <span className="text-ink-3"> …</span>}
                </p>
                <p className="mt-0.5 text-[12px] text-ink-3">
                  SHA-256 {e.sha256}
                  {e.ciphertexts ? " (primo cifrato)" : ""}
                  {e.secret_key === false ? " · chiave segreta assente" : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
