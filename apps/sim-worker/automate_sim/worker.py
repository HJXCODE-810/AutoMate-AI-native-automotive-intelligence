"""JSON-lines entry point used by the Node API adapter."""

from __future__ import annotations

from dataclasses import asdict, fields
import json
import sys

from .engine import LifecycleAnalysisInput, simulate_automatic_analysis


def main() -> int:
    raw = sys.stdin.read(65_537)
    if len(raw.encode("utf-8")) > 65_536:
        sys.stdout.write(json.dumps({"error": {"code": "INPUT_TOO_LARGE", "message": "Lifecycle input exceeds the size limit."}}))
        return 2
    try:
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError("Lifecycle input must be a JSON object.")
        allowed = {item.name for item in fields(LifecycleAnalysisInput)}
        if set(payload) - allowed:
            raise ValueError("Lifecycle input contains unsupported fields.")
        request = LifecycleAnalysisInput(**payload)
        result = simulate_automatic_analysis(request)
        sys.stdout.write(json.dumps(asdict(result), separators=(",", ":"), allow_nan=False))
        return 0
    except (TypeError, ValueError, json.JSONDecodeError):
        sys.stdout.write(json.dumps({"error": {"code": "INVALID_LIFECYCLE_INPUT", "message": "Lifecycle input failed validation."}}))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
