"""Print the shared assignment mapping and Ising coefficients for a case."""

import argparse
import json
from pathlib import Path

from backend.core.case import SchedulingCase
from backend.solvers.quantum.encoding import EmptyAssignmentDomain, build_one_hot_encoding


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", type=Path, help="Path to a shared-format case JSON file")
    args = parser.parse_args()
    data = json.loads(args.case.read_text(encoding="utf-8"))
    # The reference fixtures carry a descriptive label outside the case model.
    data.pop("id", None)
    try:
        encoding = build_one_hot_encoding(SchedulingCase.model_validate(data))
    except EmptyAssignmentDomain as error:
        parser.exit(1, f"Infeasible: {error}\n")
    ising = encoding.to_ising()

    def label(index: int) -> str:
        assignment = encoding.assignments[index]
        return f"{index}: {assignment.exam_id}, {assignment.slot_id}, {assignment.room_id}"

    print(f"Logical qubits: {encoding.qubit_count}")
    print(f"Linear coefficients: {len(ising.linear)}; interactions: {len(ising.quadratic)}")
    print("\n--- Bit mapping (index: exam, slot, room) ---")
    for index in range(encoding.qubit_count):
        print(label(index))
    print(f"\n--- Ising offset ---\n{ising.offset} ({float(ising.offset):.6g})")
    print("\n--- Individual spin coefficients (h) ---")
    for index, value in sorted(ising.linear.items()):
        print(f"{label(index)}: {value} ({float(value):.6g})")
    print("\n--- Interaction coefficients (J) ---")
    for (left, right), value in sorted(ising.quadratic.items()):
        print(f"[{label(left)}] <-> [{label(right)}]: {value} ({float(value):.6g})")


if __name__ == "__main__":
    main()
