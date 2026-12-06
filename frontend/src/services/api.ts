import { toCase } from '@/pages/configure/utils/mapper'
import type { ComparisonJob, EligibilityReport, SolverMethod } from '@/models/results'
import type { Draft } from '@/models/scheduling'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') ?? ''

export async function checkEligibility(draft: Draft, signal?: AbortSignal): Promise<EligibilityReport> {
  const response = await fetch(`${apiBaseUrl}/api/schedules/eligibility`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ case: toCase(draft) }),
    signal,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => undefined)
    const detail = body?.detail
    throw new Error(typeof detail === 'string' ? detail : detail?.[0]?.msg ?? 'Could not check solver availability.')
  }
  return response.json() as Promise<EligibilityReport>
}

export async function submitComparison(
  draft: Draft,
  methods: SolverMethod[],
  signal?: AbortSignal,
  quantumNoise?: { model: 'depolarizing' | 'bit_flip' | 'phase_flip' | 'readout'; error_rate: number; readout_error: number },
): Promise<ComparisonJob> {
  const response = await fetch(`${apiBaseUrl}/api/schedules/compare`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ case: toCase(draft), methods, ...(quantumNoise ? { quantum_noise: quantumNoise } : {}) }),
    signal,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => undefined)
    const detail = body?.detail
    throw new Error(typeof detail === 'string' ? detail : detail?.[0]?.msg ?? 'Could not generate the comparison.')
  }
  return response.json() as Promise<ComparisonJob>
}

export async function getComparison(jobId: string, signal?: AbortSignal): Promise<ComparisonJob> {
  const response = await fetch(`${apiBaseUrl}/api/schedules/compare/${encodeURIComponent(jobId)}`, { signal })
  if (!response.ok) {
    const body = await response.json().catch(() => undefined)
    const detail = body?.detail
    throw new Error(typeof detail === 'string' ? detail : 'Could not retrieve comparison progress.')
  }
  return response.json() as Promise<ComparisonJob>
}
