import { useEffect, useRef, useState } from 'react'
import { Button, Dropdown, Icon, LimitBadge, MultiSelectDropdown } from '@/components/ui'
import { newId } from '../utils/draft'
import { V1_LIMITS } from '../utils/limits'
import { boundedPositive } from '../utils/validation'
import type { Draft, Group, Session, Subject, Teacher } from '@/models/scheduling'

type Update = (transform: (draft: Draft) => Draft) => void
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
const emptySession = (): Session => ({ id: newId(), groupIds: [], teacherId: '' })

export function Directory({ draft, update }: { draft: Draft; update: Update }) {
  const [teacherName, setTeacherName] = useState('')
  const [groupName, setGroupName] = useState('')
  const [groupStudents, setGroupStudents] = useState(0)
  const [groupStudentsTouched, setGroupStudentsTouched] = useState(false)
  const editTeacher = (id: string, changes: Partial<Teacher>) => update(previous => ({
    ...previous, teachers: previous.teachers.map(item => item.id === id ? { ...item, ...changes } : item),
  }))
  const editGroup = (id: string, changes: Partial<Group>) => update(previous => ({
    ...previous, groups: previous.groups.map(item => item.id === id ? { ...item, ...changes } : item),
  }))

  return <div className="directory-editor directory-editor-standalone">
      <section className="directory-panel">
        <header className="directory-panel-heading">
          <div><h3>Teachers</h3><p>Available for every examination session</p></div>
          <div className="directory-panel-meta">
            <LimitBadge current={draft.teachers.length} maximum={V1_LIMITS.teachers} label="teachers" />
            <span className="icon-chip"><Icon name="users" size={20} /></span>
          </div>
        </header>
        <div className="directory-items">
          {!draft.teachers.length && <div className="directory-empty" role="status">
            <strong>No teachers yet</strong>
            <span>Add a teacher below to get started.</span>
          </div>}
          {draft.teachers.map((teacher, i) => <div key={teacher.id} className="directory-item">
            <span className="directory-avatar" aria-hidden="true">{initials(teacher.name).slice(-1) || '?'}</span>
            <input className="directory-name" aria-label={`Teacher ${i + 1} name`} value={teacher.name}
              onChange={event => editTeacher(teacher.id, { name: event.target.value })} />
            <Button variant="icon" aria-label={`Remove ${teacher.name || `teacher ${i + 1}`}`} onClick={() => update(previous => ({
              ...previous,
              teachers: previous.teachers.filter(item => item.id !== teacher.id),
              subjects: previous.subjects.map(subject => ({ ...subject,
                sessions: subject.sessions.map(session => session.teacherId === teacher.id ? { ...session, teacherId: '' } : session),
              })),
            }))}><Icon name="trash" size={17} /></Button>
          </div>)}
        </div>
        <div className="directory-add-row">
          <input aria-label="New teacher name" placeholder="e.g. Dr. Lina Kim" value={teacherName}
            onChange={event => setTeacherName(event.target.value)} />
          <Button variant="primary" aria-label="Add teacher"
            disabled={draft.teachers.length >= V1_LIMITS.teachers || !teacherName.trim()} onClick={() => {
            update(previous => previous.teachers.length >= V1_LIMITS.teachers ? previous : ({
              ...previous, teachers: [...previous.teachers,
                { id: newId(), name: teacherName.trim(), preferredSlotIds: [], availableSlotIds: null },
              ],
            }))
            setTeacherName('')
          }}><Icon name="plus" /> Add</Button>
        </div>
      </section>
      <section className="directory-panel group-directory-panel">
        <header className="directory-panel-heading">
          <div><h3>Student groups</h3><p>Reusable cohorts across subjects</p></div>
          <div className="directory-panel-meta">
            <LimitBadge current={draft.groups.length} maximum={V1_LIMITS.groups} label="groups" />
            <span className="icon-chip"><Icon name="grid" size={20} /></span>
          </div>
        </header>
        <div className="directory-items">
          {!draft.groups.length && <div className="directory-empty" role="status">
            <strong>No student groups yet</strong>
            <span>Add a group below to reuse across subjects.</span>
          </div>}
          {draft.groups.map((group, i) => <div key={group.id} className="directory-item group-directory-item">
            <span className="directory-avatar" aria-hidden="true">{initials(group.name) || '?'}</span>
            <input className="directory-name" aria-label={`Group ${i + 1} name`} value={group.name}
              onChange={event => editGroup(group.id, { name: event.target.value })} />
            <label className="directory-size"><input aria-label={`Group ${i + 1} size`} type="number"
              inputMode="numeric" step={1} min={1} max={V1_LIMITS.studentsPerGroup}
              aria-invalid={!boundedPositive(group.students, V1_LIMITS.studentsPerGroup)} value={group.students || ''}
              onChange={event => editGroup(group.id, { students: Number(event.target.value) })} />
              <span>students</span>
            </label>
            <Button variant="icon" aria-label={`Remove ${group.name || `group ${i + 1}`}`} onClick={() => update(previous => ({
              ...previous,
              groups: previous.groups.filter(item => item.id !== group.id),
              subjects: previous.subjects.map(subject => ({ ...subject,
                sessions: subject.sessions.map(session => ({
                  ...session, groupIds: session.groupIds.filter(groupId => groupId !== group.id),
                })),
              })),
            }))}><Icon name="trash" size={17} /></Button>
          </div>)}
        </div>
        <div className="directory-add-row group-add-row">
          <input aria-label="New student group name" placeholder="e.g. Group 1" value={groupName}
            onChange={event => setGroupName(event.target.value)} />
          <label className="group-size-field">
            <input aria-label="New student group size" type="number" inputMode="numeric"
              min={1} max={V1_LIMITS.studentsPerGroup} step={1} placeholder="Students"
              aria-invalid={groupStudentsTouched && !boundedPositive(groupStudents, V1_LIMITS.studentsPerGroup)} value={groupStudents || ''}
              onChange={event => { setGroupStudentsTouched(true); setGroupStudents(Number(event.target.value)) }} />
          </label>
          <Button variant="primary" aria-label="Add student group" disabled={draft.groups.length >= V1_LIMITS.groups ||
            !groupName.trim() || !boundedPositive(groupStudents, V1_LIMITS.studentsPerGroup)} onClick={() => {
            update(previous => previous.groups.length >= V1_LIMITS.groups ? previous : ({
              ...previous, groups: [...previous.groups,
                { id: newId(), name: groupName.trim(), students: groupStudents },
              ],
            }))
            setGroupName('')
            setGroupStudents(0)
            setGroupStudentsTouched(false)
          }}><Icon name="plus" /> Add</Button>
        </div>
      </section>
    </div>
}

function SubjectDialog({ subject, onClose, onSave, onDelete }: {
  subject?: Subject; onClose: () => void; onSave: (name: string, code: string) => void; onDelete?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(subject?.name ?? '')
  const [code, setCode] = useState(subject?.code ?? '')
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    nameInput.current?.focus()
    return () => element?.close()
  }, [])

  return <dialog ref={dialog} className="subject-dialog" aria-labelledby="subject-dialog-title"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <form onSubmit={event => {
      event.preventDefault()
      if (name.trim()) onSave(name.trim(), code.trim())
    }}>
      <header className="subject-dialog-heading">
        <div><h2 id="subject-dialog-title">{subject ? 'Edit subject' : 'Add subject'}</h2>
          <p>{subject ? 'Update the subject details used by its examination sessions.' : 'Create a subject before assigning groups and teachers.'}</p></div>
        <Button variant="icon" aria-label="Close subject form" onClick={onClose}><Icon name="close" /></Button>
      </header>
      <div className="subject-dialog-fields">
        <label>Subject name<input ref={nameInput} required placeholder="e.g. Quantum Computing" value={name}
          onChange={event => setName(event.target.value)} /></label>
        <label>Subject code <span>Optional</span><input placeholder="e.g. QC-410" value={code}
          onChange={event => setCode(event.target.value)} /></label>
      </div>
      <footer className="subject-dialog-actions">
        {subject && onDelete && <Button className="subject-dialog-delete" variant="text" onClick={onDelete}>
          <Icon name="trash" size={16} /> Delete subject
        </Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!name.trim()}>{subject ? 'Save changes' : 'Add subject'}</Button>
      </footer>
    </form>
  </dialog>
}

export function SubjectAccordion({ subject, groups, teachers, totalSessions, expanded, onToggle, onEdit, onChange }: {
  subject: Subject; groups: Group[]; teachers: Teacher[]; expanded: boolean;
  totalSessions: number;
  onToggle: () => void; onEdit: () => void; onChange: (changes: Partial<Subject>) => void
}) {
  const name = subject.name.trim() || 'New subject'
  const editSession = (id: string, changes: Partial<Session>) => onChange({
    sessions: subject.sessions.map(session => session.id === id ? { ...session, ...changes } : session),
  })
  return <article className={`subject ${expanded ? 'expanded' : ''}`}>
    <div className="subject-heading">
      <button type="button" className="subject-trigger" aria-expanded={expanded} aria-controls={`subject-${subject.id}`} onClick={onToggle}>
        <span className="subject-initials">{initials(name)}</span>
        <span className="subject-title"><strong>{name}</strong>
          <span>{subject.code && `${subject.code} · `}{subject.sessions.length} examination {subject.sessions.length === 1 ? 'session' : 'sessions'}</span>
        </span>
        <Icon name="down" size={17} />
      </button>
      <Button className="edit-subject" variant="icon" aria-label={`Edit ${name}`} onClick={onEdit}><Icon name="pencil" size={16} /></Button>
    </div>
    <div className="accordion-body" id={`subject-${subject.id}`} inert={!expanded}>
      <div className="accordion-clip"><div className="subject-body">
        <div className="session-grid session-labels" aria-hidden="true">
          <span>Student groups</span><span>Assigned teacher</span><span>Students</span><span />
        </div>
        {subject.sessions.map((session, index) => {
          const students = session.groupIds.reduce((total, groupId) =>
            total + (groups.find(group => group.id === groupId)?.students ?? 0), 0)
          return <div className="session-entry" key={session.id}>
          <div className="session-grid">
            <MultiSelectDropdown label={`Student groups for ${name} session ${index + 1}`} values={session.groupIds}
              placeholder="Select groups" emptyMessage="Add a student group before assigning this session."
              maximum={V1_LIMITS.groupsPerSession}
              options={groups.map(group => ({ value: group.id,
                label: group.name || 'Unnamed group',
                disabled: subject.sessions.some(item => item.id !== session.id && item.groupIds.includes(group.id)),
              }))} onChange={groupIds => editSession(session.id, { groupIds })} />
          <Dropdown label={`Assigned teacher for ${name} session ${index + 1}`} value={session.teacherId}
            placeholder="Select teacher" emptyMessage="Add a teacher before assigning this session."
            options={teachers.map(teacher => ({ value: teacher.id, label: teacher.name || 'Unnamed teacher' }))}
            onChange={teacherId => editSession(session.id, { teacherId })} />
          <label className="session-enrollment">
            <input aria-label={`Student count for ${name} session ${index + 1}`} readOnly
              value={students || ''} placeholder="—" />
            <span>students</span>
          </label>
          <Button variant="icon" aria-label={`Remove ${name} session ${index + 1}`} onClick={() => onChange({
            sessions: subject.sessions.filter(item => item.id !== session.id),
          })}><Icon name="trash" size={17} /></Button>
          </div>
          {session.groupIds.length > 1 && <div className="session-combination-row">
            <span className="combined-session-label">Combined examination</span>
          </div>}
        </div>})}
        <Button variant="text" disabled={totalSessions >= V1_LIMITS.sessions}
          onClick={() => totalSessions < V1_LIMITS.sessions &&
            onChange({ sessions: [...subject.sessions, emptySession()] })}>
          <Icon name="plus" size={16} /> Add examination session
        </Button>
      </div></div>
    </div>
  </article>
}

export function SessionsEditor({ draft, update, valid }: { draft: Draft; update: Update; valid: boolean }) {
  const [expanded, setExpanded] = useState<string | undefined>(draft.subjects[0]?.id)
  const [editing, setEditing] = useState<string>()
  const editedSubject = draft.subjects.find(subject => subject.id === editing)
  const totalSessions = draft.subjects.reduce((total, subject) => total + subject.sessions.length, 0)
  return <div className="section-content">
    {draft.subjects.map(subject => <SubjectAccordion key={subject.id} subject={subject} groups={draft.groups} teachers={draft.teachers}
      totalSessions={totalSessions}
      expanded={expanded === subject.id}
      onToggle={() => setExpanded(expanded === subject.id ? undefined : subject.id)}
      onEdit={() => setEditing(subject.id)}
      onChange={changes => update(previous => ({ ...previous,
        subjects: previous.subjects.map(item => item.id === subject.id ? { ...item, ...changes } : item),
      }))} />)}
    <Button variant="dashed" disabled={draft.subjects.length >= V1_LIMITS.subjects || totalSessions >= V1_LIMITS.sessions}
      onClick={() => setEditing('new')}><Icon name="plus" size={17} /> Add subject</Button>
    {editing && <SubjectDialog key={editing} subject={editedSubject} onClose={() => setEditing(undefined)}
      onSave={(name, code) => {
        if (editing === 'new') {
          const subject = { id: newId(), code, name, sessions: [emptySession()] }
          update(previous => previous.subjects.length >= V1_LIMITS.subjects ||
            previous.subjects.reduce((total, item) => total + item.sessions.length, 0) >= V1_LIMITS.sessions
            ? previous : ({ ...previous, subjects: [...previous.subjects, subject] }))
          setExpanded(subject.id)
        } else {
          update(previous => ({ ...previous, subjects: previous.subjects.map(subject =>
            subject.id === editing ? { ...subject, name, code } : subject),
          }))
        }
        setEditing(undefined)
      }}
      onDelete={editedSubject ? () => {
        update(previous => ({ ...previous, subjects: previous.subjects.filter(subject => subject.id !== editedSubject.id) }))
        if (expanded === editedSubject.id) setExpanded(undefined)
        setEditing(undefined)
      } : undefined} />}
    {!valid && <p className="issue" role="status">Add up to four named subjects and sessions, then assign one to four unique groups and one teacher to each session. Group sizes must be from 1 to 200.</p>}
  </div>
}
