"""Plot ideal-versus-noisy QAOA/VQE measurements for one scheduling case.

Example:
    python -m experiments.plot_noise_comparison data/optimization-demo.json \
        --methods qaoa vqe --models readout bit_flip
"""

from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from pathlib import Path

import matplotlib

# The experiment is a command-line report generator and must not require a
# desktop/Tk installation on Windows or CI.
matplotlib.use("Agg")
import matplotlib.pyplot as plt

from backend.core.case import SchedulingCase
from backend.solvers.quantum.noise import AerNoiseConfig, MAX_ERROR_RATE, NoiseModelName
from backend.solvers.quantum.qaoa import QAOAConfig, solve_qaoa
from backend.solvers.quantum.vqe import VQEConfig, solve_vqe


@dataclass(frozen=True)
class Observation:
    method: str
    model: str
    rate: float
    feasible_shot_rate: float
    best_valid_score: float | None


def _run(case: SchedulingCase, method: str, model: NoiseModelName, rate: float,
         shots: int, estimation_shots: int, evaluations: int, seed: int):
    noise = None if rate == 0 else AerNoiseConfig(model=model, error_rate=rate)
    if method == "qaoa":
        return solve_qaoa(case, config=QAOAConfig(max_evaluations=evaluations, shots=shots, seed=seed, noise=noise))
    return solve_vqe(case, config=VQEConfig(max_evaluations=evaluations, shots=shots,
                     estimation_shots=estimation_shots, seed=seed, noise=noise))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", type=Path, help="Scheduling-case JSON file")
    parser.add_argument("--methods", nargs="+", choices=("qaoa", "vqe"), default=("qaoa", "vqe"))
    parser.add_argument("--models", nargs="+", choices=("depolarizing", "bit_flip", "phase_flip", "readout"),
                        default=("depolarizing", "bit_flip", "phase_flip", "readout"))
    parser.add_argument("--rates", nargs="+", type=float, default=(0, 0.01, 0.02, 0.03, 0.04, 0.05),
                        help="Error probabilities from 0 to 0.05; 0 is the ideal baseline.")
    parser.add_argument("--shots", type=int, default=4096)
    parser.add_argument("--estimation-shots", type=int, default=128,
                        help="Noisy VQE shots per optimizer evaluation; final measurement still uses --shots.")
    parser.add_argument("--evaluations", type=int, default=100)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--output", type=Path, default=Path("noise-comparison.png"))
    args = parser.parse_args()

    if any(rate < 0 or rate > MAX_ERROR_RATE for rate in args.rates):
        parser.error(f"rates must be between 0 and {MAX_ERROR_RATE}")
    data = json.loads(args.case.read_text(encoding="utf-8"))
    case = SchedulingCase.model_validate(data)
    observations: list[Observation] = []
    for method in args.methods:
        for model in args.models:
            for rate in args.rates:
                run = _run(case, method, model, rate, args.shots, args.estimation_shots,
                           args.evaluations, args.seed)
                if run.state != "completed" or run.result is None:
                    raise RuntimeError(f"{method} / {model} / {rate} did not complete: {run.reason}")
                metrics = run.result.quantum
                observations.append(Observation(method, "ideal" if rate == 0 else model, rate,
                                                metrics.feasible_shot_rate or 0.0, metrics.best_valid_score))

    baseline = {item.method: item for item in observations if item.rate == 0}
    noisy = [item for item in observations if item.rate > 0]
    labels = [f"{item.method.upper()}\n{item.model.replace('_', ' ')} {item.rate * 100:g}%" for item in noisy]
    positions = list(range(len(noisy)))
    width = 0.38
    figure, axes = plt.subplots(1, 2, figsize=(max(10, len(noisy) * 1.25), 4.8), constrained_layout=True)
    ideal_rates = [baseline[item.method].feasible_shot_rate * 100 for item in noisy]
    noisy_rates = [item.feasible_shot_rate * 100 for item in noisy]
    ideal_scores = [float("nan") if baseline[item.method].best_valid_score is None
                    else baseline[item.method].best_valid_score for item in noisy]
    noisy_scores = [float("nan") if item.best_valid_score is None else item.best_valid_score for item in noisy]
    axes[0].bar([position - width / 2 for position in positions], ideal_rates, width, label="Ideal")
    axes[0].bar([position + width / 2 for position in positions], noisy_rates, width, label="Noisy")
    axes[1].bar([position - width / 2 for position in positions], ideal_scores, width, label="Ideal")
    axes[1].bar([position + width / 2 for position in positions], noisy_scores, width, label="Noisy")
    axes[0].set(title="Feasible timetable measurement rate", ylabel="Feasible shots (%)")
    axes[1].set(title="Best valid soft score", ylabel="Score (lower is better)")
    for axis in axes:
        axis.set_xticks(positions, labels, rotation=28, ha="right")
        axis.grid(axis="y", alpha=0.25)
        axis.legend()
    figure.savefig(args.output, dpi=160)
    print(f"Saved {args.output.resolve()}")


if __name__ == "__main__":
    main()
