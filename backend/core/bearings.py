"""État des roulements.
Jeu NASA IMS : les scores du LSTM-AE et de l'Isolation Forest ont été calculés dans le notebook de détection
(fichiers bearing_scores_testN.csv). L'application REJOUE ces scores ; elle ne recalcule pas les modèles à partir
des vibrations brutes (non fournies)."""
import json
from functools import lru_cache
import numpy as np
import pandas as pd
from backend.core.config import MODELS_DIR

DEMO = {
    "Sain": [0, 0, 0, 0],
    "Roulement 1 : défaut bague externe": [2, 0, 0, 0],
    "Roulement 3 : début de dégradation": [0, 0, 1, 0],
}
IMS = {f"NASA IMS, essai {k} (rejeu des scores)": k for k in (1, 2, 3)}
SCENARIOS = {**{k: None for k in DEMO}, **IMS}
STATE = {0: "Sain", 1: "Surveillance", 2: "Défaut confirmé", 3: "Capteur HS"}   # 1 = un détecteur, 2 = les deux
FAULT_FR = {"bpfo": "bague externe", "bpfi": "bague interne", "bsf": "élément roulant"}


def available(k):
    return (MODELS_DIR / f"bearing_scores_test{k}.csv").exists()


@lru_cache(maxsize=4)
def load(k):
    d = pd.read_csv(MODELS_DIR / f"bearing_scores_test{k}.csv").sort_values(["instant", "roulement"])
    inst = sorted(d.instant.unique())
    n = len(inst)
    def mat(col, fill=np.nan):
        return d.pivot(index="instant", columns="roulement", values=col).reindex(inst).to_numpy(dtype=float)
    out = dict(instants=inst, n=n, ae=mat("score_ae"), iff=mat("score_if"),
               al_ae=d.pivot(index="instant", columns="roulement", values="alarme_ae").reindex(inst).fillna(False).to_numpy(bool),
               al_if=d.pivot(index="instant", columns="roulement", values="alarme_if").reindex(inst).fillna(False).to_numpy(bool),
               hs=d.pivot(index="instant", columns="roulement", values="capteur_hs").reindex(inst).fillna(False).to_numpy(bool),
               periode=d.drop_duplicates("instant").set_index("instant").reindex(inst).periode.fillna("").tolist())
    info = json.loads((MODELS_DIR / "bearing_info.json").read_text(encoding="utf-8"))
    out["faults"] = [dict(roulement=int(p["roulement"]), type=p["défaut"], type_fr=FAULT_FR.get(p["défaut"], p["défaut"]),
                          apparition=p["apparition"]) for p in info["pannes"] if int(p["essai"]) == k]
    out["info"] = info
    return out


def learning(k, i):
    """Pendant l'apprentissage / la validation, les modèles ne sont pas encore calibrés : aucune alarme n'est retenue."""
    return load(k)["periode"][i] in ("train", "validation")


def codes_at(k, i):
    d = load(k)
    if learning(k, i):
        return [0, 0, 0, 0]
    codes = []
    for b in range(4):
        if d["hs"][i, b]: codes.append(3); continue
        codes.append(int(d["al_ae"][i, b]) + int(d["al_if"][i, b]))
    return codes


def index_from_frac(k, frac):
    return int(round(min(max(frac, 0.0), 1.0) * (load(k)["n"] - 1)))


def bearing_states(scenario, frac=0.0):
    """Retourne (codes, instant texte ou None)."""
    k = IMS.get(scenario)
    if k is None or not available(k):
        return DEMO.get(scenario, DEMO["Sain"]), None
    i = index_from_frac(k, frac)
    return [min(c, 2) if c != 3 else 1 for c in codes_at(k, i)], load(k)["instants"][i]


def _nn(a):
    return [None if not np.isfinite(x) else round(float(x), 3) for x in a]


def series(k, max_pts=1500):
    d = load(k); n = d["n"]
    sel = np.unique(np.linspace(0, n - 1, min(n, max_pts)).astype(int))
    return dict(t=[d["instants"][i] for i in sel],
                bearings=[dict(roulement=b + 1, ae=_nn(d["ae"][sel, b]), iff=_nn(d["iff"][sel, b])) for b in range(4)])


def tables(k):
    m = pd.read_csv(MODELS_DIR / "bearing_metrics.csv"); e = pd.read_csv(MODELS_DIR / "bearing_early_detection.csv")
    m = m[m.essai.astype(str).isin([str(k), "tous"])]
    e = e[e.essai == k]
    return m.where(m.notna(), None).to_dict("records"), e.where(e.notna(), None).to_dict("records")
