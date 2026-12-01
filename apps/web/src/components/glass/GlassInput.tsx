import { cn } from '@/utils/cn'
import { ShieldCheck } from 'lucide-react'

interface GlassInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  icon?: React.ReactNode
  helperText?: string
  error?: string
}

export function GlassInput({
  className,
  label,
  icon,
  helperText,
  error,
  id,
  ...props
}: GlassInputProps) {
  const inputId = id || generateId()

  return (
    <div className="w-full space-y-2">
      {label && (
        <label
          htmlFor={inputId}
          className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-1"
        >
          {icon && <span className="h-4 w-4 text-slate-500">{icon}</span>}
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={cn(
          'w-full rounded-xl px-4 py-3.5 text-white placeholder-white/30 transition-all duration-200',
          'bg-white/5 border border-white/10 focus:outline-none focus:ring-1 focus:ring-violet-500 focus:border-transparent',
          error
            ? 'border-rose-500/50 focus:ring-rose-500'
            : 'hover:border-white/20',
          className
        )}
        {...props}
      />
      {error && (
        <p className="flex items-center gap-2 text-xs text-rose-400">
          <ShieldCheck className="h-3 w-3" /> {error}
        </p>
      )}
      {helperText && !error && (
        <p className="text-xs text-slate-500">{helperText}</p>
      )}
    </div>
  )
}

interface GlassSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  icon?: React.ReactNode
}

export function GlassSelect({ className, label, icon, id, ...props }: GlassSelectProps) {
  const selectId = id || generateId()

  return (
    <div className="w-full space-y-2">
      {label && (
        <label
          htmlFor={selectId}
          className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-1"
        >
          {icon && <span className="h-4 w-4 text-slate-500">{icon}</span>}
          {label}
        </label>
      )}
      <select
        id={selectId}
        className={cn(
          'w-full rounded-xl px-4 py-3.5 text-white transition-all duration-200',
          'bg-white/5 border border-white/10 focus:outline-none focus:ring-1 focus:ring-violet-500 focus:border-transparent',
          'hover:border-white/20',
          'appearance-none',
          className
        )}
        {...props}
      />
    </div>
  )
}

interface GlassTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  icon?: React.ReactNode
  helperText?: string
  error?: string
}

export function GlassTextarea({
  className,
  label,
  icon,
  helperText,
  error,
  id,
  ...props
}: GlassTextareaProps) {
  const textareaId = id || generateId()

  return (
    <div className="w-full space-y-2">
      {label && (
        <label
          htmlFor={textareaId}
          className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-1"
        >
          {icon && <span className="h-4 w-4 text-slate-500">{icon}</span>}
          {label}
        </label>
      )}
      <textarea
        id={textareaId}
        rows={4}
        className={cn(
          'w-full rounded-xl px-4 py-3.5 text-white placeholder-white/30 transition-all duration-200',
          'bg-white/5 border border-white/10 focus:outline-none focus:ring-1 focus:ring-violet-500 focus:border-transparent',
          error
            ? 'border-rose-500/50 focus:ring-rose-500'
            : 'hover:border-white/20',
          className
        )}
        {...props}
      />
      {error && (
        <p className="flex items-center gap-2 text-xs text-rose-400">{error}</p>
      )}
      {helperText && !error && (
        <p className="text-xs text-slate-500">{helperText}</p>
      )}
    </div>
  )
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 11)
}

export default GlassInput
