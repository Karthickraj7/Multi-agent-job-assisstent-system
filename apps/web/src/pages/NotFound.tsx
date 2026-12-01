import { Link } from 'react-router-dom'
import { Compass, Home } from 'lucide-react'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <GlassCard variant="strong" className="max-w-md text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
          <Compass className="h-7 w-7" />
        </div>
        <p className="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-violet-400">404</p>
        <h1 className="mt-1 text-2xl font-bold text-white">This page drifted off course</h1>
        <p className="mt-2 text-sm text-slate-400">The route does not exist or you no longer have access to it.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link to="/app"><GlassButton icon={<Home className="h-4 w-4" />}>Back to dashboard</GlassButton></Link>
          <Link to="/"><GlassButton variant="ghost">Home</GlassButton></Link>
        </div>
      </GlassCard>
    </div>
  )
}
