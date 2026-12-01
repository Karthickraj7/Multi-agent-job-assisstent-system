import { cn } from '@/utils/cn'

interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string
  padding?: 'none' | 'sm' | 'md' | 'lg' | 'xl'
  variant?: 'subtle' | 'default' | 'strong'
  hoverable?: boolean
}

export function GlassCard({
  className,
  padding = 'md',
  variant = 'default',
  hoverable = true,
  children,
  ...props
}: GlassCardProps) {
  const paddingClasses = {
    none: 'p-0',
    sm: 'p-4',
    md: 'p-6',
    lg: 'p-8',
    xl: 'p-12',
  }

  const variantClasses = {
    subtle: 'bg-white/[0.02] border-white/5 backdrop-blur-md',
    default: 'bg-white/5 border-white/10 backdrop-blur-xl shadow-glass',
    strong: 'bg-white/10 border-white/20 backdrop-blur-[16px] shadow-glass-hover',
  }

  const hoverClass = hoverable
    ? 'transition-all duration-300 hover:border-white/20 hover:shadow-glass-hover'
    : ''

  return (
    <div
      className={cn(
        'relative rounded-2xl',
        paddingClasses[padding],
        variantClasses[variant],
        hoverClass,
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export default GlassCard
