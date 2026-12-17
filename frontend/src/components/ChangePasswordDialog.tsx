import { zodResolver } from '@hookform/resolvers/zod'
import { Check, Eye, EyeOff, Loader2, X } from 'lucide-react'
import { forwardRef, useEffect, useState, type InputHTMLAttributes } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Field } from '@/components/common'
import { applyServerErrors } from '@/components/dialogs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useWrite } from '@/lib/queries'
import { cn } from '@/lib/utils'

const schema = z.object({
  current_password: z.string().min(1, 'Enter your current password'),
  new_password: z.string().min(8, 'At least 8 characters').refine((v) => !/^\d+$/.test(v), 'Cannot be only numbers'),
  confirm: z.string(),
}).superRefine((v, ctx) => {
  if (v.confirm !== v.new_password) ctx.addIssue({ code: 'custom', path: ['confirm'], message: 'Passwords do not match' })
  if (v.new_password && v.new_password === v.current_password) {
    ctx.addIssue({ code: 'custom', path: ['new_password'], message: 'Choose a password different from the current one' })
  }
})
type FormValues = z.infer<typeof schema>

/** Password input with a show/hide button inside the right edge. */
export const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function PasswordInput({ className, ...props }, ref) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <Input ref={ref} type={show ? 'text' : 'password'} className={cn('pr-11', className)} {...props} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}
        className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
})

export function Rule({ ok, children }: { ok: boolean; children: string }) {
  return (
    <li className={cn('flex items-center gap-1.5', ok ? 'text-available' : 'text-muted-foreground')}>
      {ok ? <Check className="size-3.5" /> : <X className="size-3.5" />} {children}
    </li>
  )
}

/**
 * Any signed-in user changes their own password. Other devices are signed out; this one stays signed in
 * (the server sends fresh cookies).
 */
export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const form = useForm<FormValues>({ resolver: zodResolver(schema) })
  useEffect(() => {
    if (open) form.reset({ current_password: '', new_password: '', confirm: '' })
  }, [open, form])
  const write = useWrite<Omit<FormValues, 'confirm'>>('post', '/me/password/', {
    success: 'Password changed. Other devices have been signed out.',
    onSuccess: () => onOpenChange(false),
  })
  const e = form.formState.errors
  const pw = form.watch('new_password') ?? ''
  const confirm = form.watch('confirm') ?? ''

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form noValidate className="grid gap-6"
          onSubmit={form.handleSubmit(({ confirm: _confirm, ...body }) => write.mutateAsync(body).catch((err) => applyServerErrors(form, err)))}>
          <DialogHeader>
            <DialogTitle className="text-foreground">Change password</DialogTitle>
            <DialogDescription>You stay signed in here. Any other device signed in to your account will be signed out.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <Field label="Current password" error={e.current_password?.message}>
              <PasswordInput autoComplete="current-password" autoFocus aria-invalid={!!e.current_password} {...form.register('current_password')} />
            </Field>
            <Field label="New password" error={e.new_password?.message}>
              <PasswordInput autoComplete="new-password" aria-invalid={!!e.new_password} {...form.register('new_password')} />
            </Field>
            <Field label="Confirm new password" error={e.confirm?.message}>
              <PasswordInput autoComplete="new-password" aria-invalid={!!e.confirm} {...form.register('confirm')} />
            </Field>
            <ul className="grid gap-1 text-xs sm:grid-cols-3" aria-label="Password requirements">
              <Rule ok={pw.length >= 8}>At least 8 characters</Rule>
              <Rule ok={pw.length > 0 && !/^\d+$/.test(pw)}>Not only numbers</Rule>
              <Rule ok={pw.length > 0 && pw === confirm}>Passwords match</Rule>
            </ul>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={write.isPending}>{write.isPending && <Loader2 className="animate-spin" />} Change password</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
