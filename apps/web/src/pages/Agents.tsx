import { useEffect, useMemo, useState } from 'react'
import {
  Bot,
  CheckCircle2,
  Code2,
  ExternalLink,
  Grid3X3,
  Play,
  ShieldCheck,
  Sparkles,
  Terminal,
  Workflow,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect, GlassTextarea } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Spinner, Tabs, formatDateTime, toneForStatus } from '@/components/ui'
import type { AgentInfo, Job } from '@/types'

interface AgentRunResponse {
  agent: AgentInfo
  run_id: string
  status: string
  output: Record<string, unknown>
  model: string
  generated_by: string
  ai_note: string
}

interface RunSummary {
  id: string
  agent_key: string
  status: string
  model: string
  trace_id: string
  tokens: number
  cost_paise: number
  latency_ms: number
  created_at: string
}

interface RunDetail extends RunSummary {
  output: Record<string, unknown>
  steps: { name: string; status: string; detail: Record<string, unknown>; created_at: string }[]
}

interface McpServer {
  key: string
  name: string
  transport: string
  status: string
  tools: string[]
  scopes: string[]
  side_effect_class: string
  kill_switch: boolean
}

interface McpResponse {
  servers: McpServer[]
  tools: Record<string, { description: string; side_effect: string; args: Record<string, string> }>
  note?: string
}

export default function Agents() {
  const [tab, setTab] = useState('agents')
  return (
    <div>
      <PageHeader
        eyebrow="Agent studio"
        title="AI agents"
        description="Twenty-seven specialized agents. Core logic is deterministic and evidence-backed; LLM providers are optional."
        actions={<Badge tone="emerald"><ShieldCheck className="h-3 w-3" /> Evidence-first</Badge>}
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'agents', label: 'Agents' },
          { key: 'runs', label: 'Run history' },
          { key: 'mcp', label: 'MCP tools' },
          { key: 'architecture', label: 'Architecture' },
        ]}
      />
      {tab === 'agents' && <AgentGrid />}
      {tab === 'runs' && <RunHistory />}
      {tab === 'mcp' && <McpPanel />}
      {tab === 'architecture' && <ArchitecturePanel />}
    </div>
  )
}

function AgentGrid() {
  const registry = useApi<{ agents: AgentInfo[]; count: number; note: string }>('/agents')
  const jobs = useApi<{ items: Job[] }>('/public/jobs?page_size=50')
  const [selected, setSelected] = useState<AgentInfo | null>(null)
  const [jobId, setJobId] = useState('')
  const [content, setContent] = useState('')
  const [question, setQuestion] = useState('')
  const [applicationId, setApplicationId] = useState('')
  const [result, setResult] = useState<AgentRunResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const jobOptions = useMemo(() => jobs.data?.items || [], [jobs.data])
  const needsJob = selected ? ['job_analyzer', 'job_matching', 'resume_optimizer', 'cover_letter', 'company_intelligence', 'salary_intelligence', 'fraud_detection', 'interview_prep', 'email_assistant', 'application_form_assistant'].includes(selected.key) : false

  useEffect(() => {
    if (selected) {
      setResult(null)
      setError('')
    }
  }, [selected])

  const run = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selected) return
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const payload: Record<string, unknown> = {}
      if (content) payload.content = content
      if (question) payload.question = question
      if (applicationId) payload.application_id = applicationId
      if (selected.key === 'recruiter_job_posting' && jobId) payload.title = jobOptions.find((job) => job.id === jobId)?.title || ''
      const response = await api.post<AgentRunResponse>('/agents/run', {
        agent: selected.key,
        job_id: jobId || null,
        payload,
      })
      setResult(response)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (registry.loading) return <LoadingBlock label="Loading the agent registry…" />
  if (registry.error) return <ErrorBlock message={registry.error} onRetry={registry.refetch} />

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <div>
        <div className="mb-4 flex items-center justify-between">
          <p className="text-sm text-slate-400">{registry.data?.count} agents · {registry.data?.note}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(registry.data?.agents || []).map((agent) => (
            <button
              key={agent.key}
              onClick={() => setSelected(agent)}
              className={`rounded-2xl border p-4 text-left transition ${selected?.key === agent.key ? 'border-violet-500/40 bg-violet-500/10' : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-xs font-bold text-violet-300">{agent.number}</div>
                <Badge tone={agent.category === 'core' ? 'violet' : agent.category === 'intelligence' ? 'blue' : 'emerald'}>{agent.category}</Badge>
              </div>
              <p className="mt-2 text-sm font-semibold text-white">{agent.name}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{agent.description}</p>
            </button>
          ))}
        </div>
      </div>

      <aside className="space-y-4">
        <GlassCard>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Play className="h-4 w-4 text-emerald-300" /> Run an agent</h2>
          {!selected && <p className="mt-2 text-xs text-slate-500">Choose an agent from the grid.</p>}
          {selected && (
            <form onSubmit={run} className="mt-3 space-y-3">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-sm font-medium text-white">{selected.name}</p>
                <p className="mt-1 text-[11px] text-slate-400">Side effect: {selected.side_effect} · approval {selected.requires_approval ? 'required' : 'not required'}</p>
              </div>
              {(needsJob || selected.key === 'recruiter_job_posting') && (
                <GlassSelect label="Job context" value={jobId} onChange={(event) => setJobId(event.target.value)}>
                  <option value="">Select a job…</option>
                  {jobOptions.map((job) => <option key={job.id} value={job.id}>{job.title} — {job.company}</option>)}
                </GlassSelect>
              )}
              {selected.key === 'truthfulness' && (
                <GlassTextarea label="Content to verify" rows={5} value={content} onChange={(event) => setContent(event.target.value)} placeholder="Paste a resume bullet, cover letter paragraph or answer." />
              )}
              {selected.key === 'application_form_assistant' && (
                <GlassTextarea label="Application question" rows={2} value={question} onChange={(event) => setQuestion(event.target.value)} />
              )}
              {selected.key === 'interview_scheduling' && (
                <GlassInput label="Application ID" value={applicationId} onChange={(event) => setApplicationId(event.target.value)} />
              )}
              <GlassButton type="submit" className="w-full" disabled={busy || (needsJob && !jobId)} icon={busy ? <Spinner /> : <Sparkles className="h-4 w-4" />}>
                {busy ? 'Running…' : 'Run agent'}
              </GlassButton>
            </form>
          )}
          {error && <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-xs text-rose-200">{error}</p>}
        </GlassCard>

        {result && (
          <GlassCard>
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><CheckCircle2 className="h-4 w-4 text-emerald-300" /> Result</h3>
              <Badge tone={result.status === 'succeeded' ? 'emerald' : 'amber'}>{result.status}</Badge>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Run {result.run_id.slice(0, 8)} · {result.generated_by}</p>
            {typeof result.output.result === 'object' && result.output.result !== null && (
              <pre className="mt-3 max-h-80 overflow-auto rounded-lg bg-slate-950/60 p-3 text-[11px] text-slate-300">{JSON.stringify(result.output.result, null, 2)}</pre>
            )}
            <pre className="mt-3 max-h-80 overflow-auto rounded-lg bg-slate-950/60 p-3 text-[11px] text-slate-300">{JSON.stringify(result.output, null, 2)}</pre>
            <p className="mt-2 text-[11px] text-slate-500">{result.ai_note}</p>
          </GlassCard>
        )}
      </aside>
    </div>
  )
}

function RunHistory() {
  const runs = useApi<RunSummary[]>('/agents/runs')
  const [detail, setDetail] = useState<RunDetail | null>(null)
  const [error, setError] = useState('')

  const open = async (id: string) => {
    setError('')
    try {
      setDetail(await api.get<RunDetail>(`/agents/runs/${id}`))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  if (runs.loading) return <LoadingBlock />
  if (runs.error) return <ErrorBlock message={runs.error} onRetry={runs.refetch} />

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <GlassCard padding="none">
        <div className="border-b border-white/10 p-4">
          <h2 className="text-sm font-semibold text-white">Recent runs</h2>
        </div>
        <div className="divide-y divide-white/5">
          {(runs.data || []).map((run) => (
            <button key={run.id} onClick={() => open(run.id)} className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-white/[0.03]">
              <div>
                <p className="text-sm font-medium capitalize text-white">{run.agent_key.replaceAll('_', ' ')}</p>
                <p className="text-xs text-slate-500">{formatDateTime(run.created_at)} · {run.model} · {run.latency_ms}ms</p>
              </div>
              <Badge tone={toneForStatus(run.status)}>{run.status}</Badge>
            </button>
          ))}
          {(runs.data || []).length === 0 && <div className="p-8"><EmptyState title="No runs yet" description="Run an agent to create an auditable trace." icon={<Bot className="h-6 w-6" />} /></div>}
        </div>
      </GlassCard>
      <GlassCard>
        <h2 className="text-sm font-semibold text-white">Run detail</h2>
        {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
        {!detail && !error && <p className="mt-2 text-xs text-slate-500">Select a run to inspect its output and steps.</p>}
        {detail && (
          <div className="mt-3 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm capitalize text-white">{detail.agent_key.replaceAll('_', ' ')}</p>
              <Badge tone={toneForStatus(detail.status)}>{detail.status}</Badge>
            </div>
            <pre className="max-h-72 overflow-auto rounded-lg bg-slate-950/60 p-3 text-[11px] text-slate-300">{JSON.stringify(detail.output, null, 2)}</pre>
            <div className="space-y-1">
              {detail.steps.map((step, index) => (
                <div key={`${step.name}-${index}`} className="flex items-center justify-between rounded-lg border border-white/5 px-2 py-1.5 text-xs">
                  <span className="text-slate-300">{step.name}</span>
                  <Badge tone={toneForStatus(step.status)}>{step.status}</Badge>
                </div>
              ))}
            </div>
          </div>
        )}
      </GlassCard>
    </div>
  )
}

function McpPanel() {
  const servers = useApi<McpResponse>('/mcp/servers')
  const calls = useApi<{ id: string; server_key: string; tool: string; status: string; created_at: string }[]>('/mcp/calls')
  const [tool, setTool] = useState('search_jobs')
  const [args, setArgs] = useState('{"query": "engineer", "limit": 5}')
  const [dryRun, setDryRun] = useState(true)
  const [result, setResult] = useState<Record<string, unknown> | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const call = async () => {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      let parsed: Record<string, unknown> = {}
      try {
        parsed = JSON.parse(args)
      } catch {
        throw new Error('Arguments must be valid JSON')
      }
      const response = await api.post<Record<string, unknown>>('/mcp/call', { server: 'builtin', tool, args: parsed, dry_run: dryRun })
      setResult(response)
      await calls.refetch()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <div className="space-y-4">
        <GlassCard>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Terminal className="h-4 w-4 text-emerald-300" /> Read-only tool surface</h2>
          <p className="mt-1 text-xs text-slate-400">{servers.data?.note || 'Only read-only built-in tools are callable from this UI.'}</p>
          <div className="mt-3 space-y-2">
            {Object.entries(servers.data?.tools || {}).map(([key, value]) => (
              <div key={key} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-white">{key}</p>
                  <Badge tone="emerald">{value.side_effect}</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-400">{value.description}</p>
              </div>
            ))}
          </div>
        </GlassCard>
        <GlassCard>
          <h3 className="text-sm font-semibold text-white">Configured servers</h3>
          {(servers.data?.servers || []).length === 0 && <p className="mt-2 text-xs text-slate-500">No MCP servers are configured. The in-process read-only surface is available.</p>}
          <div className="mt-2 space-y-2">
            {(servers.data?.servers || []).map((server) => (
              <div key={server.key} className="flex items-center justify-between rounded-lg border border-white/5 px-2 py-2">
                <div>
                  <p className="text-xs text-white">{server.name}</p>
                  <p className="text-[10px] text-slate-500">{server.transport} · {server.side_effect_class}</p>
                </div>
                <Badge tone={toneForStatus(server.status)}>{server.status}</Badge>
              </div>
            ))}
          </div>
        </GlassCard>
        <GlassCard>
          <h3 className="text-sm font-semibold text-white">Recent calls</h3>
          <div className="mt-2 space-y-1">
            {(calls.data || []).slice(0, 8).map((call) => (
              <div key={call.id} className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{call.tool}</span>
                <span className="text-slate-500">{formatDateTime(call.created_at)}</span>
              </div>
            ))}
            {(calls.data || []).length === 0 && <p className="text-xs text-slate-500">No calls yet.</p>}
          </div>
        </GlassCard>
      </div>
      <GlassCard>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Code2 className="h-4 w-4 text-violet-300" /> Call a tool</h2>
        <div className="mt-3 space-y-3">
          <GlassSelect label="Tool" value={tool} onChange={(event) => setTool(event.target.value)}>
            {Object.keys(servers.data?.tools || { search_jobs: {} }).map((key) => <option key={key} value={key}>{key}</option>)}
          </GlassSelect>
          <GlassTextarea label="Arguments (JSON)" rows={4} value={args} onChange={(event) => setArgs(event.target.value)} className="font-mono text-xs" />
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={dryRun} onChange={(event) => setDryRun(event.target.checked)} className="h-4 w-4" /> Dry run
          </label>
          <GlassButton className="w-full" onClick={call} disabled={busy} icon={<Play className="h-4 w-4" />}>{busy ? 'Calling…' : 'Execute tool'}</GlassButton>
          {error && <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-xs text-rose-200">{error}</p>}
          {result && <pre className="max-h-80 overflow-auto rounded-lg bg-slate-950/60 p-3 text-[11px] text-slate-300">{JSON.stringify(result, null, 2)}</pre>}
        </div>
      </GlassCard>
    </div>
  )
}

function ArchitecturePanel() {
  const principles = [
    { icon: ShieldCheck, title: 'Evidence or nothing', body: 'Every generated claim cites confirmed profile facts. Unsupported claims block saving and approval.' },
    { icon: Workflow, title: 'Enforced state machine', body: 'Applications move only along legal transitions. Submissions require an unexpired approval snapshot that matches current document hashes.' },
    { icon: Grid3X3, title: '27 specialized agents', body: 'Core agents handle parsing, matching, documents and approvals. Intelligence agents cover company, salary, fraud and career guidance.' },
    { icon: Terminal, title: 'Read-only MCP', body: 'Only read-only tools are callable. Every call is audited and side effects are classified.' },
  ]
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {principles.map((item) => {
        const Icon = item.icon
        return (
          <GlassCard key={item.title}>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300"><Icon className="h-5 w-5" /></div>
            <h3 className="mt-3 text-sm font-semibold text-white">{item.title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">{item.body}</p>
          </GlassCard>
        )
      })}
      <GlassCard className="sm:col-span-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><ExternalLink className="h-4 w-4 text-violet-300" /> Optional AI providers</h3>
        <p className="mt-1 text-xs text-slate-400">Gemini, Grok and offline fallbacks are configured by an administrator. When no provider key is present, agents use deterministic logic and say so. No provider key is ever returned by the API.</p>
      </GlassCard>
    </div>
  )
}
