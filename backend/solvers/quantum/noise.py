"""Selectable, bounded Aer noise models for controlled quantum experiments."""

from dataclasses import dataclass
from typing import TYPE_CHECKING, Literal

if TYPE_CHECKING:
    from qiskit_aer.noise import NoiseModel

NoiseModelName = Literal["depolarizing", "bit_flip", "phase_flip", "readout"]
MAX_ERROR_RATE = 0.05
_ONE_QUBIT_GATES = ["rx", "ry", "rz", "sx", "x"]


@dataclass(frozen=True)
class AerNoiseConfig:
    """One selectable gate-noise model with optional symmetric readout error.

    ``error_rate`` and ``readout_error`` are probabilities, not percentages.
    Both are deliberately capped at 5% so UI experiments stay interpretable.
    """

    model: NoiseModelName = "depolarizing"
    error_rate: float = 0.01
    readout_error: float = 0.0

    def __post_init__(self):
        if self.model not in ("depolarizing", "bit_flip", "phase_flip", "readout"):
            raise ValueError("model must be depolarizing, bit_flip, phase_flip, or readout")
        if self.model == "readout" and self.readout_error:
            raise ValueError("readout model uses error_rate; do not also set readout_error")
        for name in ("error_rate", "readout_error"):
            value = getattr(self, name)
            if not isinstance(value, (int, float)) or not 0 <= value <= MAX_ERROR_RATE:
                raise ValueError(f"{name} must be a probability between 0 and {MAX_ERROR_RATE}")

    def build_model(self) -> "NoiseModel":
        from qiskit_aer.noise import ReadoutError, NoiseModel, depolarizing_error, pauli_error

        noise_model = NoiseModel()
        if self.error_rate and self.model != "readout":
            if self.model == "depolarizing":
                noise_model.add_all_qubit_quantum_error(
                    depolarizing_error(self.error_rate, 1), _ONE_QUBIT_GATES,
                )
                noise_model.add_all_qubit_quantum_error(depolarizing_error(self.error_rate, 2), ["cx"])
            else:
                pauli = "X" if self.model == "bit_flip" else "Z"
                error = pauli_error([(pauli, self.error_rate), ("I", 1 - self.error_rate)])
                noise_model.add_all_qubit_quantum_error(error, _ONE_QUBIT_GATES)
                # A one-qubit Pauli error after CX is applied independently to
                # each output qubit, avoiding an implicit correlated-error model.
                noise_model.add_all_qubit_quantum_error(error.tensor(error), ["cx"])
        measurement_error = self.error_rate if self.model == "readout" else self.readout_error
        if measurement_error:
            p = measurement_error
            noise_model.add_all_qubit_readout_error(ReadoutError([[1 - p, p], [p, 1 - p]]))
        return noise_model

    def as_dict(self) -> dict[str, object]:
        return {"enabled": True, "model": self.model, "error_rate": self.error_rate,
                "readout_error": self.error_rate if self.model == "readout" else self.readout_error,
                "maximum_error_rate": MAX_ERROR_RATE}


IDEAL_NOISE_SETTINGS: dict[str, object] = {"enabled": False, "model": "ideal_statevector", "error_rate": 0.0}
