import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  BookOpen,
  Briefcase,
  CheckCircle2,
  GitCompareArrows,
  LifeBuoy,
  MessagesSquare,
  Sparkles,
  Target,
  Users,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect, GlassTextarea } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Progress, Spinner, Tabs, formatDate } from '@/components/ui'
import type { Job } from '@/types'

interface AdjacentRole {
  role: string
  skill_overlap: number
  market_signal: string
  timeline: string
  note: string
}

interface Advice {
  adjacent_roles: AdjacentRole[]
  current_profile: string | null
}

interface SkillGap {
  gaps: { skill: string; demand: number; priority: string; effort: string }[]
  note: string
}

interface LearningResource {
  id: string
  title: string
  provider: string
  url: string
  cost_type: string
  duration: string
  level: string
  skills: string[]
  last_checked: string
}

interface InterviewQuestions {
  questions: string[]
  star_coach: string[]
  note: string
}

interface Evaluation {
  score: number
  feedback: string[]
  rubric: Record<string, number>
  note: string
}

interface Referral {
  code: string
  referred_email: string | null
  status: string
  reward_paise: number
  created_at: string
}

interface Referrals {
  code: string
  referrals: Referral[]
  reward_rule: string
  share_url: string
}

interface Offer {
  company: string
  base: number
  bonus: number
  equity: number
  total_compensation?: number
}

interface OfferComparison {
  offers: Offer[]
  highest_total: string
  talking_points: string[]
  note: string
}

interface SupportTicket {
  id: string
  subject: string
  status: string
  priority: string
  response: string | null
  created_at: string
}

export default function Career() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'advice'
  const jobs = useApi<{ items: Job[] }>('/public/jobs?page_size=50')
  const advice = useApi<Advice>('/career/advice')
  const [jobId, setJobId] = useState(params.get('job') || '')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const jobOptions = useMemo(() => jobs.data?.items || [], [jobs.data])
  const selectedJob = jobOptions.find((job) => job.id === jobId)

  const setTab = (next: string) => {
    const nextParams = new URLSearchParams(params)
    nextParams.set('tab', next)
    setParams(nextParams)
  }

  const chooseJob = (id: string) => {
    setJobId(id)
    const nextParams = new URLSearchParams(params)
    if (id) nextParams.set('job', id)
    else nextParams.delete('job')
    setParams(nextParams, { replace: true })
  }

  return (
    <div>
      <PageHeader
        eyebrow="Career studio"
        title="Grow toward the next role"
        description="Adjacent roles, skill gaps, interview practice, offer comparison and support — all grounded in your confirmed experience."
        actions={
          <div className="w-64">
            <GlassSelect value={jobId} onChange={(event) => chooseJob(event.target.value)} aria-label="Target role">
              <option value="">All open roles (context)</option>
              {jobOptions.map((job) => <option key={job.id} value={job.id}>{job.title} — {job.company}</option>)}
            </GlassSelect>
          </div>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'advice', label: 'Advice' },
          { key: 'skill-gap', label: 'Skill gap' },
          { key: 'interview', label: 'Interview' },
          { key: 'offers', label: 'Offers' },
          { key: 'learning', label: 'Learning' },
          { key: 'referrals', label: 'Referrals' },
          { key: 'support', label: 'Support' },
        ]}
      />

      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

      {tab === 'advice' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <GlassCard>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Sparkles className="h-5 w-5 text-violet-300" /> Adjacent roles</h2>
            <p className="mt-1 text-sm text-slate-400">Roles with meaningful skill overlap. Timelines are directional, not promises.</p>
            {advice.loading && <LoadingBlock />}
            {advice.error && <ErrorBlock message={advice.error} onRetry={advice.refetch} />}
            <div className="mt-4 space-y-3">
              {(advice.data?.adjacent_roles || []).map((role) => (
                <div key={role.role} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium text-white">{role.role}</p>
                    <Badge tone={role.skill_overlap >= 60 ? 'emerald' : 'violet'}>{role.skill_overlap}% overlap</Badge>
                  </div>
                  <div className="mt-2"><Progress value={role.skill_overlap} tone={role.skill_overlap >= 60 ? 'emerald' : 'violet'} /></div>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-400">
                    <span>{role.market_signal}</span>
                    <span>·</span>
                    <span>{role.timeline}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{role.note}</p>
                </div>
              ))}
              {!advice.loading && (advice.data?.adjacent_roles || []).length === 0 && (
                <EmptyState title="No adjacent roles yet" description="Add skills and experience to your profile so the advisor has real evidence to compare." icon={<Target className="h-6 w-6" />} />
              )}
            </div>
          </GlassCard>
          <GlassCard>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Activity className="h-4 w-4 text-emerald-300" /> How this works</h3>
            <div className="mt-3 space-y-2 text-xs text-slate-400">
              <p>Skill overlap is computed from your confirmed skills against open role requirements.</p>
              <p>Market signal counts matching open listings in the local index.</p>
              <p>No salary, demand or timeline is invented when data is missing.</p>
            </div>
            {advice.data?.current_profile && <p className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] p-2 text-xs text-slate-300">Current title: {advice.data.current_profile}</p>}
          </GlassCard>
        </div>
      )}

      {tab === 'skill-gap' && <SkillGapPanel jobId={jobId} onError={setError} />}
      {tab === 'interview' && <InterviewPanel jobId={jobId} selectedJob={selectedJob} onError={setError} onMessage={setMessage} />}
      {tab === 'offers' && <OfferPanel onError={setError} />}
      {tab === 'learning' && <LearningPanel />}
      {tab === 'referrals' && <ReferralPanel />}
      {tab === 'support' && <SupportPanel onError={setError} onMessage={setMessage} />}
    </div>
  )
}

function SkillGapPanel({ jobId, onError }: { jobId: string; onError: (value: string) => void }) {
  const gap = useApi<SkillGap>(`/career/skill-gap${jobId ? `?job_id=${jobId}` : ''}`, [jobId])
  const learning = useApi<{ resources: LearningResource[] }>('/career/learning')

  useEffect(() => {
    if (gap.error) onError(gap.error)
  }, [gap.error, onError])

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <GlassCard>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Target className="h-5 w-5 text-amber-300" /> Prioritized gaps</h2>
        <p className="mt-1 text-sm text-slate-400">Gaps are ranked by how often they appear across matching roles.</p>
        {gap.loading && <LoadingBlock />}
        <div className="mt-4 space-y-2">
          {(gap.data?.gaps || []).map((item) => (
            <div key={item.skill} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div>
                <p className="text-sm font-medium text-white">{item.skill}</p>
                <p className="text-xs text-slate-400">Appears in {item.demand} role(s) · {item.effort}</p>
              </div>
              <Badge tone={item.priority === 'high' ? 'rose' : 'amber'}>{item.priority}</Badge>
            </div>
          ))}
          {!gap.loading && (gap.data?.gaps || []).length === 0 && <EmptyState title="No gaps found" description="Either your skills cover the selected roles, or there is not enough profile data yet." icon={<CheckCircle2 className="h-6 w-6" />} />}
        </div>
        {gap.data?.note && <p className="mt-3 text-xs text-slate-500">{gap.data.note}</p>}
      </GlassCard>
      <GlassCard>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><BookOpen className="h-5 w-5 text-violet-300" /> Suggested learning</h2>
        <p className="mt-1 text-sm text-slate-400">Curated catalog only. Links point to real providers and are date-checked.</p>
        <div className="mt-4 space-y-2">
          {(learning.data?.resources || []).slice(0, 8).map((resource) => (
            <a key={resource.id} href={resource.url} target="_blank" rel="noreferrer" className="block rounded-xl border border-white/10 bg-white/[0.03] p-3 hover:border-violet-500/30 hover:bg-white/[0.06]">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium text-white">{resource.title}</p>
                <Badge tone={resource.cost_type === 'free' ? 'emerald' : 'slate'}>{resource.cost_type}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-400">{resource.provider} · {resource.duration} · {resource.level}</p>
            </a>
          ))}
        </div>
      </GlassCard>
    </div>
  )
}

function InterviewPanel({ jobId, selectedJob, onError, onMessage }: { jobId: string; selectedJob?: Job; onError: (value: string) => void; onMessage: (value: string) => void }) {
  const [questions, setQuestions] = useState<InterviewQuestions | null>(null)
  const [busy, setBusy] = useState('')
  const [currentQuestion, setCurrentQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null)
  const [emailKind, setEmailKind] = useState('follow_up')
  const [emailDraft, setEmailDraft] = useState<Record<string, unknown> | null>(null)

  const loadQuestions = async () => {
    if (!jobId) {
      onError('Select a target role first so questions can be role-specific.')
      return
    }
    setBusy('questions')
    onError('')
    try {
      const result = await api.post<InterviewQuestions>('/career/interview/questions', { job_id: jobId })
      setQuestions(result)
      setCurrentQuestion(result.questions[0] || '')
      onMessage('Interview questions generated from the role requirements.')
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const evaluate = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy('evaluate')
    onError('')
    try {
      const result = await api.post<Evaluation>('/career/interview/evaluate', { question: currentQuestion, answer })
      setEvaluation(result)
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const draftEmail = async () => {
    if (!jobId) {
      onError('Select a target role first.')
      return
    }
    setBusy('email')
    onError('')
    try {
      const result = await api.post<Record<string, unknown>>('/career/email', { job_id: jobId, kind: emailKind })
      setEmailDraft(result)
      onMessage('Draft created. Nothing is sent until you copy and send it yourself.')
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <GlassCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><MessagesSquare className="h-5 w-5 text-violet-300" /> Interview practice</h2>
            <p className="mt-1 text-sm text-slate-400">{selectedJob ? `Role: ${selectedJob.title} at ${selectedJob.company}` : 'Select a target role above to start.'}</p>
          </div>
          <GlassButton onClick={loadQuestions} disabled={busy === 'questions'} icon={busy === 'questions' ? <Spinner /> : <Sparkles className="h-4 w-4" />}>
            {busy === 'questions' ? 'Preparing…' : 'Generate questions'}
          </GlassButton>
        </div>

        {questions && (
          <div className="mt-4">
            <div className="flex flex-wrap gap-1.5">
              {questions.questions.map((question) => (
                <button key={question} onClick={() => { setCurrentQuestion(question); setEvaluation(null) }} className={`rounded-lg border px-2 py-1 text-left text-xs ${currentQuestion === question ? 'border-violet-500/40 bg-violet-500/10 text-violet-200' : 'border-white/10 text-slate-400 hover:bg-white/5'}`}>
                  {question.length > 60 ? `${question.slice(0, 60)}…` : question}
                </button>
              ))}
            </div>
            <form onSubmit={evaluate} className="mt-4 space-y-3">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-sm font-medium text-white">{currentQuestion}</p>
              </div>
              <GlassTextarea rows={6} placeholder="Answer using STAR: situation, task, action, result. Use only confirmed experience." value={answer} onChange={(event) => setAnswer(event.target.value)} />
              <GlassButton type="submit" disabled={busy === 'evaluate' || answer.trim().length === 0}>{busy === 'evaluate' ? 'Evaluating…' : 'Evaluate answer'}</GlassButton>
            </form>
            {evaluation && (
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-white">Practice score</p>
                  <Badge tone={evaluation.score >= 70 ? 'emerald' : evaluation.score >= 45 ? 'amber' : 'rose'}>{evaluation.score}/100</Badge>
                </div>
                <div className="mt-2"><Progress value={evaluation.score} tone={evaluation.score >= 70 ? 'emerald' : evaluation.score >= 45 ? 'amber' : 'rose'} /></div>
                <ul className="mt-3 space-y-1 text-xs text-slate-400">
                  {evaluation.feedback.map((item) => <li key={item} className="flex items-start gap-2"><ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-violet-300" />{item}</li>)}
                </ul>
                <p className="mt-2 text-[11px] text-slate-500">{evaluation.note}</p>
              </div>
            )}
            <div className="mt-4 grid gap-2 sm:grid-cols-4">
              {questions.star_coach.map((item) => (
                <div key={item} className="rounded-lg border border-white/5 bg-white/[0.02] p-2 text-[11px] text-slate-400">{item}</div>
              ))}
            </div>
          </div>
        )}
      </GlassCard>

      <div className="space-y-4">
        <GlassCard>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Briefcase className="h-4 w-4 text-emerald-300" /> Email drafts</h3>
          <div className="space-y-2">
            <GlassSelect label="Draft type" value={emailKind} onChange={(event) => setEmailKind(event.target.value)}>
              <option value="follow_up">Follow-up</option>
              <option value="thank_you">Thank you</option>
              <option value="negotiation">Negotiation</option>
              <option value="referral">Referral request</option>
            </GlassSelect>
            <GlassButton size="sm" className="w-full" onClick={draftEmail} disabled={busy === 'email'}>{busy === 'email' ? 'Drafting…' : 'Draft email'}</GlassButton>
          </div>
          {emailDraft && (
            <div className="mt-3 space-y-2">
              {typeof emailDraft.subject === 'string' && <p className="text-xs font-medium text-white">Subject: {emailDraft.subject}</p>}
              {typeof emailDraft.body === 'string' && <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950/50 p-2 text-[11px] text-slate-300">{emailDraft.body}</pre>}
              {typeof emailDraft.draft === 'string' && <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950/50 p-2 text-[11px] text-slate-300">{emailDraft.draft}</pre>}
              <p className="text-[11px] text-slate-500">Drafts are never sent automatically.</p>
            </div>
          )}
        </GlassCard>
        <GlassCard>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white"><CheckCircle2 className="h-4 w-4 text-violet-300" /> Practice rules</h3>
          <p className="text-xs text-slate-400">Use real projects and verified results. The evaluator checks structure and specificity, not whether you “sound impressive”.</p>
        </GlassCard>
      </div>
    </div>
  )
}

function OfferPanel({ onError }: { onError: (value: string) => void }) {
  const [offers, setOffers] = useState<Offer[]>([{ company: '', base: 0, bonus: 0, equity: 0 }])
  const [comparison, setComparison] = useState<OfferComparison | null>(null)
  const [busy, setBusy] = useState(false)

  const update = (index: number, key: keyof Offer, value: string) => {
    setOffers((current) => current.map((offer, i) => i === index ? { ...offer, [key]: key === 'company' ? value : Number(value) || 0 } : offer))
  }

  const compare = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    onError('')
    try {
      const result = await api.post<OfferComparison>('/career/offers/compare', { offers })
      setComparison(result)
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <GlassCard>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><GitCompareArrows className="h-5 w-5 text-blue-300" /> Compare offers</h2>
        <p className="mt-1 text-sm text-slate-400">Enter base, bonus and equity. Totals are simple sums; vesting and taxes are not modelled.</p>
        <form onSubmit={compare} className="mt-4 space-y-3">
          {offers.map((offer, index) => (
            <div key={index} className="grid gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 sm:grid-cols-4">
              <GlassInput placeholder="Company" value={offer.company} onChange={(event) => update(index, 'company', event.target.value)} />
              <GlassInput type="number" min={0} placeholder="Base" value={offer.base} onChange={(event) => update(index, 'base', event.target.value)} />
              <GlassInput type="number" min={0} placeholder="Bonus" value={offer.bonus} onChange={(event) => update(index, 'bonus', event.target.value)} />
              <GlassInput type="number" min={0} placeholder="Equity" value={offer.equity} onChange={(event) => update(index, 'equity', event.target.value)} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <GlassButton type="button" variant="ghost" size="sm" onClick={() => setOffers((current) => [...current, { company: '', base: 0, bonus: 0, equity: 0 }])}>Add offer</GlassButton>
            {offers.length > 1 && <GlassButton type="button" variant="ghost" size="sm" onClick={() => setOffers((current) => current.slice(0, -1))}>Remove last</GlassButton>}
            <GlassButton type="submit" size="sm" disabled={busy}>{busy ? 'Comparing…' : 'Compare'}</GlassButton>
          </div>
        </form>
      </GlassCard>
      <GlassCard>
        <h3 className="text-sm font-semibold text-white">Result</h3>
        {!comparison && <p className="mt-2 text-xs text-slate-500">Add at least one offer to compare.</p>}
        {comparison && (
          <div className="mt-3 space-y-2">
            {comparison.offers.map((offer) => (
              <div key={offer.company} className="rounded-lg border border-white/10 bg-white/[0.03] p-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-white">{offer.company || 'Offer'}</p>
                  {offer.company === comparison.highest_total && <Badge tone="emerald">Highest</Badge>}
                </div>
                <p className="text-xs text-slate-400">Total: {offer.total_compensation?.toLocaleString()}</p>
              </div>
            ))}
            <ul className="mt-3 space-y-1 text-xs text-slate-400">
              {comparison.talking_points.map((point) => <li key={point} className="flex items-start gap-2"><ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-violet-300" />{point}</li>)}
            </ul>
            <p className="mt-2 text-[11px] text-slate-500">{comparison.note}</p>
          </div>
        )}
      </GlassCard>
    </div>
  )
}

function LearningPanel() {
  const learning = useApi<{ resources: LearningResource[]; note: string }>('/career/learning')
  if (learning.loading) return <LoadingBlock label="Loading the curated catalog…" />
  if (learning.error) return <ErrorBlock message={learning.error} onRetry={learning.refetch} />
  return (
    <Grid>
      {(learning.data?.resources || []).map((resource) => (
        <GlassCard key={resource.id}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">{resource.title}</h3>
              <p className="mt-1 text-xs text-slate-400">{resource.provider} · {resource.level} · {resource.duration}</p>
            </div>
            <Badge tone={resource.cost_type === 'free' ? 'emerald' : 'slate'}>{resource.cost_type}</Badge>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">{resource.skills.map((skill) => <Badge key={skill} tone="violet">{skill}</Badge>)}</div>
          <a href={resource.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-violet-300 hover:text-violet-200">Open resource <ArrowRight className="h-3 w-3" /></a>
          <p className="mt-2 text-[10px] text-slate-500">Checked {formatDate(resource.last_checked)}</p>
        </GlassCard>
      ))}
      {(learning.data?.resources || []).length === 0 && <GlassCard><EmptyState title="No resources" description="The curated catalog is empty in this environment." icon={<BookOpen className="h-6 w-6" />} /></GlassCard>}
    </Grid>
  )
}

function ReferralPanel() {
  const referrals = useApi<Referrals>('/career/referrals')
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    if (!referrals.data) return
    try {
      await navigator.clipboard.writeText(referrals.data.share_url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  if (referrals.loading) return <LoadingBlock />
  if (referrals.error) return <ErrorBlock message={referrals.error} onRetry={referrals.refetch} />
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <GlassCard>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Users className="h-5 w-5 text-violet-300" /> Your referral code</h2>
        <p className="mt-1 text-sm text-slate-400">{referrals.data?.reward_rule}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <code className="rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-2 text-lg font-bold tracking-wider text-violet-200">{referrals.data?.code}</code>
          <GlassButton size="sm" variant="ghost" onClick={copy}>{copied ? 'Copied' : 'Copy share link'}</GlassButton>
        </div>
        <p className="mt-2 break-all text-xs text-slate-500">{referrals.data?.share_url}</p>
      </GlassCard>
      <GlassCard>
        <h3 className="text-sm font-semibold text-white">Referral history</h3>
        <div className="mt-3 space-y-2">
          {(referrals.data?.referrals || []).map((referral) => (
            <div key={referral.code} className="flex items-center justify-between rounded-lg border border-white/5 px-2 py-2 text-xs">
              <div>
                <p className="text-slate-300">{referral.referred_email || referral.code}</p>
                <p className="text-slate-500">{formatDate(referral.created_at)}</p>
              </div>
              <Badge tone={referral.status === 'rewarded' ? 'emerald' : 'slate'}>{referral.status}</Badge>
            </div>
          ))}
          {(referrals.data?.referrals || []).length === 0 && <p className="text-xs text-slate-500">No referrals yet.</p>}
        </div>
      </GlassCard>
    </div>
  )
}

function SupportPanel({ onError, onMessage }: { onError: (value: string) => void; onMessage: (value: string) => void }) {
  const tickets = useApi<SupportTicket[]>('/career/support/tickets')
  const [form, setForm] = useState({ subject: '', body: '', priority: 'normal' })
  const [busy, setBusy] = useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    onError('')
    try {
      await api.post('/career/support/tickets', form)
      onMessage('Support ticket created. A human handles account actions.')
      setForm({ subject: '', body: '', priority: 'normal' })
      await tickets.refetch()
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <GlassCard>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><LifeBuoy className="h-5 w-5 text-emerald-300" /> Create a ticket</h2>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <GlassInput label="Subject" required value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} />
          <GlassTextarea label="What happened?" required rows={5} value={form.body} onChange={(event) => setForm({ ...form, body: event.target.value })} />
          <GlassSelect label="Priority" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </GlassSelect>
          <GlassButton type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit ticket'}</GlassButton>
        </form>
      </GlassCard>
      <GlassCard>
        <h3 className="text-sm font-semibold text-white">Your tickets</h3>
        {tickets.loading && <LoadingBlock />}
        <div className="mt-3 space-y-2">
          {(tickets.data || []).map((ticket) => (
            <div key={ticket.id} className="rounded-lg border border-white/5 p-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-white">{ticket.subject}</p>
                <Badge tone={ticket.status === 'resolved' ? 'emerald' : ticket.priority === 'high' ? 'rose' : 'slate'}>{ticket.status}</Badge>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{ticket.priority} · {formatDate(ticket.created_at)}</p>
              {ticket.response && <p className="mt-1 rounded bg-white/[0.03] p-2 text-xs text-slate-300">{ticket.response}</p>}
            </div>
          ))}
          {(tickets.data || []).length === 0 && <p className="text-xs text-slate-500">No tickets yet.</p>}
        </div>
      </GlassCard>
    </div>
  )
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
}
