import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type EncryptedRun, type Meta, type ObservationIn, type ObservationOut, type RangeWarning, type Row, type ScenarioDef, type ServerView } from "./api";
import { alignScenarios, defaultScenarios, newId, heightFromPbw, HEIGHT_LIMITS, pbwFromHeight } from "./format";

/** Controllo reale confrontato con la previsione del modello a partire dallo stato `base`. */
export type Observation = ObservationOut & { id: string; base: string; input: ObservationIn };

type Store = {
  meta: Meta | null;
  metaError: string | null;
  patientName: string | null;
  edited: boolean;
  values: Row | null;
  prepared: Row | null;
  startWarnings: RangeWarning[];
  scenarios: ScenarioDef[];
  run: EncryptedRun | null;
  runError: string | null;
  runActive: boolean;
  /** I risultati si riferiscono a un paziente o a strategie diversi da quelli attuali. */
  stale: boolean;
  server: ServerView | null;
  selectPatient: (name: string) => void;
  resetValues: () => void;
  setValue: (col: string, value: number) => void;
  /** Imposta l'altezza e ricalcola il peso ideale. */
  setHeight: (cm: number) => void;
  setScenarios: (s: ScenarioDef[]) => void;
  /** Nome mostrato del paziente, mai vuoto. */
  displayName: string;
  setDisplayName: (name: string) => void;
  dirty: boolean;
  savedAt: string | null;
  /** Salva nel browser lo stato di partenza. */
  save: () => void;
  startEncrypted: () => Promise<void>;
  /** Misure reali riferite allo stato attuale del paziente. */
  observations: Observation[];
  addObservation: (o: ObservationIn) => Promise<void>;
  removeObservation: (id: string) => void;
  /** Il controllo reale diventa lo stato attuale; il precedente diventa lo stato precedente. */
  adoptObservation: (id: string) => void;
};

const Ctx = createContext<Store | null>(null);

const SAVE_KEY = "heflung:stato-di-partenza";
export const DEFAULT_DISPLAY_NAME = "Giovanni";
type Saved = { patientName: string; values: Row; edited: boolean; savedAt: string; displayName?: string };
const startSnapshot = (name: string | null, values: Row | null, displayName: string) => JSON.stringify({ name, values, displayName });

function readSaved(meta: Meta): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as Saved | null;
    const base = s && meta.demo_patients[s.patientName];
    // Valido solo se compatibile con gli artefatti caricati.
    if (!s || !base || Object.keys(base).some((k) => typeof s.values?.[k] !== "number")) return null;
    return s;
  } catch {
    return null;
  }
}

const snapshot = (values: Row | null, scenarios: ScenarioDef[]) =>
  JSON.stringify({ values, scenarios: scenarios.map(({ name, steps }) => ({ name, steps })) });

export function StoreProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [patientName, setPatientName] = useState<string | null>(null);
  const [edited, setEdited] = useState(false);
  const [values, setValues] = useState<Row | null>(null);
  const [prepared, setPrepared] = useState<Row | null>(null);
  const [startWarnings, setStartWarnings] = useState<RangeWarning[]>([]);
  const [scenarios, setScenariosRaw] = useState<ScenarioDef[]>([]);
  const [run, setRun] = useState<EncryptedRun | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [runSnapshot, setRunSnapshot] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);
  const [server, setServer] = useState<ServerView | null>(null);
  const [savedSnap, setSavedSnap] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [displayName, setDisplayNameRaw] = useState(DEFAULT_DISPLAY_NAME);
  const setDisplayName = useCallback((name: string) => setDisplayNameRaw(name.trim() || DEFAULT_DISPLAY_NAME), []);

  useEffect(() => {
    let alive = true;
    const load = () => api.server().then((s) => alive && setServer(s)).catch(() => alive && setServer(null));
    load();
    const t = window.setInterval(load, 3000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  // Riprova finché il backend non risponde e le chiavi CKKS non sono pronte.
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const load = () =>
      api
        .meta()
        .then((m) => {
          if (!alive) return;
          setMeta(m);
          setMetaError(null);
          if (!m.client.ready) timer = window.setTimeout(load, 1500);
        })
        .catch((e: Error) => {
          if (!alive) return;
          setMetaError(e.message);
          timer = window.setTimeout(load, 2000);
        });
    load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);

  // Strategie sempre allineate: riferimento presente e stesso numero di controlli.
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const setScenarios = useCallback((list: ScenarioDef[]) => {
    setScenariosRaw(valuesRef.current ? alignScenarios(list, valuesRef.current) : list);
  }, []);
  useEffect(() => {
    if (values) setScenariosRaw((list) => (list.length ? alignScenarios(list, values) : list));
  }, [values]);

  const selectPatient = useCallback(
    (name: string) => {
      if (!meta) return;
      const row = { ...meta.demo_patients[name] };
      setPatientName(name);
      setEdited(false);
      setValues(row);
      setScenarios(defaultScenarios(row));
    },
    [meta],
  );

  useEffect(() => {
    if (!meta || patientName) return;
    const saved = readSaved(meta);
    if (saved) {
      setPatientName(saved.patientName);
      setValues(saved.values);
      setEdited(saved.edited);
      setScenarios(defaultScenarios(saved.values));
      const savedName = saved.displayName?.trim() || DEFAULT_DISPLAY_NAME;
      setDisplayNameRaw(savedName);
      setSavedSnap(startSnapshot(saved.patientName, saved.values, savedName));
      setSavedAt(saved.savedAt);
      return;
    }
    const names = Object.keys(meta.demo_patients);
    if (!names.length) return;
    const name = names[Math.min(1, names.length - 1)];
    selectPatient(name);
    setSavedSnap(startSnapshot(name, meta.demo_patients[name], DEFAULT_DISPLAY_NAME));
  }, [meta, patientName, selectPatient]);

  // Stato letto al momento del salvataggio (Ctrl+S può partire da un gestore registrato prima).
  const current = useRef({ patientName, values, edited, displayName });
  current.current = { patientName, values, edited, displayName };

  const save = useCallback(() => {
    const { patientName: name, values: row, edited: changed, displayName: shown } = current.current;
    if (!name || !row) return;
    const at = new Date().toISOString();
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ patientName: name, values: row, edited: changed, savedAt: at, displayName: shown } satisfies Saved));
    } catch {
      // Archiviazione non disponibile: lo stato vale solo per questa sessione.
    }
    setSavedSnap(startSnapshot(name, row, shown));
    setSavedAt(at);
  }, []);

  const dirty = savedSnap !== null && savedSnap !== startSnapshot(patientName, values, displayName);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Indici derivati e avvisi aggiornati a ogni modifica.
  useEffect(() => {
    if (!values) return;
    const t = window.setTimeout(() => {
      api
        .prepare(values)
        .then((r) => {
          setPrepared(r.row);
          setStartWarnings(r.warnings);
        })
        .catch(() => undefined);
    }, 150);
    return () => window.clearTimeout(t);
  }, [values]);

  const resetValues = useCallback(() => {
    if (!meta || !patientName) return;
    setValues({ ...meta.demo_patients[patientName] });
    setEdited(false);
  }, [meta, patientName]);

  const setValue = useCallback((col: string, value: number) => {
    setValues((v) => {
      if (!v) return v;
      // Cambiando sesso resta l'altezza e si ricalcola il peso ideale.
      if (col === "is_male") return { ...v, is_male: value, pbw_kg: pbwFromHeight(heightFromPbw(v.pbw_kg, v.is_male), value) };
      return { ...v, [col]: value };
    });
    setEdited(true);
  }, []);

  const setHeight = useCallback((cm: number) => {
    const h = Math.min(HEIGHT_LIMITS.max, Math.max(HEIGHT_LIMITS.min, cm));
    setValues((v) => (v ? { ...v, pbw_kg: pbwFromHeight(h, v.is_male) } : v));
    setEdited(true);
  }, []);

  const [allObservations, setAllObservations] = useState<Observation[]>([]);
  const base = useMemo(() => JSON.stringify(values), [values]);
  // Una misura vale solo per lo stato da cui è stata confrontata: se lo stato cambia non si mostra più.
  const observations = useMemo(() => allObservations.filter((o) => o.base === base), [allObservations, base]);

  const addObservation = useCallback(async (input: ObservationIn) => {
    if (!values) return;
    const r = await api.observe(values, input);
    setAllObservations((l) => [...l, { ...r, id: newId(), base: JSON.stringify(values), input }]);
  }, [values]);

  const removeObservation = useCallback((id: string) => setAllObservations((l) => l.filter((o) => o.id !== id)), []);

  const adoptObservation = useCallback((id: string) => {
    const o = allObservations.find((x) => x.id === id);
    if (!o) return;
    setValues({ ...o.row });
    setEdited(true);
    setAllObservations([]);
  }, [allObservations]);

  const stopPolling = () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = null;
  };

  const startEncrypted = useCallback(async () => {
    if (!values) return;
    setRunError(null);
    try {
      const { run_id } = await api.startEncrypted(values, scenarios);
      setRunSnapshot(snapshot(values, scenarios));
      stopPolling();
      const poll = async () => {
        try {
          const r = await api.encrypted(run_id);
          setRun(r);
          if (r.status === "completata" || r.status === "errore") {
            stopPolling();
            api.meta().then(setMeta).catch(() => undefined);
          }
        } catch (e) {
          setRunError((e as Error).message);
          stopPolling();
        }
      };
      await poll();
      pollRef.current = window.setInterval(poll, 700);
    } catch (e) {
      setRunError((e as Error).message);
    }
  }, [values, scenarios]);

  useEffect(() => stopPolling, []);

  const runActive = !!run && (run.status === "in corso" || run.status === "in coda");
  const stale = !!run && runSnapshot !== null && runSnapshot !== snapshot(values, scenarios);

  const value = useMemo<Store>(
    () => ({
      meta, metaError, patientName, edited, values, prepared, startWarnings, scenarios, run, runError, runActive,
      stale, server, selectPatient, resetValues, setValue, setHeight, setScenarios, startEncrypted, dirty, savedAt, save, displayName, setDisplayName,
      observations, addObservation, removeObservation, adoptObservation,
    }),
    [meta, metaError, patientName, edited, values, prepared, startWarnings, scenarios, run, runError, runActive, stale,
      server, selectPatient, resetValues, setValue, setHeight, startEncrypted, dirty, savedAt, save, displayName, setDisplayName,
      observations, addObservation, removeObservation, adoptObservation],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore fuori da StoreProvider");
  return s;
}
