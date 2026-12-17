import { zodResolver } from '@hookform/resolvers/zod'
import { Eye, EyeOff, Loader2, Wand2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Field, NativeSelect } from '@/components/common'
import { applyServerErrors } from '@/components/dialogs'
import { bindSelect } from '@/components/SearchSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { money, number } from '@/lib/format'
import { errorMessage } from '@/lib/api'
import { useGet, useWrite } from '@/lib/queries'
import type { BuildingRef } from '@/lib/types'
import { cn } from '@/lib/utils'

interface ManagerOption { id: number; name: string; email: string; buildings: BuildingRef[] }
interface AssignmentRow { id: number; code: string; name: string; manager: number | null; manager_name: string | null }

const count = z.string().regex(/^\d*$/, 'Whole number').refine((v) => !v || Number(v) <= 99, 'At most 99')
const rent = z.string().refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) > 0), 'Must be more than 0')

// ----------------------------------------------------------------- add building
const buildingSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z]{1,4}-\d{1,4}$/, 'Use a code like WR-10'),
  name: z.string().trim().min(3, 'At least 3 characters'),
  area: z.string().trim().min(2, 'Enter the area'),
  manager: z.string(),
  floors: z.string().regex(/^\d+$/, 'Whole number').refine((v) => Number(v) >= 1 && Number(v) <= 80, '1 to 80 floors'),
  studios_per_floor: count,
  one_br_per_floor: count,
  two_br_per_floor: count,
  studio_rent: rent,
  one_br_rent: rent,
  two_br_rent: rent,
}).superRefine((v, ctx) => {
  const perFloor = Number(v.studios_per_floor || 0) + Number(v.one_br_per_floor || 0) + Number(v.two_br_per_floor || 0)
  if (perFloor === 0) ctx.addIssue({ code: 'custom', path: ['studios_per_floor'], message: 'Add at least one room per floor' })
  if (perFloor > 99) ctx.addIssue({ code: 'custom', path: ['studios_per_floor'], message: 'At most 99 rooms per floor' })
  for (const [c, r] of [['studios_per_floor', 'studio_rent'], ['one_br_per_floor', 'one_br_rent'], ['two_br_per_floor', 'two_br_rent']] as const) {
    if (Number(v[c] || 0) > 0 && !v[r]) ctx.addIssue({ code: 'custom', path: [r], message: 'Enter the monthly rent' })
  }
})
type BuildingForm = z.infer<typeof buildingSchema>

const ROOM_TYPES = [
  { label: 'Studio', count: 'studios_per_floor', rent: 'studio_rent' },
  { label: '1 Bedroom', count: 'one_br_per_floor', rent: 'one_br_rent' },
  { label: '2 Bedroom', count: 'two_br_per_floor', rent: 'two_br_rent' },
] as const

/** Owner only. Creates the building and all its rooms (numbered FFUU, starting Available). */
export function AddBuildingDialog({ open, onOpenChange, onCreated }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  onCreated?: (id: number) => void
}) {
  const managers = useGet<ManagerOption[]>(open ? '/managers/' : null)
  const form = useForm<BuildingForm>({ resolver: zodResolver(buildingSchema) })
  useEffect(() => {
    if (open) form.reset({
      code: '', name: '', area: '', manager: '', floors: '15',
      studios_per_floor: '12', one_br_per_floor: '15', two_br_per_floor: '8',
      studio_rent: '3500', one_br_rent: '5200', two_br_rent: '7500',
    })
  }, [open, form])
  const write = useWrite<object, { id: number; code: string; total_rooms: number }>('post', '/buildings/', {
    success: (b) => `${b.code} created with ${number(b.total_rooms)} rooms`,
    onSuccess: (b) => { onOpenChange(false); onCreated?.(b.id) },
  })

  const v = form.watch()
  const perFloor = ROOM_TYPES.reduce((s, t) => s + Number(v[t.count] || 0), 0)
  const floors = Number(v.floors || 0)
  const fullIncome = ROOM_TYPES.reduce((s, t) => s + Number(v[t.count] || 0) * Number(v[t.rent] || 0), 0) * floors
  const e = form.formState.errors

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <form noValidate className="grid gap-6" onSubmit={form.handleSubmit((d) => write.mutateAsync({
          ...d,
          code: d.code.toUpperCase(),
          manager: d.manager ? Number(d.manager) : null,
          floors: Number(d.floors),
          studios_per_floor: Number(d.studios_per_floor || 0),
          one_br_per_floor: Number(d.one_br_per_floor || 0),
          two_br_per_floor: Number(d.two_br_per_floor || 0),
          studio_rent: d.studio_rent || null, one_br_rent: d.one_br_rent || null, two_br_rent: d.two_br_rent || null,
        }).catch((err) => applyServerErrors(form, err)))}>
          <DialogHeader>
            <DialogTitle className="text-foreground">Add building</DialogTitle>
            <DialogDescription>The building and all of its rooms are created together. Every room starts as Available.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-3">
            <Field label="Code" error={e.code?.message}>
              <Input placeholder="WR-10" className="uppercase" aria-invalid={!!e.code} {...form.register('code')} />
            </Field>
            <Field label="Name" error={e.name?.message} className="sm:col-span-2">
              <Input placeholder="Waha Business Bay" aria-invalid={!!e.name} {...form.register('name')} />
            </Field>
            <Field label="Area" error={e.area?.message}>
              <Input placeholder="Business Bay" aria-invalid={!!e.area} {...form.register('area')} />
            </Field>
            <Field label="Manager" error={e.manager?.message}>
              <NativeSelect className="w-full" {...bindSelect(form, 'manager')}>
                <option value="">Unassigned (owner only)</option>
                {managers.data?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Floors" error={e.floors?.message}>
              <Input inputMode="numeric" aria-invalid={!!e.floors} {...form.register('floors')} />
            </Field>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-foreground">Rooms on each floor</p>
            <div className="overflow-hidden rounded-lg border">
              <div className="grid grid-cols-[1fr_1fr_1fr] gap-4 bg-muted/60 px-4 py-2 text-xs font-semibold text-muted-foreground">
                <span>Room type</span><span>Rooms per floor</span><span>Monthly rent (AED)</span>
              </div>
              {ROOM_TYPES.map((t) => (
                <div key={t.count} className="grid grid-cols-[1fr_1fr_1fr] items-start gap-4 border-t px-4 py-3">
                  <span className="pt-2.5 text-sm font-medium text-foreground">{t.label}</span>
                  <Field label="" error={e[t.count]?.message}>
                    <Input inputMode="numeric" aria-label={`${t.label} rooms per floor`} aria-invalid={!!e[t.count]} {...form.register(t.count)} />
                  </Field>
                  <Field label="" error={e[t.rent]?.message}>
                    <Input inputMode="decimal" aria-label={`${t.label} monthly rent`} aria-invalid={!!e[t.rent]} {...form.register(t.rent)} />
                  </Field>
                </div>
              ))}
            </div>
            <p className="mt-3 rounded-lg bg-occupied-bg/60 px-4 py-2.5 text-sm text-foreground">
              {floors > 0 && perFloor > 0
                ? <>{number(floors)} floors × {perFloor} rooms = <b>{number(floors * perFloor)} rooms</b> · rent at full occupancy <b>{money(fullIncome)}</b> a month</>
                : 'Enter the floors and rooms per floor to see the total.'}
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={write.isPending}>{write.isPending && <Loader2 className="animate-spin" />} Create building</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ------------------------------------------------------------------ add manager
const managerSchema = z.object({
  first_name: z.string().trim().min(2, 'At least 2 characters'),
  last_name: z.string().trim().min(1, 'Enter the last name'),
  email: z.email('Enter a valid email'),
  password: z.string().min(8, 'At least 8 characters').refine((v) => !/^\d+$/.test(v), 'Cannot be only numbers'),
  buildings: z.array(z.number()),
})
type ManagerForm = z.infer<typeof managerSchema>

function generatePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint32Array(10))
  return `Waha@${Array.from(bytes, (b) => chars[b % chars.length]).join('')}`
}

/** Owner only. Creates a manager account and optionally moves buildings to them. */
export function AddManagerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const buildings = useGet<AssignmentRow[]>(open ? '/assignments/' : null)
  const [show, setShow] = useState(false)
  const form = useForm<ManagerForm>({ resolver: zodResolver(managerSchema) })
  useEffect(() => {
    if (open) { form.reset({ first_name: '', last_name: '', email: '', password: '', buildings: [] }); setShow(false) }
  }, [open, form])
  const write = useWrite<ManagerForm, { name: string }>('post', '/managers/', {
    success: (m) => `${m.name} added as a manager`,
    onSuccess: () => onOpenChange(false),
  })
  const selected = form.watch('buildings') ?? []
  const toggle = (id: number) => form.setValue('buildings', selected.includes(id) ? selected.filter((b) => b !== id) : [...selected, id])
  const moving = buildings.data?.filter((b) => selected.includes(b.id) && b.manager_name) ?? []
  const e = form.formState.errors

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <form noValidate className="grid gap-6" onSubmit={form.handleSubmit((d) => write.mutateAsync(d).catch((err) => applyServerErrors(form, err)))}>
          <DialogHeader>
            <DialogTitle className="text-foreground">Add manager</DialogTitle>
            <DialogDescription>The manager signs in with this email and password and sees only the buildings assigned to them.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <Field label="First name" error={e.first_name?.message}>
              <Input aria-invalid={!!e.first_name} {...form.register('first_name')} />
            </Field>
            <Field label="Last name" error={e.last_name?.message}>
              <Input aria-invalid={!!e.last_name} {...form.register('last_name')} />
            </Field>
            <Field label="Email (used to sign in)" error={e.email?.message}>
              <Input type="email" autoComplete="off" aria-invalid={!!e.email} {...form.register('email')} />
            </Field>
            <Field label="Initial password" error={e.password?.message} hint="Share it with the manager securely.">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input type={show ? 'text' : 'password'} autoComplete="new-password" aria-invalid={!!e.password} className="pr-10" {...form.register('password')} />
                  <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <Button type="button" variant="outline" title="Generate a strong password"
                  onClick={() => { form.setValue('password', generatePassword(), { shouldValidate: form.formState.isSubmitted }); setShow(true) }}>
                  <Wand2 /> Generate
                </Button>
              </div>
            </Field>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-foreground">Assign buildings <span className="font-normal text-muted-foreground">(optional, can be changed later)</span></p>
            <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
              {buildings.data?.map((b) => {
                const on = selected.includes(b.id)
                return (
                  <label key={b.id} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors',
                    on ? 'border-primary bg-occupied-bg/60' : 'hover:bg-muted/60')}>
                    <input type="checkbox" checked={on} onChange={() => toggle(b.id)} className="size-4 accent-primary" />
                    <span className="min-w-0">
                      <span className="font-medium text-foreground">{b.code}</span> <span className="text-muted-foreground">{b.name}</span>
                      <span className="block text-xs text-muted-foreground">{b.manager_name ? `Currently ${b.manager_name}` : 'Unassigned'}</span>
                    </span>
                  </label>
                )
              })}
            </div>
            {moving.length > 0 && (
              <p className="mt-2 text-xs text-reserved">
                {moving.map((b) => `${b.code} will move from ${b.manager_name}`).join(' · ')}.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={write.isPending}>{write.isPending && <Loader2 className="animate-spin" />} Add manager</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------- edit building
export interface BuildingBasics { id: number; code: string; name: string; area: string; manager_name?: string | null }

const editBuildingSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z]{1,4}-\d{1,4}$/, 'Use a code like WR-10'),
  name: z.string().trim().min(3, 'At least 3 characters'),
  area: z.string().trim().min(2, 'Enter the area'),
})
type EditBuildingForm = z.infer<typeof editBuildingSchema>

/** Owner only. Rooms and rents are unchanged; the manager is changed from the assignments table. */
export function EditBuildingDialog({ building, onClose }: { building: BuildingBasics | null; onClose: () => void }) {
  const form = useForm<EditBuildingForm>({ resolver: zodResolver(editBuildingSchema) })
  useEffect(() => {
    if (building) form.reset({ code: building.code, name: building.name, area: building.area })
  }, [building, form])
  const write = useWrite<EditBuildingForm, { code: string }>('patch', () => `/buildings/${building?.id}/`, {
    success: (b) => `${b.code} updated`,
    onSuccess: onClose,
  })
  const e = form.formState.errors
  return (
    <Dialog open={!!building} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form noValidate className="grid gap-6" onSubmit={form.handleSubmit((d) => write.mutateAsync({ ...d, code: d.code.toUpperCase() })
          .catch((err) => applyServerErrors(form, err)))}>
          <DialogHeader>
            <DialogTitle className="text-foreground">Edit {building?.code}</DialogTitle>
            <DialogDescription>Change the building's code, name or area. Rooms, rents and tenants are not affected.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-3">
            <Field label="Code" error={e.code?.message}>
              <Input className="uppercase" aria-invalid={!!e.code} {...form.register('code')} />
            </Field>
            <Field label="Name" error={e.name?.message} className="sm:col-span-2">
              <Input aria-invalid={!!e.name} {...form.register('name')} />
            </Field>
            <Field label="Area" error={e.area?.message} className="sm:col-span-3">
              <Input aria-invalid={!!e.area} {...form.register('area')} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={write.isPending}>{write.isPending && <Loader2 className="animate-spin" />} Save changes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------- deactivate building
/** Owner only. The server refuses while the building still has active agreements or open maintenance. */
export function DeactivateBuildingDialog({ building, onClose, onDeactivated }: {
  building: BuildingBasics | null
  onClose: () => void
  onDeactivated?: () => void
}) {
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => { if (building) setProblem(null) }, [building])
  const write = useWrite<object, { code: string }>('post', () => `/buildings/${building?.id}/deactivate/`, {
    success: (b) => `${b.code} deactivated`,
    onSuccess: () => { onClose(); onDeactivated?.() },
  })
  return (
    <Dialog open={!!building} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-foreground">Deactivate {building?.code}?</DialogTitle>
          <DialogDescription>
            {building?.name} will be hidden from the dashboard, reports and lists, and nobody can make changes to it.
            {building?.manager_name ? ` ${building.manager_name} will lose access to it.` : ''} Its history is kept and you can reactivate it at any time.
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
          Only an empty building can be deactivated: check out every tenant and complete all maintenance first.
        </p>
        {problem && <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{problem}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={write.isPending}
            onClick={() => write.mutateAsync({}).catch((err) => setProblem(errorMessage(err)))}>
            {write.isPending && <Loader2 className="animate-spin" />} Deactivate building
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ----------------------------------------------------------------- edit manager
export interface ManagerRow { id: number; email: string; name: string; first_name: string; last_name: string; is_active: boolean; last_login: string | null; buildings: BuildingRef[] }

const editManagerSchema = z.object({
  first_name: z.string().trim().min(2, 'At least 2 characters'),
  last_name: z.string().trim().min(1, 'Enter the last name'),
  email: z.email('Enter a valid email'),
  password: z.string().refine((v) => !v || v.length >= 8, 'At least 8 characters')
    .refine((v) => !v || !/^\d+$/.test(v), 'Cannot be only numbers'),
})
type EditManagerForm = z.infer<typeof editManagerSchema>

/** Owner only. A new password is optional; setting one signs the manager out of existing sessions. */
export function EditManagerDialog({ manager, onClose }: { manager: ManagerRow | null; onClose: () => void }) {
  const [show, setShow] = useState(false)
  const form = useForm<EditManagerForm>({ resolver: zodResolver(editManagerSchema) })
  useEffect(() => {
    if (manager) { form.reset({ first_name: manager.first_name, last_name: manager.last_name, email: manager.email, password: '' }); setShow(false) }
  }, [manager, form])
  const write = useWrite<Partial<EditManagerForm>, { name: string }>('patch', () => `/managers/${manager?.id}/`, {
    success: (m) => `${m.name} updated`,
    onSuccess: onClose,
  })
  const e = form.formState.errors
  return (
    <Dialog open={!!manager} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form noValidate className="grid gap-6" onSubmit={form.handleSubmit(({ password, ...d }) => write.mutateAsync(password ? { ...d, password } : d)
          .catch((err) => applyServerErrors(form, err)))}>
          <DialogHeader>
            <DialogTitle className="text-foreground">Edit {manager?.name}</DialogTitle>
            <DialogDescription>Update the manager's details. Building assignments are changed from the assignments table.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <Field label="First name" error={e.first_name?.message}>
              <Input aria-invalid={!!e.first_name} {...form.register('first_name')} />
            </Field>
            <Field label="Last name" error={e.last_name?.message}>
              <Input aria-invalid={!!e.last_name} {...form.register('last_name')} />
            </Field>
            <Field label="Email (used to sign in)" error={e.email?.message} className="sm:col-span-2">
              <Input type="email" autoComplete="off" aria-invalid={!!e.email} {...form.register('email')} />
            </Field>
            <Field label="New password" error={e.password?.message} className="sm:col-span-2"
              hint="Leave empty to keep the current password. A new password signs the manager out everywhere.">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input type={show ? 'text' : 'password'} autoComplete="new-password" placeholder="Unchanged" aria-invalid={!!e.password} className="pr-10" {...form.register('password')} />
                  <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <Button type="button" variant="outline" title="Generate a strong password"
                  onClick={() => { form.setValue('password', generatePassword(), { shouldValidate: form.formState.isSubmitted }); setShow(true) }}>
                  <Wand2 /> Generate
                </Button>
              </div>
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={write.isPending}>{write.isPending && <Loader2 className="animate-spin" />} Save changes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ----------------------------------------------------------- deactivate manager
/** Owner only. Hands the manager's buildings to another manager (or to the owner), then locks the account at once. */
export function DeactivateManagerDialog({ manager, managers, onClose }: {
  manager: ManagerRow | null
  managers: ManagerRow[]
  onClose: () => void
}) {
  const [to, setTo] = useState('')
  useEffect(() => { if (manager) setTo('') }, [manager])
  const write = useWrite<{ reassign_to: number | null }, { name: string }>('post', () => `/managers/${manager?.id}/deactivate/`, {
    success: (m) => `${m.name} deactivated`,
    onSuccess: onClose,
  })
  const others = managers.filter((m) => m.id !== manager?.id)
  const owned = manager?.buildings ?? []
  return (
    <Dialog open={!!manager} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-foreground">Deactivate {manager?.name}?</DialogTitle>
          <DialogDescription>
            They are signed out immediately and can no longer sign in. Their activity history is kept, and you can reactivate the account later.
          </DialogDescription>
        </DialogHeader>
        {owned.length > 0 ? (
          <Field label={`Hand over ${owned.length === 1 ? 'their building' : `their ${owned.length} buildings`} (${owned.map((b) => b.code).join(', ')}) to`}>
            <NativeSelect className="w-full" value={to} onChange={(e) => setTo(e.target.value)} aria-label="New manager">
              <option value="">Nobody yet (owner only)</option>
              {others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </NativeSelect>
          </Field>
        ) : (
          <p className="rounded-lg bg-muted/60 px-4 py-3 text-sm text-muted-foreground">They have no buildings assigned.</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={write.isPending} onClick={() => write.mutate({ reassign_to: to ? Number(to) : null })}>
            {write.isPending && <Loader2 className="animate-spin" />} Deactivate manager
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
