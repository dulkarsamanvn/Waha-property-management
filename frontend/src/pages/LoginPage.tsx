import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'

import { useAuth } from '@/auth/AuthProvider'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
})
type FormValues = z.infer<typeof schema>

const DEMO_ACCOUNTS = [
  { email: 'owner@waha.demo', label: 'Owner', note: 'All buildings' },
  { email: 'manager.a@waha.demo', label: 'Manager A', note: 'WR-01 – 03' },
  { email: 'manager.b@waha.demo', label: 'Manager B', note: 'WR-04 – 06' },
  { email: 'manager.c@waha.demo', label: 'Manager C', note: 'WR-07 – 09' },
]
const DEMO_PASSWORD = 'Demo@2026'

export function LoginPage() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [serverError, setServerError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })

  if (user) return <Navigate to="/dashboard" replace />

  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard'
  const errors = form.formState.errors
  const email = form.watch('email')

  const onSubmit = form.handleSubmit(async ({ email, password }) => {
    setServerError(null)
    try {
      await login(email, password)
      navigate(from, { replace: true })
    } catch (err) {
      setServerError(errorMessage(err, 'Sign in failed.'))
    }
  })

  const fillDemo = (address: string) => {
    const opts = { shouldValidate: form.formState.isSubmitted }
    form.setValue('email', address, opts)
    form.setValue('password', DEMO_PASSWORD, opts)
    setServerError(null)
  }

  return (
    // always the dark look, whatever theme is chosen inside the app (.dark scopes the dark palette to this page)
    <div className="dark relative flex min-h-screen flex-col overflow-hidden bg-background text-foreground [color-scheme:dark]">
      {/* a faint brand glow; purely decorative */}
      <div aria-hidden className="pointer-events-none absolute -top-48 left-1/2 h-[480px] w-[880px] -translate-x-1/2 rounded-full bg-[#5B9BD5]/10 blur-3xl" />


      <main className="relative flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-[400px]">
          <div className="flex flex-col items-center text-center">
            <Logo tone="white" className="h-16" />
            <h1 className="mt-8 text-2xl font-semibold tracking-tight text-foreground">Welcome back</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">Sign in to Waha Residences</p>
          </div>

          <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="email" className="text-sm font-medium text-foreground">Email</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input id="email" type="email" autoComplete="username" placeholder="you@waha.ae" autoFocus
                  className="h-11 rounded-xl bg-card pl-10 shadow-xs" aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? 'email-error' : undefined} {...form.register('email')} />
              </div>
              {errors.email && <p id="email-error" className="text-xs text-destructive">{errors.email.message}</p>}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="text-sm font-medium text-foreground">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••"
                  className="h-11 rounded-xl bg-card px-10 shadow-xs" aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? 'password-error' : capsLock ? 'caps-hint' : undefined}
                  onKeyUp={(e) => setCapsLock(e.getModifierState('CapsLock'))}
                  {...form.register('password', { onBlur: () => setCapsLock(false) })} />
                <button type="button" onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} aria-controls="password"
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errors.password
                ? <p id="password-error" className="text-xs text-destructive">{errors.password.message}</p>
                : capsLock && <p id="caps-hint" className="text-xs text-reserved">Caps Lock is on</p>}
            </div>

            {serverError && (
              <p className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive" role="alert">
                {serverError}
              </p>
            )}

            <Button type="submit" className="group h-11 w-full rounded-xl text-sm" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting
                ? <><Loader2 className="animate-spin" /> Signing in…</>
                : <>Sign in <ArrowRight className="transition-transform group-hover:translate-x-0.5" /></>}
            </Button>
          </form>

          {/* demo accounts: kept for the assessment walkthrough */}
          <div className="mt-10">
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              Demo accounts
              <span className="h-px flex-1 bg-border" />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((a) => {
                const active = email === a.email
                return (
                  <button key={a.email} type="button" onClick={() => fillDemo(a.email)} aria-pressed={active}
                    className={cn('rounded-xl border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                      active ? 'border-primary bg-primary/5' : 'bg-card/60 hover:border-primary/40 hover:bg-card')}>
                    <span className="block text-sm font-medium text-foreground">{a.label}</span>
                    <span className="block text-xs text-muted-foreground">{a.note}</span>
                  </button>
                )
              })}
            </div>
            <p className="mt-3 text-center text-xs text-muted-foreground">
              Password for all: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">{DEMO_PASSWORD}</code>
            </p>
          </div>
        </div>
      </main>

      <footer className="relative pb-6 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Waha Residences · Property ERP
      </footer>
    </div>
  )
}
