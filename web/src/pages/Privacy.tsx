import { useEffect, useState, type ReactNode } from "react";
import { PageHeader } from "../components/PageHeader";
import { CsvTable } from "../components/CsvTable";
import { useStore } from "../lib/store";
import { api, type Results, type Table } from "../lib/api";
import { FederationSection } from "./privacy/FederationSection";
import { ProtocolSection } from "./privacy/ProtocolSection";
import { ModelSection } from "./privacy/ModelSection";

function Part({ id, title, children, intro }: { id: string; title: string; intro: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div>
        <h2 id={id} className="text-[24px] leading-tight font-normal text-ink">{title}</h2>
        <p className="mt-1 text-[14px] text-ink-2">{intro}</p>
      </div>
      {children}
    </section>
  );
}

// Come HEFLung protegge i dati: addestramento federato, inferenza cifrata e parametri CKKS.
export function PrivacyPage() {
  const { meta } = useStore();
  const [res, setRes] = useState<Results | null>(null);
  useEffect(() => {
    api.results().then(setRes).catch(() => setRes(null));
  }, []);
  const table = (k: string) => (res?.[k] ? <CsvTable name={k} table={res[k] as Table} /> : null);

  return (
    <div className="space-y-10">
      <PageHeader
        title="Privacy"
        subtitle="I dati dei pazienti non lasciano mai l'ospedale in chiaro, né durante l'addestramento del modello né durante il suo utilizzo."
      />

      <Part id="federato" title="Addestramento federato"
        intro="Il modello è addestrato senza riunire i dati in un unico posto: ogni ospedale addestra sui propri pazienti e invia al server solo i pesi aggiornati, cifrati con CKKS. Il server ne calcola la media direttamente sui cifrati, senza poterli leggere.">
        <FederationSection res={res} />
        {table("ckks_costs")}
      </Part>

      <Part id="inferenza" title="Inferenza cifrata"
        intro="Per ogni previsione l'ospedale cifra lo stato del paziente e lo invia al fornitore del modello, che valuta la rete sui cifrati e restituisce un risultato che solo l'ospedale può decifrare. Il server non vede né i dati, né la previsione, né i pesi, che custodisce solo cifrati.">
        <ProtocolSection />
        {table("inference_summary")}
        {table("inference_batches")}
      </Part>

      {meta && (
        <Part id="ckks" title="Modello e parametri CKKS"
          intro="La rete usa un'attivazione quadratica perché CKKS sa calcolare solo somme e prodotti. I parametri crittografici sono scelti per la profondità della rete e per l'ampiezza dei valori intermedi.">
          <ModelSection meta={meta} />
        </Part>
      )}
    </div>
  );
}
