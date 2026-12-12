"""Judge a sustained tuner signal, retaining the original ±2-cent tolerance."""
from statistics import median


def judge_pitch(samples: list[dict], note: str, cents: float) -> dict:
    pitches = [s.get("lastPitch") for s in samples]
    valid = [p for p in pitches if p and p.get("note") == note and isinstance(p.get("cents"), (int, float))]
    errors = [abs(p["cents"] - cents) for p in valid]
    within = sum(e <= 2 for e in errors)
    # A stable signal must be present and correct in at least 90% of all samples.
    # One transient raw event does not represent the median-smoothed UI, but a
    # systematic offset, wrong octave, silence or repeated instability still fails.
    passed = len(samples) >= 20 and within / len(samples) >= 0.9
    return {"passed": passed, "samples": len(samples), "withinTolerance": within,
            "medianCents": median([p["cents"] for p in valid]) if valid else None,
            "maxErrorCents": max(errors) if errors else None}
