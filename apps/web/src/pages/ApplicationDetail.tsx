import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  MessageSquare,
  Send,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect, GlassTextarea } from '@/components/glass/GlassInput'
import { Badge, ErrorBlock, LoadingBlock, PageHeader, formatDateTime, toneForStatus } from '@/components/ui'
import type { Application } from '@/types'

interface TimelineEvent {
  from: string
  to: string
  actor: string
  reason: string
  evidence?: Record<string, unknown>
  created_at: string
}

interface Interview {
  id: string
  scheduled_at: string
  mode: string
  location: string
  notes: string
  status: string
}

interface PackageField {
  label: string
  value: string
  sensitive: boolean
  hint: string
}

interface PortalPackage {
  portal: string
  portal_name: string
  portal_home: string
  login_url: string
  apply_url: string
  original_url?: string
  job_title: string
  company: string
  location: string
  fields: PackageField[]
  steps: string[]
  notes: string[]
  checklist?: string[]
  resume: string
  cover_letter: string
  message: string
  requires_confirmation: boolean
}

export default function ApplicationDetail() {
  const { applicationId } = useParams()
  const app = useApi<Application>(applicationId ? `/applications/${applicationId}` : null)
  const timeline = useApi<TimelineEvent[]>(applicationId ? `/applications/${applicationId}/timeline` : null)
  const interviews = useApi<Interview[]>(applicationId ? `/applications/${applicationId}/interviews` : null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [portalPackage, setPortalPackage] = useState<PortalPackage | null>(null)
  const [receipt, setReceipt] = useState('')
  const [answer, setAnswer] = useState({ question: '', answer: '' })
  const [interview, setInterview] = useState({ scheduled_at: '', mode: 'video', location: '', notes: '' })
  const [followUp, setFollowUp] = useState<{ due_at: string; draft: string } | null>(null)

  useEffect(() => {
    if (app.data) {
      setMessage('')
    }
  }, [app.data?.id])

  useEffect(() => {
    const current = app.data
    if (!current || current.job?.submission_mode === 'internal') {
      setPortalPackage(null)
      return
    }
    if (!['Approved', 'Submitted', 'Interview'].includes(current.status)) {
      setPortalPackage(null)
      return
    }
    let cancelled = false
    api
      .get<PortalPackage>(`/applications/${current.id}/portal-package`)
      .then((pkg) => {
        if (!cancelled) setPortalPackage(pkg)
      })
      .catch(() => {
        if (!cancelled) setPortalPackage(null)
      })
    return () => {
      cancelled = true
    }
  }, [app.data?.id, app.data?.status, app.data?.job?.submission_mode])

  if (app.loading) return <LoadingBlock label="Loading application…" />
  if (app.error) return <ErrorBlock message={app.error} onRetry={app.refetch} />
  if (!app.data) return null
  const data = app.data

  const refresh = async () => {
    await app.refetch()
    await timeline.refetch()
    await interviews.refetch()
  }

  const act = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key)
    setError('')
    setMessage('')
    try {
      await fn()
      setMessage(success)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const approve = () => act('approve', () => api.post(`/applications/${data.id}/approve`, { approve: true, note: 'Reviewed every claim in the package' }), 'Approved. The snapshot expires automatically.')
  const reject = () => act('reject', () => api.post(`/applications/${data.id}/approve`, { approve: false, note: 'Rejected by candidate' }), 'Application rejected.')
  const submit = () =>
    act('submit', async () => {
      const result = await api.post<{ submitted: boolean; mode: string; package?: PortalPackage; message?: string }>(`/applications/${data.id}/submit`, { proof_note: 'Reviewed and submitted from JobPilot' })
      if (result.package) setPortalPackage(result.package)
    }, 'Submission action completed.')
  const markSubmitted = () =>
    act(
      'mark',
      () =>
        api.post(`/applications/${data.id}/mark-submitted`, {
          proof_note: receipt.trim() ? `Portal confirmation: ${receipt.trim()}` : 'I submitted through the original portal',
        }),
      'Marked as submitted. Follow-up reminders scheduled.'
    )
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setMessage('Copied to clipboard.')
    } catch {
      setError('Clipboard access was blocked by the browser.')
    }
  }
  const copyAllAnswers = () => {
    if (!portalPackage) return
    const body = portalPackage.fields
      .filter((field) => field.value)
      .map((field) => `${field.label}: ${field.value}`)
      .join('\n')
    void copyText(`${body}\n\n--- Cover letter ---\n${portalPackage.cover_letter}`)
  }
  const addAnswer = (event: React.FormEvent) => {
    event.preventDefault()
    void act('answer', () => api.post(`/applications/${data.id}/answers`, answer), 'Answer saved.')
  }
  const createFollowUp = () => act('follow', async () => {
    const result = await api.post<{ due_at: string; draft: string }>(`/applications/${data.id}/follow-up`)
    setFollowUp(result)
  }, 'Follow-up draft created.')
  const scheduleInterview = (event: React.FormEvent) => {
    event.preventDefault()
    void act('interview', () => api.post(`/applications/${data.id}/interviews`, { ...interview, scheduled_at: interview.scheduled_at || new Date().toISOString() }), 'Interview scheduled.')
  }

  return (
    <div>
      <Link to="/app/applications" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Back to applications
      </Link>
      <PageHeader
        eyebrow={data.source}
        title={data.job?.title || 'Application'}
        description={`${data.job?.company || ''} · ${data.job?.location || ''}`}
        actions={<Badge tone={toneForStatus(data.status)}>{data.status}</Badge>}
      />

      {error && <ErrorBlock message={error} />}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <GlassCard>
            <h2 className="text-lg font-semibold text-white">Package & approval</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-xs uppercase tracking-wider text-slate-500">Resume</p>
                {data.documents.resume ? (
                  <Link to={`/app/documents?open=${data.documents.resume.id}`} className="mt-1 flex items-center gap-2 text-sm text-violet-300 hover:text-violet-200"><FileText className="h-4 w-4" />Version {data.documents.resume.version} · {data.documents.resume.status}</Link>
                ) : <p className="mt-1 text-sm text-slate-500">Not generated</p>}
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-xs uppercase tracking-wider text-slate-500">Cover letter</p>
                {data.documents.cover_letter ? (
                  <Link to={`/app/documents?open=${data.documents.cover_letter.id}`} className="mt-1 flex items-center gap-2 text-sm text-violet-300 hover:text-violet-200"><FileText className="h-4 w-4" />Version {data.documents.cover_letter.version} · {data.documents.cover_letter.status}</Link>
                ) : <p className="mt-1 text-sm text-slate-500">Not generated</p>}
              </div>
            </div>

            {data.approval && (
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-medium text-white"><ShieldCheck className="h-4 w-4 text-emerald-300" /> Approval snapshot</p>
                  <Badge tone={data.approval.expired ? 'rose' : 'emerald'}>{data.approval.expired ? 'Expired' : 'Valid'}</Badge>
                </div>
                <p className="mt-2 break-all font-mono text-[11px] text-slate-500">{data.approval.snapshot_hash}</p>
                <p className="mt-1 text-xs text-slate-400">Approved {formatDateTime(data.approval.approved_at)} · expires {formatDateTime(data.approval.expires_at)} {data.approval.is_auto ? '· auto-approved under your consent' : ''}</p>
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              {data.status === 'Pending Approval' && (
                <>
                  <GlassButton onClick={approve} disabled={busy === 'approve'} icon={<ThumbsUp className="h-4 w-4" />}>{busy === 'approve' ? 'Approving…' : 'Approve package'}</GlassButton>
                  <GlassButton variant="ghost" onClick={reject} disabled={busy === 'reject'} icon={<ThumbsDown className="h-4 w-4" />}>Reject</GlassButton>
                </>
              )}
              {data.status === 'Approved' && (
                <GlassButton onClick={submit} disabled={busy === 'submit'} icon={<Send className="h-4 w-4" />}>{busy === 'submit' ? 'Submitting…' : data.job?.submission_mode === 'internal' ? 'Submit in-platform' : 'Prepare external submission'}</GlassButton>
              )}
              {data.status === 'Approved' && data.job?.submission_mode !== 'internal' && !portalPackage && (
                <GlassButton variant="ghost" onClick={markSubmitted} disabled={busy === 'mark'} icon={<CheckCircle2 className="h-4 w-4" />}>I submitted manually</GlassButton>
              )}
              {['Submitted', 'Interview'].includes(data.status) && (
                <GlassButton variant="ghost" onClick={createFollowUp} disabled={busy === 'follow'} icon={<MessageSquare className="h-4 w-4" />}>Draft follow-up</GlassButton>
              )}
            </div>

            {followUp && (
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-xs text-slate-400">Follow-up draft · due {formatDateTime(followUp.due_at)}</p>
                <pre className="mt-2 whitespace-pre-wrap text-xs text-slate-300">{followUp.draft}</pre>
              </div>
            )}
          </GlassCard>

          {portalPackage && (
            <GlassCard>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                    <Send className="h-4 w-4 text-violet-300" /> Apply on {portalPackage.portal_name}
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm text-slate-400">{portalPackage.message}</p>
                </div>
                <Badge tone={portalPackage.portal ? 'violet' : 'slate'}>{portalPackage.portal || 'external portal'}</Badge>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {portalPackage.apply_url && (
                  <a href={portalPackage.apply_url} target="_blank" rel="noreferrer" className="glass-button inline-flex items-center gap-2">
                    Open application page <ExternalLink className="h-4 w-4" />
                  </a>
                )}
                {portalPackage.login_url && (
                  <a href={portalPackage.login_url} target="_blank" rel="noreferrer" className="glass-button inline-flex items-center gap-2">
                    Sign in to {portalPackage.portal_name}
                  </a>
                )}
                <GlassButton variant="ghost" onClick={copyAllAnswers} icon={<Copy className="h-4 w-4" />}>Copy all answers</GlassButton>
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Pre-filled answers</p>
                  <div className="mt-2 space-y-2">
                    {portalPackage.fields.map((field) => (
                      <div key={field.label} className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] uppercase tracking-wider text-slate-500">{field.label}</span>
                          <div className="flex items-center gap-2">
                            {field.sensitive && <Badge tone="amber">confirm</Badge>}
                            <button type="button" onClick={() => void copyText(field.value)} disabled={!field.value} className="text-slate-500 hover:text-white disabled:opacity-30" aria-label={`Copy ${field.label}`}>
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-0.5 break-words text-sm text-slate-200">{field.value || '—'}</p>
                        {field.hint && (field.sensitive || !field.value) && <p className="mt-0.5 text-[11px] text-amber-200/80">{field.hint}</p>}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500"><ClipboardCheck className="h-3.5 w-3.5" /> Portal steps</p>
                    <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-slate-300">
                      {portalPackage.steps.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                  </div>
                  {portalPackage.notes.length > 0 && (
                    <ul className="space-y-1 rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-[11px] text-amber-100">
                      {portalPackage.notes.map((note) => <li key={note}>{note}</li>)}
                    </ul>
                  )}
                  <details>
                    <summary className="cursor-pointer text-xs font-medium text-violet-300">Prepared resume</summary>
                    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-3 text-[11px] text-slate-300">{portalPackage.resume}</pre>
                  </details>
                  <details>
                    <summary className="cursor-pointer text-xs font-medium text-violet-300">Prepared cover letter</summary>
                    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-3 text-[11px] text-slate-300">{portalPackage.cover_letter}</pre>
                  </details>

                  {['Approved'].includes(data.status) && (
                    <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                      <p className="text-[11px] uppercase tracking-wider text-slate-500">Confirmation reference</p>
                      <input value={receipt} onChange={(e) => setReceipt(e.target.value)} placeholder="Paste the portal confirmation id or message" className="glass-input mt-1.5" />
                      <GlassButton className="mt-2 w-full" onClick={markSubmitted} disabled={busy === 'mark'} icon={<CheckCircle2 className="h-4 w-4" />}>
                        {busy === 'mark' ? 'Recording…' : 'I submitted — record reference'}
                      </GlassButton>
                    </div>
                  )}
                </div>
              </div>
            </GlassCard>
          )}

          <GlassCard>
            <h2 className="text-lg font-semibold text-white">Timeline</h2>
            {timeline.loading && <LoadingBlock />}
            <div className="mt-4 space-y-3">
              {(timeline.data || []).map((event, index) => (
                <div key={`${event.created_at}-${index}`} className="flex gap-3">
                  <div className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-violet-400" />
                  <div>
                    <p className="text-sm text-white">{event.from ? `${event.from} → ${event.to}` : event.to}</p>
                    <p className="text-xs text-slate-400">{event.reason} · {event.actor}</p>
                    <p className="text-[11px] text-slate-500">{formatDateTime(event.created_at)}</p>
                  </div>
                </div>
              ))}
              {(timeline.data || []).length === 0 && <p className="text-sm text-slate-500">No events yet.</p>}
            </div>
          </GlassCard>

          <GlassCard>
            <h2 className="text-lg font-semibold text-white">Application answers</h2>
            <p className="mt-1 text-sm text-slate-400">Sensitive questions are never auto-answered. You must answer them yourself.</p>
            <form onSubmit={addAnswer} className="mt-4 space-y-3">
              <GlassInput label="Question" required value={answer.question} onChange={(e) => setAnswer({ ...answer, question: e.target.value })} />
              <GlassTextarea label="Your answer" required value={answer.answer} onChange={(e) => setAnswer({ ...answer, answer: e.target.value })} />
              <GlassButton type="submit" disabled={busy === 'answer'}>Save answer</GlassButton>
            </form>
          </GlassCard>
        </div>

        <aside className="space-y-4">
          <GlassCard>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><CalendarClock className="h-4 w-4 text-violet-300" /> Interviews</h3>
            {(interviews.data || []).map((item) => (
              <div key={item.id} className="mb-2 rounded-lg border border-white/5 p-2">
                <p className="text-xs text-white">{formatDateTime(item.scheduled_at)}</p>
                <p className="text-[11px] text-slate-400">{item.mode} · {item.location || 'Location TBD'}</p>
              </div>
            ))}
            {(interviews.data || []).length === 0 && <p className="mb-3 text-xs text-slate-500">No interviews scheduled.</p>}
            {['Submitted', 'Interview'].includes(data.status) && (
              <form onSubmit={scheduleInterview} className="space-y-2 border-t border-white/10 pt-3">
                <GlassInput type="datetime-local" value={interview.scheduled_at} onChange={(e) => setInterview({ ...interview, scheduled_at: e.target.value })} />
                <GlassSelect value={interview.mode} onChange={(e) => setInterview({ ...interview, mode: e.target.value })}>
                  <option value="video">Video</option>
                  <option value="phone">Phone</option>
                  <option value="onsite">On-site</option>
                </GlassSelect>
                <GlassInput placeholder="Location / meeting link" value={interview.location} onChange={(e) => setInterview({ ...interview, location: e.target.value })} />
                <GlassButton type="submit" size="sm" className="w-full" disabled={busy === 'interview'}>Schedule interview</GlassButton>
              </form>
            )}
          </GlassCard>

          <GlassCard>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Clock className="h-4 w-4 text-amber-300" /> Status controls</h3>
            <p className="text-xs text-slate-400">Only legal transitions are accepted. Use the state machine tab to inspect the rules.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {data.status === 'Submitted' && (
                <>
                  <GlassButton size="sm" variant="ghost" onClick={() => act('withdraw', () => api.patch(`/applications/${data.id}/status`, { status: 'Withdrawn', reason: 'Withdrawn by candidate' }), 'Application withdrawn.')}>Withdraw</GlassButton>
                  <GlassButton size="sm" variant="ghost" onClick={() => act('noresponse', () => api.patch(`/applications/${data.id}/status`, { status: 'No Response', reason: 'No response from employer' }), 'Marked as no response.')}>No response</GlassButton>
                </>
              )}
              {data.status === 'Interview' && (
                <GlassButton size="sm" variant="ghost" onClick={() => act('offer', () => api.patch(`/applications/${data.id}/status`, { status: 'Offer', reason: 'Offer received' }), 'Marked as offer.')}>Mark offer</GlassButton>
              )}
              {data.status === 'Offer' && (
                <>
                  <GlassButton size="sm" onClick={() => act('accept', () => api.patch(`/applications/${data.id}/status`, { status: 'Accepted', reason: 'Offer accepted' }), 'Offer accepted.')}>Accept</GlassButton>
                  <GlassButton size="sm" variant="ghost" onClick={() => act('decline', () => api.patch(`/applications/${data.id}/status`, { status: 'Declined', reason: 'Offer declined' }), 'Offer declined.')}>Decline</GlassButton>
                </>
              )}
            </div>
          </GlassCard>

          {data.job?.apply_url && (
            <GlassCard>
              <h3 className="text-sm font-semibold text-white">Original posting</h3>
              <a href={data.job.apply_url} target="_blank" rel="noreferrer" className="mt-2 block break-all text-xs text-violet-300 underline">{data.job.apply_url}</a>
              <p className="mt-2 text-[11px] text-slate-500">JobPilot never drives third-party forms. You submit on the original portal yourself.</p>
            </GlassCard>
          )}

          <GlassCard>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white"><XCircle className="h-4 w-4 text-rose-300" /> Need help?</h3>
            <Link to="/app/career" className="text-xs text-violet-300 hover:text-violet-200">Open career studio for interview prep and follow-up drafts →</Link>
          </GlassCard>
        </aside>
      </div>
    </div>
  )
}
