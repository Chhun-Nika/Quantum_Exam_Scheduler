import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Icon } from '@/components/ui'
import type { ComparisonJob, SolverRun } from '@/models/results'
import type { Draft } from '@/models/scheduling'
import { getComparison } from '@/services/api'
import {
  flatMetrics, formatRuntime, humanize, isValidRun, methodDetails, runStatus,
  timetableSessions, weekdayNames,
} from './utils/result-view'

type Tab = 'timetable' | 'comparison' | 'quantum'
const tabs: { id: Tab; label: string; icon: 'calendarDays' | 'swap' | 'atom' }[] = [
  { id: 'timetable', label: 'Timetable', icon: 'calendarDays' },
  { id: 'comparison', label: 'Algorithm comparison', icon: 'swap' },
  { id: 'quantum', label: 'Quantum analysis', icon: 'atom' },
]
const subjectColors = ['blue', 'purple', 'amber', 'green', 'rose', 'teal']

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
      {selected && <span className="selected-pill"><Icon name="check" size={11} /> Selected</span>}
    </span>
    <span className={`solver-status ${status.tone}`}>
      {status.label === 'Running...' ? <span className="result-spinner" /> : <span className="solver-status-dot" />}
      {status.label}
      {run.progress && <small>{run.progress.current_iteration}{run.progress.max_iterations ? ` / ${run.progress.max_iterations}` : ''}</small>}
    </span>
    <span className="solver-metrics">
      <span><small>Soft cost</small><strong>{run.result?.score?.total ?? '—'}</strong></span>
      <span><small>Runtime</small><strong>{formatRuntime(run.elapsed_ms)}</strong></span>
    </span>
    <span className="solver-card-action" onClick={event => { if (!valid) { event.stopPropagation(); onDetails() } }}>
      {valid ? 'Inspect timetable' : 'View details'} <Icon name="right" size={14} />
    </span>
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

function SolverSelect({ runs, value, onChange, exclude }: {
  runs: SolverRun[]; value: string; onChange: (id: string) => void; exclude?: string
}) {
  return <select className="result-solver-select" aria-label="Selected solver" value={value}
    onChange={event => onChange(event.target.value)}>
    {runs.filter(run => run.run_id !== exclude).map(run => <option value={run.run_id} key={run.run_id}>
      {methodDetails[run.method].name}
    </option>)}
  </select>
}

function TimetableGrid({ run, draft, differences = new Set<string>(), scrollRef, onScroll }: {
  run: SolverRun; draft: Draft; differences?: Set<string>;
  scrollRef?: React.RefObject<HTMLDivElement | null>; onScroll?: React.UIEventHandler<HTMLDivElement>
}) {
  const sessions = timetableSessions(run, draft)
  const subjects = [...new Map(sessions.map(session => [session.subjectId, { id: session.subjectId, name: session.name }])).values()]
  const times = [...new Map(draft.availability.flatMap(day => day.timeslots.map(slot =>
    [`${slot.start}-${slot.end}`, { start: slot.start, end: slot.end }] as const))).values()]
    .sort((a, b) => a.start.localeCompare(b.start))
  return <>
    <div className="timetable-scroll" ref={scrollRef} onScroll={onScroll}>
      <table className="timetable-grid">
        <thead><tr><th scope="col">Time</th>{draft.availability.map(day =>
          <th scope="col" key={day.day}>{weekdayNames[day.day]}</th>)}</tr></thead>
        <tbody>{times.map(time => <tr key={`${time.start}-${time.end}`}>
          <th scope="row"><strong>{time.start}</strong><small>{time.end}</small></th>
          {draft.availability.map(day => {
            const cells = sessions.filter(session => session.day === day.day && session.start === time.start && session.end === time.end)
            return <td key={day.day}><div className="session-stack">{cells.map(session => {
              const color = subjectColors[Math.max(0, draft.subjects.findIndex(subject => subject.id === session.subjectId)) % subjectColors.length]
              return <button key={session.id} type="button" className={`session-block subject-${color}${differences.has(session.id) ? ' differs' : ''}`}
                aria-label={`${session.name}, ${session.group}, ${session.room}, ${session.teacher}`}
                data-detail={`${session.name} · ${session.group} · ${session.teacher} · ${session.room} · ${weekdayNames[session.day]} ${session.start}–${session.end} · ${session.students} students`}>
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
  </>
}

function MetricsBar({ run, draft, runs, onSelect, compact = false }: {
  run: SolverRun; draft: Draft; runs: SolverRun[]; onSelect: (id: string) => void; compact?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const assignments = run.result?.assignments?.length ?? 0
  const violations = run.result?.validation?.hard_violation_count ?? run.result?.candidate_validation?.hard_violation_count ?? 0
  return <div className={`result-metrics-bar${compact ? ' compact' : ''}`}>
    <div className={`selected-solver-label ${methodDetails[run.method].kind}`}>
      <span className="solver-result-icon"><Icon name={methodDetails[run.method].kind === 'quantum' ? 'atom' : 'monitor'} size={18} /></span>
      <span><small>Selected solver</small><SolverSelect runs={runs} value={run.run_id} onChange={onSelect} /></span>
    </div>
    <div className="inspection-metric"><small>Scheduled exams</small><strong>{assignments} / {draft.subjects.reduce((sum, subject) => sum + subject.sessions.length, 0)}</strong></div>
    <div className="inspection-metric"><small>Hard violations</small><strong className={violations ? 'metric-error' : ''}>{violations}</strong></div>
    <div className="inspection-metric"><small>Soft cost</small><strong>{run.result?.score?.total ?? '—'}</strong></div>
    <div className="inspection-metric"><small>Feasibility</small><strong className={`feasibility-pill ${isValidRun(run) ? 'valid' : 'invalid'}`}>{isValidRun(run) ? 'Valid' : 'Invalid'}</strong></div>
    {!compact && <Button variant="text" className="more-metrics" onClick={() => setExpanded(value => !value)}>
      More metrics <Icon name="down" size={15} />
    </Button>}
    {expanded && <dl className="more-metrics-grid">{flatMetrics(run).map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{String(value)}</dd></div>)}</dl>}
  </div>
}

function TimetablePanel({ runs, selected, draft, onSelect }: {
  runs: SolverRun[]; selected: SolverRun; draft: Draft; onSelect: (id: string) => void
}) {
  const [compare, setCompare] = useState(false)
  const alternatives = runs.filter(run => run.run_id !== selected.run_id)
  const [rightId, setRightId] = useState(alternatives[0]?.run_id ?? '')
  const leftScroll = useRef<HTMLDivElement>(null)
  const rightScroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (rightId === selected.run_id || !runs.some(run => run.run_id === rightId)) setRightId(alternatives[0]?.run_id ?? '')
  }, [selected.run_id, rightId, runs, alternatives])
  const right = runs.find(run => run.run_id === rightId)
  const leftAssignments = new Map((selected.result?.assignments ?? []).map(item => [item.exam_id, `${item.slot_id}|${item.room_id}`]))
  const rightAssignments = new Map((right?.result?.assignments ?? []).map(item => [item.exam_id, `${item.slot_id}|${item.room_id}`]))
  const differences = new Set([...leftAssignments].filter(([id, placement]) => rightAssignments.get(id) !== placement).map(([id]) => id))
  function sync(source: HTMLDivElement, target: HTMLDivElement | null) { if (target && target.scrollLeft !== source.scrollLeft) target.scrollLeft = source.scrollLeft }
  return <section className="results-card" role="tabpanel" aria-label="Timetable">
    <Header icon="calendarDays" title="Timetable inspection" subtitle="Review one solver output at a time or compare two valid schedules."
      actions={<><Button variant="primary" onClick={() => window.print()}><Icon name="download" size={16} /> Export PDF</Button>
        {runs.length > 1 && <Button className={compare ? 'compare-active' : ''} onClick={() => setCompare(value => !value)}>
          <Icon name="swap" size={16} /> {compare ? 'Exit compare' : 'Compare timetables'}</Button>}</>} />
    {!compare && <><MetricsBar run={selected} draft={draft} runs={runs} onSelect={onSelect} />
      <TimetableGrid run={selected} draft={draft} /></>}
    {compare && right && <>
      <div className="difference-summary">{differences.size} sessions placed differently</div>
      <div className="compare-timetables">
        <div><MetricsBar run={selected} draft={draft} runs={runs.filter(run => run.run_id !== right.run_id)} onSelect={onSelect} compact />
          <TimetableGrid run={selected} draft={draft} differences={differences} scrollRef={leftScroll}
            onScroll={event => sync(event.currentTarget, rightScroll.current)} /></div>
        <div><MetricsBar run={right} draft={draft} runs={runs.filter(run => run.run_id !== selected.run_id)} onSelect={setRightId} compact />
          <TimetableGrid run={right} draft={draft} differences={differences} scrollRef={rightScroll}
            onScroll={event => sync(event.currentTarget, leftScroll.current)} /></div>
      </div>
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
  const maxCost = Math.max(1, ...valid.map(run => run.result?.score?.total ?? 0))
  const maxRuntime = Math.max(1, ...valid.map(run => run.elapsed_ms ?? 0))
  return <section className="results-card" role="tabpanel" aria-label="Algorithm comparison">
    <Header icon="chart" title="Algorithm comparison" subtitle="Compare feasibility, solution quality, and runtime across every solver." />
    <div className="comparison-table-scroll"><table className="comparison-table">
      <thead><tr><th>Solver</th><th>Type</th><th>Status</th><th>Feasibility</th><th>Hard violations</th>
        <th><button onClick={() => setSort('cost')}>Soft cost</button></th><th><button onClick={() => setSort('runtime')}>Runtime</button></th><th>Scheduled exams</th></tr></thead>
      <tbody>{sorted.map(run => {
        const status = runStatus(run); const assignments = run.result?.assignments?.length ?? 0
        return <tr key={run.run_id} className={selectedId === run.run_id ? 'selected-row' : ''} onClick={() => isValidRun(run) && onSelect(run)}>
          <th scope="row">{methodDetails[run.method].name}</th><td>{humanize(methodDetails[run.method].kind)}</td>
          <td><span className={`table-status ${status.tone}`}>{status.label}</span></td><td>{isValidRun(run) ? 'Valid' : '—'}</td>
          <td>{run.result?.validation?.hard_violation_count ?? run.result?.candidate_validation?.hard_violation_count ?? '—'}</td>
          <td className={run.result?.score?.total === lowestCost ? 'best-cell' : ''}>{run.result?.score?.total ?? '—'}</td>
          <td className={run.elapsed_ms === lowestRuntime ? 'best-cell' : ''}>{formatRuntime(run.elapsed_ms)}</td><td>{assignments}</td>
        </tr>
      })}</tbody>
    </table></div>
    {runs.length > 1 && <div className="comparison-charts">
      <MetricChart title="Soft cost per solver" runs={runs} maximum={maxCost} value={run => run.result?.score?.total ?? null} format={String} />
      <MetricChart title="Runtime per solver" runs={runs} maximum={maxRuntime} value={run => run.elapsed_ms ?? null} format={value => formatRuntime(value)} />
    </div>}
  </section>
}

function MetricChart({ title, runs, maximum, value, format }: {
  title: string; runs: SolverRun[]; maximum: number; value: (run: SolverRun) => number | null; format: (value: number) => string
}) {
  return <section className="metric-chart"><h3>{title}</h3>{runs.map(run => {
    const amount = isValidRun(run) ? value(run) : null
    return <div className={`chart-row ${methodDetails[run.method].kind}`} key={run.run_id}>
      <span>{methodDetails[run.method].name}</span><div>{amount == null ? <em>N/A</em> : <i style={{ width: `${Math.max(3, amount / maximum * 100)}%` }} />}</div>
      <strong>{amount == null ? 'N/A' : format(amount)}</strong>
    </div>
  })}</section>
}

function QuantumPanel({ runs, onBack }: { runs: SolverRun[]; onBack: () => void }) {
  const quantumRuns = runs.filter(run => methodDetails[run.method].kind === 'quantum' && run.result?.quantum)
  if (!quantumRuns.length) return <section className="results-card result-empty" role="tabpanel">
    <span className="quantum-icon-chip"><Icon name="atom" size={26} /></span><h2>No quantum results to analyze</h2>
    <p>Quantum algorithms were not selected, were unavailable, or did not return analysis data.</p>
    <Button variant="text" onClick={onBack}>Back to Generate</Button>
  </section>
  return <section className="results-card" role="tabpanel" aria-label="Quantum analysis">
    <Header icon="atom" title="Quantum analysis" subtitle="Inspect the quantum metrics returned by each solver." />
    <div className="quantum-results">{quantumRuns.map(run => <details key={run.run_id} className="quantum-result" open>
      <summary><span className="solver-result-icon"><Icon name="atom" size={18} /></span><strong>{methodDetails[run.method].name}</strong><Icon name="down" size={16} /></summary>
      <dl className="quantum-metric-grid">{Object.entries(run.result?.quantum ?? {}).flatMap(([key, value]) => {
        if (value == null || typeof value === 'object') return []
        return [<div key={key}><dt>{humanize(key)}</dt><dd>{String(value)}</dd></div>]
      })}</dl>
      {run.result?.quantum?.measurement_counts && <MeasurementChart counts={run.result.quantum.measurement_counts} />}
    </details>)}</div>
  </section>
}

function MeasurementChart({ counts }: { counts: Record<string, number> }) {
  const values = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8)
  const maximum = Math.max(1, ...values.map(([, count]) => count))
  return <div className="measurement-chart"><h3>Final measurement distribution</h3>{values.map(([bits, count]) =>
    <div key={bits}><code>{bits}</code><span><i style={{ width: `${count / maximum * 100}%` }} /></span><strong>{count}</strong></div>)}</div>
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
      <Button variant="text" onClick={onBack}><Icon name="right" size={15} /> Back to Generate</Button></header>
    <SolverResults runs={response.runs} selectedId={selected?.run_id}
      onSelect={run => select(run, true)} onDetails={setDetailRun} />
    {pollError && <div className="results-poll-error" role="alert"><Icon name="warning" size={17} />
      <span>{pollError} Completed results are preserved.</span>
      <Button variant="text" onClick={() => { setPollError(''); setRetry(value => value + 1) }}>Try again</Button>
    </div>}
    {validRuns.length ? <>
      <ResultTabs active={tab} onChange={setTab} />
      <div ref={inspectionRef}>
        {tab === 'timetable' && selected && <TimetablePanel runs={validRuns} selected={selected} draft={draft} onSelect={setSelectedId} />}
        {tab === 'comparison' && <ComparisonPanel runs={response.runs} selectedId={selected?.run_id} onSelect={run => select(run, true)} />}
        {tab === 'quantum' && <QuantumPanel runs={response.runs} onBack={onBack} />}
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
