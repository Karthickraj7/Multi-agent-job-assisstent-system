import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, X } from 'lucide-react'
import { cn } from '@/utils/cn'
import { GlassCard } from '@/components/glass/GlassCard'

export function Badge({
  children,
  tone = 'slate',
  className,
}: {
  children: React.ReactNode
  tone?: 'slate' | 'violet' | 'emerald' | 'amber' | 'rose' | 'blue'
  className?: string
}) {
  const tones = {
    slate: 'bg-white/5 text-slate-300 border-white/10',
    violet: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    blue: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  }
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium', tones[tone], className)}>
      {children}
    </span>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-5 w-5 animate-spin text-violet-400', className)} />
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-sm text-slate-400">
      <Spinner />
      {label}
    </div>
  )
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <GlassCard className="border-rose-500/30 bg-rose-500/5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 text-rose-400" />
        <div className="flex-1">
          <p className="font-medium text-rose-200">Something needs attention</p>
          <p className="mt-1 text-sm text-slate-300">{message}</p>
          {onRetry && (
            <button onClick={onRetry} className="mt-3 text-sm font-medium text-rose-300 hover:text-rose-200">
              Try again
            </button>
          )}
        </div>
      </div>
    </GlassCard>
  )
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string
  description: string
  action?: React.ReactNode
  icon?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-14 text-center">
      {icon && <div className="mb-4 rounded-2xl bg-violet-500/10 p-4 text-violet-300">{icon}</div>}
      <h3 className="text-lg font-semibold text-white">{title}</h3>
      <p className="mt-2 max-w-md text-sm text-slate-400">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string
  title: string
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
      <div>
        {eyebrow && <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-violet-400">{eyebrow}</p>}
        <h1 className="text-3xl font-bold tracking-tight text-white md:text-4xl">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'violet',
}: {
  label: string
  value: string | number
  hint?: string
  icon?: React.ReactNode
  tone?: 'violet' | 'emerald' | 'amber' | 'rose' | 'blue'
}) {
  const tones = {
    violet: 'from-violet-500/20 to-fuchsia-500/5 text-violet-300',
    emerald: 'from-emerald-500/20 to-teal-500/5 text-emerald-300',
    amber: 'from-amber-500/20 to-orange-500/5 text-amber-300',
    rose: 'from-rose-500/20 to-pink-500/5 text-rose-300',
    blue: 'from-blue-500/20 to-cyan-500/5 text-blue-300',
  }
  return (
    <div className="glass-card relative overflow-hidden">
      <div className={cn('absolute inset-0 bg-gradient-to-br opacity-70', tones[tone])} />
      <div className="relative z-10">
        <div className="flex items-start justify-between">
          <p className="text-sm font-medium text-slate-300">{label}</p>
          {icon && <div className="rounded-xl bg-white/10 p-2 text-white">{icon}</div>}
        </div>
        <p className="mt-3 text-3xl font-bold text-white">{value}</p>
        {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
      </div>
    </div>
  )
}

export function Progress({ value, tone = 'violet' }: { value: number; tone?: 'violet' | 'emerald' | 'amber' | 'rose' }) {
  const tones = {
    violet: 'from-violet-500 to-fuchsia-500',
    emerald: 'from-emerald-500 to-teal-400',
    amber: 'from-amber-500 to-orange-400',
    rose: 'from-rose-500 to-pink-500',
  }
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
      <div className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-500', tones[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  )
}

export function ScoreRing({ score, size = 88 }: { score: number; size?: number }) {
  const color = score >= 80 ? '#34d399' : score >= 65 ? '#a78bfa' : score >= 50 ? '#fbbf24' : '#fb7185'
  const radius = (size - 10) / 2
  const circumference = 2 * Math.PI * radius
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} stroke="rgba(255,255,255,0.08)" strokeWidth="8" fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth="8"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - (Math.max(0, Math.min(100, score)) / 100) * circumference}
          style={{ transition: 'stroke-dashoffset 600ms ease' }}
        />
      </svg>
      <span className="absolute text-lg font-bold text-white">{Math.round(score)}</span>
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 'max-w-2xl',
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  width?: string
}) {
  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-sm md:p-8" onMouseDown={onClose}>
      <div className={cn('glass-panel-strong my-auto w-full p-6', width)} onMouseDown={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="text-xl font-semibold text-white">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: { key: string; label: string; count?: number }[]
  value: string
  onChange: (key: string) => void
}) {
  return (
    <div className="mb-6 flex flex-wrap gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          onClick={() => onChange(tab.key)}
          className={cn(
            'rounded-xl px-4 py-2 text-sm font-medium transition-all',
            value === tab.key ? 'bg-violet-500/20 text-violet-200 shadow-[0_0_20px_rgba(139,92,246,0.15)]' : 'text-slate-400 hover:bg-white/5 hover:text-white',
          )}
        >
          {tab.label}
          {typeof tab.count === 'number' && <span className="ml-2 rounded-full bg-white/10 px-2 py-0.5 text-xs">{tab.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function useTabs(initial: string) {
  return useState(initial)
}

export function toneForStatus(status: string): 'slate' | 'violet' | 'emerald' | 'amber' | 'rose' | 'blue' {
  const value = status.toLowerCase()
  if (['submitted', 'offer', 'accepted', 'verified', 'live', 'ok', 'strongly recommended', 'recommended'].some((s) => value.includes(s))) return 'emerald'
  if (['approved', 'interview', 'pending approval', 'pending', 'degraded'].some((s) => value.includes(s))) return 'violet'
  if (['needs review', 'hold', 'on hold', 'elevated', 'manual', 'not_configured'].some((s) => value.includes(s))) return 'amber'
  if (['rejected', 'withdrawn', 'declined', 'high', 'suspended', 'failed', 'blocked'].some((s) => value.includes(s))) return 'rose'
  if (['analyzed', 'matched', 'shortlisted'].some((s) => value.includes(s))) return 'blue'
  return 'slate'
}

export function formatMoney(amount?: number | null, currency = 'INR') {
  if (amount === null || amount === undefined) return 'Not disclosed'
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
  } catch {
    return `${currency} ${amount.toLocaleString()}`
  }
}

export function formatDate(value?: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatDateTime(value?: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
