"""Règles d'état global du moteur (thermique + roulements)."""
from backend.core.config import THERMAL_LIMITS, LABELS

LEVELS = ["Normal", "Attention", "Critique"]


def thermal_level(name, value):
    warn, crit = THERMAL_LIMITS[name]
    return 2 if value >= crit else 1 if value >= warn else 0


def overall(pred, bearing_codes):
    """Retourne (niveau 0-2, liste d'alertes texte)."""
    alerts, level = [], 0
    for n, v in pred.items():
        lv = thermal_level(n, v)
        if lv:
            alerts.append((lv, f"{LABELS[n]} prévu à {v:.1f} °C ({LEVELS[lv].lower()})"))
        level = max(level, lv)
    for i, code in enumerate(bearing_codes):
        if code:
            lv = 2 if code == 2 else 1
            alerts.append((lv, f"Roulement {i + 1} : " + ("défaut confirmé par les deux détecteurs" if code == 2 else "un détecteur en alarme")))
            level = max(level, lv)
    return level, sorted(alerts, reverse=True)
