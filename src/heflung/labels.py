"""Etichette in italiano delle variabili, usate dall'interfaccia. Le unità di misura restano quelle dello schema."""

LABELS: dict[str, dict[str, str]] = {
    "age": {"label": "Età", "short": "Età"},
    "is_male": {"label": "Sesso maschile", "short": "Sesso"},
    "weight_kg": {"label": "Peso", "short": "Peso"},
    "pbw_kg": {"label": "Peso ideale predetto", "short": "PBW"},
    "hours_from_icu_admission": {"label": "Ore dall'ingresso in terapia intensiva", "short": "Ore in TI"},
    "gap_h": {"label": "Intervallo fino al controllo successivo", "short": "Δt"},
    "lag_gap_h": {"label": "Intervallo dal controllo precedente", "short": "Δt prec."},
    "has_lag": {"label": "Controllo precedente disponibile", "short": "Prec."},
    "pip": {"label": "Pressione di picco", "short": "PIP"},
    "paw_mean": {"label": "Pressione media delle vie aeree", "short": "Paw media"},
    "minute_volume": {"label": "Volume minuto", "short": "V̇E"},
    "vt_obs": {"label": "Volume corrente osservato", "short": "Vt oss."},
    "pplat": {"label": "Pressione di plateau", "short": "Pplat"},
    "peep": {"label": "PEEP impostata", "short": "PEEP"},
    "vt": {"label": "Volume corrente impostato", "short": "Vt"},
    "rr_set": {"label": "Frequenza respiratoria impostata", "short": "FR"},
    "cdyn": {"label": "Compliance dinamica", "short": "Cdyn"},
    "rr_eff": {"label": "Frequenza respiratoria efficace", "short": "FR eff."},
    "vt_per_pbw": {"label": "Volume corrente per kg di peso ideale", "short": "Vt/PBW"},
}

EXTRA_UNITS = {"vt_per_pbw": "mL/kg", "cdyn": "mL/cmH2O", "rr_eff": "atti/min"}


def label_for(column: str) -> dict[str, str]:
    """Restituisce etichetta estesa e breve; per le colonne *_lag e *_prev usa quella della variabile base."""
    if column in LABELS:
        return LABELS[column]
    for suffix, text in (("_lag", "precedente"), ("_prev", "in vigore")):
        if column.endswith(suffix):
            base = LABELS.get(column.removesuffix(suffix))
            if base:
                return {"label": f"{base['label']} ({text})", "short": f"{base['short']} {text[:4]}."}
    return {"label": column, "short": column}
