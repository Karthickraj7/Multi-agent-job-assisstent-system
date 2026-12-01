import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bookmark, ExternalLink, Filter, Globe, Link2, Plus, Search, Sparkles } from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect } from '@/components/glass/GlassInput'
import { JobCard } from '@/components/jobs/JobCard'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, Modal, PageHeader, Spinner } from '@/components/ui'
import type { Job } from '@/types'

interface SearchResponse {
  items: Job[]
  total: number
  page: number
  page_size: number
  facets: Record<string, { value: string; count: number }[]>
  source_status: Record<string, { status: string; name?: string; note?: string }>
  manual_links: { source?: string; label?: string; url: string; note?: string }[]
  live_requested: boolean
  live_jobs_received: number
  demo_mode: boolean
  label: string
}

interface SourceStatus {
  [key: string]: { status: string; name?: string; note?: string }
}

interface PortalInfo {
  key: string
  name: string
  configured: boolean
  missing_credentials: string[]
  docs: string
  search_note: string
  home: string
  login_url: string
  search_url: string
  apply_steps: string[]
  apply_notes: string[]
}

interface PortalsReport {
  portals: Record<string, PortalInfo>
  configured: string[]
  note: string
}

interface PortalStatus {
  status: string
  count: number
  error?: string
  search_url: string
  name: string
  configured: boolean
}

interface PortalSearchResponse {
  items: Job[]
  total: number
  portals: Record<string, PortalStatus>
  configured: string[]
  note: string
}

export default function Jobs() {
  const [params] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') || '')
  const [location, setLocation] = useState('')
  const [remote, setRemote] = useState('')
  const [employment, setEmployment] = useState('')
  const [seniority, setSeniority] = useState('')
  const [salaryMin, setSalaryMin] = useState('')
  const [postedWithin, setPostedWithin] = useState('')
  const [live, setLive] = useState(false)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<SearchResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())
  const [savingId, setSavingId] = useState<string | null>(null)
  const [showFilters, setShowFilters] = useState(true)
  const [clipOpen, setClipOpen] = useState(false)
  const [clip, setClip] = useState({ url: '', title: '', company: '', location: '', description: '', skills: '' })
  const [clipError, setClipError] = useState('')
  const [clipLoading, setClipLoading] = useState(false)
  const saved = useApi<Job[]>('/jobs/saved/list')
  const sources = useApi<SourceStatus>('/jobs/sources/status')
  const [portalReport, setPortalReport] = useState<PortalsReport | null>(null)
  const [portalResult, setPortalResult] = useState<PortalSearchResponse | null>(null)
  const [portalBusy, setPortalBusy] = useState(false)
  const [portalError, setPortalError] = useState('')

  useEffect(() => {
    if (saved.data) setSavedIds(new Set(saved.data.map((job) => job.id)))
  }, [saved.data])

  const runSearch = useCallback(async (nextPage = 1) => {
    setLoading(true)
    setError('')
    try {
      const response = await api.post<SearchResponse>('/jobs/search', {
        q: query,
        location,
        ...(remote ? { remote_mode: remote } : {}),
        ...(employment ? { employment_type: employment } : {}),
        ...(seniority ? { seniority } : {}),
        salary_min: salaryMin ? Number(salaryMin) : 0,
        posted_within_days: postedWithin ? Number(postedWithin) : 0,
        live,
        page: nextPage,
        page_size: 12,
      })
      setData(response)
      setPage(nextPage)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [query, location, remote, employment, seniority, salaryMin, postedWithin, live])

  useEffect(() => {
    void runSearch(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    api
      .get<PortalsReport>('/jobs/portals')
      .then(setPortalReport)
      .catch(() => setPortalReport(null))
  }, [])

  const runPortalSearch = async () => {
    setPortalBusy(true)
    setPortalError('')
    try {
      const response = await api.post<PortalSearchResponse>('/jobs/portals/search', { q: query, location, portals: [], limit: 15 })
      setPortalResult(response)
      if (response.items.length > 0) await runSearch(1)
    } catch (err) {
      setPortalError(errorMessage(err))
    } finally {
      setPortalBusy(false)
    }
  }

  const toggleSave = async (job: Job) => {
    setSavingId(job.id)
    try {
      if (savedIds.has(job.id)) {
        await api.del(`/jobs/${job.id}/save`)
        setSavedIds((prev) => {
          const next = new Set(prev)
          next.delete(job.id)
          return next
        })
      } else {
        await api.post(`/jobs/${job.id}/save`)
        setSavedIds((prev) => new Set(prev).add(job.id))
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSavingId(null)
    }
  }

  const submitClip = async (event: React.FormEvent) => {
    event.preventDefault()
    setClipLoading(true)
    setClipError('')
    try {
      await api.post('/jobs/clip', {
        ...clip,
        skills: clip.skills.split(',').map((s) => s.trim()).filter(Boolean),
      })
      setClipOpen(false)
      setClip({ url: '', title: '', company: '', location: '', description: '', skills: '' })
      await runSearch(1)
    } catch (err) {
      setClipError(errorMessage(err))
    } finally {
      setClipLoading(false)
    }
  }

  const facets = useMemo(() => data?.facets || {}, [data])
  const manualLinks = data?.manual_links || []

  return (
    <div>
      <PageHeader
        eyebrow="Global discovery"
        title="Job discovery"
        description="Search indexed roles, run live connectors, and see exactly why each role matches your confirmed profile."
        actions={
          <>
            <GlassButton variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => setClipOpen(true)}>Clip a job</GlassButton>
            <GlassButton icon={<Search className="h-4 w-4" />} onClick={() => runSearch(1)}>Search</GlassButton>
          </>
        }
      />

      <GlassCard className="mb-6">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void runSearch(1)
          }}
        >
          <div className="flex flex-col gap-3 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Role, skill or company" className="glass-input pl-10" />
            </div>
            <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location" className="glass-input md:max-w-[220px]" />
            <GlassButton type="submit" disabled={loading}>{loading ? <Spinner /> : 'Search'}</GlassButton>
            <button type="button" onClick={() => setShowFilters((value) => !value)} className="glass-button">
              <Filter className="mr-2 h-4 w-4" /> Filters
            </button>
          </div>
          {showFilters && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <GlassSelect value={remote} onChange={(e) => setRemote(e.target.value)}>
                <option value="">Any work mode</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">On-site</option>
              </GlassSelect>
              <GlassSelect value={employment} onChange={(e) => setEmployment(e.target.value)}>
                <option value="">Any type</option>
                <option value="full_time">Full-time</option>
                <option value="part_time">Part-time</option>
                <option value="contract">Contract</option>
                <option value="internship">Internship</option>
              </GlassSelect>
              <GlassSelect value={seniority} onChange={(e) => setSeniority(e.target.value)}>
                <option value="">Any level</option>
                <option value="intern">Intern</option>
                <option value="junior">Junior</option>
                <option value="mid">Mid</option>
                <option value="senior">Senior</option>
                <option value="lead">Lead</option>
                <option value="executive">Executive</option>
              </GlassSelect>
              <input value={salaryMin} onChange={(e) => setSalaryMin(e.target.value)} type="number" placeholder="Min salary" className="glass-input" />
              <GlassSelect value={postedWithin} onChange={(e) => setPostedWithin(e.target.value)}>
                <option value="">Any time</option>
                <option value="1">Last 24 hours</option>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
              </GlassSelect>
            </div>
          )}
          <label className="mt-4 flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} className="h-4 w-4 rounded border-white/20 bg-white/5" />
            <Globe className="h-4 w-4 text-violet-300" /> Query live connectors too (only where a real API exists)
          </label>
        </form>
      </GlassCard>

      <GlassCard className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Globe className="h-4 w-4 text-violet-300" /> Search Naukri, LinkedIn &amp; Indeed
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-slate-400">
              {portalReport?.note ||
                'Portal search uses official partner APIs. Without credentials each portal offers an attributed search link; applies are always candidate-confirmed.'}
            </p>
          </div>
          <GlassButton onClick={runPortalSearch} disabled={portalBusy} icon={<Search className="h-4 w-4" />}>
            {portalBusy ? <Spinner /> : 'Search these portals'}
          </GlassButton>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {(['naukri', 'linkedin', 'indeed'] as const).map((key) => {
            const info = portalReport?.portals?.[key]
            const status = portalResult?.portals?.[key]
            const configured = status?.configured ?? info?.configured ?? false
            return (
              <div key={key} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-white">{info?.name || key}</p>
                  <Badge tone={configured ? 'emerald' : 'amber'}>{configured ? 'live API' : 'deep link'}</Badge>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{info?.search_note || 'Partner job search API'}</p>
                {status && (
                  <p className="mt-2 text-[11px] text-slate-400">
                    {status.status === 'live' ? `${status.count} live roles` : status.status}
                    {status.error ? ` · ${status.error}` : ''}
                  </p>
                )}
                {info && (
                  <a href={info.search_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-violet-300 hover:text-violet-200">
                    Open {info.name} search <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {!configured && info?.missing_credentials?.length ? (
                  <p className="mt-2 break-words font-mono text-[10px] text-slate-500">Needs {info.missing_credentials.join(', ')}</p>
                ) : null}
              </div>
            )
          })}
        </div>

        {portalError && <p className="mt-3 text-sm text-rose-300">{portalError}</p>}

        {portalResult && (
          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <p className="text-xs text-slate-400">
              {portalResult.total > 0
                ? `${portalResult.total} live portal roles were added to your workspace and are ranked below.`
                : 'No portal returned live roles. Retrieve them from the deep links above, then clip a posting to apply with a prepared package.'}
            </p>
            {portalResult.items.length > 0 && (
              <div className="mt-2 space-y-1">
                {portalResult.items.slice(0, 6).map((job) => (
                  <Link key={job.id} to={`/app/jobs/${job.id}`} className="block truncate text-xs text-violet-300 hover:text-violet-200">
                    {job.title} · {job.company} · {job.location}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </GlassCard>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-400">
              {loading ? 'Searching…' : `${data?.total ?? 0} roles found`}
              {data?.live_requested && <span className="ml-2 text-xs text-slate-500">· live jobs received: {data.live_jobs_received}</span>}
            </p>
            <div className="flex items-center gap-2">
              <Badge tone="violet"><Sparkles className="h-3 w-3" /> {savedIds.size} saved</Badge>
            </div>
          </div>

          {error && <ErrorBlock message={error} onRetry={() => runSearch(page)} />}
          {loading && <LoadingBlock label="Searching and scoring roles…" />}
          {!loading && !error && data && data.items.length === 0 && (
            <EmptyState title="No roles matched" description="Broaden the query or filters. Live sources may be unavailable without API keys." action={<GlassButton size="sm" onClick={() => { setQuery(''); setLocation(''); setRemote(''); setEmployment(''); setSeniority(''); setSalaryMin(''); setPostedWithin(''); void runSearch(1) }}>Reset filters</GlassButton>} icon={<Search className="h-6 w-6" />} />
          )}
          <div className="grid gap-4 xl:grid-cols-2">
            {(data?.items || []).map((job) => (
              <JobCard key={job.id} job={job} saved={savedIds.has(job.id)} saving={savingId === job.id} onToggleSave={toggleSave} />
            ))}
          </div>

          {data && data.total > data.page_size && (
            <div className="mt-6 flex items-center justify-center gap-3">
              <GlassButton variant="ghost" disabled={page <= 1} onClick={() => runSearch(page - 1)}>Previous</GlassButton>
              <span className="text-sm text-slate-400">Page {page} of {Math.ceil(data.total / data.page_size)}</span>
              <GlassButton variant="ghost" disabled={page >= Math.ceil(data.total / data.page_size)} onClick={() => runSearch(page + 1)}>Next</GlassButton>
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <GlassCard>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Globe className="h-4 w-4 text-violet-300" /> Source status</h3>
            <div className="space-y-2">
              {Object.entries(data?.source_status || sources.data || {}).map(([key, value]) => (
                <div key={key} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-slate-300">{value.name || key}</span>
                  <Badge tone={value.status === 'live' ? 'emerald' : value.status === 'manual_only' ? 'amber' : 'slate'}>{value.status}</Badge>
                </div>
              ))}
              {Object.keys(data?.source_status || sources.data || {}).length === 0 && <p className="text-xs text-slate-500">No source status available.</p>}
            </div>
          </GlassCard>

          <GlassCard>
            <h3 className="mb-3 text-sm font-semibold text-white">Facets</h3>
            {(['companies', 'locations', 'work_modes', 'sources'] as const).map((key) => (
              <div key={key} className="mb-3 last:mb-0">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{key.replace('_', ' ')}</p>
                <div className="flex flex-wrap gap-1">
                  {(facets[key] || []).slice(0, 6).map((facet) => (
                    <button
                      key={facet.value}
                      onClick={() => {
                        if (key === 'companies') setQuery(facet.value)
                        if (key === 'locations') setLocation(facet.value)
                        if (key === 'work_modes') setRemote(facet.value)
                        void runSearch(1)
                      }}
                      className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-white/10"
                    >
                      {facet.value} <span className="text-slate-500">{facet.count}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </GlassCard>

          <GlassCard>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white"><Bookmark className="h-4 w-4 text-emerald-300" /> Saved jobs</h3>
            {saved.loading && <p className="text-xs text-slate-500">Loading…</p>}
            {(saved.data || []).slice(0, 5).map((job) => (
              <Link key={job.id} to={`/app/jobs/${job.id}`} className="block border-b border-white/5 py-2 text-xs text-slate-300 last:border-0 hover:text-white">
                {job.title}<span className="block text-slate-500">{job.company}</span>
              </Link>
            ))}
            {(saved.data || []).length === 0 && !saved.loading && <p className="text-xs text-slate-500">Nothing saved yet.</p>}
          </GlassCard>

          {manualLinks.length > 0 && (
            <GlassCard>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white"><Link2 className="h-4 w-4 text-amber-300" /> Manual-only sources</h3>
              <p className="mb-2 text-xs text-slate-500">These sources have no authorized API. Open the original search page yourself.</p>
              <div className="space-y-2">
                {manualLinks.slice(0, 6).map((link, index) => (
                  <a key={`${link.url}-${index}`} href={link.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-violet-300 hover:text-violet-200">
                    {link.label || link.source || link.url}
                  </a>
                ))}
              </div>
            </GlassCard>
          )}
        </aside>
      </div>

      <Modal open={clipOpen} onClose={() => setClipOpen(false)} title="Clip a job from the web">
        <form onSubmit={submitClip} className="space-y-3">
          <p className="text-sm text-slate-400">Paste a real job URL and enough description for matching and fraud checks. Clipped jobs stay in your private workspace.</p>
          <GlassInput label="Job URL" required value={clip.url} onChange={(e) => setClip({ ...clip, url: e.target.value })} placeholder="https://…" />
          <div className="grid gap-3 sm:grid-cols-2">
            <GlassInput label="Title" required value={clip.title} onChange={(e) => setClip({ ...clip, title: e.target.value })} />
            <GlassInput label="Company" required value={clip.company} onChange={(e) => setClip({ ...clip, company: e.target.value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <GlassInput label="Location" value={clip.location} onChange={(e) => setClip({ ...clip, location: e.target.value })} />
            <GlassInput label="Skills (comma separated)" value={clip.skills} onChange={(e) => setClip({ ...clip, skills: e.target.value })} />
          </div>
          <textarea required rows={5} value={clip.description} onChange={(e) => setClip({ ...clip, description: e.target.value })} placeholder="Paste the job description (at least 20 characters)" className="glass-input" />
          {clipError && <p className="text-sm text-rose-300">{clipError}</p>}
          <div className="flex justify-end gap-2">
            <GlassButton type="button" variant="ghost" onClick={() => setClipOpen(false)}>Cancel</GlassButton>
            <GlassButton type="submit" disabled={clipLoading}>{clipLoading ? <Spinner /> : 'Save clipped job'}</GlassButton>
          </div>
        </form>
      </Modal>
    </div>
  )
}
