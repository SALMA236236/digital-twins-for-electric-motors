"""Source de données : rejeu d'un profil moteur réel, ou profil synthétique de démonstration."""
from functools import lru_cache
import numpy as np
import pandas as pd
from backend.core.config import MOTOR_CSV, FEATURES, FS_HZ


def _synthetic(n=2400, seed=7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    t = np.arange(n) / FS_HZ
    speed = np.interp(t, [0, 20, 300, 420, 600, 800, 1000, t[-1]],
                      [0, 1800, 2600, 3800, 3800, 1500, 2800, 900]) + rng.normal(0, 15, n)
    torque = 40 + 0.012 * speed * np.sin(t / 90) + rng.normal(0, 3, n)
    i_q, i_d = torque * 1.9, -np.abs(torque) * 0.9
    coolant = 22 + 8 * (1 - np.exp(-t / 700)) + rng.normal(0, .05, n)
    loss = 0.0016 * (i_q ** 2 + i_d ** 2) / 100 + 0.002 * speed
    out = {}
    for name, tau, gain, off in [("stator_winding", 220, 1.00, 0), ("stator_tooth", 260, .85, 0),
                                 ("stator_yoke", 420, .6, 0), ("pm", 520, .75, 3)]:
        T = np.empty(n); T[0] = 22 + off
        for k in range(1, n):
            T[k] = T[k - 1] + ((coolant[k] + gain * loss[k] * 9 + off) - T[k - 1]) / (tau * FS_HZ)
        out[name] = T + rng.normal(0, .03, n)
    df = pd.DataFrame({"u_q": 0.5 * speed / 50, "u_d": -0.3 * i_q / 10, "i_d": i_d, "i_q": i_q,
                       "torque": torque, "motor_speed": speed, "coolant": coolant,
                       "ambient": 24 + rng.normal(0, .1, n), **out})
    df["profile_id"] = 0
    return df[FEATURES + ["profile_id"]]


@lru_cache(maxsize=1)
def _full():
    return pd.read_csv(MOTOR_CSV)


def list_profiles():
    return sorted(_full()["profile_id"].unique().tolist()) if MOTOR_CSV.exists() else []


@lru_cache(maxsize=64)
def load_replay(profile_id=None):
    """Renvoie (DataFrame d'un profil, libellé de la source)."""
    if MOTOR_CSV.exists():
        df = _full()
        ids = sorted(df["profile_id"].unique())
        pid = profile_id if profile_id in ids else ids[0]
        g = df[df["profile_id"] == pid]
        g = g.sort_values("row_index") if "row_index" in g else g
        return g.reset_index(drop=True), f"Données réelles, profil {pid}"
    return _synthetic(), "Données synthétiques (démo)"
