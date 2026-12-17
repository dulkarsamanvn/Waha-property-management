import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2, Plus } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { useAuth } from '@/auth/AuthProvider'
import { EmptyState, ErrorState, Field, LoadingBlock, NativeSelect, PageHeader, Pager, Panel, Pill } from '@/components/common'
import { amountString, applyServerErrors } from '@/components/dialogs'
import { BuildingSelect, FilterBar } from '@/components/filters'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, isoDate, money, titleCase } from '@/lib/format'
import { useGet, useWrite } from '@/lib/queries'
import type { Expense, Paginated } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'

const CATEGORIES = ['MAINTENANCE', 'UTILITIES', 'CLEANING', 'SECURITY', 'SALARIES', 'OTHER'] as const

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

        <Panel bodyClassName="p-0">
          {list.error ? <div className="p-4"><ErrorState error={list.error} /></div> : !list.data ? <div className="p-4"><LoadingBlock /></div>
            : list.data.results.length === 0 ? <EmptyState title="No expenses" description="Nothing recorded for this filter." /> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Date</TableHead>
                      <TableHead>Building</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="pr-4 text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.data.results.map((x) => (
                      <TableRow key={x.id}>
                        <TableCell className="pl-4">{formatDate(x.date)}</TableCell>
                        <TableCell>{x.building_code}</TableCell>
                        <TableCell><Pill className="bg-muted">{titleCase(x.category)}</Pill></TableCell>
                        <TableCell className="max-w-80">
                          <span className="line-clamp-1" title={x.description}>{x.description}</span>
                          {x.maintenance_request && <span className="text-xs text-muted-foreground">From maintenance #{x.maintenance_request}</span>}
                        </TableCell>
                        <TableCell className="pr-4 text-right font-medium tabular-nums">{money(x.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          {list.data && <div className="px-4 pb-3"><Pager page={list.data.page} totalPages={list.data.total_pages} count={list.data.count}
            label="expenses" onPage={(p) => set({ page: p }, false)} /></div>}
        </Panel>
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
      <DialogContent className="sm:max-w-md">
        <form noValidate className="grid gap-4"
          onSubmit={form.handleSubmit((v) => write.mutateAsync({ ...v, building: Number(v.building) }).catch((err) => applyServerErrors(form, err)))}>
          <DialogHeader><DialogTitle className="text-foreground">Add expense</DialogTitle></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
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
