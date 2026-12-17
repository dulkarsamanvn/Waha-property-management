import { zodResolver } from '@hookform/resolvers/zod'
import { Building2, CalendarDays, Loader2, Package, Plus, Receipt, ShieldCheck, Sparkles, UserRound, Users, Wrench, Zap } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { useAuth } from '@/auth/AuthProvider'
import { bindSelect } from '@/components/SearchSelect'
import { Field, KpiCard, NativeSelect, PageHeader, Pill, type Accent } from '@/components/common'
import { DataTable, IconText, type Column } from '@/components/DataTable'
import { amountString, applyServerErrors } from '@/components/dialogs'
import { BuildingSelect, FilterBar } from '@/components/filters'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatDate, isoDate, money, pct, titleCase } from '@/lib/format'
import { useGet, useWrite } from '@/lib/queries'
import type { Expense, Paginated } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'

const CATEGORIES = ['MAINTENANCE', 'UTILITIES', 'CLEANING', 'SECURITY', 'SALARIES', 'OTHER'] as const

const CATEGORY_STYLE: Record<(typeof CATEGORIES)[number], { accent: Accent; icon: ReactNode }> = {
  UTILITIES: { accent: 'steel', icon: <Zap /> },
  SECURITY: { accent: 'slate', icon: <ShieldCheck /> },
  CLEANING: { accent: 'green', icon: <Sparkles /> },
  MAINTENANCE: { accent: 'red', icon: <Wrench /> },
  SALARIES: { accent: 'copper', icon: <Users /> },
  OTHER: { accent: 'slate', icon: <Package /> },
}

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
  const monthLabel = new Date(`${month}-01`).toLocaleString('en-GB', { month: 'long', year: 'numeric' })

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

      {/* totals per category for the month; click a card to filter the table */}
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <KpiCard accent="copper" icon={<Receipt />} label="Total expenses" active={!category}
          value={summary.data ? money(summary.data.total) : '…'}
          sub={summary.data ? `${monthLabel} · all categories` : undefined}
          onClick={() => set({ category: '' })} />
        {CATEGORIES.map((c) => {
          const total = summary.data?.by_category.find((x) => x.category === c)?.total ?? 0
          const share = summary.data?.total ? (total / summary.data.total) * 100 : 0
          return (
            <KpiCard key={c} accent={CATEGORY_STYLE[c].accent} icon={CATEGORY_STYLE[c].icon} label={titleCase(c)}
              active={category === c} value={summary.data ? money(total) : '…'}
              sub={summary.data ? `${pct(share, 0)} of the month` : undefined}
              onClick={() => set({ category: category === c ? '' : c })} />
          )
        })}
      </div>

        <DataTable
          tableId="expenses" label="expenses" columns={EXPENSE_COLUMNS} rowKey={(x) => x.id}
          title={`${category ? titleCase(category) : 'All'} expenses · ${monthLabel}`}
          data={list.data} error={list.error} isFetching={list.isFetching} onPage={(p) => set({ page: p }, false)}
          emptyTitle="No expenses" emptyDescription="Nothing recorded for this filter."
        />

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
              <NativeSelect className="w-full" {...bindSelect(form, 'building')}>
                {user?.buildings.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Category">
              <NativeSelect className="w-full" {...bindSelect(form, 'category')}>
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
