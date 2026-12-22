/** Bulle de Jarvis : claire sur la nuit, avec une pointe vers lui. */
import type { ReactNode } from 'react'

export function Speech({ children, from = 'left', className = '' }: { children: ReactNode; from?: 'left' | 'top'; className?: string }) {
  return (
    <div className={`paper relative rounded-2xl px-4 py-3 text-[15px] leading-snug font-medium ${className}`}>
      <span aria-hidden className={`absolute size-4 rotate-45 rounded-[3px] bg-[#f3f0ff] ${from === 'left' ? 'top-1/2 -left-1.5 -mt-2' : '-top-1.5 left-1/2 -ml-2'}`} />
      <div className="relative">{children}</div>
    </div>
  )
}
