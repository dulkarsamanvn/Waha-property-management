import { zodResolver } from '@hookform/resolvers/zod'
import { Check, ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm, type FieldPath } from 'react-hook-form'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { z } from 'zod'

import { useAuth } from '@/auth/AuthProvider'
import { bindSelect } from '@/components/SearchSelect'
import { Field, NativeSelect, PageHeader, Panel, Pill, StatusBadge } from '@/components/common'
import { amountString, applyServerErrors } from '@/components/dialogs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { addDays, addMonths, formatDate, isoDate, money, titleCase } from '@/lib/format'
import { useGet, useWrite } from '@/lib/queries'
import type { Agreement, Frequency, Paginated, Room } from '@/lib/types'
import { cn } from '@/lib/utils'

const MONTHS: Record<Frequency, number> = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 }

const schema = z.object({
  room: z.string().min(1, 'Choose a room'),
  tenant: z.object({
    full_name: z.string().trim().min(3, 'Enter the full name'),
    phone: z.string().trim().regex(/^\+?[0-9 ]{7,20}$/, 'Enter a valid phone number, e.g. +971 50 123 4567'),
    email: z.string().trim().email('Enter a valid email').or(z.literal('')),
    id_number: z.string().trim().min(5, 'Enter the Emirates ID / passport number'),
    nationality: z.string().trim().optional(),
  }),
  agreement: z.object({
    start_date: z.string().min(1, 'Start date is required'),
    end_date: z.string().min(1, 'End date is required'),
    frequency: z.enum(['MONTHLY', 'QUARTERLY', 'YEARLY']),
    rent_amount: amountString('Rent'),
    deposit: z.string().refine((v) => v === '' || Number(v) >= 0, 'Must be 0 or more'),
  }).refine((a) => a.end_date > a.start_date, { path: ['end_date'], message: 'End date must be after the start date' }),
  payment: z.object({
    record: z.boolean(),
    amount: z.string(),
    method: z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD']),
    reference: z.string().max(60).optional(),
  }).refine((p) => !p.record || Number(p.amount) > 0, { path: ['amount'], message: 'Enter the amount received' }),
})
type FormValues = z.infer<typeof schema>

const STEPS: { title: string; fields: FieldPath<FormValues>[] }[] = [
  { title: 'Room', fields: ['room'] },
  { title: 'Tenant', fields: ['tenant'] },
  { title: 'Agreement', fields: ['agreement'] },
  { title: 'First payment', fields: ['payment'] },
]

export function OnboardingPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [step, setStep] = useState(params.get('room') ? 1 : 0)
  const [building, setBuilding] = useState(params.get('building') ?? String(user?.buildings[0]?.id ?? ''))
  const [roomSearch, setRoomSearch] = useState('')
  const today = isoDate()

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      room: params.get('room') ?? '',
      tenant: { full_name: '', phone: '', email: '', id_number: '', nationality: '' },
      agreement: { start_date: today, end_date: addDays(addMonths(today, 12), -1), frequency: 'MONTHLY', rent_amount: '', deposit: '' },
      payment: { record: true, amount: '', method: 'BANK_TRANSFER', reference: '' },
    },
  })
  const e = form.formState.errors
  const roomId = form.watch('room')
  const frequency = form.watch('agreement.frequency')
  const rent = form.watch('agreement.rent_amount')

  const rooms = useGet<Paginated<Room>>(building ? '/rooms/' : null, { building, status: 'AVAILABLE', search: roomSearch, page_size: 60 })
  const reserved = useGet<Paginated<Room>>(building ? '/rooms/' : null, { building, status: 'RESERVED', search: roomSearch, page_size: 20 })
  const selected = useGet<Room>(roomId ? `/rooms/${roomId}/` : null)
  const room = selected.data

  // suggest rent and deposit from the room's monthly rent
  useEffect(() => {
    if (!room) return
    form.setValue('agreement.rent_amount', String(Number(room.monthly_rent) * MONTHS[frequency]))
    if (!form.getValues('agreement.deposit')) form.setValue('agreement.deposit', String(room.monthly_rent))
  }, [room, frequency, form])
  useEffect(() => { form.setValue('payment.amount', rent) }, [rent, form])

  const write = useWrite<object, Agreement>('post', '/onboarding/', {
    success: (ag) => `${ag.tenant_name} moved into room ${ag.room_number}`,
    onSuccess: (ag) => navigate(`/buildings/${ag.building}?room=${ag.room}`),
  })

  const next = async () => {
    const ok = await form.trigger(STEPS[step].fields)
    if (ok) setStep((s) => Math.min(s + 1, STEPS.length - 1))
  }

  const submit = form.handleSubmit(async (v) => {
    try {
      await write.mutateAsync({
        room: Number(v.room),
        tenant: { ...v.tenant, nationality: v.tenant.nationality ?? '' },
        agreement: { ...v.agreement, deposit: v.agreement.deposit || '0' },
        payment: v.payment.record ? { amount: v.payment.amount, method: v.payment.method, paid_on: today, reference: v.payment.reference } : null,
      })
    } catch (err) {
      applyServerErrors(form, err)
      // send the user back to the step that has the error
      const errs = Object.keys(form.formState.errors)
      const idx = STEPS.findIndex((s) => s.fields.some((f) => errs.includes(f.split('.')[0])))
      if (idx >= 0) setStep(idx)
    }
  })

  const roomList = useMemo(() => [...(rooms.data?.results ?? []), ...(reserved.data?.results ?? [])], [rooms.data, reserved.data])
  const v = form.watch()

  return (
    <>
      <PageHeader refresh={false} title="New tenant" description="Register a tenant, create the agreement and record the first payment in one step." />

      {/* stepper */}
      <ol className="mb-6 grid grid-cols-4 gap-2">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <button type="button" onClick={() => i < step && setStep(i)} disabled={i > step}
              className={cn('flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition',
                i === step ? 'border-primary bg-card shadow-xs' : i < step ? 'bg-available-bg/60 text-available' : 'bg-muted/50 text-muted-foreground')}>
              <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold',
                i === step ? 'bg-steel text-white' : i < step ? 'bg-available text-white' : 'bg-muted text-muted-foreground')}>
                {i < step ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span className="hidden font-medium sm:inline">{s.title}</span>
            </button>
          </li>
        ))}
      </ol>

      <form onSubmit={(ev) => { ev.preventDefault(); if (step === STEPS.length - 1) submit(); else next() }} noValidate>
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <Panel title={`Step ${step + 1}: ${STEPS[step].title}`}>
            {step === 0 && (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Building">
                    <NativeSelect className="w-full" value={building} onChange={(ev) => { setBuilding(ev.target.value); form.setValue('room', '') }}>
                      {user?.buildings.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
                    </NativeSelect>
                  </Field>
                  <Field label="Find a room">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input className="bg-card pl-8" placeholder="Room number, e.g. 0412" value={roomSearch} onChange={(ev) => setRoomSearch(ev.target.value)} />
                    </div>
                  </Field>
                </div>
                <p className="text-sm text-muted-foreground">
                  {rooms.data ? `${rooms.data.count} available` : 'Loading…'}{reserved.data?.count ? ` · ${reserved.data.count} reserved` : ''}. Choose one:
                </p>
                <div className="grid max-h-[420px] grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2 overflow-y-auto pr-1">
                  {roomList.map((r) => (
                    <button type="button" key={r.id} onClick={() => form.setValue('room', String(r.id), { shouldValidate: true })}
                      className={cn('rounded-lg border bg-card p-2.5 text-left text-sm transition hover:border-primary',
                        roomId === String(r.id) && 'border-primary ring-2 ring-primary/40')}>
                      <div className="flex items-center justify-between"><b className="text-foreground">{r.number}</b>
                        <span className={cn('size-2 rounded-full', r.status === 'RESERVED' ? 'bg-reserved' : 'bg-available')} /></div>
                      <div className="text-xs text-muted-foreground">{r.room_type} · Floor {r.floor}</div>
                      <div className="text-xs font-medium text-foreground">{money(r.monthly_rent)}/mo</div>
                    </button>
                  ))}
                </div>
                {e.room && <p className="text-xs text-destructive">{e.room.message}</p>}
              </div>
            )}

            {step === 1 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" error={e.tenant?.full_name?.message} className="sm:col-span-2">
                  <Input aria-invalid={!!e.tenant?.full_name} {...form.register('tenant.full_name')} autoFocus />
                </Field>
                <Field label="Phone" error={e.tenant?.phone?.message}>
                  <Input placeholder="+971 50 123 4567" inputMode="tel" aria-invalid={!!e.tenant?.phone} {...form.register('tenant.phone')} />
                </Field>
                <Field label="Email (optional)" error={e.tenant?.email?.message}>
                  <Input type="email" aria-invalid={!!e.tenant?.email} {...form.register('tenant.email')} />
                </Field>
                <Field label="Emirates ID / passport no." error={e.tenant?.id_number?.message} hint="Demo: synthetic numbers only">
                  <Input placeholder="784-1990-1234567-1" aria-invalid={!!e.tenant?.id_number} {...form.register('tenant.id_number')} />
                </Field>
                <Field label="Nationality (optional)">
                  <Input {...form.register('tenant.nationality')} />
                </Field>
              </div>
            )}

            {step === 2 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Start date" error={e.agreement?.start_date?.message}>
                  <Input type="date" {...form.register('agreement.start_date', {
                    onChange: (ev) => form.setValue('agreement.end_date', addDays(addMonths(ev.target.value, 12), -1)),
                  })} />
                </Field>
                <Field label="End date" error={e.agreement?.end_date?.message}>
                  <Input type="date" aria-invalid={!!e.agreement?.end_date} {...form.register('agreement.end_date')} />
                </Field>
                <Field label="Payment frequency">
                  <NativeSelect className="w-full" {...bindSelect(form, 'agreement.frequency')}>
                    <option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="YEARLY">Yearly</option>
                  </NativeSelect>
                </Field>
                <Field label={`Rent per ${frequency === 'MONTHLY' ? 'month' : frequency === 'QUARTERLY' ? 'quarter' : 'year'} (AED)`}
                  error={e.agreement?.rent_amount?.message} hint={room ? `Listed rent ${money(room.monthly_rent)} / month` : undefined}>
                  <Input inputMode="decimal" aria-invalid={!!e.agreement?.rent_amount} {...form.register('agreement.rent_amount')} />
                </Field>
                <Field label="Security deposit (AED)" error={e.agreement?.deposit?.message} hint="Held, not counted as income">
                  <Input inputMode="decimal" {...form.register('agreement.deposit')} />
                </Field>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <label className="flex items-center gap-3 text-sm">
                  <input type="checkbox" className="size-4 accent-[var(--brand-steel)]" {...form.register('payment.record')} />
                  Record the first rent payment now
                </label>
                {v.payment.record && (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Amount (AED)" error={e.payment?.amount?.message}>
                      <Input inputMode="decimal" aria-invalid={!!e.payment?.amount} {...form.register('payment.amount')} />
                    </Field>
                    <Field label="Method">
                      <NativeSelect className="w-full" {...bindSelect(form, 'payment.method')}>
                        <option value="BANK_TRANSFER">Bank transfer</option><option value="CASH">Cash</option>
                        <option value="CHEQUE">Cheque</option><option value="CARD">Card</option>
                      </NativeSelect>
                    </Field>
                    <Field label="Reference (optional)">
                      <Input {...form.register('payment.reference')} />
                    </Field>
                  </div>
                )}
                <p className="rounded-lg bg-occupied-bg px-3 py-2 text-sm text-occupied">
                  On submit, the tenant, agreement, rent schedule, payment and room status are saved together. If anything
                  fails, nothing is saved.
                </p>
              </div>
            )}

            <div className="mt-6 flex justify-between border-t pt-4">
              <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
                <ChevronLeft /> Back
              </Button>
              {step < STEPS.length - 1 ? (
                <Button type="submit">Continue <ChevronRight /></Button>
              ) : (
                <Button type="submit" disabled={write.isPending}>
                  {write.isPending && <Loader2 className="animate-spin" />} Confirm & move in
                </Button>
              )}
            </div>
          </Panel>

          {/* live summary */}
          <Panel title="Summary" className="h-fit lg:sticky lg:top-22">
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Room</dt>
                <dd className="flex items-center gap-2 font-medium text-foreground">
                  {room ? <>{room.building_code} · {room.number} <StatusBadge status={room.status} /></> : '—'}
                </dd>
                {room && <dd className="text-xs text-muted-foreground">{room.room_type} · Floor {room.floor}</dd>}
              </div>
              <div><dt className="text-xs text-muted-foreground">Tenant</dt><dd className="font-medium text-foreground">{v.tenant.full_name || '—'}</dd></div>
              <div>
                <dt className="text-xs text-muted-foreground">Agreement</dt>
                <dd className="text-foreground">{formatDate(v.agreement.start_date)} – {formatDate(v.agreement.end_date)}</dd>
                <dd className="text-foreground">{v.agreement.rent_amount ? money(v.agreement.rent_amount) : '—'} <Pill className="ml-1 bg-muted">{titleCase(v.agreement.frequency)}</Pill></dd>
              </div>
              <div><dt className="text-xs text-muted-foreground">Deposit</dt><dd className="text-foreground">{money(v.agreement.deposit || 0)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">First payment</dt>
                <dd className="text-foreground">{v.payment.record ? money(v.payment.amount || 0) : 'Not now'}</dd></div>
            </dl>
          </Panel>
        </div>
      </form>
    </>
  )
}
