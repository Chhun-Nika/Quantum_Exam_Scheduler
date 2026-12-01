export type SolverMethod = 'cp_sat' | 'exact_search' | 'qaoa' | 'vqe'

export type MethodEligibility = {
  eligible: boolean
  reason?: RunReason | null
}

export type EligibilityReport = {
  logical_qubits: number
  quantum_qubit_budget: number
  methods: Record<SolverMethod, MethodEligibility>
}

export type RunReason = { code?: string; message: string }
export type ExamAssignment = { exam_id: string; slot_id: string; room_id: string }
export type ValidationDetails = {
  hard_violation_count: number
  violations: { rule_id: string; message: string; exam_ids: string[] }[]
}
export type ScoreComponent = { enabled: boolean; weight: number; value: number }
export type SoftScore = { total: number; components: Record<string, ScoreComponent> }
export type QuantumMetrics = {
  simulator?: string | null
  noise_settings?: Record<string, unknown> | null
  logical_qubits?: number | null
  original_assignment_variables?: number | null
  qubo_variables?: number | null
  auxiliary_variables?: number | null
  hard_penalty?: number | null
  soft_objective_upper_bound?: number | null
  ising_offset?: number | null
  circuit_depth?: number | null
  optimizer_iterations?: number | null
  measurement_shots?: number | null
  measurement_counts?: Record<string, number> | null
  feasible_shots?: number | null
  feasible_shot_rate?: number | null
  best_measured_energy?: number | null
  best_valid_score?: number | null
  circuit_settings?: Record<string, unknown> | null
  optimizer_settings?: Record<string, unknown> | null
  sampling_seed?: number | null
}
export type SolverResult = {
  outcome: 'feasible' | 'infeasible_proven' | 'no_feasible_found'
  assignments?: ExamAssignment[] | null
  optimality_proven?: boolean | null
  score?: SoftScore | null
  validation?: ValidationDetails | null
  candidate_validation?: ValidationDetails | null
  quantum?: QuantumMetrics | null
}

export type SolverRun = {
  run_id: string
  method: SolverMethod
  state: 'queued' | 'running' | 'completed' | 'timed_out' | 'cancelled' | 'failed' | 'skipped'
  elapsed_ms?: number | null
  reason?: RunReason | null
  result?: SolverResult | null
  progress?: { current_iteration: number; max_iterations?: number | null } | null
  search_statistics?: Record<string, number | boolean | null> | null
}

export type ComparisonJobState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'

export type ComparisonJob = {
  job_id: string
  state: ComparisonJobState
  created_at: string
  updated_at: string
  runs: SolverRun[]
  reason?: RunReason | null
}
