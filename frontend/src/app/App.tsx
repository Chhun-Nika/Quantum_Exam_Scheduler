import { useEffect, useRef, useState } from 'react'
import { Workspace } from '@/components/layout/Workspace'
import { ConfigurePage } from '@/pages/configure/ConfigurePage'
import { exampleDraft, storageKey } from '@/pages/configure/utils/defaults'
import { validate } from '@/pages/configure/utils/validation'
import { GeneratePage } from '@/pages/generate/GeneratePage'
import { ResultsPage } from '@/pages/results/ResultsPage'
import type { ComparisonJob, EligibilityReport } from '@/models/results'
import type { Draft } from '@/models/scheduling'
import { checkEligibility } from '@/services/api'

function readDraft(): Draft {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved) {
      const parsed = JSON.parse(saved) as Draft
      return {
        ...parsed,
        subjects: parsed.subjects.map(subject => ({
          ...subject,
          sessions: subject.sessions.map(session => {
            const legacy = session as typeof session & { groupId?: string }
            const { groupId, ...current } = legacy
            return {
              ...current,
              groupIds: Array.isArray(session.groupIds) ? session.groupIds : groupId ? [groupId] : [],
            }
          }),
        })),
      }
    }
  } catch {
    return exampleDraft()
  }
  return exampleDraft()
}

export function App() {
  const [draft, setDraft] = useState(readDraft)
  const [storageUnavailable, setStorageUnavailable] = useState(false)
  const [report, setReport] = useState<EligibilityReport>()
  const [qubitReport, setQubitReport] = useState<EligibilityReport>()
  const [qubitLoading, setQubitLoading] = useState(false)
  const [comparison, setComparison] = useState<ComparisonJob>()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const eligibilityRequest = useRef<AbortController | null>(null)
  const qubitRequest = useRef<AbortController | null>(null)
  const state = validate(draft)
  const stage = comparison ? 'Results' : report ? 'Generate' : 'Configure'

  useEffect(() => {
    const persist = () => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(draft))
        return true
      } catch {
        return false
      }
    }
    const timer = window.setTimeout(() => setStorageUnavailable(!persist()), 500)
    const saveBeforeLeaving = () => { persist() }
    window.addEventListener('pagehide', saveBeforeLeaving)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', saveBeforeLeaving)
    }
  }, [draft])

  useEffect(() => () => {
    eligibilityRequest.current?.abort()
    qubitRequest.current?.abort()
  }, [])

  useEffect(() => {
    qubitRequest.current?.abort()
    if (!state.ready) {
      setQubitReport(undefined)
      setQubitLoading(false)
      return
    }

    const controller = new AbortController()
    qubitRequest.current = controller
    setQubitLoading(true)
    const timer = window.setTimeout(() => {
      void checkEligibility(draft, controller.signal)
        .then(eligibility => {
          if (!controller.signal.aborted) {
            setQubitReport(eligibility)
            setQubitLoading(false)
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setQubitReport(undefined)
            setQubitLoading(false)
          }
        })
    }, 300)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [draft, state.ready])

  function update(transform: (current: Draft) => Draft) {
    eligibilityRequest.current?.abort()
    eligibilityRequest.current = null
    qubitRequest.current?.abort()
    qubitRequest.current = null
    setChecking(false)
    setError('')
    setComparison(undefined)
    setQubitReport(undefined)
    setQubitLoading(false)
    setDraft(transform)
  }

  async function continueToGenerate() {
    if (!state.ready || eligibilityRequest.current) return
    const controller = new AbortController()
    eligibilityRequest.current = controller
    setChecking(true)
    setError('')
    try {
      const eligibility = await checkEligibility(draft, controller.signal)
      if (!controller.signal.aborted) {
        setReport(eligibility)
        window.scrollTo({ top: 0 })
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof TypeError ? 'Could not reach the scheduling API. Try again.' :
          failure instanceof Error ? failure.message : 'Could not check solver availability.')
      }
    } finally {
      if (eligibilityRequest.current === controller) {
        eligibilityRequest.current = null
        setChecking(false)
      }
    }
  }

  const showConfigure = () => { setComparison(undefined); setReport(undefined); window.scrollTo({ top: 0 }) }
  const showGenerate = () => { setComparison(undefined); window.scrollTo({ top: 0 }) }
  return <Workspace stage={stage} onConfigure={showConfigure}>
    {comparison
      ? <ResultsPage response={comparison} draft={draft} onUpdate={setComparison}
          onBack={showGenerate} onConfigure={showConfigure} />
      : report
      ? <GeneratePage draft={draft} report={report} onBack={showConfigure}
          onComplete={response => { setComparison(response); window.scrollTo({ top: 0 }) }} />
      : <ConfigurePage draft={draft} state={state} storageUnavailable={storageUnavailable}
          pending={checking} error={error} eligibility={qubitReport} qubitLoading={qubitLoading} update={update}
          onContinue={() => void continueToGenerate()} />}
  </Workspace>
}
