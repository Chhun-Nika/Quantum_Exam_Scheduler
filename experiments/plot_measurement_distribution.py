"""Plot ideal and noisy measurement distributions and export every outcome.

The PNG shows the most probable measured bitstrings. The accompanying CSV
contains all bitstrings observed in either the ideal or noisy run.
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

from backend.core.case import SchedulingCase
from backend.solvers.quantum.noise import AerNoiseConfig, MAX_ERROR_RATE
from backend.solvers.quantum.qaoa import QAOAConfig, solve_qaoa_paired
from backend.solvers.quantum.vqe import VQEConfig, solve_vqe_paired


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", type=Path)
    parser.add_argument("--method", choices=("vqe", "qaoa"), default="vqe")
    parser.add_argument("--model", choices=("depolarizing", "bit_flip", "phase_flip", "readout"),
                        default="depolarizing")
    parser.add_argument("--rate", type=float, required=True, help="Noise probability from 0 to 0.05.")
    parser.add_argument("--readout-error", type=float, default=0.0)
    parser.add_argument("--shots", type=int, default=4096)
    parser.add_argument("--estimation-shots", type=int, default=128)
    parser.add_argument("--evaluations", type=int, default=100)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--top", type=int, default=24,
                        help="Number of most-probable outcomes to draw; use 0 to draw all observed outcomes.")
    parser.add_argument("--output", type=Path, default=Path("measurement-distribution.png"))
    args = parser.parse_args()
    if not 0 < args.rate <= MAX_ERROR_RATE or not 0 <= args.readout_error <= MAX_ERROR_RATE:
        parser.error(f"rate must be greater than 0 and all rates must be at most {MAX_ERROR_RATE}")

    case = SchedulingCase.model_validate(json.loads(args.case.read_text(encoding="utf-8")))
    noise = AerNoiseConfig(model=args.model, error_rate=args.rate, readout_error=args.readout_error)
    if args.method == "vqe":
        pair = solve_vqe_paired(case, config=VQEConfig(max_evaluations=args.evaluations, shots=args.shots,
                                estimation_shots=args.estimation_shots, seed=args.seed), noise=noise)
    else:
        pair = solve_qaoa_paired(case, config=QAOAConfig(max_evaluations=args.evaluations, shots=args.shots,
                                 seed=args.seed), noise=noise)

    ideal = pair.noiseless.result.quantum.measurement_counts
    noisy = pair.noisy.result.quantum.measurement_counts
    bitstrings = sorted(set(ideal) | set(noisy), key=lambda bitstring: max(ideal.get(bitstring, 0), noisy.get(bitstring, 0)), reverse=True)
    csv_path = args.output.with_suffix(".csv")
    with csv_path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=("bitstring", "ideal_count", "ideal_probability", "noisy_count", "noisy_probability"))
        writer.writeheader()
        for bitstring in bitstrings:
            writer.writerow({"bitstring": bitstring, "ideal_count": ideal.get(bitstring, 0),
                             "ideal_probability": ideal.get(bitstring, 0) / args.shots,
                             "noisy_count": noisy.get(bitstring, 0),
                             "noisy_probability": noisy.get(bitstring, 0) / args.shots})

    shown = bitstrings if args.top == 0 else bitstrings[:args.top]
    positions = list(range(len(shown)))
    width = 0.42
    figure_height = max(4.8, len(shown) * 0.28)
    figure, axis = plt.subplots(figsize=(11, figure_height), constrained_layout=True)
    axis.barh([position - width / 2 for position in positions], [ideal.get(bitstring, 0) / args.shots for bitstring in shown],
              height=width, label="Ideal")
    axis.barh([position + width / 2 for position in positions], [noisy.get(bitstring, 0) / args.shots for bitstring in shown],
              height=width, label=f"Noisy: {args.model} {args.rate * 100:g}%")
    axis.set(yticks=positions, yticklabels=shown, xlabel="Measurement probability",
             title=f"{args.method.upper()} measurement distribution")
    axis.invert_yaxis()
    axis.grid(axis="x", alpha=0.25)
    axis.legend()
    figure.savefig(args.output, dpi=160)
    print(f"Saved {args.output.resolve()} and {csv_path.resolve()}")


if __name__ == "__main__":
    main()
