import { zodResolver } from '@hookform/resolvers/zod'
import { Building2, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'

import { useAuth } from '@/auth/AuthProvider'
import { Field } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
})
type FormValues = z.infer<typeof schema>

const DEMO_ACCOUNTS = [
  { email: 'owner@waha.demo', label: 'Owner', note: 'All 9 buildings' },
  { email: 'manager.a@waha.demo', label: 'Manager A', note: 'WR-01 to WR-03' },
  { email: 'manager.b@waha.demo', label: 'Manager B', note: 'WR-04 to WR-06' },
  { email: 'manager.c@waha.demo', label: 'Manager C', note: 'WR-07 to WR-09' },
]
const DEMO_PASSWORD = 'Demo@2026'

export function LoginPage() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [serverError, setServerError] = useState<string | null>(null)
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })

  if (user) return <Navigate to="/dashboard" replace />

  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard'

  const onSubmit = form.handleSubmit(async ({ email, password }) => {
    setServerError(null)
    try {
      await login(email, password)
      navigate(from, { replace: true })
    } catch (err) {
      setServerError(errorMessage(err, 'Sign in failed.'))
    }
  })

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      {/* brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-navy p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-lg bg-copper text-lg font-bold">W</div>
          <span className="text-lg font-semibold">Waha Residences</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-4xl font-semibold leading-tight">One place for all nine buildings.</h1>
          <p className="mt-4 text-mist">
            Occupancy, rent collection, maintenance and expenses for about 6,000 rooms, updated the moment a
            manager records something.
          </p>
        </div>
        <div className="flex gap-8 text-sm text-mist">
          <div><p className="text-2xl font-semibold text-white">9</p>buildings</div>
          <div><p className="text-2xl font-semibold text-white">~5,800</p>rooms</div>
          <div><p className="text-2xl font-semibold text-white">3</p>managers</div>
        </div>
        <Building2 className="pointer-events-none absolute -right-16 -bottom-16 size-96 text-white/5" />
      </div>

      {/* form */}
      <div className="flex items-center justify-center bg-background px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="grid size-10 place-items-center rounded-lg bg-copper text-lg font-bold text-white">W</div>
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Sign in</h2>
          <p className="mt-1 text-sm text-muted-foreground">Use your Waha account to continue.</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
            <Field label="Email" htmlFor="email" error={form.formState.errors.email?.message}>
              <Input id="email" type="email" autoComplete="username" className="h-10 bg-card"
                aria-invalid={!!form.formState.errors.email} {...form.register('email')} />
            </Field>
            <Field label="Password" htmlFor="password" error={form.formState.errors.password?.message}>
              <Input id="password" type="password" autoComplete="current-password" className="h-10 bg-card"
                aria-invalid={!!form.formState.errors.password} {...form.register('password')} />
            </Field>
            {serverError && (
              <p className="rounded-lg border border-destructive/30 bg-maintenance-bg px-3 py-2 text-sm text-destructive" role="alert">
                {serverError}
              </p>
            )}
            <Button type="submit" className="h-10 w-full" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="animate-spin" />} Sign in
            </Button>
          </form>

          <div className="mt-8 rounded-xl border bg-card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Demo accounts</p>
            <p className="mt-1 text-xs text-muted-foreground">Password for all: <code className="font-mono">{DEMO_PASSWORD}</code></p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.email}
                  type="button"
                  onClick={() => { form.setValue('email', a.email); form.setValue('password', DEMO_PASSWORD) }}
                  className="rounded-lg border px-3 py-2 text-left text-sm transition hover:border-primary hover:bg-secondary"
                >
                  <span className="block font-medium text-foreground">{a.label}</span>
                  <span className="block text-xs text-muted-foreground">{a.note}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
