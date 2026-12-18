import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { Button, Dropdown, Icon } from '@/components/ui'
import type { ComparisonJob, QuantumMetrics, SolverRun } from '@/models/results'
import type { Draft } from '@/models/scheduling'
import { getComparison, submitComparison } from '@/services/api'
import {
  formatMetricValue, formatRuntime, humanize, isValidRun, methodDetails, runStatus,
  timetableSessions, weekdayNames,
} from './utils/result-view'
import { exportTimetablePdf } from './utils/export-pdf'

type Tab = 'timetable' | 'comparison' | 'quantum'
const tabs: { id: Tab; label: string; icon: 'calendarDays' | 'swap' | 'atom' }[] = [
  { id: 'timetable', label: 'Timetable', icon: 'calendarDays' },
  { id: 'comparison', label: 'Algorithm comparison', icon: 'swap' },
  { id: 'quantum', label: 'Quantum analysis', icon: 'atom' },
]
const subjectColors = ['blue', 'purple', 'amber', 'green', 'rose', 'teal']
const quantumMethods = ['qaoa', 'vqe'] as const
type QuantumMethod = typeof quantumMethods[number]
type NoiseExperiment = { state: 'running' | 'complete' | 'error'; run?: SolverRun; message?: string }
type NoiseModel = 'depolarizing' | 'bit_flip' | 'phase_flip' | 'readout'
type NoiseSettings = { model: NoiseModel; errorRate: number; readoutError: number }
const noiseModelLabels: Record<NoiseModel, string> = {
  depolarizing: 'Depolarizing', bit_flip: 'Bit flip', phase_flip: 'Phase flip', readout: 'Readout',
}
const noiseModelOptions = Object.entries(noiseModelLabels).map(([value, label]) => ({ value, label }))
const defaultNoiseSettings = (): NoiseSettings => ({ model: 'depolarizing', errorRate: 0.01, readoutError: 0 })

function formatNoiseRate(value: number) {
  return `${Number((value * 100).toFixed(1))}%`
}

function readQuery(response: ComparisonJob) {
  const query = new URLSearchParams(window.location.search)
  const requestedTab = query.get('tab') as Tab | null
  const requestedSolver = query.get('solver')
  return {
    tab: tabs.some(item => item.id === requestedTab) ? requestedTab! : 'timetable' as Tab,
    solver: response.runs.find(run => run.method === requestedSolver && isValidRun(run))?.run_id,
  }
}

function Header({ icon, title, subtitle, actions }: {
  icon: 'grid' | 'calendarDays' | 'chart' | 'atom'; title: string; subtitle: string; actions?: React.ReactNode
}) {
  return <div className="results-card-header">
    <span className={`icon-chip${icon === 'atom' ? ' quantum-icon-chip' : ''}`}><Icon name={icon} size={21} /></span>
    <div className="results-header-copy"><h2>{title}</h2><p>{subtitle}</p></div>
    {actions && <div className="results-header-actions">{actions}</div>}
  </div>
}

function SolverCard({ run, selected, onSelect, onDetails }: {
  run: SolverRun; selected: boolean; onSelect: () => void; onDetails: () => void
}) {
  const details = methodDetails[run.method]
  const status = runStatus(run)
  const valid = isValidRun(run)
  return <button className={`solver-result-card${selected ? ' is-selected' : ''}`} type="button"
    aria-pressed={selected} onClick={() => valid ? onSelect() : onDetails()}>
    <span className={`solver-result-top ${details.kind}`}>
      <span className="solver-result-title"><span><strong>{details.name}</strong></span>
        <small>{details.kind === 'quantum' ? 'Quantum solver' : 'Classical solver'}</small></span>
      {selected && <span className="selected-pill" aria-label="Selected solver" title="Selected">
        <Icon name="check" size={13} strokeWidth={2.8} />
      </span>}
    </span>
    <span className={`solver-status ${status.tone}${status.tone === 'success' ? ' result-status-pill' : ''}`}>
      {status.label === 'Running...' ? <span className="result-spinner" />
        : status.tone !== 'success' && <span className="solver-status-dot" />}
      {status.label}
      {run.progress && <small>{run.progress.current_iteration}{run.progress.max_iterations ? ` / ${run.progress.max_iterations}` : ''}</small>}
    </span>
    <span className="solver-metrics">
      <span><small>Soft cost</small><strong>{run.result?.score?.total == null ? '—' : formatMetricValue(run.result.score.total)}</strong></span>
      <span><small>Runtime</small><strong>{formatRuntime(run.elapsed_ms)}</strong></span>
    </span>
    {!valid && <span className="solver-card-action" onClick={event => { event.stopPropagation(); onDetails() }}>
      View details <Icon name="right" size={14} />
    </span>}
  </button>
}

function SolverResults({ runs, selectedId, onSelect, onDetails }: {
  runs: SolverRun[]; selectedId?: string;
  onSelect: (run: SolverRun) => void; onDetails: (run: SolverRun) => void
}) {
  const groups = (['classical', 'quantum'] as const).map(kind => ({
    kind, runs: runs.filter(run => methodDetails[run.method].kind === kind),
  }))
  return <section className="results-card solver-results-section">
    <Header icon="grid" title="Solver results" subtitle="Each solver ran independently against the same scenario and constraints." />
    <div className="solver-groups">{groups.map(group => <section className="solver-result-group" key={group.kind}>
      <h3><Icon name={group.kind === 'quantum' ? 'atom' : 'monitor'} size={18} /> {group.kind} solvers</h3>
      <div className="solver-card-grid">{group.runs.map(run => <SolverCard key={run.run_id} run={run}
        selected={selectedId === run.run_id}
        onSelect={() => onSelect(run)} onDetails={() => onDetails(run)} />)}</div>
    </section>)}</div>
  </section>
}

function ResultTabs({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  function move(event: React.KeyboardEvent, index: number) {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    onChange(tabs[next].id)
    tabRefs.current[next]?.focus()
  }
  return <div className="result-tabs" role="tablist" aria-label="Result views">{tabs.map((tab, index) =>
    <button key={tab.id} ref={element => { tabRefs.current[index] = element }} type="button" role="tab"
      aria-selected={active === tab.id} onKeyDown={event => move(event, index)} onClick={() => onChange(tab.id)}>
      <Icon name={tab.icon} size={16} /> {tab.label}
    </button>)}</div>
}

function TimetableGrid({ run, draft, differences = new Set<string>(), scrollRef, onScroll }: {
  run: SolverRun; draft: Draft; differences?: Set<string>;
  scrollRef?: React.RefCallback<HTMLDivElement>; onScroll?: React.UIEventHandler<HTMLDivElement>
}) {
  const [tooltip, setTooltip] = useState<{ text: string; top: number; left: number }>()
  const sessions = timetableSessions(run, draft)
  const subjects = [...new Map(sessions.map(session => [session.subjectId, { id: session.subjectId, name: session.name }])).values()]
  const times = [...new Map(draft.availability.flatMap(day => day.timeslots.map(slot =>
    [`${slot.start}-${slot.end}`, { start: slot.start, end: slot.end }] as const))).values()]
    .sort((a, b) => a.start.localeCompare(b.start))
  return <>
    <div className="timetable-scroll results-scroll" role="region"
      aria-label={`${methodDetails[run.method].name} timetable`} tabIndex={0} ref={scrollRef} onScroll={event => {
      setTooltip(undefined)
      onScroll?.(event)
    }}>
      <table className="timetable-grid">
        <thead><tr><th scope="col">Time</th>{draft.availability.map(day =>
          <th scope="col" key={day.day}>{weekdayNames[day.day]}</th>)}</tr></thead>
        <tbody>{times.map(time => <tr key={`${time.start}-${time.end}`}>
          <th scope="row"><strong>{time.start}</strong><small>{time.end}</small></th>
          {draft.availability.map(day => {
            const cells = sessions.filter(session => session.day === day.day && session.start === time.start && session.end === time.end)
            return <td key={day.day}><div className="session-stack">{cells.map(session => {
              const color = subjectColors[Math.max(0, draft.subjects.findIndex(subject => subject.id === session.subjectId)) % subjectColors.length]
              const detail = `${session.name} · ${session.group} · ${session.teacher} · ${session.room} · ${weekdayNames[session.day]} ${session.start}–${session.end} · ${session.students} students`
              const showTooltip = (element: HTMLButtonElement) => {
                const rect = element.getBoundingClientRect()
                const width = 260
                const estimatedHeight = 92
                const top = rect.bottom + 8 + estimatedHeight < window.innerHeight
                  ? rect.bottom + 8 : Math.max(12, rect.top - estimatedHeight - 8)
                const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
                setTooltip({ text: detail, top, left })
              }
              return <button key={session.id} type="button" className={`session-block subject-${color}${differences.has(session.id) ? ' differs' : ''}`}
                aria-label={`${session.name}, ${session.group}, ${session.room}, ${session.teacher}`}
                onMouseEnter={event => showTooltip(event.currentTarget)} onMouseLeave={() => setTooltip(undefined)}
                onFocus={event => showTooltip(event.currentTarget)} onBlur={() => setTooltip(undefined)}>
                <small>{session.code}</small><strong>{session.name}</strong><span>{session.group}</span>
                <footer><span><Icon name="building" size={13} /> {session.room}</span><span><Icon name="user" size={13} /> {session.teacher}</span></footer>
              </button>
            })}</div></td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <div className="timetable-legend">{subjects.map(subject => {
      const color = subjectColors[Math.max(0, draft.subjects.findIndex(item => item.id === subject.id)) % subjectColors.length]
      return <span key={subject.id}><i className={`legend-${color}`} /> {subject.name}</span>
    })}</div>
    {tooltip && createPortal(<div className="timetable-session-tooltip" role="tooltip"
      style={{ top: tooltip.top, left: tooltip.left }}>{tooltip.text}</div>, document.body)}
  </>
}

function MetricsBar({ run, compact = false }: { run: SolverRun; compact?: boolean }) {
  const status = runStatus(run)
  return <div className={`result-metrics-bar${compact ? ' compact' : ''}`}>
    <div className={`selected-solver-label ${methodDetails[run.method].kind}`}>
      <span><small>{compact ? 'Solver' : 'Selected solver'}</small>
        <strong className="selected-solver-name">{methodDetails[run.method].name}</strong>
      </span>
    </div>
    <div className="inspection-metric"><small>Result</small><strong className={`result-status-pill ${status.tone}`}>{status.label}</strong></div>
    <div className="inspection-metric"><small>Soft cost</small><strong className="inspection-metric-number">{run.result?.score?.total == null ? '—' : formatMetricValue(run.result.score.total)}</strong></div>
    <div className="inspection-metric"><small>Runtime</small><strong className="inspection-metric-number">{formatRuntime(run.elapsed_ms)}</strong></div>
  </div>
}

function differentExamIds(runs: SolverRun[]) {
  const placements = new Map<string, Set<string>>()
  runs.forEach(run => (run.result?.assignments ?? []).forEach(assignment => {
    const options = placements.get(assignment.exam_id) ?? new Set<string>()
    options.add(`${assignment.slot_id}|${assignment.room_id}`)
    placements.set(assignment.exam_id, options)
  }))
  return new Set([...placements].filter(([, options]) => options.size > 1).map(([examId]) => examId))
}

function TimetablePanel({ runs, selected, draft }: { runs: SolverRun[]; selected: SolverRun; draft: Draft }) {
  const [compare, setCompare] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const scrollContainers = useRef(new Map<string, HTMLDivElement>())
  const groups = (['classical', 'quantum'] as const).map(kind => ({
    kind, runs: runs.filter(run => methodDetails[run.method].kind === kind),
  })).map(group => ({
    ...group, differences: differentExamIds(group.runs),
  })).filter(group => group.runs.length)
  function syncGroup(groupRuns: SolverRun[], sourceId: string, left: number) {
    const groupIds = new Set(groupRuns.map(run => run.run_id))
    scrollContainers.current.forEach((element, runId) => {
      if (groupIds.has(runId) && runId !== sourceId && element.scrollLeft !== left) element.scrollLeft = left
    })
  }
  async function exportPdf() {
    if (compare || exporting) return
    setExporting(true)
    setExportError('')
    try {
      await exportTimetablePdf(selected, draft)
    } catch {
      setExportError('The timetable PDF could not be generated. Try again.')
    } finally {
      setExporting(false)
    }
  }
  return <section className="results-card" role="tabpanel" aria-label="Timetable">
    <Header icon="calendarDays" title="Timetable inspection" subtitle="Review the examination schedule produced by the selected solver."
      actions={<><Button variant="primary" disabled={compare || exporting} title={compare ? 'Exit compare mode to export one timetable.' : undefined}
        onClick={() => void exportPdf()}><Icon name="download" size={16} /> {exporting ? 'Exporting...' : 'Export PDF'}</Button>
        {runs.length > 1 && <Button className={compare ? 'compare-active' : ''} onClick={() => setCompare(value => !value)}>
          <Icon name="swap" size={16} /> {compare ? 'Exit compare' : 'Compare timetables'}</Button>}</>} />
    {exportError && <div className="results-poll-error" role="alert"><Icon name="warning" size={17} />
      <span>{exportError}</span><Button variant="text" onClick={() => setExportError('')}>Dismiss</Button></div>}
    {!compare && <><MetricsBar run={selected} />
      <TimetableGrid run={selected} draft={draft} /></>}
    {compare && <>
      <div className="all-timetable-groups">{groups.map(group => <section className="all-timetable-group" key={group.kind}>
        <h3><Icon name={group.kind === 'quantum' ? 'atom' : 'monitor'} size={18} /> {group.kind} solvers</h3>
        <div className="difference-summary">{group.differences.size} {group.differences.size === 1 ? 'session is' : 'sessions are'} placed differently within the {group.kind} results</div>
        <div className="compare-all-timetables">{group.runs.map(run => <article className="compared-timetable" key={run.run_id}>
          <MetricsBar run={run} compact />
          <TimetableGrid run={run} draft={draft} differences={group.differences}
            scrollRef={element => {
              if (element) scrollContainers.current.set(run.run_id, element)
              else scrollContainers.current.delete(run.run_id)
            }} onScroll={event => syncGroup(group.runs, run.run_id, event.currentTarget.scrollLeft)} />
        </article>)}</div>
      </section>)}</div>
    </>}
  </section>
}

function ComparisonPanel({ runs, selectedId, onSelect }: { runs: SolverRun[]; selectedId?: string; onSelect: (run: SolverRun) => void }) {
  const [sort, setSort] = useState<'cost' | 'runtime'>('cost')
  const sorted = [...runs].sort((a, b) => sort === 'cost'
    ? (a.result?.score?.total ?? Infinity) - (b.result?.score?.total ?? Infinity)
    : (a.elapsed_ms ?? Infinity) - (b.elapsed_ms ?? Infinity))
  const valid = runs.filter(isValidRun)
  const lowestCost = Math.min(...valid.map(run => run.result?.score?.total ?? Infinity))
  const lowestRuntime = Math.min(...valid.map(run => run.elapsed_ms ?? Infinity))
  return <section className="results-card" role="tabpanel" aria-label="Algorithm comparison">
    <Header icon="chart" title="Algorithm comparison" subtitle="Compare feasibility, solution quality, and runtime across every solver." />
    <div className="comparison-table-scroll results-scroll" role="region" aria-label="Solver comparison table" tabIndex={0}><table className="comparison-table">
      <thead><tr><th>Solver</th><th>Type</th><th>Status</th><th>Feasibility</th><th>Hard violations</th>
        <th><button onClick={() => setSort('cost')}>Soft cost</button></th><th><button onClick={() => setSort('runtime')}>Runtime</button></th><th>Scheduled exams</th></tr></thead>
      <tbody>{sorted.map(run => {
        const status = runStatus(run); const assignments = run.result?.assignments?.length ?? 0
        return <tr key={run.run_id} className={selectedId === run.run_id ? 'selected-row' : ''} onClick={() => isValidRun(run) && onSelect(run)}>
          <th scope="row">{methodDetails[run.method].name}</th><td>{humanize(methodDetails[run.method].kind)}</td>
          <td><span className={`table-status ${status.tone}`}>{status.label}</span></td><td>{isValidRun(run) ? 'Valid' : '—'}</td>
          <td>{run.result?.validation?.hard_violation_count ?? run.result?.candidate_validation?.hard_violation_count ?? '—'}</td>
          <td className={run.result?.score?.total === lowestCost ? 'best-cell' : ''}>{run.result?.score?.total == null ? '—' : formatMetricValue(run.result.score.total)}</td>
          <td className={run.elapsed_ms === lowestRuntime ? 'best-cell' : ''}>{formatRuntime(run.elapsed_ms)}</td><td>{assignments}</td>
        </tr>
      })}</tbody>
    </table></div>
    {runs.length > 1 && <div className="comparison-charts">
      <RuntimeBarChart runs={runs} />
    </div>}
  </section>
}

function RuntimeBarChart({ runs }: { runs: SolverRun[] }) {
  const data = runs.map(run => ({
    name: methodDetails[run.method].name,
    runtime: isValidRun(run) ? run.elapsed_ms ?? 0 : 0,
    label: isValidRun(run) ? formatRuntime(run.elapsed_ms) : 'N/A',
    color: '#537B70',
  }))
  return <section className="metric-chart">
    <h3>Runtime per solver</h3>
    <div className="results-scroll" role="region" aria-label="Runtime chart" tabIndex={0}>
      <div className="runtime-chart-canvas">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 28, right: 24, bottom: 12, left: 8 }}>
            <CartesianGrid vertical={false} stroke="#eef1ef" />
            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#5c6b64', fontSize: 12 }} />
            <YAxis axisLine={false} tickLine={false} width={52} tick={{ fill: '#8a978f', fontSize: 11 }}
              tickFormatter={value => formatRuntime(Number(value))} />
            <Tooltip cursor={{ fill: '#f3f6f4' }} formatter={value => [formatRuntime(Number(value)), 'Runtime']}
              contentStyle={{ border: '1px solid #e4e8e5', borderRadius: 10, fontFamily: 'inherit', fontSize: 12 }} />
            <Bar dataKey="runtime" radius={[6, 6, 0, 0]} maxBarSize={72} isAnimationActive={false}>
              {data.map(item => <Cell key={item.name} fill={item.color} />)}
              <LabelList dataKey="label" position="top" fill="#1c2b25" fontSize={12} fontWeight={600} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  </section>
}

function NoiseRateSlider({ label, value, onChange }: {
  label: string; value: number; onChange: (value: number) => void
}) {
  const progress = `${value / 0.05 * 100}%`
  return <div className="quantum-noise-rate">
    <div><label htmlFor={`noise-${label.replaceAll(' ', '-').toLowerCase()}`}>{label}</label>
      <span>{formatNoiseRate(value)}</span></div>
    <div className="slider">
      <input id={`noise-${label.replaceAll(' ', '-').toLowerCase()}`} type="range" min={0} max={0.05} step={0.001}
        value={value} aria-valuetext={formatNoiseRate(value)}
        style={{ '--slider-progress': progress } as React.CSSProperties}
        onChange={event => onChange(Number(event.target.value))} />
      <span className="slider-bounds"><span>0%</span><span>5%</span></span>
    </div>
  </div>
}

function QuantumPanel({ runs, draft, selectedMethod: selectedMethodFromResults, onSelectMethod, onBack }: {
  runs: SolverRun[]; draft: Draft; selectedMethod?: QuantumMethod
  onSelectMethod: (method: QuantumMethod) => void; onBack: () => void
}) {
  const quantumRuns = runs.filter(run => methodDetails[run.method].kind === 'quantum') as (SolverRun & { method: QuantumMethod })[]
  const [selectedMethod, setSelectedMethod] = useState<QuantumMethod>(
    quantumRuns.find(run => run.method === 'qaoa')?.method ?? quantumRuns[0]?.method ?? 'qaoa',
  )
  const [noiseExperiments, setNoiseExperiments] = useState<Partial<Record<QuantumMethod, NoiseExperiment>>>({})
  const [noiseSettings, setNoiseSettings] = useState<Record<QuantumMethod, NoiseSettings>>({
    qaoa: defaultNoiseSettings(), vqe: defaultNoiseSettings(),
  })
  const noiseControllers = useRef<Partial<Record<QuantumMethod, AbortController>>>({})

  useEffect(() => () => {
    Object.values(noiseControllers.current).forEach(controller => controller?.abort())
  }, [])

  useEffect(() => {
    if (quantumRuns.length && !quantumRuns.some(run => run.method === selectedMethod)) {
      setSelectedMethod(quantumRuns[0].method)
    }
  }, [quantumRuns, selectedMethod])

  useEffect(() => {
    if (selectedMethodFromResults && quantumRuns.some(run => run.method === selectedMethodFromResults)) {
      setSelectedMethod(selectedMethodFromResults)
    }
  }, [quantumRuns, selectedMethodFromResults])

  function updateNoiseSettings(method: QuantumMethod, update: Partial<NoiseSettings>) {
    noiseControllers.current[method]?.abort()
    setNoiseSettings(current => ({ ...current, [method]: { ...current[method], ...update } }))
    setNoiseExperiments(current => {
      const next = { ...current }
      delete next[method]
      return next
    })
  }

  async function runWithNoise(method: QuantumMethod) {
    noiseControllers.current[method]?.abort()
    const controller = new AbortController()
    noiseControllers.current[method] = controller
    setNoiseExperiments(current => ({ ...current, [method]: { state: 'running' } }))
    try {
      const settings = noiseSettings[method]
      let job = await submitComparison(draft, [method], controller.signal, {
        model: settings.model,
        error_rate: settings.errorRate,
        readout_error: settings.model === 'readout' ? 0 : settings.readoutError,
      })
      while (job.state === 'queued' || job.state === 'running') {
        const run = job.runs.find(item => item.method === method)
        setNoiseExperiments(current => ({ ...current, [method]: { state: 'running', run } }))
        await new Promise(resolve => window.setTimeout(resolve, 1000))
        if (controller.signal.aborted) return
        job = await getComparison(job.job_id, controller.signal)
      }
      const run = job.runs.find(item => item.method === method)
      setNoiseExperiments(current => ({
        ...current,
        [method]: run
          ? { state: 'complete', run }
          : { state: 'error', message: 'The noisy simulation returned no solver result.' },
      }))
    } catch (failure) {
      if (controller.signal.aborted) return
      setNoiseExperiments(current => ({
        ...current,
        [method]: {
          state: 'error',
          message: failure instanceof TypeError ? 'Could not reach the scheduling API.'
            : failure instanceof Error ? failure.message : 'The noisy simulation could not be completed.',
        },
      }))
    }
  }

  if (!quantumRuns.length) return <section className="results-card result-empty" role="tabpanel">
    <span className="quantum-icon-chip"><Icon name="atom" size={26} /></span><h2>No quantum results to analyze</h2>
    <p>Quantum algorithms were not selected, were unavailable, or did not return analysis data.</p>
    <Button variant="text" onClick={onBack}>Back to Generate</Button>
  </section>
  const selectedRun = quantumRuns.find(run => run.method === selectedMethod) ?? quantumRuns[0]
  const noiseExperiment = noiseExperiments[selectedRun.method]
  const selectedNoiseSettings = noiseSettings[selectedRun.method]
  const idealCounts = selectedRun.result?.quantum?.measurement_counts
  const noisyCounts = noiseExperiment?.run?.result?.quantum?.measurement_counts
  return <section className="results-card" role="tabpanel" aria-label="Quantum analysis">
    <Header icon="atom" title="Quantum analysis" subtitle="Inspect the quantum metrics returned by each solver." />
    <div className="quantum-solver-tabs" role="tablist" aria-label="Quantum algorithms">{quantumMethods.map(method => {
      const run = quantumRuns.find(item => item.method === method)
      return <button type="button" role="tab" aria-selected={selectedRun.method === method} key={method}
        disabled={!run} onClick={() => {
          if (!run) return
          setSelectedMethod(method)
          onSelectMethod(method)
        }}>{methodDetails[method].name}</button>
    })}</div>
    <div className="quantum-results">
      <section className="quantum-result" role="tabpanel" aria-label={`${methodDetails[selectedRun.method].name} analysis`}>
        <header><strong>{methodDetails[selectedRun.method].name}</strong><span className={`table-status ${runStatus(selectedRun).tone}`}>{runStatus(selectedRun).label}</span></header>
      {selectedRun.result?.quantum ? <>
      <QuantumMetricsDisplay metrics={selectedRun.result.quantum} />
      {idealCounts && <MeasurementChart counts={idealCounts} title="Ideal simulation"
        description="Top ten measured states from the ideal simulator without a noise model."
        className="ideal-measurement-chart" />}
      </> : <div className="quantum-run-empty"><p>{selectedRun.reason?.message ?? 'No quantum analysis data was returned for this solver.'}</p></div>}
      <div className="quantum-noise-runner">
        <div className="quantum-noise-heading"><strong>Noisy simulation</strong>
          <span>Choose a Qiskit Aer noise model and error rate, then compare it with the ideal run.</span></div>
        <fieldset className="quantum-noise-controls"
          disabled={noiseExperiment?.state === 'running'}>
          <div className="quantum-noise-model"><span>Noise model</span>
            <Dropdown label="Noise model" value={selectedNoiseSettings.model} placeholder="Choose a noise model"
              emptyMessage="No noise models are available." options={noiseModelOptions}
              onChange={value => updateNoiseSettings(selectedRun.method, { model: value as NoiseModel })} />
          </div>
          <NoiseRateSlider label="Error rate" value={selectedNoiseSettings.errorRate}
            onChange={value => updateNoiseSettings(selectedRun.method, { errorRate: value })} />
          {selectedNoiseSettings.model !== 'readout' && <NoiseRateSlider label="Readout error"
            value={selectedNoiseSettings.readoutError}
            onChange={value => updateNoiseSettings(selectedRun.method, { readoutError: value })} />}
        </fieldset>
        <Button variant="primary" disabled={noiseExperiment?.state === 'running'}
          onClick={() => void runWithNoise(selectedRun.method)}>
          {noiseExperiment?.state === 'running' ? <><span className="result-spinner" /> Running with noise</> : `Run ${methodDetails[selectedRun.method].name} with noise`}
        </Button>
      </div>
      {idealCounts && noisyCounts && <PairedMeasurementChart idealCounts={idealCounts} noisyCounts={noisyCounts}
        settings={selectedNoiseSettings} />}
      {!idealCounts && noisyCounts && <MeasurementChart counts={noisyCounts} title="Noisy measurement histogram"
        description="Top ten states after applying 1% depolarizing noise." />}
      {noiseExperiment?.state === 'complete' && !noisyCounts && <div className="quantum-noise-error" role="status">
        <Icon name="warning" size={16} /> {noiseExperiment.run?.reason?.message ?? 'The noisy run returned no measurement data.'}
      </div>}
      {noiseExperiment?.state === 'error' && <div className="quantum-noise-error" role="alert">
        <Icon name="warning" size={16} /> {noiseExperiment.message}
      </div>}
      </section>
    </div>
  </section>
}

function QuantumMetricsDisplay({ metrics }: { metrics: QuantumMetrics }) {
  const simulatorLabels: Record<string, string> = {
    qiskit_statevector: 'Ideal statevector',
    qiskit_statevector_sampler: 'Ideal statevector sampler',
    qiskit_aer: 'Qiskit Aer noisy simulator',
    qiskit_aer_sampler: 'Qiskit Aer noisy sampler',
  }
  const feasibleShots = metrics.feasible_shots != null && metrics.measurement_shots != null
    ? `${metrics.feasible_shots.toLocaleString()} / ${metrics.measurement_shots.toLocaleString()} (${formatNoiseRate(metrics.feasible_shot_rate ?? 0)})`
    : null
  const primary = [
    ['Simulator', metrics.simulator ? simulatorLabels[metrics.simulator] ?? metrics.simulator : null],
    ['Logical qubits', metrics.logical_qubits],
    ['Circuit depth', metrics.circuit_depth],
    ['Measurement shots', metrics.measurement_shots],
    ['Feasible shots', feasibleShots],
    ['Best valid score', metrics.best_valid_score],
  ] as const
  return <>
    <dl className="quantum-metric-grid">{primary.filter(([, value]) => value != null).map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{typeof value === 'number' ? formatMetricValue(value) : value}</dd></div>)}</dl>
  </>
}

function PairedMeasurementChart({ idealCounts, noisyCounts, settings }: {
  idealCounts: Record<string, number>; noisyCounts: Record<string, number>; settings: NoiseSettings
}) {
  const data = Object.entries(noisyCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([state, noisy]) => ({ state, ideal: idealCounts[state] ?? 0, noisy }))

  return <section className="measurement-chart paired-measurement-chart">
    <h3>Ideal and noisy measurement comparison</h3>
    <p>Comparing the noisy run's top ten states with their matching ideal counts using {noiseModelLabels[settings.model].toLowerCase()} noise at {formatNoiseRate(settings.errorRate)}
      {settings.model !== 'readout' && settings.readoutError > 0
        ? ` plus ${formatNoiseRate(settings.readoutError)} readout error` : ''}.</p>
    <div className="results-scroll" role="region" aria-label="Ideal and noisy measurement chart" tabIndex={0}>
      <div className="measurement-chart-canvas">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={3} margin={{ top: 26, right: 18, bottom: 12, left: 4 }}>
            <CartesianGrid vertical={false} stroke="#eef1ef" />
            <XAxis dataKey="state" axisLine={false} tickLine={false}
              tick={{ fill: '#5c6b64', fontSize: 11, fontFamily: 'monospace' }} />
            <YAxis allowDecimals={false} axisLine={false} tickLine={false} width={44}
              tick={{ fill: '#8a978f', fontSize: 11 }} />
            <Tooltip cursor={{ fill: '#f3f6f4' }} formatter={value => Number(value).toLocaleString()}
              labelFormatter={label => `State ${label}`}
              contentStyle={{ border: '1px solid #e4e8e5', borderRadius: 10, fontFamily: 'inherit', fontSize: 12 }} />
            <Legend verticalAlign="top" align="right" iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="ideal" name="Ideal" fill="#31572C" radius={[5, 5, 0, 0]} maxBarSize={36} isAnimationActive={false}>
              <LabelList dataKey="ideal" position="top" fill="#31572C" fontSize={10.5} fontWeight={600} />
            </Bar>
            <Bar dataKey="noisy" name="Noisy" fill="#90A955" radius={[5, 5, 0, 0]} maxBarSize={36} isAnimationActive={false}>
              <LabelList dataKey="noisy" position="top" fill="#667A3D" fontSize={10.5} fontWeight={600} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  </section>
}

function MeasurementChart({ counts, title = 'Final measurement distribution',
  description = 'Showing the ten most frequently measured quantum states.', className = '' }: {
  counts: Record<string, number>; title?: string; description?: string; className?: string
}) {
  const data = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([state, count]) => ({ state, count }))

  return <section className={`measurement-chart ${className}`}>
    <h3>{title}</h3>
    <p>{description}</p>
    <div className="results-scroll" role="region" aria-label={title} tabIndex={0}>
      <div className="measurement-chart-canvas">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 26, right: 18, bottom: 12, left: 4 }}>
            <CartesianGrid vertical={false} stroke="#eef1ef" />
            <XAxis dataKey="state" axisLine={false} tickLine={false}
              tick={{ fill: '#5c6b64', fontSize: 11, fontFamily: 'monospace' }} />
            <YAxis allowDecimals={false} axisLine={false} tickLine={false} width={44}
              tick={{ fill: '#8a978f', fontSize: 11 }} />
            <Tooltip cursor={{ fill: '#f3f6f4' }} formatter={value => [Number(value).toLocaleString(), 'Measurements']}
              labelFormatter={label => `State ${label}`}
              contentStyle={{ border: '1px solid #e4e8e5', borderRadius: 10, fontFamily: 'inherit', fontSize: 12 }} />
            <Bar dataKey="count" fill="#537B70" radius={[6, 6, 0, 0]} maxBarSize={68} isAnimationActive={false}>
              <LabelList dataKey="count" position="top" fill="#1c2b25" fontSize={11} fontWeight={600} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  </section>
}

function NoResults({ runs, onConfigure, onBack }: { runs: SolverRun[]; onConfigure: () => void; onBack: () => void }) {
  return <section className="results-card result-empty"><span className="error-icon"><Icon name="warning" size={25} /></span>
    <h2>No valid timetable found</h2><p>Review the solver feedback, then adjust the scheduling case or algorithm selection.</p>
    <ul>{runs.map(run => <li key={run.run_id}><strong>{methodDetails[run.method].name}:</strong> {run.reason?.message ?? runStatus(run).label}</li>)}</ul>
    <div><Button variant="primary" onClick={onConfigure}>Edit inputs</Button><Button onClick={onBack}>Back to Generate</Button></div>
  </section>
}

function PendingResults() {
  return <section className="results-card result-empty result-pending" aria-live="polite">
    <span className="result-spinner" /><h2>Generating timetables</h2>
    <p>Completed solver results will become available here while the remaining algorithms continue.</p>
  </section>
}

export function ResultsPage({ response, draft, onUpdate, onBack, onConfigure }: {
  response: ComparisonJob; draft: Draft; onUpdate: (job: ComparisonJob) => void;
  onBack: () => void; onConfigure: () => void
}) {
  const query = useMemo(() => readQuery(response), [response])
  const [pollError, setPollError] = useState('')
  const [retry, setRetry] = useState(0)
  const validRuns = response.runs.filter(isValidRun)
  const lowestCost = Math.min(...validRuns.map(run => run.result?.score?.total ?? Infinity))
  const bestIds = new Set(validRuns.filter(run => run.result?.score?.total === lowestCost).map(run => run.run_id))
  const defaultRun = validRuns.find(run => bestIds.has(run.run_id)) ?? validRuns[0]
  const [tab, setTab] = useState<Tab>(query.tab)
  const [selectedId, setSelectedId] = useState(query.solver ?? defaultRun?.run_id)
  const [detailRun, setDetailRun] = useState<SolverRun>()
  const selected = validRuns.find(run => run.run_id === selectedId) ?? defaultRun
  const selectedQuantumMethod = selected?.method === 'qaoa' || selected?.method === 'vqe'
    ? selected.method : undefined
  const inspectionRef = useRef<HTMLDivElement>(null)
  const active = response.state === 'queued' || response.state === 'running'

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let timer: number | undefined
    let stopped = false

    async function poll() {
      try {
        const updated = await getComparison(response.job_id, controller.signal)
        if (stopped) return
        setPollError('')
        onUpdate(updated)
        if (updated.state === 'queued' || updated.state === 'running') {
          timer = window.setTimeout(() => void poll(), 1000)
        }
      } catch (failure) {
        if (!controller.signal.aborted && !stopped) {
          setPollError(failure instanceof TypeError ? 'Could not reach the scheduling API.'
            : failure instanceof Error ? failure.message : 'Could not retrieve comparison progress.')
        }
      }
    }

    void poll()
    return () => {
      stopped = true
      controller.abort()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [active, onUpdate, response.job_id, retry])

  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('tab', tab)
    if (selected) url.searchParams.set('solver', selected.method)
    else url.searchParams.delete('solver')
    window.history.replaceState(null, '', url)
  }, [tab, selected])

  function select(run: SolverRun, scroll = false) {
    setSelectedId(run.run_id); setTab('timetable')
    if (scroll) window.setTimeout(() => inspectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }

  return <div className="results-page">
    <header className="page-heading results-page-heading"><div><h1>Results</h1><p className="intro">Compare solver outputs and inspect the generated timetables.</p></div>
      <Button variant="text" onClick={onBack}>Back to Generate</Button></header>
    <SolverResults runs={response.runs} selectedId={selected?.run_id}
      onSelect={run => select(run, true)} onDetails={setDetailRun} />
    {pollError && <div className="results-poll-error" role="alert"><Icon name="warning" size={17} />
      <span>{pollError} Completed results are preserved.</span>
      <Button variant="text" onClick={() => { setPollError(''); setRetry(value => value + 1) }}>Try again</Button>
    </div>}
    {validRuns.length ? <>
      <ResultTabs active={tab} onChange={setTab} />
      <div ref={inspectionRef}>
        {tab === 'timetable' && selected && <TimetablePanel runs={validRuns} selected={selected} draft={draft} />}
        {tab === 'comparison' && <ComparisonPanel runs={response.runs} selectedId={selected?.run_id} onSelect={run => select(run, true)} />}
        {tab === 'quantum' && <QuantumPanel runs={response.runs} draft={draft}
          selectedMethod={selectedQuantumMethod}
          onSelectMethod={method => {
            const run = validRuns.find(item => item.method === method)
            if (run) setSelectedId(run.run_id)
          }} onBack={onBack} />}
      </div>
    </> : active ? <PendingResults />
      : <NoResults runs={response.runs} onConfigure={onConfigure} onBack={onBack} />}
    {detailRun && <div className="result-drawer-backdrop" role="presentation" onClick={() => setDetailRun(undefined)}>
      <aside className="result-drawer" role="dialog" aria-modal="true" aria-label={`${methodDetails[detailRun.method].name} details`} onClick={event => event.stopPropagation()}>
        <Button variant="icon" aria-label="Close details" onClick={() => setDetailRun(undefined)}><Icon name="close" /></Button>
        <span className={methodDetails[detailRun.method].kind === 'quantum' ? 'quantum-icon-chip' : 'icon-chip'}><Icon name={methodDetails[detailRun.method].kind === 'quantum' ? 'atom' : 'monitor'} /></span>
        <h2>{methodDetails[detailRun.method].name}</h2><p>{detailRun.reason?.message ?? runStatus(detailRun).label}</p>
        {detailRun.reason?.code && <dl><dt>Reason code</dt><dd>{detailRun.reason.code}</dd></dl>}
        {detailRun.search_statistics && <dl>{Object.entries(detailRun.search_statistics).map(([key, value]) =>
          <div key={key}><dt>{humanize(key)}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl>}
      </aside>
    </div>}
  </div>
}
