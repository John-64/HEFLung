import { Check, Pencil, RotateCcw, Save } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { DEFAULT_DISPLAY_NAME, useStore } from "../lib/store";
import { PageHeader } from "../components/PageHeader";
import { DemographicsForm, DerivedIndices, MeasuresGauges, VentilatorForm } from "../components/PatientParts";
import { RealMeasurements } from "../components/RealMeasurements";
import { Warnings } from "../components/Warnings";
import { fmt, unit } from "../lib/format";

// Nome del paziente, modificabile direttamente nel titolo.
function EditableName() {
  const { displayName, setDisplayName } = useStore();
  const [draft, setDraft] = useState(displayName);
  useEffect(() => setDraft(displayName), [displayName]);
  const commit = () => {
    const next = draft.trim() || DEFAULT_DISPLAY_NAME;
    setDraft(next);
    setDisplayName(next);
  };
  return (
    // Il testo invisibile dà al campo la larghezza del nome.
    <span className="group relative -ml-1.5 inline-grid align-baseline">
      <span className="invisible col-start-1 row-start-1 border border-transparent px-1.5 whitespace-pre" aria-hidden>{draft || " "}</span>
      <input
        aria-label="Nome del paziente"
        title="Fare clic per modificare il nome"
        maxLength={40}
        size={1}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(displayName);
            window.setTimeout(() => (e.target as HTMLInputElement).blur(), 0);
          }
        }}
        className="col-start-1 row-start-1 w-full min-w-0 cursor-text rounded-xl border border-transparent bg-transparent px-1.5 outline-none transition-colors hover:border-line-strong hover:bg-white/50 focus:border-ink focus:bg-white/80 focus:ring-3 focus:ring-ink/10"
      />
      <Pencil size={18} aria-hidden
        className="pointer-events-none absolute top-1/2 -right-7 -translate-y-1/2 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-0" />
    </span>
  );
}

// Salvataggio dello stato di partenza.
function SaveButton() {
  const { dirty, savedAt, save } = useStore();
  // Ctrl+S / Cmd+S.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        window.setTimeout(save, 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);
  if (!dirty)
    return (
      <span className="flex items-center gap-1.5 px-3 py-2 text-[13.5px] text-ink-2" role="status">
        <Check size={15} aria-hidden />
        {savedAt ? `Salvato alle ${new Date(savedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}` : "Nessuna modifica"}
      </span>
    );
  return (
    <button className="btn-quiet px-5 py-2.5" onClick={save} title="Salva lo stato di partenza (Ctrl+S)">
      <Save size={15} aria-hidden /> Salva
    </button>
  );
}

// Colonne della tabella dei profili.
const PROFILE_GRID =
  "grid w-full items-center justify-items-start gap-x-4 px-3 3xl:gap-x-8 grid-cols-[minmax(0,1fr)_repeat(3,52px)] sm:grid-cols-[minmax(0,1fr)_52px_60px_repeat(3,52px)] 3xl:grid-cols-[minmax(0,1fr)_56px_64px_100px_100px_132px]";

function Stat({ value, unit, unitInHeader, className = "" }: { value: string; unit?: string; unitInHeader?: boolean; className?: string }) {
  return (
    <span className={`num whitespace-nowrap ${className}`}>
      <span className="text-[15px] font-medium text-ink">{value}</span>
      {unit && (
        <span className={`ml-1 text-[13px] font-light text-ink-3 ${unitInHeader ? "hidden 3xl:inline" : ""}`}>{unit}</span>
      )}
    </span>
  );
}

function ColLabel({ name, unit }: { name: string; unit: string }) {
  return (
    <span className="whitespace-nowrap">
      {name}
      <span className="block text-[11px] font-light text-ink-3 3xl:hidden">{unit}</span>
    </span>
  );
}

function CardHead({ id, title, children, action }: { id: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 id={id} className="card-title">{title}</h2>
        {children && <p className="mt-0.5 text-[13px] text-ink-3">{children}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PatientPage() {
  const { meta, metaError, values, patientName, edited, selectPatient, resetValues, startWarnings } = useStore();
  if (metaError && !meta) return <p className="card p-6 text-ink-2">Backend dell'ospedale non raggiungibile: avviare i servizi con ./run.sh.</p>;
  if (!meta || !values) return <p className="p-6 text-ink-2">Caricamento degli artefatti…</p>;
  const profiles = Object.entries(meta.demo_patients);

  return (
    <div className="space-y-5">
      <PageHeader
        title={<>Bentornato, <EditableName /></>}
        subtitle="Parametri clinici rilevati all'ultimo controllo e impostazioni ventilatorie correnti."
      >
        <SaveButton />
      </PageHeader>

      <div className="grid grid-cols-12 gap-5">
        <section className="card col-span-12 flex flex-col p-5 xl:col-span-7" aria-labelledby="profili">
          <CardHead
            id="profili"
            title="Profilo di partenza"
            action={
              edited && (
                <button className="btn-quiet py-1 text-[12.5px]" onClick={resetValues}>
                  <RotateCcw size={13} aria-hidden /> Ripristina il profilo
                </button>
              )
            }
          >
            Pazienti sintetici costruiti da mediane aggregate del training set.
          </CardHead>
          <div className={`${PROFILE_GRID} items-end border-b border-line pb-2 text-[12px] text-ink-3`} aria-hidden>
            <span>Profilo</span>
            <span className="hidden sm:block">Sesso</span>
            <span className="hidden sm:block">Età</span>
            <ColLabel name="PIP" unit={unit(meta, "pip")} />
            <ColLabel name="PEEP" unit={unit(meta, "peep_prev")} />
            <ColLabel name="Cdyn" unit={unit(meta, "cdyn")} />
          </div>
          <div className="flex flex-1 flex-col" role="radiogroup" aria-labelledby="profili">
            {profiles.map(([name, p]) => {
              const active = name === patientName;
              return (
                <button
                  key={name}
                  role="radio"
                  aria-checked={active}
                  onClick={() => !active && selectPatient(name)}
                  className={`${PROFILE_GRID} group flex-1 border-b border-line py-2.5 text-left transition-colors last:border-b-0 hover:border-transparent hover:bg-white/30 focus-visible:bg-white/80 ${
                    active ? "cursor-default" : ""
                  }`}
                >
                  <span
                    className={`inline-block text-center rounded-2xl px-3.5 py-1.5 text-[13.5px] leading-tight transition-colors w-40 max-w-full ${
                      active && !edited
                        ? "bg-night font-medium text-white"
                        : "bg-white text-ink ring-1 ring-line group-hover:ring-line-strong"
                    }`}
                  >
                    {name}
                  </span>
                  <Stat className="hidden sm:inline" value={p.is_male >= 0.5 ? "Uomo" : "Donna"} />
                  <Stat className="hidden sm:inline" value={fmt(p.age, "age")} unit="anni" />
                  <Stat value={fmt(p.pip, "pip")} unit={unit(meta, "pip")} unitInHeader />
                  <Stat value={fmt(p.peep_prev, "peep")} unit={unit(meta, "peep_prev")} unitInHeader />
                  <Stat value={fmt(p.cdyn, "cdyn")} unit={unit(meta, "cdyn")} unitInHeader />
                </button>
              );
            })}
          </div>
        </section>

        <section className="card col-span-12 p-5 xl:col-span-5" aria-labelledby="anagrafica">
          <CardHead id="anagrafica" title="Dati del paziente">
            Contesto usato dal modello. In assenza di un controllo precedente, lo stato precedente coincide con quello attuale.
          </CardHead>
          <DemographicsForm />
        </section>
      </div>

      <section className="card p-5" aria-labelledby="misure">
        <CardHead id="misure" title="Misure respiratorie dell'ultimo controllo">
          Stato attuale del paziente, cioè il punto da cui parte ogni previsione. L'arco indica la posizione del valore
          nell'intervallo osservato nel training set (percentili 1 e 99).
        </CardHead>
        <MeasuresGauges />
      </section>

      <div className="grid grid-cols-12 gap-5">
        <section className="card col-span-12 p-5" aria-labelledby="ventilatore">
          <CardHead id="ventilatore" title="Ventilatore in vigore">
            Impostazioni applicate al controllo attuale: sono il punto di partenza di ogni strategia.
          </CardHead>
          <VentilatorForm />
        </section>

        <section className="card col-span-12 p-5" aria-labelledby="indici">
          <CardHead id="indici" title="Indici derivati">
            Calcolati dall'ospedale a partire dai valori inseriti: non si modificano direttamente.
          </CardHead>
          <DerivedIndices />
        </section>
      </div>

      <section className="card p-5" aria-labelledby="reale">
        <CardHead id="reale" title="Nuovo controllo reale">
          Inserire le misure rilevate dopo un intervallo con le impostazioni applicate. Sono confrontate con la previsione
          del modello e si mostrano nei grafici della simulazione; con «Usa come stato attuale» diventano il nuovo punto
          di partenza.
        </CardHead>
        <RealMeasurements />
      </section>

      {startWarnings.length > 0 && <Warnings meta={meta} warnings={startWarnings} />}
    </div>
  );
}
