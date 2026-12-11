'use client'

import { useActionState, useEffect, useOptimistic, useState } from 'react'
import { Check, Clipboard, Pause, Play, Plus, Send, Square, TimerReset } from 'lucide-react'
import {
  createInviteAction,
  createManualTimeEntryAction,
  createProjectAction,
  createTaskAction,
  setHourlyRateAction,
  setManualTimeAction,
  submitReportAction,
  timerAction,
  updateTaskStatusAction,
} from '@/app/actions/tracker'
import { initialActionState, type ActionState } from '@/lib/action-state'
import { ActionFeedback, useActionToast } from '@/components/action-feedback'
import { Button } from '@/components/ui/button'
import type { DashboardData } from '@/lib/tracker'

type ProjectOption = DashboardData['projects'][number]
type TaskOption = DashboardData['tasks'][number]
type TeamOption = DashboardData['team'][number]

function formatTimer(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(seconds / 3600).toString().padStart(2, '0')
  const minutes = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0')
  const remainder = (seconds % 60).toString().padStart(2, '0')
  return `${hours}:${minutes}:${remainder}`
}

function formatUsd(amount: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(amount)
}

export function TimerPanel({ data }: { data: DashboardData }) {
  const [optimisticSession, setOptimisticSession] = useOptimistic(data.currentSession)
  const [state, action, pending] = useActionState(async (previousState: ActionState, formData: FormData) => {
    const intent = formData.get('intent')
    const sessionId = formData.get('sessionId')
    const currentSession = optimisticSession

    if (currentSession && sessionId === currentSession.id) {
      if (intent === 'pause' && currentSession.status === 'active') {
        const elapsedSeconds = currentSession.elapsedSeconds + (
          currentSession.segmentStartedAt
            ? Math.max(0, (Date.now() - new Date(currentSession.segmentStartedAt).getTime()) / 1000)
            : 0
        )
        setOptimisticSession({ ...currentSession, status: 'paused', elapsedSeconds, segmentStartedAt: null })
      } else if (intent === 'resume' && currentSession.status === 'paused') {
        setOptimisticSession({ ...currentSession, status: 'active', segmentStartedAt: new Date().toISOString() })
      } else if (intent === 'stop') {
        setOptimisticSession(null)
      }
    }

    return timerAction(previousState, formData)
  }, initialActionState)
  const [rateState, rateAction, ratePending] = useActionState(setHourlyRateAction, initialActionState)
  const [now, setNow] = useState(0)
  const [online, setOnline] = useState(true)
  const session = optimisticSession

  useEffect(() => {
    const updateConnection = () => setOnline(window.navigator.onLine)
    updateConnection()
    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
    return () => {
      window.removeEventListener('online', updateConnection)
      window.removeEventListener('offline', updateConnection)
    }
  }, [])

  useEffect(() => {
    if (!session || session.status !== 'active' || !session.segmentStartedAt) return
    const update = () => setNow(Date.now())
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [session?.id, session?.status, session?.segmentStartedAt])

  const liveSeconds = session?.status === 'active' && session.segmentStartedAt
    ? Math.max(0, (now - new Date(session.segmentStartedAt).getTime()) / 1000)
    : 0
  const displayedSeconds = (session?.elapsedSeconds ?? 0) + liveSeconds
  const hourlyRate = Number(data.profile.hourlyRate) || 0
  const sessionEarnings = displayedSeconds / 3600 * hourlyRate

  return (
    <section className="timer-card" aria-label="Time tracker">
      <div className="timer-card-head"><h3>Time tracker</h3><span>{session ? session.status : 'Ready when you are'}</span></div>
      <div className="timer-card-body">
        <div className="timer-display" aria-live="off">{formatTimer(displayedSeconds)}</div>
        <p className="timer-project-name">{session ? `${session.projectName}${session.taskName ? ` · ${session.taskName}` : ''}` : 'Choose a project to begin'}</p>
        <div className="earnings-summary" aria-live="off">
          <span>Session earnings estimate</span>
          <strong>{formatUsd(sessionEarnings)}</strong>
        </div>
        <form action={rateAction} className="hourly-rate-form">
          <label className="form-label" htmlFor="hourly-rate">Hourly rate (USD)</label>
          <div className="hourly-rate-controls">
            <input className="form-control" id="hourly-rate" name="hourlyRate" type="number" min="0" max="100000" step="0.01" inputMode="decimal" defaultValue={hourlyRate.toFixed(2)} required />
            <Button variant="outline" type="submit" disabled={ratePending}>{ratePending ? 'Saving…' : 'Save rate'}</Button>
          </div>
          <ActionFeedback state={rateState} />
        </form>
        {!session ? (
          <form action={action} className="form-panel">
            <input type="hidden" name="companyId" value={data.company.id} />
            <input type="hidden" name="intent" value="start" />
            <label className="form-label" htmlFor="timer-project">Project</label>
            <select className="form-select" id="timer-project" name="projectId" required defaultValue="">
              <option value="" disabled>Select a project</option>
              {data.projects.filter((project) => project.status === 'active').map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <label className="form-label" htmlFor="timer-task">Task <span className="muted-optional">(optional)</span></label>
            <select className="form-select" id="timer-task" name="taskId" defaultValue="">
              <option value="">No task</option>
              {data.tasks.filter((task) => task.status !== 'completed').map((task) => <option key={task.id} value={task.id}>{task.title} — {task.projectName}</option>)}
            </select>
            <Button type="submit" disabled={pending || !online || !data.projects.some((project) => project.status === 'active')}><Play data-icon="inline-start" />{pending ? 'Starting…' : 'Start timer'}</Button>
            <ActionFeedback state={state} />
          </form>
        ) : (
          <>
            <div className="timer-controls">
              {session.status === 'active' ? (
                <form action={action}><input type="hidden" name="companyId" value={data.company.id} /><input type="hidden" name="intent" value="pause" /><input type="hidden" name="sessionId" value={session.id} /><Button variant="outline" type="submit" disabled={pending || !online}><Pause data-icon="inline-start" />Pause</Button></form>
              ) : (
                <form action={action}><input type="hidden" name="companyId" value={data.company.id} /><input type="hidden" name="intent" value="resume" /><input type="hidden" name="sessionId" value={session.id} /><Button type="submit" disabled={pending || !online}><Play data-icon="inline-start" />Resume</Button></form>
              )}
              <form action={action}><input type="hidden" name="companyId" value={data.company.id} /><input type="hidden" name="intent" value="stop" /><input type="hidden" name="sessionId" value={session.id} /><Button variant="outline" type="submit" disabled={pending || !online}><Square data-icon="inline-start" />Stop</Button></form>
            </div>
            <ActionFeedback state={state} />
            <p className="timer-helper">Time is saved as work intervals. Paused time is never included in your totals.</p>
          </>
        )}
      </div>
      <div className="timer-stat-row"><span>Tracked today</span><strong>{data.metrics.hoursToday.toFixed(1)} hrs</strong></div>
      <div className="timer-stat-row"><span>Past 7 days</span><strong>{data.metrics.hoursWeek.toFixed(1)} hrs</strong></div>
    </section>
  )
}

export function ManualTimeForm({ data }: { data: DashboardData }) {
  const [state, action, pending] = useActionState(createManualTimeEntryAction, initialActionState)
  const [startOffset, setStartOffset] = useState(0)
  const [endOffset, setEndOffset] = useState(0)
  const activeProjects = data.projects.filter((project) => project.status === 'active')
  return (
    <form action={action} className="panel form-panel">
      <h3>Add a past work interval</h3>
      <p className="form-hint">This creates an auditable manual entry. Existing time cannot overlap.</p>
      <input type="hidden" name="companyId" value={data.company.id} />
      <input type="hidden" name="startedTimezoneOffset" value={startOffset} />
      <input type="hidden" name="endedTimezoneOffset" value={endOffset} />
      <label className="form-label" htmlFor="manual-project">Project</label>
      <select className="form-select" id="manual-project" name="projectId" required defaultValue="">
        <option value="" disabled>Select a project</option>
        {activeProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
      <label className="form-label" htmlFor="manual-task">Task <span className="muted-optional">(optional)</span></label>
      <select className="form-select" id="manual-task" name="taskId" defaultValue="">
        <option value="">No task</option>
        {data.tasks.filter((task) => task.status !== 'completed').map((task) => <option key={task.id} value={task.id}>{task.title} — {task.projectName}</option>)}
      </select>
      <div className="form-row">
        <div className="form-field"><label className="form-label" htmlFor="manual-start">Started</label><input className="form-control" id="manual-start" name="startedAt" type="datetime-local" required onChange={(event) => setStartOffset(new Date(event.currentTarget.value).getTimezoneOffset())} /></div>
        <div className="form-field"><label className="form-label" htmlFor="manual-end">Ended</label><input className="form-control" id="manual-end" name="endedAt" type="datetime-local" required onChange={(event) => setEndOffset(new Date(event.currentTarget.value).getTimezoneOffset())} /></div>
      </div>
      <Button type="submit" disabled={pending || !activeProjects.length}><Plus data-icon="inline-start" />{pending ? 'Saving…' : 'Save manual time'}</Button>
      <ActionFeedback state={state} />
    </form>
  )
}

export function ManualTimeSettings({ data }: { data: DashboardData }) {
  const [state, action, pending] = useActionState(setManualTimeAction, initialActionState)
  const nextValue = data.company.manualTimeEnabled ? 'false' : 'true'
  return (
    <form action={action} className="panel manual-setting">
      <input type="hidden" name="companyId" value={data.company.id} />
      <div><span className="manual-setting-icon"><Clock3Icon /></span><div><h3>Manual time entry</h3><p>{data.company.manualTimeEnabled ? 'Team members can add a past work interval.' : 'Manual additions are currently disabled.'}</p></div></div>
      <Button variant={data.company.manualTimeEnabled ? 'outline' : 'default'} type="submit" name="enabled" value={nextValue} disabled={pending}>{pending ? 'Saving…' : data.company.manualTimeEnabled ? 'Disable' : 'Enable'}</Button>
      <ActionFeedback state={state} />
    </form>
  )
}

function Clock3Icon() {
  return <TimerReset size={16} />
}

export function TaskStatusControl({ data, task }: { data: DashboardData; task: TaskOption }) {
  const [state, action, pending] = useActionState(updateTaskStatusAction, initialActionState)
  return (
    <form action={action} className="task-status-form">
      <input type="hidden" name="companyId" value={data.company.id} />
      <input type="hidden" name="taskId" value={task.id} />
      <label className="sr-only" htmlFor={`task-status-${task.id}`}>Update {task.title} status</label>
      <select id={`task-status-${task.id}`} className="form-select compact-select" name="status" defaultValue={task.status} disabled={pending} onChange={(event) => event.currentTarget.form?.requestSubmit()}>
        <option value="todo">To do</option><option value="in_progress">In progress</option><option value="completed">Completed</option>
      </select>
      <ActionFeedback state={state} />
    </form>
  )
}

export function CreateProjectForm({ data }: { data: DashboardData }) {
  const [state, action, pending] = useActionState(createProjectAction, initialActionState)
  return (
    <form action={action} className="panel form-panel">
      <h3>Start a project</h3>
      <input type="hidden" name="companyId" value={data.company.id} />
      <label className="sr-only" htmlFor="new-project-name">Project name</label>
      <input className="form-control" id="new-project-name" name="name" placeholder="Project name" minLength={2} maxLength={80} required />
      <label className="sr-only" htmlFor="new-project-description">Project description</label>
      <textarea className="form-textarea" id="new-project-description" name="description" placeholder="What is this project about?" maxLength={300} />
      <Button type="submit" disabled={pending}><Plus data-icon="inline-start" />{pending ? 'Adding…' : 'Add project'}</Button>
      <ActionFeedback state={state} />
    </form>
  )
}

export function CreateTaskForm({ data }: { data: DashboardData }) {
  const [state, action, pending] = useActionState(createTaskAction, initialActionState)
  const activeProjects = data.projects.filter((project) => project.status === 'active')
  return (
    <form action={action} className="panel form-panel">
      <h3>Add a task</h3>
      <input type="hidden" name="companyId" value={data.company.id} />
      <label className="sr-only" htmlFor="new-task-title">Task name</label>
      <input className="form-control" id="new-task-title" name="title" placeholder="Task name" minLength={2} maxLength={140} required />
      <div className="form-row">
        <label className="sr-only" htmlFor="new-task-project">Project</label>
        <select className="form-select" id="new-task-project" name="projectId" required defaultValue="">
          <option value="" disabled>Choose project</option>
          {activeProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        {data.role === 'manager' && <>
          <label className="sr-only" htmlFor="new-task-assignee">Assignee</label>
          <select className="form-select" id="new-task-assignee" name="assigneeId" defaultValue="">
            <option value="">Unassigned</option>
            {data.team.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
        </>}
      </div>
      <div>
        <label className="form-label" htmlFor="new-task-due">Due date</label>
        <input className="form-control" id="new-task-due" name="dueDate" type="date" />
      </div>
      <Button type="submit" disabled={pending || !activeProjects.length}><Plus data-icon="inline-start" />{pending ? 'Creating…' : 'Create task'}</Button>
      <ActionFeedback state={state} />
    </form>
  )
}

export function InviteForm({ data }: { data: DashboardData }) {
  const [state, action, pending] = useActionState(createInviteAction, initialActionState)
  const [copied, setCopied] = useState(false)
  const showToast = useActionToast()
  async function copyInvite() {
    if (!state.inviteToken) return
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/join/${state.inviteToken}`)
      setCopied(true)
      showToast({ message: 'Invite link copied.', ok: true })
    } catch (error) {
      showToast({
        message: error instanceof Error ? `Could not copy invite link: ${error.message}` : 'Could not copy invite link.',
        ok: false,
      })
    }
  }
  return (
    <form action={action} className="panel form-panel">
      <h3>Invite a teammate</h3>
      <p className="form-hint">We&apos;ll create a private, single-use link for their email.</p>
      <input type="hidden" name="companyId" value={data.company.id} />
      <label className="sr-only" htmlFor="invite-email">Teammate email address</label>
      <input className="form-control" id="invite-email" name="email" type="email" placeholder="name@company.com" maxLength={254} required />
      <Button type="submit" disabled={pending}><Send data-icon="inline-start" />{pending ? 'Creating…' : 'Create invite link'}</Button>
      <ActionFeedback state={state} />
      {state.inviteToken && <div className="invite-result"><span>Expires in 7 days · invitee must sign in with the matching email</span><button type="button" onClick={copyInvite}>{copied ? <Check size={14} /> : <Clipboard size={14} />}{copied ? ' Link copied' : ' Copy invite link'}</button></div>}
    </form>
  )
}

export function ReportForm({ data }: { data: DashboardData }) {
  const [state, action, pending] = useActionState(submitReportAction, initialActionState)
  return (
    <form action={action} className="panel form-panel">
      <h3>Share your progress</h3>
      <p className="form-hint">A few lines are enough. Your report stays with this workspace.</p>
      <input type="hidden" name="companyId" value={data.company.id} />
      <label className="sr-only" htmlFor="report-date">Report date</label>
      <input className="form-control" id="report-date" type="date" name="reportDate" defaultValue={new Date().toISOString().slice(0, 10)} />
      <label className="sr-only" htmlFor="report-summary">What did you work on?</label>
      <textarea className="form-textarea" id="report-summary" name="summary" placeholder="What moved forward today? Anything your team should know?" minLength={10} maxLength={1200} required />
      <Button type="submit" disabled={pending}><Send data-icon="inline-start" />{pending ? 'Submitting…' : 'Submit daily report'}</Button>
      <ActionFeedback state={state} />
    </form>
  )
}

export function ProjectSymbol() {
  return <span className="project-symbol" aria-hidden="true"><TimerReset size={17} /></span>
}
