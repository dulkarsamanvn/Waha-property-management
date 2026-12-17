import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, Loader2, Mail, MailCheck } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import { z } from 'zod'

import { AUTH_INPUT, AuthShell } from '@/components/AuthShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, errorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'

const schema = z.object({ email: z.string().trim().email('Enter a valid email address') })
type FormValues = z.infer<typeof schema>

function BackToSignIn() {
  return (
    <Link to="/login" className="mx-auto mt-8 flex w-fit items-center gap-1.5 rounded text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
      <ArrowLeft className="size-4" /> Back to sign in
    </Link>
  )
}

export function ForgotPasswordPage() {
  const location = useLocation()
  const initial = (location.state as { email?: string } | null)?.email ?? ''
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: initial } })

  const send = async (email: string) => {
    setError(null)
    try {
      await api.post('/auth/password-reset/', { email })
      setSentTo(email)
      return true
    } catch (err) {
      setError(errorMessage(err, 'Could not send the email. Please try again.'))
      return false
    }
  }
  const onSubmit = form.handleSubmit(({ email }) => send(email.trim()))

  if (sentTo) {
    return (
      <AuthShell title="Check your email" subtitle={<>If an account exists for <span className="font-medium text-foreground">{sentTo}</span>, we've sent a link to reset its password.</>}>
        <div className="mt-8 flex flex-col items-center gap-5 rounded-2xl border bg-card/60 p-6 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-primary/15 text-primary"><MailCheck className="size-6" /></span>
          <p className="text-sm text-muted-foreground">
            The link expires in 60 minutes and works once. Can't find it? Check your spam folder.
          </p>
          <Button variant="outline" className="h-10 w-full rounded-xl" disabled={form.formState.isSubmitting}
            onClick={form.handleSubmit(async ({ email }) => { if (await send(email.trim())) toast.success('Sent again') })}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />} Send again
          </Button>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {import.meta.env.DEV && (
            <p className="text-xs text-muted-foreground/80">Development: the email is printed in the Django runserver console.</p>
          )}
        </div>
        <BackToSignIn />
      </AuthShell>
    )
  }

  const e = form.formState.errors
  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your account email and we'll send you a link to reset it.">
      <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="email" className="text-sm font-medium text-foreground">Email</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="email" type="email" autoComplete="email" placeholder="you@waha.ae" autoFocus
              className={cn(AUTH_INPUT, 'pl-10')} aria-invalid={!!e.email}
              aria-describedby={e.email ? 'email-error' : undefined} {...form.register('email')} />
          </div>
          {e.email && <p id="email-error" className="text-xs text-destructive">{e.email.message}</p>}
        </div>
        {error && (
          <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">{error}</p>
        )}
        <Button type="submit" className="h-11 w-full rounded-xl text-sm" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? <><Loader2 className="animate-spin" /> Sending…</> : 'Send reset link'}
        </Button>
      </form>
      <BackToSignIn />
    </AuthShell>
  )
}
