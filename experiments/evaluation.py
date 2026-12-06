"""Run report experiments through the backend and group their measurements."""

from collections import Counter
from dataclasses import asdict, dataclass, replace
from functools import cache
from importlib.metadata import version
from itertools import product
import json
from math import isclose
import os
from pathlib import Path
import platform
from statistics import median
import sys
from time import perf_counter

from backend.core.case import SchedulingCase
from backend.core.result import ExamAssignment
from backend.core.scoring import score_soft_constraints
from backend.core.validation import validate_timetable
from backend.solvers.classical.brute_force import solve_brute_force
from backend.solvers.classical.cp_sat import solve_cp_sat
from backend.solvers.quantum.encoding import build_one_hot_encoding
from backend.solvers.quantum.noise import AerNoiseConfig
from backend.solvers.quantum.qaoa import QAOAConfig, solve_qaoa
from backend.solvers.quantum.vqe import VQEConfig, solve_vqe
from backend.solvers.scheduling import assess_eligibility


PROJECT_ROOT = Path(__file__).resolve().parents[1]
CASE_FILE = Path(__file__).with_name("experiment_cases.json")
CLASSICAL_SOLVERS = {"Brute Force": solve_brute_force, "CP-SAT": solve_cp_sat}
QUANTUM_SOLVERS = {"QAOA": solve_qaoa, "VQE": solve_vqe}


@dataclass
class ScenarioCase:
    case: SchedulingCase
    fixture: dict
    options: dict


@dataclass
class Scenario:
    name: str
    settings: dict
    conditions: dict[str, ScenarioCase]
    common_weights: dict | None
    quantum_methods: tuple[str, ...]


@dataclass
class Evaluation:
    metadata: dict
    records: list[dict]
    histograms: list[dict]

    def summary(self) -> list[dict]:
        groups = {}
        for row in self.records:
            groups.setdefault((row["condition"], row["method"]), []).append(row)
        summaries = []
        for (condition, method), runs in groups.items():
            times = [run["ms"] for run in runs]
            gaps = [run["gap"] for run in runs if run["gap"] is not None]
            costs = [run["common_score"]["weighted_total"]
                     for run in runs if run["common_score"] is not None]
            summary = {
                "condition": condition, "method": method, "runs": len(runs),
                "valid": len(gaps), "optimal": gaps.count(0.0),
                "best_cost": min(costs, default=None), "best_gap": min(gaps, default=None),
                "median_gap": median(gaps) if gaps else None,
                "median_ms": median(times), "runtime_range": (min(times), max(times)),
            }
            if "valid_pct" in runs[0]:
                summary.update(
                    valid_pct=median(run["valid_pct"] for run in runs),
                    optimal_pct=median(run["optimal_pct"] for run in runs),
                    runs_sampling_optimum=sum(run["optimal_pct"] > 0 for run in runs),
                    depth=median(run["circuit_depth"] for run in runs),
                )
            summaries.append(summary)
        return summaries


def _score(case_data, assignments, weights):
    return score_soft_constraints(case_data, [item.model_dump() for item in assignments],
                                  weights=weights)


def _verified_space(case, encoding, fixture, case_data, weights):
    domains = {exam.id: [] for exam in case.exams}
    for assignment in encoding.assignments:
        domains[assignment.exam_id].append(assignment)
    candidates = list(product(*domains.values()))
    scores = [_score(case_data, candidate, weights).weighted_total
              for candidate in candidates if not validate_timetable(case, candidate).hard_violation_count]
    size = {
        "qubits": encoding.qubit_count, "full_binary_states": 2 ** encoding.qubit_count,
        "one_hot_candidates": len(candidates), "feasible": len(scores),
        "distinct_feasible_costs": sorted(set(scores)), "reference_cost": min(scores),
    }
    size["optimal_timetables"] = scores.count(size["reference_cost"])
    for key in ("qubits", "one_hot_candidates", "feasible"):
        if size[key] != fixture[key]:
            raise ValueError(f"{fixture['path']} has {size[key]} {key}, expected {fixture[key]}")
    if encoding.auxiliary_variable_count:
        raise ValueError("These fixtures are expected to encode without auxiliary variables.")
    return size


def _shot_classifier(case, encoding, case_data, weights, optimum):
    @cache
    def classify(bitstring):
        decoded = encoding.decode(tuple(map(int, bitstring)))
        if not decoded.one_hot_valid:
            return "invalid_assignment"
        if validate_timetable(case, decoded.assignments).hard_violation_count:
            return "hard_conflict"
        cost = _score(case_data, decoded.assignments, weights).weighted_total
        return "optimal" if isclose(cost, optimum, abs_tol=1e-9) else "other_valid"

    return classify


def _record(run, case, case_data, weights, optimum, condition, method, attempt, seed, ms):
    if run.state != "completed":
        raise RuntimeError(f"{condition}, {method}: {run.state} ({run.reason})")
    result = run.result
    assignments = result.assignments
    score = None
    validation = None
    gap = None
    if assignments:
        validation = validate_timetable(case, assignments)
        if validation.hard_violation_count:
            raise ValueError(f"{condition}, {method} returned an invalid timetable")
        score = _score(case_data, assignments, weights)
        gap = score.weighted_total - optimum
        if isclose(gap, 0, abs_tol=1e-9):
            gap = 0.0
        if gap < 0:
            raise ValueError(f"{condition}, {method} returned cost below the verified reference")
    return {
        "condition": condition, "method": method, "attempt": attempt, "seed": seed,
        "ms": ms, "outcome": result.outcome,
        "proof_for_solver_objective": result.optimality_proven,
        "solver_cost": result.score.total if assignments else None,
        "common_score": score.as_dict() if score else None, "gap": gap,
        "hard_violations": validation.hard_violation_count if validation else None,
        "assignments": [item.model_dump() for item in assignments] if assignments else None,
    }


def _check_classical(run, row, condition, common_weights, space):
    if not row["proof_for_solver_objective"] or row["assignments"] is None:
        raise ValueError("Classical baseline did not certify a feasible optimum.")
    reference = 0.0 if condition.get("soft_objectives_enabled") is False else space["reference_cost"]
    if not isclose(row["solver_cost"], reference, abs_tol=1e-9):
        raise ValueError("Classical optimum differs from the verified reference.")
    if condition.get("soft_objectives_enabled") is not False and row["gap"] != 0.0:
        raise ValueError(f"Proven timetable differs from reference weights {common_weights}")
    stats = run.search_statistics
    if stats and (not stats.search_completed
                  or stats.checked_candidates != space["one_hot_candidates"]
                  or stats.feasible_candidates != space["feasible"]):
        raise ValueError("Brute Force counts differ from the verified search space.")


def _record_quantum(row, run, classify, qubits, shots):
    metrics = run.result.quantum
    counts = Counter()
    for bitstring, count in metrics.measurement_counts.items():
        counts[classify(bitstring)] += count
    valid_shots = counts["optimal"] + counts["other_valid"]
    if (metrics.logical_qubits != qubits or metrics.measurement_shots != shots
            or sum(counts.values()) != shots or valid_shots != metrics.feasible_shots
            or bool(valid_shots) != bool(row["assignments"])):
        raise ValueError("Quantum diagnostics disagree with validation of the measured shots.")
    row.update(
        shot_categories=dict(counts), valid_pct=100 * valid_shots / shots,
        optimal_pct=100 * counts["optimal"] / shots, circuit_depth=metrics.circuit_depth,
        optimizer_evaluations=metrics.optimizer_iterations, simulator=metrics.simulator,
    )
    return metrics.measurement_counts


def load_scenario(name: str) -> Scenario:
    """Load the fixtures and condition settings without calling any solver."""
    config = json.loads(CASE_FILE.read_text())
    scenario = config["scenarios"][name]
    conditions = {}
    for label, condition in scenario["conditions"].items():
        fixture = config["fixtures"][condition["fixture"]]
        case_data = json.loads((PROJECT_ROOT / fixture["path"]).read_text())
        if "soft_objectives_enabled" in condition:
            case_data["soft_objectives"] = {
                objective: {"enabled": condition["soft_objectives_enabled"], "weight": weight}
                for objective, weight in scenario["common_weights"].items()
            }
        conditions[label] = ScenarioCase(SchedulingCase.model_validate(case_data), fixture, condition)
    return Scenario(name, config["run_settings"], conditions, scenario.get("common_weights"),
                    tuple(scenario.get("quantum_methods", QUANTUM_SOLVERS)))


def run_scenario(problem: Scenario | str) -> Evaluation:
    """Time direct calls to the existing solvers for a loaded scenario."""
    if isinstance(problem, str):
        problem = load_scenario(problem)
    settings = problem.settings
    records = []
    histograms = []
    condition_details = {}

    for label, item in problem.conditions.items():
        case, fixture, condition = item.case, item.fixture, item.options
        case_data = case.model_dump()
        encoding = build_one_hot_encoding(case)
        eligibility = assess_eligibility(case)
        if eligibility.logical_qubits != encoding.qubit_count or not all(
                method.eligible for method in eligibility.methods.values()):
            raise ValueError(f"{fixture['path']} is not eligible for this experiment.")
        weights = problem.common_weights or {
            objective: setting.weight if setting.enabled else 0.0
            for objective, setting in case.soft_objectives.items()
        }
        space = _verified_space(case, encoding, fixture, case_data, weights)
        classify = _shot_classifier(case, encoding, case_data, weights, space["reference_cost"])

        noise = None
        if "readout_error_rate" in condition:
            noise = AerNoiseConfig(model="readout", error_rate=condition["readout_error_rate"])
        quantum_settings = {
            "QAOA": QAOAConfig(
                shots=settings["shots"], noise=noise, max_evaluations=settings["max_evaluations"],
                repetitions=condition.get("qaoa_repetitions", settings["qaoa_repetitions"]),
            ),
            "VQE": VQEConfig(
                shots=settings["shots"], noise=noise, max_evaluations=settings["max_evaluations"],
                layers=settings["vqe_layers"],
            ),
        }
        quantum_methods = problem.quantum_methods
        methods = CLASSICAL_SOLVERS | {method: QUANTUM_SOLVERS[method] for method in quantum_methods}
        condition_details[label] = {
            "fixture": fixture["path"], "case": case_data, "reference_weights": weights,
            "search_space": space, "hard_penalty": encoding.hard_penalty,
            "quantum_settings": {method: asdict(quantum_settings[method]) for method in quantum_methods},
        }
        for attempt, seed in enumerate(settings["seeds"], start=1):
            for method, solve in methods.items():
                quantum_config = quantum_settings.get(method)
                kwargs = {"config": replace(quantum_config, seed=seed)} if quantum_config else {}
                start = perf_counter()
                run = solve(case, **kwargs)
                ms = (perf_counter() - start) * 1000
                row = _record(run, case, case_data, weights, space["reference_cost"], label, method,
                              attempt, seed if quantum_config else None, ms)
                if quantum_config:
                    counts = _record_quantum(row, run, classify, encoding.qubit_count, settings["shots"])
                    histograms.append({"condition": label, "method": method, "seed": seed,
                                       "measurement_counts": counts})
                else:
                    _check_classical(run, row, condition, weights, space)
                records.append(row)

    return Evaluation(
        metadata={
            "scenario": problem.name, "run_settings": settings, "conditions": condition_details,
            "environment": {
                "platform": platform.platform(), "python": sys.version.split()[0],
                "packages": {name: version(name) for name in
                             ("ortools", "qiskit", "qiskit-algorithms", "qiskit-aer", "scipy")},
                "threads": {name: os.environ.get(name) for name in
                            ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS")},
            },
        },
        records=records, histograms=histograms,
    )


def show_cases(problem: Scenario) -> None:
    """Preview the selected cases before running the experiment."""
    from IPython.display import Markdown, display

    table = [
        "| Condition | Exams | Room capacities | Timeslots | Qubits |",
        "|---|---|---|---|---:|",
    ]
    for label, item in problem.conditions.items():
        case = item.case
        exams = ", ".join(exam.subject for exam in case.exams)
        rooms = ", ".join(str(room.capacity) for room in case.rooms)
        slots = ", ".join(f"{slot.day.title()} {slot.start_time}" for slot in case.slots)
        table.append(f"| {label} | {exams} | {rooms} | {slots} | {item.fixture['qubits']} |")
    seeds = ", ".join(map(str, problem.settings["seeds"]))
    table.extend(("", f"Quantum seeds: {seeds}. Final shots per run: {problem.settings['shots']:,}."))
    display(Markdown("\n".join(table)))


def show_setup(evaluation: Evaluation) -> None:
    """Print the exact fixture, solver settings, and verified case counts."""
    print(json.dumps(evaluation.metadata, indent=2))


def show_results(evaluation: Evaluation) -> None:
    """Display the runtime and quality comparisons in a notebook."""
    from IPython.display import Markdown, display

    rows = evaluation.summary()
    conditions = list(evaluation.metadata["conditions"])
    methods = list(dict.fromkeys(row["method"] for row in rows))
    timings = {(row["condition"], row["method"]): row["median_ms"] for row in rows}
    runtime = [
        "| Solver | " + " | ".join(f"{label} (ms)" for label in conditions) + " |",
        "|---|" + "---:|" * len(conditions),
    ]
    for method in methods:
        times = (f"{timings[label, method]:.2f}" for label in conditions)
        runtime.append(f"| {method} | " + " | ".join(times) + " |")

    quality = [
        "| Condition | Solver | Valid runs | Optimal returns | Best cost | Median absolute gap |",
        "|---|---|---:|---:|---:|---:|",
    ]
    sampling = [
        "| Condition | Solver | Median valid shots (%) | Median optimal shots (%) |",
        "|---|---|---:|---:|",
    ]
    for row in rows:
        best = f"{row['best_cost']:.4f}" if row["best_cost"] is not None else "—"
        gap = f"{row['median_gap']:.4f}" if row["median_gap"] is not None else "—"
        quality.append(
            f"| {row['condition']} | {row['method']} | {row['valid']}/{row['runs']} | "
            f"{row['optimal']}/{row['runs']} | {best} | {gap} |"
        )
        if "valid_pct" in row:
            sampling.append(
                f"| {row['condition']} | {row['method']} | {row['valid_pct']:.2f} | "
                f"{row['optimal_pct']:.2f} |"
            )

    for table in (runtime, quality, sampling):
        display(Markdown("\n".join(table)))

    if evaluation.metadata["scenario"] == "problem_size":
        _show_runtime_chart(conditions, methods, timings)


def _show_runtime_chart(conditions, methods, timings):
    from matplotlib.figure import Figure

    figure = Figure(figsize=(7.5, 4.2), layout="constrained")
    axes = figure.subplots()
    for method, marker in zip(methods, ("o", "s", "^", "D")):
        axes.plot(conditions, [timings[label, method] for label in conditions],
                  marker=marker, label=method)
    axes.set(title="Median runtime on the scheduling benchmarks", ylabel="Wall-clock time (ms)")
    axes.set_yscale("log")
    axes.grid(axis="y", which="major", alpha=0.3)
    axes.legend(ncols=2, frameon=False)
    _display_figure(figure)


def show_histograms(histograms: list[dict], *, seed: int, top: int = 6) -> None:
    """Compare the most frequently measured bitstrings for a single seed."""
    from matplotlib.figure import Figure
    from matplotlib.ticker import MaxNLocator

    selection = [item for item in histograms if item["seed"] == seed]
    if not selection:
        raise ValueError(f"No measurement records for seed {seed}.")
    if top < 1:
        raise ValueError("Show at least one measured bitstring.")

    columns = min(2, len(selection))
    rows = (len(selection) + columns - 1) // columns
    figure = Figure(figsize=(10, 2.8 * rows), layout="constrained")
    figure.suptitle(f"Most frequent measured bitstrings · seed {seed}")
    axes = figure.subplots(rows, columns, squeeze=False).flat
    for item, axis in zip(selection, axes):
        counts = Counter(item["measurement_counts"]).most_common(top)
        bitstrings, shots = zip(*reversed(counts))
        axis.barh(bitstrings, shots, color="#287887")
        axis.set(title=f"{item['condition']} · {item['method']}", xlabel="Shot count")
        axis.tick_params(axis="y", labelsize=8)
        axis.xaxis.set_major_locator(MaxNLocator(integer=True))
    for axis in axes:
        axis.set_visible(False)
    _display_figure(figure)


def show_depth_histograms(evaluation: Evaluation, *, seed: int, top: int | None = None) -> None:
    """Compare observed bitstrings at both depths on the same bitstring axis."""
    from IPython.display import Markdown, display
    from matplotlib.figure import Figure
    from matplotlib.patches import Patch

    labels = ("QAOA p=1", "QAOA p=2")
    if top is not None:
        _show_ranked_histogram(evaluation, seed=seed, top=top, method="QAOA", labels=labels)
        return

    counts = {(item["seed"], item["condition"]): {
        key: value for key, value in item["measurement_counts"].items() if value > 0
    }
              for item in evaluation.histograms if item["method"] == "QAOA"}
    optimal = {(row["seed"], row["condition"]): row["shot_categories"].get("optimal", 0)
               for row in evaluation.records if row["method"] == "QAOA"}
    if any((seed, label) not in counts for label in labels):
        raise ValueError(f"Seed {seed} needs measurements at both QAOA depths.")

    table = [
        "| Seed | Distinct at p=1 | Distinct at p=2 | Seen only at p=2 | Optimal shots at p=1 | Optimal shots at p=2 |",
        "|---:|---:|---:|---:|---:|---:|",
    ]
    for paired_seed in sorted({run_seed for run_seed, label in counts if label == labels[0]}):
        first = counts[paired_seed, labels[0]]
        second = counts[paired_seed, labels[1]]
        table.append(
            f"| {paired_seed} | {len(first)} | {len(second)} | {len(second.keys() - first.keys())} | "
            f"{optimal[paired_seed, labels[0]]} | {optimal[paired_seed, labels[1]]} |"
        )
    display(Markdown("\n".join(table)))

    width = len(next(iter(counts[seed, labels[0]])))
    figure = Figure(figsize=(10, 5.2), layout="constrained")
    figure.suptitle(f"Measured bitstrings at both QAOA depths, seed {seed}")
    axes = figure.subplots(2, 1, sharex=True, sharey=True)
    shared_color, unique_color = "#a4b6bf", "#287887"
    for axis, label, other in zip(axes, labels, reversed(labels)):
        measured = counts[seed, label]
        other_measured = counts[seed, other]
        axis.bar(
            [int(key, 2) for key in measured], [value - 0.8 for value in measured.values()],
            width=0.9, bottom=0.8,
            color=[shared_color if key in other_measured else unique_color for key in measured],
        )
        axis.set(title=label, ylabel="Shot count", yscale="log", ylim=(0.8, None))
        axis.grid(axis="y", which="major", alpha=0.25)
    axes[0].legend(handles=[
        Patch(color=shared_color, label="Observed at both depths"),
        Patch(color=unique_color, label="Observed only at this depth"),
    ], frameon=False)
    axes[-1].set(xlabel=f"Bitstring index (0 = {'0' * width}, {2 ** width - 1} = {'1' * width})",
                 xlim=(-1, 2 ** width))
    _display_figure(figure)


def show_noise_histograms(evaluation: Evaluation, *, seed: int, top: int = 20) -> None:
    """Compare readout-error conditions in one histogram per quantum solver."""
    labels = tuple(evaluation.metadata["conditions"])
    for method in QUANTUM_SOLVERS:
        _show_ranked_histogram(evaluation, seed=seed, top=top, method=method, labels=labels)


def show_noise_feasible_rates(evaluation: Evaluation) -> None:
    """Plot the measured median feasible-shot rate against readout error."""
    from matplotlib.figure import Figure
    from matplotlib.ticker import PercentFormatter

    conditions = evaluation.metadata["conditions"]
    rates = {
        label: settings["quantum_settings"]["QAOA"]["noise"]["error_rate"] * 100
        for label, settings in conditions.items()
    }
    summaries = evaluation.summary()
    figure = Figure(figsize=(8.4, 4.5), layout="constrained")
    axis = figure.subplots()
    for method, color, marker in (("QAOA", "#356fb9", "o"), ("VQE", "#25804e", "s")):
        points = sorted((rates[row["condition"]], row["valid_pct"]) for row in summaries
                        if row["method"] == method)
        x, y = zip(*points)
        axis.plot(x, y, marker=marker, color=color, linewidth=2, label=method)
        for rate, share in points:
            axis.annotate(f"{share:.2f}%", (rate, share), xytext=(0, 8),
                          textcoords="offset points", ha="center", color=color, fontsize=9)
    axis.set_xticks(sorted(rates.values()))
    axis.xaxis.set_major_formatter(PercentFormatter(xmax=100, decimals=0))
    axis.yaxis.set_major_formatter(PercentFormatter(xmax=100, decimals=0))
    axis.set(title="Effect of readout error on feasible-shot rate",
             xlabel="Readout error per bit", ylabel="Median feasible shots", ylim=(0, 40))
    axis.margins(x=0.09)
    axis.grid(axis="y", linestyle="--", alpha=0.25)
    axis.legend(frameon=False, loc="lower left")
    _display_figure(figure)


def show_readout_flip_probabilities(problem: Scenario) -> None:
    """Plot expected readout changes when the input bitstring is fixed."""
    from matplotlib.figure import Figure
    from matplotlib.ticker import PercentFormatter

    bit_counts = {item.fixture["qubits"] for item in problem.conditions.values()}
    if len(bit_counts) != 1:
        raise ValueError("Use the same bitstring length at every readout setting.")
    bits = bit_counts.pop()
    rates = [item.options["readout_error_rate"] for item in problem.conditions.values()]
    no_flips = [(1 - rate) ** bits for rate in rates]
    one_flip = [bits * rate * (1 - rate) ** (bits - 1) for rate in rates]
    multiple_flips = [max(0.0, 1 - none - one) for none, one in zip(no_flips, one_flip)]

    figure = Figure(figsize=(8.4, 4.3), layout="constrained")
    axis = figure.subplots()
    positions = range(len(rates))
    for offset, values, label, color in zip(
        (-1, 0, 1), (no_flips, one_flip, multiple_flips),
        ("0 flipped bits", "1 flipped bit", "2+ flipped bits"),
        ("#607785", "#087d76", "#b74a08"),
    ):
        bars = axis.bar([index + offset * 0.24 for index in positions], values, 0.24,
                        label=label, color=color, zorder=2)
        axis.bar_label(bars, labels=[f"{value:.1%}" for value in values], padding=3, fontsize=9)
    axis.set_xticks(positions, [f"{rate:.0%}" for rate in rates])
    axis.set(title=f"Expected readout changes for a fixed {bits}-bit string",
             xlabel="Readout error per bit", ylabel="Expected probability", ylim=(0, 1.13))
    axis.yaxis.set_major_formatter(PercentFormatter(xmax=1))
    axis.grid(axis="y", alpha=0.22)
    axis.legend(frameon=False)
    _display_figure(figure)


def _show_ranked_histogram(evaluation, *, seed, top, method, labels):
    from IPython.display import Markdown, display
    from matplotlib.figure import Figure
    from matplotlib.patches import Patch

    counts = {
        item["condition"]: {key: value for key, value in item["measurement_counts"].items() if value > 0}
        for item in evaluation.histograms
        if item["method"] == method and item["seed"] == seed
    }
    if any(label not in counts for label in labels):
        raise ValueError(f"{method} seed {seed} needs measurements in every condition.")

    selected = {}
    for row in evaluation.records:
        if row["method"] != method or row["seed"] != seed or not row["assignments"]:
            continue
        label = row["condition"]
        case = SchedulingCase.model_validate(evaluation.metadata["conditions"][label]["case"])
        assignments = [ExamAssignment.model_validate(item) for item in row["assignments"]]
        bits = build_one_hot_encoding(case).encode(assignments)
        selected[label] = "".join(map(str, bits))

    returned = set(selected.values())
    if top < max(1, len(returned)):
        raise ValueError("Choose enough rows to show every returned timetable.")
    measured = set().union(*(counts[label].keys() for label in labels))
    ranked = sorted(measured, key=lambda key: (-max(counts[label].get(key, 0) for label in labels), key))
    others = [key for key in ranked if key not in returned][:top - len(returned)]
    included = returned | set(others)
    bitstrings = [key for key in ranked if key in included]

    figure = Figure(figsize=(max(8, 0.50 * len(bitstrings) + 1.5), 5.2), layout="constrained")
    figure.suptitle(f"{method}: most frequent and returned bitstrings · seed {seed}")
    axis = figure.subplots()
    positions = range(len(bitstrings))
    highlight = "#b74a08"
    colors = ("#607785", "#087d76", "#67619b")
    width = 0.76 / len(labels)
    for index, (label, color) in enumerate(zip(labels, colors)):
        offset = (index - (len(labels) - 1) / 2) * width
        axis.bar(
            [position + offset for position in positions],
            [counts[label].get(key, 0) for key in bitstrings], width,
            color=[highlight if key == selected.get(label) else color for key in bitstrings],
            zorder=2,
        )
    axis.set_xticks(positions, bitstrings, rotation=55, ha="right", fontfamily="monospace")
    for key, tick in zip(bitstrings, axis.get_xticklabels()):
        if key in returned:
            tick.set_color(highlight)
            tick.set_fontweight("bold")
    axis.set(xlabel="Measured bitstring", ylabel="Shot count")
    axis.grid(axis="y", alpha=0.22)
    bar_positions = ("left", "right") if len(labels) == 2 else ("left", "center", "right")
    handles = [Patch(color=color, label=f"{label} ({position})")
               for label, color, position in zip(labels, colors, bar_positions)]
    handles.append(Patch(color=highlight, label="Returned timetable"))
    axis.legend(handles=handles, loc="lower right", bbox_to_anchor=(1, 1.01),
                ncols=len(handles), frameon=False)
    _display_figure(figure)

    table = [f"**{method} returned timetables**", "",
             "| Condition | Returned bitstring | Shots | Share of shots |", "|---|---|---:|---:|"]
    for label in labels:
        key = selected.get(label)
        if key is None:
            table.append(f"| {label} | No valid timetable returned | — | — |")
        else:
            hits = counts[label][key]
            share = hits / sum(counts[label].values())
            table.append(f"| {label} | `{key}` | {hits:,} | {share:.2%} |")
    display(Markdown("\n".join(table)))


def _display_figure(figure) -> None:
    from io import BytesIO

    from IPython.display import Image, display

    buffer = BytesIO()
    figure.savefig(buffer, format="png", dpi=120)
    display(Image(data=buffer.getvalue()))


def show_records(records: list[dict]) -> None:
    """Print raw records as JSON lines, including histograms when requested."""
    for row in records:
        print(json.dumps(row, sort_keys=True))
