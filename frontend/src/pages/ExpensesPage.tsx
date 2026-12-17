import { zodResolver } from '@hookform/resolvers/zod'
import { Building2, CalendarDays, Loader2, Plus, UserRound } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { useAuth } from '@/auth/AuthProvider'
import { Field, LoadingBlock, NativeSelect, PageHeader, Panel, Pill } from '@/components/common'
import { DataTable, IconText, type Column } from '@/components/DataTable'
import { amountString, applyServerErrors } from '@/components/dialogs'
import { BuildingSelect, FilterBar } from '@/components/filters'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatDate, isoDate, money, titleCase } from '@/lib/format'
import { useGet, useWrite } from '@/lib/queries'
import type { Expense, Paginated } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'

const CATEGORIES = ['MAINTENANCE', 'UTILITIES', 'CLEANING', 'SECURITY', 'SALARIES', 'OTHER'] as const

const EXPENSE_COLUMNS: Column<Expense>[] = [
  { id: 'date', header: 'Date', cell: (x) => <IconText icon={<CalendarDays />}>{formatDate(x.date)}</IconText> },
  { id: 'building', header: 'Building', cell: (x) => <IconText icon={<Building2 />}>{x.building_code}</IconText> },
  { id: 'category', header: 'Category', cell: (x) => <Pill className="bg-muted">{titleCase(x.category)}</Pill> },
  {
    id: 'description', header: 'Description', hideable: false,
    cell: (x) => (
      <div className="max-w-80">
        <span className="line-clamp-1" title={x.description}>{x.description}</span>
        {x.maintenance_request && <span className="text-xs text-muted-foreground">From maintenance #{x.maintenance_request}</span>}
      </div>
    ),
  },
  { id: 'recorded_by', header: 'Recorded by', defaultHidden: true, cell: (x) => <IconText icon={<UserRound />} className="text-muted-foreground">{x.recorded_by_name}</IconText> },
  { id: 'amount', header: 'Amount', align: 'right', hideable: false, className: 'font-semibold tabular-nums', cell: (x) => money(x.amount) },
]

interface Summary {
  month: string
  total: number
  by_category: { category: string; total: number }[]
}

export function ExpensesPage() {
  const { get, set, page } = useUrlParams()
  const month = get('month', isoDate().slice(0, 7))
  const building = get('building')
  const category = get('category')
  // ?new=1 opens the form (used by the dashboard's quick actions)
  const adding = get('new') === '1'
  const setAdding = (open: boolean) => set({ new: open ? '1' : null }, false)

  const list = useGet<Paginated<Expense>>('/expenses/', { month, building, category, page })
  const summary = useGet<Summary>('/expenses/summary/', { month, building })
  const max = Math.max(...(summary.data?.by_category.map((c) => c.total) ?? [1]))

  return (
    <>
      <PageHeader title="Expenses" description="Operating costs per building. Maintenance costs are added automatically when a request is completed."
        actions={<Button onClick={() => setAdding(true)}><Plus /> Add expense</Button>} />
      <FilterBar>
        <Input type="month" value={month} onChange={(e) => set({ month: e.target.value })} className="bg-card sm:w-44" aria-label="Month" />
        <BuildingSelect value={building} onChange={(v) => set({ building: v })} className="sm:w-60" />
        <NativeSelect value={category} onChange={(e) => set({ category: e.target.value })} className="sm:w-44" aria-label="Category">
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
        </NativeSelect>
      </FilterBar>

      <div className="grid gap-6 xl:grid-cols-[320px_1fr]">
        <Panel title="By category" className="h-fit">
          {!summary.data ? <LoadingBlock rows={4} /> : (
            <>
              <p className="text-xs text-muted-foreground">Total for the month</p>
              <p className="mb-4 text-2xl font-semibold tabular-nums text-foreground">{money(summary.data.total)}</p>
              <ul className="space-y-3">
                {summary.data.by_category.map((c) => (
                  <li key={c.category}>
                    <button className="w-full text-left" onClick={() => set({ category: category === c.category ? '' : c.category })}>
                      <div className="flex justify-between text-sm"><span className="text-foreground">{titleCase(c.category)}</span>
                        <span className="tabular-nums">{money(c.total)}</span></div>
                      <div className="mt-1 h-1.5 rounded-full bg-muted">
                        <div className="h-1.5 rounded-full bg-steel" style={{ width: `${(c.total / max) * 100}%` }} />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        <DataTable
          tableId="expenses" label="expenses" columns={EXPENSE_COLUMNS} rowKey={(x) => x.id}
          title={`Expenses · ${new Date(`${month}-01`).toLocaleString('en-GB', { month: 'long', year: 'numeric' })}`}
          data={list.data} error={list.error} isFetching={list.isFetching} onPage={(p) => set({ page: p }, false)}
          emptyTitle="No expenses" emptyDescription="Nothing recorded for this filter."
        />
      </div>

      <AddExpenseDialog open={adding} onOpenChange={setAdding} />
    </>
  )
}

const expenseSchema = z.object({
  building: z.string().min(1, 'Choose a building'),
  category: z.enum(CATEGORIES),
  amount: amountString(),
  date: z.string().min(1, 'Date is required').refine((v) => v <= isoDate(), 'Date cannot be in the future'),
  description: z.string().trim().min(3, 'Add a short description'),
})
type ExpenseForm = z.infer<typeof expenseSchema>

function AddExpenseDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { user } = useAuth()
  const form = useForm<ExpenseForm>({ resolver: zodResolver(expenseSchema) })
  useEffect(() => {
    if (open) form.reset({ building: String(user?.buildings[0]?.id ?? ''), category: 'UTILITIES', amount: '', date: isoDate(), description: '' })
  }, [open, user, form])
  const write = useWrite<object>('post', '/expenses/', { success: 'Expense recorded', onSuccess: () => onOpenChange(false) })
  const e = form.formState.errors
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <form noValidate className="grid gap-6"
          onSubmit={form.handleSubmit((v) => write.mutateAsync({ ...v, building: Number(v.building) }).catch((err) => applyServerErrors(form, err)))}>
          <DialogHeader><DialogTitle className="text-foreground">Add expense</DialogTitle></DialogHeader>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <Field label="Building" error={e.building?.message} className="sm:col-span-2">
              <NativeSelect className="w-full" {...form.register('building')}>
                {user?.buildings.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Category">
              <NativeSelect className="w-full" {...form.register('category')}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Amount (AED)" error={e.amount?.message}>
              <Input inputMode="decimal" aria-invalid={!!e.amount} {...form.register('amount')} />
            </Field>
            <Field label="Date" error={e.date?.message}>
              <Input type="date" max={isoDate()} {...form.register('date')} />
            </Field>
            <Field label="Description" error={e.description?.message} className="sm:col-span-2">
              <Input aria-invalid={!!e.description} placeholder="e.g. DEWA bill, lift service" {...form.register('description')} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={write.isPending}>{write.isPending && <Loader2 className="animate-spin" />} Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
