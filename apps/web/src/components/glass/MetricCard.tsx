import { TrendingUp, TrendingDown } from 'lucide-react'

interface MetricCardProps {
  title: string
  value: string | number
  trend?: {
    value: number
    positive: boolean
    label?: string
  }
  icon?: React.ComponentType<{ size?: number; className?: string }>
  color?: 'violet' | 'emerald' | 'amber' | 'rose' | 'blue'
}

const colorConfigs = {
  violet: { bg: 'bg-violet-500/10', border: 'border-violet-500/20', text: 'text-violet-400', glow: 'shadow-[0_0_20px_rgba(139,92,246,0.2)]' },
  emerald: { bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', text: 'text-emerald-400', glow: 'shadow-[0_0_20px_rgba(16,185,129,0.2)]' },
  amber: { bg: 'bg-amber-500/10', border: 'border-amber-500/20', text: 'text-amber-400', glow: 'shadow-[0_0_20px_rgba(245,158,11,0.2)]' },
  rose: { bg: 'bg-rose-500/10', border: 'border-rose-500/20', text: 'text-rose-400', glow: 'shadow-[0_0_20px_rgba(244,63,94,0.2)]' },
  blue: { bg: 'bg-blue-500/10', border: 'border-blue-500/20', text: 'text-blue-400', glow: 'shadow-[0_0_20px_rgba(59,130,246,0.2)]' },
}

export function MetricCard({
  title,
  value,
  trend,
  icon: Icon,
  color = 'violet',
}: MetricCardProps) {
  const config = colorConfigs[color]

  return (
    <div className={`glass-card relative overflow-hidden ${config.bg} ${config.border} ${config.glow}`}>
      <div className="absolute top-0 right-0 p-4 opacity-10">
        {Icon ? <Icon size={32} className="text-white" /> : null}
      </div>
      <div className="relative z-10">
        <p className="text-sm font-medium text-slate-400 mb-2">{title}</p>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-bold text-white">{value}</span>
        </div>
        {trend && (
          <div className={`mt-2 flex items-center gap-1 text-sm font-medium ${
            trend.positive ? 'text-emerald-400' : 'text-rose-400'
          }`}>
            {trend.positive ? (
              <TrendingUp className="h-3 w-3" />
            ) : (
              <TrendingDown className="h-3 w-3" />
            )}
            <span>{trend.value}%</span>
            {trend.label && <span className="ml-1 text-slate-500">{trend.label}</span>}
          </div>
        )}
      </div>
    </div>
  )
}

interface QuickStatProps {
  label: string
  value: string
  color?: string
}

export function QuickStat({ label, value, color = 'text-violet-400' }: QuickStatProps) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-slate-500">{label}</span>
      <span className={`text-sm font-semibold ${color}`}>{value}</span>
    </div>
  )
}
