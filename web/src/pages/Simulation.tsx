import { useStore } from "../lib/store";
import { PageHeader } from "../components/PageHeader";
import { TwinCard } from "../components/TwinCard";
import { StrategiesCard } from "../components/StrategiesCard";
import { TrendCard } from "../components/TrendCard";
import { TrajectoryTable } from "../components/TrajectoryTable";
import { Warnings } from "../components/Warnings";

export function SimulationPage() {
  const { meta, metaError, values, run, runActive, stale, observations } = useStore();
  if (metaError && !meta) return <BackendDown message={metaError} />;
  if (!meta || !values) return <p className="p-6 text-ink-2">Caricamento degli artefatti…</p>;

  const hasData = !!run && run.steps.length > 0;

  return (
    <div>
      <PageHeader
        title="Simulazione"
        subtitle="Prevede come evolve la condizione respiratoria del paziente al variare delle strategie ventilatorie, senza mai esporre i dati clinici in chiaro."
      />

      {(stale || (hasData && runActive)) && (
        <p className="card mb-5 px-5 py-3 text-[13.5px] text-ink-2">
          {stale
            ? "Paziente o strategie sono cambiati dopo l'ultimo calcolo: le previsioni mostrate si riferiscono alla configurazione precedente."
            : `Previsioni parziali: ${run!.steps.length} di ${run!.n_steps} intervalli calcolati.`}
        </p>
      )}

      <div className="grid grid-cols-12 gap-5">
        <TwinCard />

        <div className="col-span-12">
          <StrategiesCard />
        </div>
        <div className="col-span-12">
          <TrendCard
            meta={meta}
            records={hasData ? run.records : []}
            scenarios={hasData ? run.scenarios : []}
            observed={hasData && !stale ? observations : undefined}
            empty={hasData ? undefined : runActive
              ? "Il primo intervallo è in calcolo sul server: le traiettorie compaiono qui man mano che arrivano."
              : "Avviare il calcolo cifrato per vedere come evolve il paziente con ciascuna strategia."}
          />
        </div>

        {hasData && (
          <div className="col-span-12 space-y-5">
            <Warnings meta={meta} warnings={run.warnings} />
            <TrajectoryTable meta={meta} records={run.records} scenarios={run.scenarios} warnings={run.warnings} filename="traiettoria_cifrata" />
          </div>
        )}
      </div>
    </div>
  );
}

function BackendDown({ message }: { message: string }) {
  return (
    <div className="card mx-auto mt-10 max-w-[640px] p-6">
      <h2 className="section-title">Backend dell'ospedale non raggiungibile</h2>
      <p className="mt-2 text-[14.5px] text-ink-2">
        L'interfaccia riprova ogni due secondi. Avviare i servizi con <code className="font-mono">./run.sh</code>.
      </p>
      <p className="mt-3 text-[13px] text-ink-3">Dettaglio: {message}</p>
    </div>
  );
}
