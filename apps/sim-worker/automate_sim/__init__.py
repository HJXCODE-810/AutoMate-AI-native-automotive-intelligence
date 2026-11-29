"""Deterministic, simulation-only vehicle lifecycle engine."""

from .engine import (
    AutomaticAnalysisCase,
    AutomaticAnalysisPoint,
    AutomaticLifecycleAnalysis,
    LifecycleAnalysisInput,
    LifecycleEvent,
    LifecycleInput,
    LifecyclePoint,
    LifecycleResult,
    simulate_automatic_analysis,
    simulate_lifecycle,
)

__all__ = [
    "AutomaticAnalysisCase",
    "AutomaticAnalysisPoint",
    "AutomaticLifecycleAnalysis",
    "LifecycleAnalysisInput",
    "LifecycleEvent",
    "LifecycleInput",
    "LifecyclePoint",
    "LifecycleResult",
    "simulate_automatic_analysis",
    "simulate_lifecycle",
]
