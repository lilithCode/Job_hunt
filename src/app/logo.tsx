// a letter with a tick lifting out of it. src/app/icon.svg is the same drawing on a cherry tile
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="8 6 48 50" className={className} aria-hidden>
      <path d="M12 32.5 27 46l25-24.5V49a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5Z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M13.5 21.5 27 34l23-22.5" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export const Logo = ({ className = '' }: { className?: string }) => (
  <span className={`flex items-center gap-2.5 font-display text-xl font-bold tracking-[-0.01em] ${className}`}><Mark className="size-8" />Job Hunt</span>
)
