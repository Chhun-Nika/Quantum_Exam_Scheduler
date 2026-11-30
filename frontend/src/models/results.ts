export type SolverMethod = 'cp_sat' | 'exact_search' | 'qaoa' | 'vqe'

export type MethodEligibility = {
  eligible: boolean
  reason?: { message: string } | null
}

export type EligibilityReport = {
  logical_qubits: number
  quantum_qubit_budget: number
  methods: Record<SolverMethod, MethodEligibility>
}

export type SolverRun = {
  run_id: string
  method: SolverMethod
  state: 'queued' | 'running' | 'completed' | 'timed_out' | 'cancelled' | 'failed' | 'skipped'
  elapsed_ms?: number | null
  reason?: { code?: string; message: string } | null
  result?: {
    outcome: 'feasible' | 'infeasible_proven' | 'no_feasible_found'
    assignments?: { exam_id: string; slot_id: string; room_id: string }[] | null
  } | null
}

export type CompareResponse = { runs: SolverRun[] }
