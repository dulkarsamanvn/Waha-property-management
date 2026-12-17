import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, Link2Off, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { z } from 'zod'

import { AUTH_INPUT, AuthShell } from '@/components/AuthShell'
import { PasswordInput, Rule } from '@/components/ChangePasswordDialog'
import { Button, buttonVariants } from '@/components/ui/button'
import { api, errorMessage, fieldErrors } from '@/lib/api'
import { cn } from '@/lib/utils'

const schema = z.object({
  new_password: z.string().min(8, 'At least 8 characters').refine((v) => !/^\d+$/.test(v), 'Cannot be only numbers'),
  confirm: z.string(),
}).refine((v) => v.confirm === v.new_password, { path: ['confirm'], message: 'Passwords do not match' })
type FormValues = z.infer<typeof schema>

function InvalidLink() {
  return (
    <AuthShell title="Link expired" subtitle="This reset link is invalid, has expired or was already used.">
      <div className="mt-8 flex flex-col items-center gap-5 rounded-2xl border bg-card/60 p-6 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-destructive/15 text-destructive"><Link2Off className="size-6" /></span>
        <p className="text-sm text-muted-foreground">Reset links work once and expire after 60 minutes. Request a new one to continue.</p>
        <Link to="/forgot-password" className={cn(buttonVariants(), 'h-11 w-full rounded-xl')}>Request a new link</Link>
      </div>
      <Link to="/login" className="mx-auto mt-8 flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to sign in
      </Link>
    </AuthShell>
  )
}

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const uid = params.get('uid') ?? ''
  const token = params.get('token') ?? ''
  const [invalid, setInvalid] = useState(!uid || !token)
  const [error, setError] = useState<string | null>(null)
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { new_password: '', confirm: '' } })

  const onSubmit = form.handleSubmit(async ({ new_password }) => {
    setError(null)
    try {
      await api.post('/auth/password-reset/confirm/', { uid, token, new_password })
      toast.success('Password reset. Sign in with your new password.')
      navigate('/login', { replace: true })
    } catch (err) {
      const fields = fieldErrors(err)
      if (fields.detail || fields.uid || fields.token) return setInvalid(true)
      if (fields.new_password) return form.setError('new_password', { message: fields.new_password })
      setError(errorMessage(err))
    }
  })

  if (invalid) return <InvalidLink />

  const e = form.formState.errors
  const pw = form.watch('new_password')
  const confirm = form.watch('confirm')
  return (
    <AuthShell title="Choose a new password" subtitle="You'll be signed out on every device and can sign in with the new password.">
      <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="new_password" className="text-sm font-medium text-foreground">New password</label>
          <PasswordInput id="new_password" autoComplete="new-password" autoFocus className={AUTH_INPUT}
            aria-invalid={!!e.new_password} aria-describedby={e.new_password ? 'new-password-error' : undefined} {...form.register('new_password')} />
          {e.new_password && <p id="new-password-error" className="text-xs text-destructive">{e.new_password.message}</p>}
        </div>
        <div className="space-y-1.5">
          <label htmlFor="confirm" className="text-sm font-medium text-foreground">Confirm new password</label>
          <PasswordInput id="confirm" autoComplete="new-password" className={AUTH_INPUT}
            aria-invalid={!!e.confirm} aria-describedby={e.confirm ? 'confirm-error' : undefined} {...form.register('confirm')} />
          {e.confirm && <p id="confirm-error" className="text-xs text-destructive">{e.confirm.message}</p>}
        </div>
        <ul className="grid gap-1 text-xs" aria-label="Password requirements">
          <Rule ok={pw.length >= 8}>At least 8 characters</Rule>
          <Rule ok={pw.length > 0 && !/^\d+$/.test(pw)}>Not only numbers</Rule>
          <Rule ok={pw.length > 0 && pw === confirm}>Passwords match</Rule>
        </ul>
        {error && (
          <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">{error}</p>
        )}
        <Button type="submit" className="h-11 w-full rounded-xl text-sm" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? <><Loader2 className="animate-spin" /> Saving…</> : 'Reset password'}
        </Button>
      </form>
      <Link to="/login" className="mx-auto mt-8 flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to sign in
      </Link>
    </AuthShell>
  )
}
