import logoUrl from "../assets/logo.svg";
import { NavLink, Outlet } from "react-router-dom";
import { Activity, ArrowRight, BarChart3, ShieldCheck, UserRound } from "lucide-react";
import { useStore } from "../lib/store";
import type { ModelStatus } from "../lib/api";

const NAV = [
  { to: "/", label: "Paziente", hint: "Stato di partenza", icon: UserRound, end: true },
  { to: "/simulazione", label: "Digital Twin", hint: "Meccanica respiratoria", icon: Activity },
  { to: "/risultati", label: "Notebook", hint: "Risultati ottenuti", icon: BarChart3 },
  { to: "/privacy", label: "Privacy", hint: "Protezione dei dati", icon: ShieldCheck },
];

// Logo: due lobi polmonari stilizzati.
function Mark({ className = "h-11 w-auto" }: { className?: string }) {
  return <img src={logoUrl} alt="" className={className} aria-hidden />;
}

type Tone = "good" | "idle" | "busy" | "bad";
const TONE_DOT: Record<Tone, string> = {
  good: "bg-[#B1C0AB]",
  idle: "bg-[#DCDDDB]",
  busy: "animate-pulse bg-warn",
  bad: "bg-[#1C1C1C]",
};

// Modello cifrato custodito dal server: caricato una sola volta per chiave (alcuni GB).
function modelRow(m?: ModelStatus | null): { tone: Tone; text: string } {
  const pct = m && m.total ? Math.round((m.done / m.total) * 100) : 0;
  switch (m?.state) {
    case "caricato": return { tone: "good", text: "Caricato" };
    case "caricamento": return { tone: "busy", text: `Caricamento ${pct}%` };
    case "incompleto": return { tone: "bad", text: `Incompleto ${pct}%` };
    case "da_caricare": return { tone: "idle", text: "Da caricare" };
    default: return { tone: "idle", text: "Verifica in corso" };
  }
}

// Stato del sistema, in fondo alla barra laterale.
function SystemStatus() {
  const { meta, server, run, runActive } = useStore();
  // Verde pronto, grigio da avviare, ambra in corso, nero errore.
  const rows: { label: string; tone: Tone; text: string }[] = [
    { label: "Server", tone: server?.reachable ? "good" : "bad", text: server?.reachable ? "In linea" : "Non raggiungibile" },
    { label: "Chiavi CKKS", tone: meta?.client.ready ? "good" : "busy", text: meta?.client.ready ? "Pronte" : "In generazione" },
    { label: "Modello cifrato", ...modelRow(server?.model) },
    {
      label: "Calcolo cifrato",
      tone: runActive ? "busy" : run?.status === "completata" ? "good" : run?.status === "errore" ? "bad" : "idle",
      text: runActive && run!.phase === "cifratura e invio del modello" && run!.setup
        ? `Modello cifrato ${Math.round((run!.setup.done / Math.max(run!.setup.total, 1)) * 100)}%`
        : runActive ? `Intervallo ${Math.max(run!.step, 1)} di ${run!.n_steps}` : run?.status === "completata" ? "Completato" : run?.status === "errore" ? "Interrotto" : "Da avviare",
    },
  ];
  return (
    <div className="card-system-state p-4">
      <p className="text-[14.5px] font-semibold text-ink">Stato</p>
      <dl className="mt-3 space-y-2 text-[13px]">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-2">
            <dt className="text-ink-2">{r.label}</dt>
            <dd className="flex items-center gap-1.5 font-semibold text-ink text-right">
              {r.text}
              <span className={`size-2 rounded-full ${TONE_DOT[r.tone]}`} aria-hidden />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Shell() {
  const { runActive } = useStore();

  return (
    <div className="min-h-screen pb-24 lg:pb-6 lg:pl-[312px]">
      {/* Barra laterale su schermi grandi */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[300px] flex-col overflow-y-auto px-4 pt-6 pb-4 lg:flex" aria-label="Sezioni">
        <div className="flex items-center gap-3.5 px-2 pt-2 pb-6">
          <Mark className="h-10 w-auto shrink-0" />
          <span>
            <span className="block text-[28px] leading-none font-semibold tracking-[-0.02em] text-ink">HEFLung</span>
            <span className="mt-1 block text-[13px] leading-tight text-ink-3">Digital Twin</span>
          </span>
        </div>
        <nav className="flex flex-col gap-2.5">
          {NAV.map(({ to, label, hint, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className="group flex items-center">
              {({ isActive }) => (
                <span
                  className={`flex h-[62px] min-w-0 flex-1 items-center gap-3 rounded-full pr-4 pl-5 text-[14.5px] transition-colors duration-200 ${
                    isActive ? "bg-night text-white" : "bg-[#DADADA] text-ink group-hover:bg-[#eeeeed]"
                  }`}
                >
                  <Icon size={18} strokeWidth={2} className="shrink-0" aria-hidden />
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate">{label}</span>
                    <span className={`block truncate text-[11.5px] font-normal transition-colors duration-200 ${isActive ? "text-white/65" : "text-ink-3"}`}>{hint}</span>
                  </span>
                  {to === "/privacy" && runActive && (
                    <span className="size-2 shrink-0 animate-pulse rounded-full bg-cipher" aria-label="calcolo cifrato in corso" />
                  )}
                  <ArrowRight
                    size={18}
                    className={`ml-auto shrink-0 transition-transform duration-200 ${
                      isActive ? "rotate-45 text-white" : "text-ink-3 group-hover:translate-x-0.5"
                    }`}
                    aria-hidden
                  />
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto pt-6">
          <SystemStatus />
        </div>
      </aside>

      {/* Barra in basso su schermi piccoli */}
      <nav className="card fixed inset-x-3 bottom-3 z-30 flex items-center justify-around gap-2 px-3 py-2 lg:hidden" aria-label="Sezioni">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={label}
            aria-label={label}
            className={({ isActive }) =>
              `grid size-11 place-items-center rounded-full transition-colors ${isActive ? "bg-night text-white" : "bg-white text-ink-2"}`
            }
          >
            <Icon size={19} strokeWidth={1.9} aria-hidden />
          </NavLink>
        ))}
      </nav>

      <main className="w-full px-4 pt-6 sm:px-6 lg:pr-16 lg:pl-16">
        <Outlet />
      </main>
    </div>
  );
}
