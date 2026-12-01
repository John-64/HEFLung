import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRightCircle, Plus, X } from "lucide-react";
import { useStore, type Observation } from "../lib/store";
import { digitsFor, fmt, fmtSigned, label, unit } from "../lib/format";
import { NumberInput } from "./NumberInput";

const SETTING_NAMES: Record<string, string> = { peep: "PEEP", vt: "Volume corrente", rr_set: "Frequenza respiratoria" };

function Field({ id, name, unitText, value, digits, onCommit }: {
  id: string; name: string; unitText: string; value: number; digits: number; onCommit: (v: number) => void;
}) {
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="mb-1.5 text-[13px] leading-snug text-ink-2">
        {name} <span className="whitespace-nowrap text-ink-3">({unitText})</span>
      </label>
      <NumberInput id={id} className="field py-2 text-left text-[18px] font-semibold" value={value} digits={digits}
        onCommit={onCommit} pencil />
    </div>
  );
}

/** Modulo di inserimento di un controllo reale. */
function ObservationForm() {
  const { meta, values, addObservation } = useStore();
  const defaults = useMemo(() => {
    if (!meta || !values) return null;
    return {
      gap_h: 4,
      peep: values.peep_prev, vt: values.vt_prev, rr_set: values.rr_set_prev,
      state: Object.fromEntries(meta.state.map((v) => [v, values[v]])),
    };
  }, [meta, values]);
  const [form, setForm] = useState(defaults);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cambiando lo stato attuale il modulo riparte dai suoi valori.
  useEffect(() => setForm(defaults), [defaults]);
  if (!meta || !form) return null;

  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await addObservation(form);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-[13.5px] font-semibold text-ink">Impostazioni applicate dall'ultimo controllo</p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field id="obs-gap" name="Tempo trascorso" unitText="h" value={form.gap_h} digits={1}
            onCommit={(v) => set({ gap_h: v })} />
          {(["peep", "vt", "rr_set"] as const).map((a) => (
            <Field key={a} id={`obs-${a}`} name={SETTING_NAMES[a]} unitText={unit(meta, `${a}_prev`)}
              value={form[a]} digits={digitsFor(`${a}_prev`)} onCommit={(v) => set({ [a]: v })} />
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-[13.5px] font-semibold text-ink">Misure respiratorie rilevate</p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
          {meta.state.map((v) => (
            <Field key={v} id={`obs-${v}`} name={label(meta, v)} unitText={unit(meta, v)} value={form.state[v]}
              digits={digitsFor(v)} onCommit={(x) => set({ state: { ...form.state, [v]: x } })} />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-dark" onClick={submit} disabled={busy}>
          <Plus size={15} aria-hidden /> Aggiungi misura reale
        </button>
        {error && <span className="text-[13px] text-warn-ink" role="alert">{error}</span>}
      </div>
    </div>
  );
}

/** Confronto tra misura reale e previsione per un controllo. */
function ObservationRow({ o }: { o: Observation }) {
  const { meta, removeObservation, adoptObservation } = useStore();
  if (!meta) return null;
  const cols = [...meta.state, "cdyn"];
  return (
    <li className="rounded-2xl bg-white/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-semibold text-ink">
          Controllo dopo {fmt(o.input.gap_h, "gap_h")} h
          <span className="ml-2 text-[12.5px] font-normal text-ink-3">
            PEEP {fmt(o.input.peep, "peep")}, Vt {fmt(o.input.vt, "vt")}, FR {fmt(o.input.rr_set, "rr_set")}
          </span>
          {o.warnings.length > 0 && (
            <AlertTriangle size={13} className="ml-2 inline text-warn-ink" aria-label="valori fuori dall'intervallo osservato"
              role="img" />
          )}
        </p>
        <div className="flex gap-2">
          <button className="btn-quiet py-1 text-[12.5px]" onClick={() => adoptObservation(o.id)}
            title="Il controllo diventa lo stato attuale e quello precedente diventa lo stato precedente">
            <ArrowRightCircle size={13} aria-hidden /> Usa come stato attuale
          </button>
          <button className="btn-quiet px-2.5 py-1" onClick={() => removeObservation(o.id)} aria-label="Rimuovi la misura">
            <X size={13} aria-hidden />
          </button>
        </div>
      </div>
      <table className="mt-3 w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12px] text-ink-3">
            <th className="py-1 font-normal">Variabile</th>
            <th className="py-1 text-right font-normal">Reale</th>
            <th className="py-1 text-right font-normal">Previsto</th>
            <th className="py-1 text-right font-normal">Scarto</th>
          </tr>
        </thead>
        <tbody>
          {cols.map((c) => (
            <tr key={c} className="border-t border-line">
              <td className="py-1.5 text-ink-2">{label(meta, c)} <span className="text-ink-3">({unit(meta, c)})</span></td>
              <td className="num py-1.5 text-right font-semibold text-ink">{fmt(o.measured[c], c)}</td>
              <td className="num py-1.5 text-right text-ink-2">{fmt(o.predicted[c], c)}</td>
              <td className="num py-1.5 text-right text-ink-2">{fmtSigned(o.measured[c] - o.predicted[c], c)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </li>
  );
}

/** Nuovi dati reali: confronto con la previsione e aggiornamento dello stato del paziente. */
export function RealMeasurements() {
  const { observations } = useStore();
  return (
    <div className="space-y-5">
      <ObservationForm />
      {observations.length > 0 && (
        <ul className="space-y-3" aria-label="Misure reali inserite">
          {observations.map((o) => <ObservationRow key={o.id} o={o} />)}
        </ul>
      )}
    </div>
  );
}
