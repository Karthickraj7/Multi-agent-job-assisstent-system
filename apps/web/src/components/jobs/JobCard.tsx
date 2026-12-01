import { Link } from 'react-router-dom'
import { Bookmark, BookmarkCheck, MapPin, Sparkles } from 'lucide-react'
import type { Job } from '@/types'
import { Badge, ScoreRing, formatMoney, toneForStatus } from '@/components/ui'
import { GlassCard } from '@/components/glass/GlassCard'

export function JobCard({
  job,
  saved,
  onToggleSave,
  saving,
}: {
  job: Job
  saved?: boolean
  onToggleSave?: (job: Job) => void
  saving?: boolean
}) {
  const match = job.match
  return (
    <GlassCard className="group flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium text-violet-300">{job.company}</p>
            {job.is_demo && <Badge tone="amber">Demo</Badge>}
            <Badge tone={job.submission_mode === 'internal' ? 'emerald' : 'slate'}>{job.submission_mode === 'internal' ? 'In-platform apply' : 'External'}</Badge>
          </div>
          <Link to={`/app/jobs/${job.id}`} className="mt-1 block text-lg font-semibold text-white hover:text-violet-200">
            {job.title}
          </Link>
          <p className="mt-1 flex items-center gap-1 text-sm text-slate-400">
            <MapPin className="h-3.5 w-3.5" /> {job.location} · {job.remote_mode} · {job.employment_type.replace('_', ' ')}
          </p>
        </div>
        {match ? <ScoreRing score={match.score} size={68} /> : <Sparkles className="h-5 w-5 text-slate-600" />}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-emerald-300">{formatMoney(job.salary_min, job.currency)} – {formatMoney(job.salary_max, job.currency)}</span>
        <span className="text-slate-600">·</span>
        <span className="text-slate-400">{job.seniority}</span>
        {match && <Badge tone={toneForStatus(match.recommendation)}>{match.recommendation}</Badge>}
      </div>

      <p className="mt-3 line-clamp-2 text-sm text-slate-400">{job.description}</p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {job.required_skills.slice(0, 5).map((skill) => <Badge key={skill}>{skill}</Badge>)}
        {job.required_skills.length > 5 && <Badge>+{job.required_skills.length - 5}</Badge>}
      </div>

      <div className="mt-5 flex items-center justify-between gap-2">
        <Link to={`/app/jobs/${job.id}`} className="text-sm font-medium text-violet-300 hover:text-violet-200">
          View match & intelligence →
        </Link>
        {onToggleSave && (
          <button
            onClick={() => onToggleSave(job)}
            disabled={saving}
            className="rounded-lg border border-white/10 bg-white/5 p-2 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
            title={saved ? 'Remove from saved' : 'Save job'}
          >
            {saved ? <BookmarkCheck className="h-4 w-4 text-emerald-300" /> : <Bookmark className="h-4 w-4" />}
          </button>
        )}
      </div>
    </GlassCard>
  )
}
