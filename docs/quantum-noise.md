# Paired ideal and noisy simulations

The project supports a controlled Aer comparison for both VQE and QAOA:

- `solve_vqe_paired(case, config=..., noise=...)`
- `solve_qaoa_paired(case, config=..., noise=...)`

Each helper runs the identical scheduling case twice: first with the ideal
statevector primitive and then with Qiskit Aer. The case, initial seed, qubit
limit, ansatz depth/repetitions, optimizer budget, and final measurement-shot
budget are identical. Only the Aer noise model differs. These helpers reject a
configuration that already has noise attached, avoiding accidental unmatched
comparisons.

## Supported Aer noise model

The user selects one gate-noise model per run. Gate and optional readout rates
are probabilities capped at 5% (`0.05`), shown as percentages in the UI.

| Model | Error rate meaning | Applied to |
| --- | ---: | --- |
| `depolarizing` | random Pauli disturbance | all supported gates |
| `bit_flip` | an extra X error | all supported gates |
| `phase_flip` | an extra Z error | all supported gates |
| `readout` | reported bit flips | every measured qubit |
| Optional readout error | combine with a gate-noise model | every measured qubit |

Readout error is symmetric: a measured `0` or `1` flips with the configured
probability. The UI's **Ideal / noiseless** selection sends no Aer noise model.
This is a reproducible synthetic comparison model, not a calibration of a
named quantum processor.

Every quantum result records the simulator, complete noise settings, seed,
shot count, circuit depth, feasible-shot count/rate, and best valid score when
one was measured. `no_feasible_found` remains a valid outcome for an
approximate algorithm and does not prove the scheduling case infeasible.

Noisy VQE uses `estimation_shots` (default 128) for each optimizer evaluation
and `shots` (default 4096) for the final timetable measurement. Paired VQE
runs use Aer's sampled statevector estimator for both conditions, rather than
an exact ideal expectation, so optimizer conditions are matched. The
optimizer-shot budget and estimation mode are recorded in `optimizer_settings`.

## Plotting an experiment

`experiments.plot_noise_comparison` runs the same case over chosen rates and
creates a two-panel grouped-bar PNG: each selected noisy condition is shown
beside the matching ideal baseline for feasible-shot rate and best valid soft
score. Rate zero is the ideal baseline; rates must not exceed 5%.

```powershell
.\.venv\Scripts\python.exe -m experiments.plot_noise_comparison data/optimization-demo.json `
  --methods qaoa vqe --models readout bit_flip --rates 0 0.01 0.02 0.03 0.04 0.05 `
  --output noise-comparison.png
```

To inspect the actual measured bitstrings rather than summary metrics, use
`experiments.plot_measurement_distribution`. It creates a grouped distribution
bar chart for the top outcomes and a CSV with every observed ideal/noisy
bitstring and its count/probability.

```powershell
.\.venv\Scripts\python.exe -m experiments.plot_measurement_distribution data/optimization-demo.json `
  --method vqe --model depolarizing --rate 0.01 --shots 4096 --evaluations 100 `
  --output vqe-depolarizing-distribution.png
```

Example:

```python
from backend.solvers.quantum.noise import AerNoiseConfig
from backend.solvers.quantum.qaoa import QAOAConfig, solve_qaoa_paired

pair = solve_qaoa_paired(
    case,
    config=QAOAConfig(repetitions=1, max_evaluations=20, shots=256, seed=42),
    noise=AerNoiseConfig(model="bit_flip", error_rate=0.01, readout_error=0.005),
)
ideal, noisy = pair.noiseless, pair.noisy
```
