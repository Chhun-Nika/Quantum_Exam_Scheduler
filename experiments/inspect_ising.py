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
    hamiltonian, offset = encoding.to_ising()

    def label(index: int) -> str:
        assignment = encoding.assignments[index]
        return f"{index}: {assignment.exam_id}, {assignment.slot_id}, {assignment.room_id}"

    print(f"Assignment variables: {encoding.original_variable_count}")
    print(f"QUBO variables: {encoding.qubo.get_num_vars()} (auxiliary: {encoding.auxiliary_variable_count})")
    print(f"Logical qubits: {encoding.qubit_count}")
    print(f"Hard penalty: {encoding.hard_penalty:.6g}; soft upper bound: {encoding.soft_upper_bound:.6g}")
    print("\n--- Bit mapping (index: exam, slot, room) ---")
    for index in range(encoding.qubit_count):
        print(label(index))
    print(f"\n--- Ising offset ---\n{offset:.6g}")
    print("\n--- Qiskit SparsePauliOp ---")
    print(hamiltonian)
    print("\n--- QUBO objective ---")
    print(encoding.qubo.objective)


if __name__ == "__main__":
    main()
