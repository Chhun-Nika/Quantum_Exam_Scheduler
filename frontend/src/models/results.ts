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
