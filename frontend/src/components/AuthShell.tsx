import type { ReactNode } from 'react'

import { Logo } from '@/components/Logo'

/**
 * Frame for the signed-out pages (sign in, forgot password, reset password). Always the dark look,
 * whatever theme is chosen inside the app: the .dark class scopes the dark palette to this page.
 */
export function AuthShell({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="dark relative flex min-h-screen flex-col overflow-hidden bg-background text-foreground [color-scheme:dark]">
      {/* a faint brand glow; purely decorative */}
      <div aria-hidden className="pointer-events-none absolute -top-48 left-1/2 h-[480px] w-[880px] -translate-x-1/2 rounded-full bg-[#5B9BD5]/10 blur-3xl" />

      <main className="relative flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-[400px]">
          <div className="flex flex-col items-center text-center">
            <Logo tone="white" className="h-16" />
            <h1 className="mt-8 text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
            {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>

      <footer className="relative pb-6 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Waha Residences · Property ERP
      </footer>
    </div>
  )
}

/** Shared input styling for the auth pages. */
export const AUTH_INPUT = 'h-11 rounded-xl bg-card shadow-xs'
