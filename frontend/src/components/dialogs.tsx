import { zodResolver } from '@hookform/resolvers/zod'
import { Check, Copy, ExternalLink, Loader2, MessageCircle } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useForm, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { bindSelect } from '@/components/SearchSelect'
import { Field, NativeSelect } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api, errorMessage, fieldErrors } from '@/lib/api'
import { addDays, addMonths, isoDate, money } from '@/lib/format'
import { useGet, useWrite } from '@/lib/queries'
import type { Agreement, Paginated, Room } from '@/lib/types'

// ---------------------------------------------------------------- helpers
export const amountString = (label = 'Amount') =>
  z.string().trim().min(1, `${label} is required`)
    .refine((v) => !Number.isNaN(Number(v)), 'Enter a number')
    .refine((v) => Number(v) > 0, `${label} must be more than 0`)

/** Copy DRF 400 field errors onto the form inputs. */
export function applyServerErrors<T extends FieldValues>(form: UseFormReturn<T>, err: unknown) {
  for (const [field, message] of Object.entries(fieldErrors(err))) {
    form.setError(field as Path<T>, { message })
  }
}

function FormDialog({ open, onOpenChange, title, description, children, onSubmit, submitting, submitLabel, wide }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: ReactNode
  children: ReactNode
  onSubmit: () => void
  submitting: boolean
  submitLabel: string
  wide?: boolean
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={wide ? 'sm:max-w-4xl' : 'sm:max-w-3xl'}>
        <form onSubmit={(e) => { e.preventDefault(); onSubmit() }} noValidate className="grid gap-6">
          <DialogHeader>
            <DialogTitle className="text-foreground">{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" />} {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const METHODS = [
  ['BANK_TRANSFER', 'Bank transfer'], ['CASH', 'Cash'], ['CHEQUE', 'Cheque'], ['CARD', 'Card'],
] as const

// ---------------------------------------------------------- record payment
const paymentSchema = z.object({
  amount: amountString(),
  paid_on: z.string().min(1, 'Date is required').refine((v) => v <= isoDate(), 'Date cannot be in the future'),
  method: z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD']),
  reference: z.string().max(60).optional(),
})
type PaymentForm = z.infer<typeof paymentSchema>

export function RecordPaymentDialog({ open, onOpenChange, agreementId, tenantName, balance }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  agreementId: number
  tenantName: string
  balance: number
}) {
  const form = useForm<PaymentForm>({ resolver: zodResolver(paymentSchema) })
  useEffect(() => {
    if (open) form.reset({ amount: balance > 0 ? String(balance) : '', paid_on: isoDate(), method: 'BANK_TRANSFER', reference: '' })
  }, [open, balance, form])

  const write = useWrite<object, { new_balance: number }>('post', '/payments/', {
    success: (r) => `Payment recorded. New balance ${money(r.new_balance)}.`,
    onSuccess: () => onOpenChange(false),
  })
  const e = form.formState.errors
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title="Record payment" submitLabel="Record payment"
      description={<>{tenantName} · current balance <b className="text-foreground">{money(balance)}</b></>}
      submitting={write.isPending}
      onSubmit={form.handleSubmit((v) => write.mutateAsync({ ...v, agreement: agreementId })
        .catch((err) => applyServerErrors(form, err)))}>
      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <Field label="Amount (AED)" error={e.amount?.message}>
          <Input inputMode="decimal" aria-invalid={!!e.amount} {...form.register('amount')} />
        </Field>
        <Field label="Paid on" error={e.paid_on?.message}>
          <Input type="date" max={isoDate()} aria-invalid={!!e.paid_on} {...form.register('paid_on')} />
        </Field>
        <Field label="Method" error={e.method?.message}>
          <NativeSelect className="w-full" {...bindSelect(form, 'method')}>
            {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Reference (optional)" error={e.reference?.message}>
          <Input placeholder="Receipt / cheque no." {...form.register('reference')} />
        </Field>
      </div>
    </FormDialog>
  )
}

// ------------------------------------------------------------------- renew
const renewSchema = z.object({
  end_date: z.string().min(1, 'End date is required'),
  rent_amount: amountString('Rent'),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'YEARLY']),
})
type RenewForm = z.infer<typeof renewSchema>

export function RenewDialog({ open, onOpenChange, agreement, onDone }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  agreement: Agreement
  onDone?: (newId: number) => void
}) {
  const form = useForm<RenewForm>({ resolver: zodResolver(renewSchema) })
  const newStart = agreement.end_date ? addDays(agreement.end_date, 1) : isoDate()
  useEffect(() => {
    if (open) form.reset({ end_date: addDays(addMonths(newStart, 12), -1), rent_amount: String(agreement.rent_amount),
      frequency: agreement.frequency })
  }, [open, agreement, newStart, form])
  const write = useWrite<object, Agreement>('post', `/agreements/${agreement.id}/renew/`, {
    success: 'Agreement renewed',
    onSuccess: (r) => { onOpenChange(false); onDone?.(r.id) },
  })
  const e = form.formState.errors
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title="Renew agreement" submitLabel="Renew"
      description={`New term starts ${newStart}, the day after the current one ends. Charges are generated automatically.`}
      submitting={write.isPending}
      onSubmit={form.handleSubmit((v) => {
        if (v.end_date <= newStart) return form.setError('end_date', { message: 'Must be after the new start date' })
        return write.mutateAsync(v).catch((err) => applyServerErrors(form, err))
      })}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="New end date" error={e.end_date?.message} className="sm:col-span-3">
          <Input type="date" min={newStart} {...form.register('end_date')} />
        </Field>
        <Field label="Rent per period (AED)" error={e.rent_amount?.message} className="sm:col-span-2">
          <Input inputMode="decimal" {...form.register('rent_amount')} />
        </Field>
        <Field label="Frequency" error={e.frequency?.message}>
          <NativeSelect className="w-full" {...bindSelect(form, 'frequency')}>
            <option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="YEARLY">Yearly</option>
          </NativeSelect>
        </Field>
      </div>
    </FormDialog>
  )
}

// ---------------------------------------------------------------- checkout
export function CheckoutDialog({ open, onOpenChange, agreement }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  agreement: Agreement
}) {
  const [date, setDate] = useState(isoDate())
  const write = useWrite<object, { balance: number; deposit_refund: number; future_charges_removed: number }>(
    'post', `/agreements/${agreement.id}/checkout/`, {
      success: (r) => `Checked out. Deposit refund ${money(r.deposit_refund)}${r.balance > 0 ? `, balance still owed ${money(r.balance)}` : ''}.`,
      onSuccess: () => onOpenChange(false),
    })
  const owed = Math.max(agreement.balance, 0)
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title="Check out tenant" submitLabel="Confirm checkout"
      description={`${agreement.tenant_name} leaves room ${agreement.room_number}. The room becomes available and future rent charges are removed.`}
      submitting={write.isPending} onSubmit={() => write.mutate({ checkout_date: date })}>
      <Field label="Checkout date">
        <Input type="date" value={date} min={agreement.start_date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <div className="rounded-lg bg-muted p-3 text-sm">
        <div className="flex justify-between"><span>Deposit held</span><b>{money(agreement.deposit)}</b></div>
        <div className="flex justify-between"><span>Balance owed</span><b className={owed > 0 ? 'text-maintenance' : ''}>{money(owed)}</b></div>
        <div className="mt-1 flex justify-between border-t pt-1"><span>Deposit to refund</span>
          <b>{money(Math.max(agreement.deposit - owed, 0))}</b></div>
      </div>
    </FormDialog>
  )
}

// ---------------------------------------------------------------- reminder
export function useSendReminder() {
  return async (agreementId: number) => {
    try {
      const { data } = await api.post<{ whatsapp_url: string }>(`/agreements/${agreementId}/remind/`)
      window.open(data.whatsapp_url, '_blank', 'noopener')
      toast.success('Reminder prepared in WhatsApp and logged')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }
}

export function ReminderButton({ agreementId, size = 'sm' }: { agreementId: number; size?: 'sm' | 'xs' }) {
  const send = useSendReminder()
  return (
    <Button variant="outline" size={size} onClick={() => send(agreementId)}>
      <MessageCircle /> Remind
    </Button>
  )
}

// ------------------------------------------------------------- bulk reminders
interface BulkReminderResult {
  sent: { agreement: number; tenant: string; phone: string; building_code: string; room_number: string; balance: number;
    message: string; whatsapp_url: string }[]
  skipped: { agreement: number; tenant: string; reason: string }[]
}

/**
 * Step 1 confirms; step 2 (after the API has logged every reminder) lists one WhatsApp link per tenant.
 * Browsers block opening many tabs at once, so each is opened with a click.
 * In production these would go out automatically through the WhatsApp Business API.
 */
export function BulkReminderDialog({ open, onOpenChange, agreementIds, onDone }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  agreementIds: number[]
  onDone: () => void
}) {
  const [result, setResult] = useState<BulkReminderResult | null>(null)
  const [opened, setOpened] = useState<Set<number>>(new Set())
  useEffect(() => { if (open) { setResult(null); setOpened(new Set()) } }, [open])
  const write = useWrite<{ agreements: number[] }, BulkReminderResult>('post', '/agreements/remind-bulk/', {
    success: (r) => `${r.sent.length} reminder${r.sent.length === 1 ? '' : 's'} prepared and logged`,
    onSuccess: (r) => { setResult(r); onDone() },
  })

  const openOne = (r: BulkReminderResult['sent'][number]) => {
    window.open(r.whatsapp_url, '_blank', 'noopener')
    setOpened((o) => new Set(o).add(r.agreement))
  }
  const copyAll = async () => {
    if (!result) return
    const text = result.sent.map((r) => `${r.tenant} (${r.phone})\n${r.message}`).join('\n\n')
    try {
      await navigator.clipboard.writeText(text)
      toast.success('All messages copied')
    } catch {
      toast.error('Could not copy to the clipboard')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-foreground">
            {result ? 'Reminders ready' : `Send reminders to ${agreementIds.length} tenant${agreementIds.length === 1 ? '' : 's'}`}
          </DialogTitle>
          <DialogDescription>
            {result
              ? 'Each reminder is logged in the activity log. Open each one in WhatsApp to send it.'
              : 'A WhatsApp message with the amount due is prepared for each selected tenant and logged. Tenants who no longer owe anything are skipped.'}
          </DialogDescription>
        </DialogHeader>

        {result && (
          <div className="max-h-[55vh] space-y-3 overflow-y-auto">
            <ul className="divide-y rounded-lg border">
              {result.sent.map((r) => (
                <li key={r.agreement} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{r.tenant}</p>
                    <p className="text-xs text-muted-foreground">{r.building_code} · {r.room_number} · {r.phone}</p>
                  </div>
                  <span className="font-semibold tabular-nums text-maintenance">{money(r.balance)}</span>
                  <Button size="sm" variant={opened.has(r.agreement) ? 'outline' : 'default'} onClick={() => openOne(r)}>
                    {opened.has(r.agreement) ? <><Check /> Opened</> : <><ExternalLink /> WhatsApp</>}
                  </Button>
                </li>
              ))}
            </ul>
            {result.skipped.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Skipped {result.skipped.length}: {result.skipped.map((r) => `${r.tenant} (${r.reason.toLowerCase()})`).join(', ')}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {result ? (
            <>
              {result.sent.length > 0 && <Button variant="outline" onClick={copyAll}><Copy /> Copy all messages</Button>}
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button disabled={write.isPending || agreementIds.length === 0} onClick={() => write.mutate({ agreements: agreementIds })}>
                {write.isPending ? <Loader2 className="animate-spin" /> : <MessageCircle />} Prepare reminders
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ------------------------------------------------------- new maintenance request
const maintenanceSchema = z.object({
  building: z.string().min(1, 'Choose a building'),
  room: z.string().min(1, 'Choose a room'),
  description: z.string().trim().min(5, 'Describe the problem (at least 5 characters)'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  assignee: z.string().max(100).optional(),
  estimated_cost: z.string().optional().refine((v) => !v || Number(v) >= 0, 'Must be 0 or more'),
  blocks_room: z.boolean(),
})
type MaintenanceForm = z.infer<typeof maintenanceSchema>

export function NewMaintenanceDialog({ open, onOpenChange, buildings, preset }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  buildings: { id: number; code: string; name: string }[]
  preset?: { building: number; room: number; roomNumber: string }
}) {
  const form = useForm<MaintenanceForm>({ resolver: zodResolver(maintenanceSchema) })
  const [roomSearch, setRoomSearch] = useState('')
  useEffect(() => {
    if (open) {
      form.reset({ building: preset ? String(preset.building) : String(buildings[0]?.id ?? ''), room: preset ? String(preset.room) : '',
        description: '', priority: 'MEDIUM', assignee: '', estimated_cost: '', blocks_room: false })
      setRoomSearch(preset?.roomNumber ?? '')
    }
  }, [open, preset, buildings, form])
  const building = form.watch('building')
  const rooms = useGet<Paginated<Room>>(open && building && !preset ? '/rooms/' : null,
    { building, search: roomSearch, page_size: 20 })
  const write = useWrite<object>('post', '/maintenance/', {
    success: 'Maintenance request created', onSuccess: () => onOpenChange(false),
  })
  const e = form.formState.errors
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title="New maintenance request" submitLabel="Create request" wide
      submitting={write.isPending}
      onSubmit={form.handleSubmit((v) => write.mutateAsync({
        room: Number(v.room), description: v.description, priority: v.priority, assignee: v.assignee ?? '',
        estimated_cost: v.estimated_cost || null, blocks_room: v.blocks_room,
      }).catch((err) => applyServerErrors(form, err)))}>
      {preset ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm">Room <b>{preset.roomNumber}</b></p>
      ) : (
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <Field label="Building" error={e.building?.message}>
            <NativeSelect className="w-full" {...bindSelect(form, 'building', () => form.setValue('room', ''))}>
              {buildings.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Room" error={e.room?.message}>
            <Input placeholder="Search room number" value={roomSearch} onChange={(ev) => setRoomSearch(ev.target.value)} />
            <NativeSelect className="mt-1.5 w-full" aria-invalid={!!e.room} {...bindSelect(form, 'room')}>
              <option value="">Select a room…</option>
              {rooms.data?.results.map((r) => (
                <option key={r.id} value={r.id}>{r.number} · {r.status.toLowerCase()}{r.tenant_name ? ` · ${r.tenant_name}` : ''}</option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}
      <Field label="Description" error={e.description?.message}>
        <textarea rows={3} className="w-full rounded-lg border border-input bg-card px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          placeholder="e.g. AC not cooling in bedroom" {...form.register('description')} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Priority">
          <NativeSelect className="w-full" {...bindSelect(form, 'priority')}>
            <option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="URGENT">Urgent</option>
          </NativeSelect>
        </Field>
        <Field label="Assigned to">
          <Input placeholder="Person or team" {...form.register('assignee')} />
        </Field>
        <Field label="Estimated cost" error={e.estimated_cost?.message}>
          <Input inputMode="decimal" placeholder="AED" {...form.register('estimated_cost')} />
        </Field>
      </div>
      <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--brand-steel)]" {...form.register('blocks_room')} />
        <span>
          <b className="text-foreground">Room is unavailable during this work</b>
          <span className="block text-muted-foreground">The room is marked "Maintenance" and returns to its previous status when the request is completed.</span>
        </span>
      </label>
    </FormDialog>
  )
}

// --------------------------------------------------------- complete maintenance
export function CompleteMaintenanceDialog({ open, onOpenChange, request }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  request: { id: number; description: string; room_number?: string; estimated_cost: number | null; blocks_room: boolean }
}) {
  const [cost, setCost] = useState('')
  const [error, setError] = useState<string>()
  useEffect(() => { if (open) { setCost(request.estimated_cost ? String(request.estimated_cost) : ''); setError(undefined) } }, [open, request])
  const write = useWrite<object>('post', `/maintenance/${request.id}/complete/`, {
    success: 'Request completed', onSuccess: () => onOpenChange(false),
  })
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title="Complete maintenance" submitLabel="Mark as done"
      description={request.description} submitting={write.isPending}
      onSubmit={() => {
        if (cost === '' || Number.isNaN(Number(cost)) || Number(cost) < 0) return setError('Enter the actual cost (0 if none)')
        write.mutate({ actual_cost: cost })
      }}>
      <Field label="Actual cost (AED)" error={error} hint="Recorded as a Maintenance expense for the building.">
        <Input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} autoFocus />
      </Field>
      {request.blocks_room && (
        <p className="rounded-lg bg-occupied-bg px-3 py-2 text-sm text-occupied">The room will go back to its previous status.</p>
      )}
    </FormDialog>
  )
}
