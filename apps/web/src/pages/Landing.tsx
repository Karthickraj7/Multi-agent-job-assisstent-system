import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BadgeCheck,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  FileText,
  Globe2,
  LockKeyhole,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  Zap,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { Badge, Spinner, formatMoney } from '@/components/ui'
import type { Job, Plan } from '@/types'

interface PublicStats {
  jobs?: number
  companies?: number
  candidates?: number
  applications?: number
  [key: string]: unknown
}

export default function Landing() {
  const [query, setQuery] = useState('')
  const [contact, setContact] = useState({ name: '', email: '', message: '' })
  const [contactState, setContactState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [contactError, setContactError] = useState('')
  const { data: stats } = useApi<PublicStats>('/public/stats')
  const { data: plans } = useApi<Plan[]>('/public/plans')
  const { data: jobsData } = useApi<{ items: Job[] }>('/public/jobs?page_size=6')
  const { data: features } = useApi<{ features: { title: string; description: string }[] }>('/public/features')
  const { data: testimonials } = useApi<{ testimonials: { name: string; role: string; quote: string }[] }>('/public/testimonials')
  const { data: sources } = useApi<{ key: string; name: string; status: string }[]>('/public/sources')

  const sendContact = async (event: React.FormEvent) => {
    event.preventDefault()
    setContactState('sending')
    setContactError('')
    try {
      await api.post('/public/contact', contact)
      setContactState('sent')
      setContact({ name: '', email: '', message: '' })
    } catch (error) {
      setContactError(errorMessage(error))
      setContactState('idle')
    }
  }

  return (
    <div className="min-h-screen bg-[#060714] text-slate-100 selection:bg-violet-500/30">
      <div className="pointer-events-none fixed inset-0 bg-mesh opacity-90" />
      <div className="pointer-events-none fixed left-1/2 top-0 h-[600px] w-[600px] -translate-x-1/2 rounded-full bg-violet-600/20 blur-[140px]" />

      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between px-5 py-5">
        <Link to="/" className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-600 shadow-glow">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="text-xl font-bold leading-tight">JobPilot AI</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-violet-400">Global Job Intelligence</p>
          </div>
        </Link>
        <nav className="hidden items-center gap-7 text-sm text-slate-300 md:flex">
          <a href="#features" className="hover:text-white">Features</a>
          <a href="#jobs" className="hover:text-white">Jobs</a>
          <a href="#plans" className="hover:text-white">Pricing</a>
          <a href="#sources" className="hover:text-white">Sources</a>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/login"><GlassButton variant="ghost" size="sm">Sign in</GlassButton></Link>
          <Link to="/register"><GlassButton size="sm" icon={<ArrowRight className="h-4 w-4" />} iconPosition="right">Get started</GlassButton></Link>
        </div>
      </header>

      <main className="relative z-10">
        <section className="mx-auto max-w-7xl px-5 pb-20 pt-14 md:pt-24">
          <div className="mx-auto max-w-4xl text-center">
            <Badge tone="violet" className="mb-6 px-4 py-1.5 text-sm">
              <Sparkles className="h-3.5 w-3.5" /> 27 specialized agents · Human approval built in
            </Badge>
            <h1 className="text-balance text-5xl font-black leading-[1.05] tracking-tight md:text-7xl">
              Find the right job.
              <span className="block bg-gradient-to-r from-violet-300 via-fuchsia-300 to-pink-300 bg-clip-text text-transparent">
                Apply with evidence.
              </span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-balance text-lg text-slate-300">
              JobPilot searches global job sources, explains every match, verifies every resume claim, detects fraud, and
              automates the busywork — while you keep final approval.
            </p>
            <form
              className="mx-auto mt-9 flex max-w-2xl flex-col gap-3 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault()
                window.location.href = `/register?q=${encodeURIComponent(query)}`
              }}
            >
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Role, skill or company — e.g. Senior Python Engineer"
                  className="glass-input h-14 pl-12 text-base"
                />
              </div>
              <GlassButton type="submit" size="lg" className="h-14 px-7" icon={<ArrowRight className="h-5 w-5" />} iconPosition="right">
                Start free
              </GlassButton>
            </form>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-400">
              <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> No credit card</span>
              <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Truthfulness gate</span>
              <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> You approve every submission</span>
            </div>
          </div>

          <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Open roles indexed', value: stats?.jobs ?? '12+', icon: Briefcase },
              { label: 'Companies tracked', value: stats?.companies ?? '10+', icon: Building2 },
              { label: 'Match dimensions', value: '9', icon: TrendingUp },
              { label: 'AI agents', value: '27', icon: Bot },
            ].map((item) => {
              const Icon = item.icon
              return (
                <GlassCard key={item.label} className="text-center">
                  <Icon className="mx-auto mb-3 h-6 w-6 text-violet-300" />
                  <p className="text-3xl font-bold text-white">{item.value}</p>
                  <p className="mt-1 text-xs uppercase tracking-wider text-slate-400">{item.label}</p>
                </GlassCard>
              )
            })}
          </div>
        </section>

        <section id="features" className="mx-auto max-w-7xl px-5 py-16">
          <div className="mb-10 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-400">Why JobPilot</p>
            <h2 className="mt-3 text-3xl font-bold md:text-4xl">An honest AI career operating system</h2>
            <p className="mt-3 text-slate-400">Every score is explainable. Every generated claim is traceable. Every submission needs a human.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(features?.features || [
              { title: 'Explainable matching', description: 'Nine weighted dimensions with confidence and evidence for every requirement.' },
              { title: 'Truthfulness verification', description: 'Generated resumes and cover letters are checked against your confirmed profile.' },
              { title: 'Fraud detection', description: 'Fee requests, unrealistic pay, contact red flags and duplicate signals are surfaced.' },
              { title: 'Automatic job search', description: 'Run discovery, scoring and package preparation on your schedule.' },
              { title: 'Approval snapshots', description: 'Approvals are immutable and expire. Any document edit invalidates the snapshot.' },
              { title: 'Global sources', description: 'Live connectors where APIs exist; deep links where they do not. Never fabricated jobs.' },
            ]).map((feature, index) => {
              const icons = [BadgeCheck, ShieldCheck, LockKeyhole, Zap, FileText, Globe2]
              const Icon = icons[index % icons.length]
              return (
                <GlassCard key={feature.title} className="group">
                  <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300 group-hover:bg-violet-500/25">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-semibold text-white">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{feature.description}</p>
                </GlassCard>
              )
            })}
          </div>
        </section>

        <section id="jobs" className="mx-auto max-w-7xl px-5 py-16">
          <div className="mb-8 flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-400">Live demo feed</p>
              <h2 className="mt-3 text-3xl font-bold">Fresh roles, clearly labelled</h2>
            </div>
            <Link to="/register" className="hidden text-sm font-medium text-violet-300 hover:text-violet-200 md:block">Explore all jobs →</Link>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(jobsData?.items || []).map((job) => (
              <GlassCard key={job.id} className="flex flex-col">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-violet-300">{job.company}</p>
                    <h3 className="mt-1 text-lg font-semibold text-white">{job.title}</h3>
                  </div>
                  {job.is_demo && <Badge tone="amber">Demo</Badge>}
                </div>
                <p className="mt-2 text-sm text-slate-400">{job.location} · {job.remote_mode} · {job.employment_type.replace('_', ' ')}</p>
                <p className="mt-3 text-sm font-medium text-emerald-300">{formatMoney(job.salary_min, job.currency)} – {formatMoney(job.salary_max, job.currency)}</p>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {job.required_skills.slice(0, 4).map((skill) => <Badge key={skill}>{skill}</Badge>)}
                </div>
                <Link to="/register" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-violet-300 hover:text-violet-200">
                  See your match <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </GlassCard>
            ))}
          </div>
        </section>

        <section id="plans" className="mx-auto max-w-7xl px-5 py-16">
          <div className="mb-10 text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-400">Pricing</p>
            <h2 className="mt-3 text-3xl font-bold md:text-4xl">Start free. Upgrade when it pays for itself.</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {(plans || []).map((plan) => (
              <GlassCard key={plan.code} className={plan.code === 'pro' ? 'border-violet-500/40 shadow-glow' : ''}>
                {plan.code === 'pro' && <Badge tone="violet" className="mb-3">Most popular</Badge>}
                <h3 className="text-xl font-bold text-white">{plan.name}</h3>
                <p className="mt-1 min-h-[40px] text-sm text-slate-400">{plan.description}</p>
                <p className="mt-4 text-3xl font-bold text-white">
                  {plan.price_monthly_paise === 0 ? 'Free' : formatMoney(plan.price_monthly_paise / 100, plan.currency)}
                  {plan.price_monthly_paise > 0 && <span className="text-sm font-normal text-slate-400">/mo</span>}
                </p>
                <ul className="mt-5 space-y-2 text-sm text-slate-300">
                  {(plan.features || []).slice(0, 6).map((feature) => (
                    <li key={feature} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />{feature}</li>
                  ))}
                </ul>
                <Link to="/register" className="mt-6 block">
                  <GlassButton variant={plan.code === 'pro' ? 'primary' : 'ghost'} className="w-full">{plan.price_monthly_paise === 0 ? 'Start free' : 'Choose plan'}</GlassButton>
                </Link>
              </GlassCard>
            ))}
          </div>
        </section>

        <section id="sources" className="mx-auto max-w-7xl px-5 py-16">
          <div className="mb-8 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-400">Source transparency</p>
            <h2 className="mt-3 text-3xl font-bold">Honest connector status</h2>
            <p className="mt-3 text-slate-400">Live APIs return live jobs. Manual-only sources return deep links. We never invent listings to fill a page.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(sources || []).map((source) => (
              <div key={source.key} className="glass-panel-subtle flex items-center justify-between p-4">
                <span className="text-sm font-medium text-white">{source.name}</span>
                <Badge tone={source.status === 'live' ? 'emerald' : source.status === 'manual_only' ? 'amber' : 'slate'}>{source.status}</Badge>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-5 py-16">
          <div className="grid gap-4 md:grid-cols-3">
            {(testimonials?.testimonials || []).map((item) => (
              <GlassCard key={item.name}>
                <div className="mb-3 flex gap-1 text-amber-300">{[0, 1, 2, 3, 4].map((star) => <Star key={star} className="h-4 w-4 fill-current" />)}</div>
                <p className="text-sm leading-relaxed text-slate-300">“{item.quote}”</p>
                <p className="mt-4 text-sm font-semibold text-white">{item.name}</p>
                <p className="text-xs text-slate-500">{item.role}</p>
              </GlassCard>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-5 py-16">
          <GlassCard className="grid gap-8 p-8 md:grid-cols-2 md:p-12">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-400">Talk to us</p>
              <h2 className="mt-3 text-3xl font-bold">Questions before you start?</h2>
              <p className="mt-3 text-slate-400">Tell us what you are trying to solve. A human reads every message.</p>
              <div className="mt-6 space-y-3 text-sm text-slate-300">
                <p className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-400" /> Your data stays in your workspace.</p>
                <p className="flex items-center gap-2"><Globe2 className="h-4 w-4 text-violet-300" /> Global roles, local currency benchmarks.</p>
              </div>
            </div>
            <form onSubmit={sendContact} className="space-y-3">
              <input required value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} placeholder="Your name" className="glass-input" />
              <input required type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="you@example.com" className="glass-input" />
              <textarea required rows={4} value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} placeholder="How can we help?" className="glass-input" />
              {contactError && <p className="text-sm text-rose-300">{contactError}</p>}
              {contactState === 'sent' && <p className="text-sm text-emerald-300">Message received. We will follow up by email.</p>}
              <GlassButton type="submit" disabled={contactState === 'sending'} className="w-full">
                {contactState === 'sending' ? <Spinner /> : 'Send message'}
              </GlassButton>
            </form>
          </GlassCard>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/10 px-5 py-8 text-center text-xs text-slate-500">
        <p>JobPilot AI · Demo environment · No third-party site credentials are stored · External portals are never bot-submitted.</p>
      </footer>
    </div>
  )
}
