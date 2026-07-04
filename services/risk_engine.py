"""Independent risk scoring engine for FactLens AI."""

from typing import Any


FACTOR_WEIGHTS: dict[str, float] = {
    "fear_language": 0.15,
    "sensational_language": 0.15,
    "missing_evidence": 0.25,
    "anonymous_sources": 0.15,
    "conspiracy_framing": 0.15,
    "extraordinary_claims": 0.15,
}


def _clamp_score(value: Any) -> int:
    """Clamp an arbitrary factor value into a 0-100 integer score."""
    try:
        score = int(value)
    except (TypeError, ValueError):
        return 0
    return max(0, min(100, score))


def _risk_level(risk_score: int) -> str:
    """Map a numeric risk score to a human-readable risk level."""
    if risk_score <= 34:
        return "Low"
    if risk_score <= 69:
        return "Medium"
    return "High"


def calculate_risk(factor_scores: dict[str, int]) -> dict[str, Any]:
    """Calculate weighted risk score, level, and per-factor contribution."""
    factor_breakdown: dict[str, dict[str, float | int]] = {}
    weighted_total = 0.0

    for factor, weight in FACTOR_WEIGHTS.items():
        factor_score = _clamp_score(factor_scores.get(factor, 0))
        contribution = factor_score * weight
        weighted_total += contribution
        factor_breakdown[factor] = {
            "score": factor_score,
            "weight": weight,
            "contribution": round(contribution, 2),
        }

    risk_score = round(weighted_total)

    return {
        "risk_score": risk_score,
        "risk_level": _risk_level(risk_score),
        "factor_breakdown": factor_breakdown,
    }
