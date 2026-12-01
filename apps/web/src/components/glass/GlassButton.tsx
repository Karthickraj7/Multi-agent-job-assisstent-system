import { cn } from '@/utils/cn'

interface GlassButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'ghost' | 'outline'
  size?: 'sm' | 'md' | 'lg'
  icon?: React.ReactNode
  iconPosition?: 'left' | 'right'
}

export function GlassButton({
  className,
  variant = 'primary',
  size = 'md',
  icon,
  iconPosition = 'left',
  children,
  ...props
}: GlassButtonProps) {
  const variants = {
    primary: 'bg-gradient-to-br from-violet-500 to-fuchsia-600 border-transparent text-white shadow-glow hover:from-violet-600 hover:to-fuchsia-700',
    ghost: 'bg-white/5 border-white/10 text-white hover:bg-white/10 hover:border-white/20',
    outline: 'bg-transparent border-white/10 text-white hover:bg-white/10',
  }

  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2.5 text-sm',
    lg: 'px-6 py-3 text-base',
  }

  return (
    <button
      className={cn(
        'inline-flex items-center justify-center rounded-xl font-medium transition-all duration-200 active:scale-95 disabled:opacity-50 disabled:pointer-events-none',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {icon && iconPosition === 'left' && <span className="mr-2 h-4 w-4">{icon}</span>}
      {children}
      {icon && iconPosition === 'right' && <span className="ml-2 h-4 w-4">{icon}</span>}
    </button>
  )
}

export function GlassIconButton({
  className,
  variant = 'ghost',
  size = 'md',
  icon,
  tooltip,
  onClick,
}: {
  className?: string
  variant?: 'ghost' | 'primary'
  size?: 'sm' | 'md' | 'lg'
  icon?: React.ReactNode
  tooltip?: string
  onClick?: () => void
}) {
  const sizes = {
    sm: 'p-1.5 h-8 w-8',
    md: 'p-2 h-10 w-10',
    lg: 'p-2.5 h-12 w-12',
  }

  return (
    <div className="relative group" data-tooltip={tooltip}>
      <button
        onClick={onClick}
        className={cn(
          'inline-flex items-center justify-center rounded-lg text-slate-300 transition-all duration-200 active:scale-95',
          variant === 'ghost' && 'bg-white/5 border-white/10 hover:bg-white/10 hover:text-white',
          variant === 'primary' && 'bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-glow',
          sizes[size],
          className
        )}
      >
        {icon}
      </button>
      {tooltip && (
        <div className="absolute -top-8 left-1/2 -translate-x-1/2 z-50 opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-200 whitespace-nowrap">
          <div className="glass-panel-strong px-3 py-1.5 rounded-lg text-xs text-slate-100 shadow-glass">
            {tooltip}
          </div>
        </div>
      )}
    </div>
  )
}

export default GlassButton
