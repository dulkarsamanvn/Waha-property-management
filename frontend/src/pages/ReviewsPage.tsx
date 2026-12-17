import { zodResolver } from '@hookform/resolvers/zod'
import { Check, Loader2, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { useAuth } from '@/auth/AuthProvider'
import { bindSelect } from '@/components/SearchSelect'
import { EmptyState, ErrorState, Field, LoadingBlock, NativeSelect, PageHeader, Pager, Panel, Pill, StatePill } from '@/components/common'
import { applyServerErrors } from '@/components/dialogs'
import { FilterBar, Tabs } from '@/components/filters'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatDateTime, money, titleCase } from '@/lib/format'
import { useGet, useWrite } from '@/lib/queries'
import type { Paginated, ReviewRequest } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'

export function ReviewsPage() {
  const { isOwner } = useAuth()
  const { get, set, page } = useUrlParams()
  const status = get('status', 'PENDING')
  // ?new=1 opens the form (used by the dashboard's quick actions)
  const creating = get('new') === '1'
  const setCreating = (open: boolean) => set({ new: open ? '1' : null }, false)
  const [responding, setResponding] = useState<{ item: ReviewRequest; decision: string } | null>(null)
  const { data, error } = useGet<Paginated<ReviewRequest>>('/review-requests/', { status: status === 'ALL' ? '' : status, page })

  return (
    <>
      <PageHeader title="Review requests"
        description={isOwner ? 'Approvals, reports and issues your managers have submitted for your decision.'
          : 'Send approvals, reports or issues to the owner and track the answer.'}
        actions={!isOwner && <Button onClick={() => setCreating(true)}><Plus /> Submit for review</Button>} />
      <FilterBar>
        <Tabs value={status} onChange={(v) => set({ status: v })} tabs={[
          { value: 'PENDING', label: 'Pending' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' },
          { value: 'ACKNOWLEDGED', label: 'Acknowledged' }, { value: 'ALL', label: 'All' },
        ]} />
      </FilterBar>

      <Panel bodyClassName="p-0">
        {error ? <div className="p-4"><ErrorState error={error} /></div> : !data ? <div className="p-4"><LoadingBlock /></div>
          : data.results.length === 0 ? <EmptyState title="Nothing here" description={status === 'PENDING' ? 'No requests are waiting.' : undefined} /> : (
            <ul className="divide-y">
              {data.results.map((r) => (
                <li key={r.id} className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatePill value={r.status} />
                      <Pill className="bg-muted">{titleCase(r.kind)}</Pill>
                      <Pill className="bg-secondary">{r.building_code}</Pill>
                      {r.amount != null && <span className="text-sm font-semibold tabular-nums text-foreground">{money(r.amount)}</span>}
                    </div>
                    <p className="mt-1.5 font-semibold text-foreground">{r.title}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{r.message}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Submitted by {r.submitted_by_name} · {formatDateTime(r.created_at)}</p>
                    {r.status !== 'PENDING' && (
                      <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-sm">
                        <b>{r.reviewed_by_name}</b> · {formatDateTime(r.reviewed_at)}{r.owner_comment && <>: “{r.owner_comment}”</>}
                      </p>
                    )}
                  </div>
                  {isOwner && r.status === 'PENDING' && (
                    <div className="flex shrink-0 gap-1.5">
                      {r.kind === 'APPROVAL' ? (
                        <>
                          <Button size="sm" onClick={() => setResponding({ item: r, decision: 'APPROVED' })}><Check /> Approve</Button>
                          <Button size="sm" variant="destructive" onClick={() => setResponding({ item: r, decision: 'REJECTED' })}><X /> Reject</Button>
                        </>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setResponding({ item: r, decision: 'ACKNOWLEDGED' })}>Acknowledge</Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        {data && <div className="px-4 pb-3"><Pager page={data.page} totalPages={data.total_pages} count={data.count} label="requests"
          onPage={(p) => set({ page: p }, false)} /></div>}
      </Panel>

      <SubmitDialog open={creating} onOpenChange={setCreating} />
      {responding && <RespondDialog {...responding} onClose={() => setResponding(null)} />}
    </>
  )
}

function RespondDialog({ item, decision, onClose }: { item: ReviewRequest; decision: string; onClose: () => void }) {
  const [comment, setComment] = useState('')
  const write = useWrite<object>('post', `/review-requests/${item.id}/respond/`, {
    success: `Marked as ${decision.toLowerCase()}`, onSuccess: onClose,
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-foreground">{titleCase(decision)}: {item.title}</DialogTitle>
          <DialogDescription>{item.building_code} · {item.submitted_by_name}</DialogDescription>
        </DialogHeader>
        <Field label="Comment for the manager (optional)">
          <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)}
            className="w-full rounded-lg border border-input bg-card px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={write.isPending} variant={decision === 'REJECTED' ? 'destructive' : 'default'}
            onClick={() => write.mutate({ status: decision, owner_comment: comment })}>
            {write.isPending && <Loader2 className="animate-spin" />} Confirm
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const submitSchema = z.object({
  building: z.string().min(1, 'Choose a building'),
  kind: z.enum(['APPROVAL', 'REPORT', 'ISSUE']),
  title: z.string().trim().min(5, 'Give it a clear title'),
  message: z.string().trim().min(10, 'Add some detail (at least 10 characters)'),
  amount: z.string().optional().refine((v) => !v || Number(v) > 0, 'Must be more than 0'),
})
type SubmitForm = z.infer<typeof submitSchema>

function SubmitDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { user } = useAuth()
  const form = useForm<SubmitForm>({ resolver: zodResolver(submitSchema) })
  useEffect(() => {
    if (open) form.reset({ building: String(user?.buildings[0]?.id ?? ''), kind: 'APPROVAL', title: '', message: '', amount: '' })
  }, [open, user, form])
  const write = useWrite<object>('post', '/review-requests/', { success: 'Sent to the owner for review', onSuccess: () => onOpenChange(false) })
  const e = form.formState.errors
  const kind = form.watch('kind')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <form noValidate className="grid gap-6" onSubmit={form.handleSubmit((v) => write.mutateAsync({
          ...v, building: Number(v.building), amount: v.amount || null,
        }).catch((err) => applyServerErrors(form, err)))}>
          <DialogHeader><DialogTitle className="text-foreground">Submit for management review</DialogTitle></DialogHeader>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <Field label="Building" error={e.building?.message}>
              <NativeSelect className="w-full" {...bindSelect(form, 'building')}>
                {user?.buildings.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Type">
              <NativeSelect className="w-full" {...bindSelect(form, 'kind')}>
                <option value="APPROVAL">Approval request</option><option value="REPORT">Report</option><option value="ISSUE">Issue / escalation</option>
              </NativeSelect>
            </Field>
            <Field label="Title" error={e.title?.message} className="sm:col-span-2">
              <Input aria-invalid={!!e.title} placeholder="e.g. Replace rooftop chiller pump" {...form.register('title')} />
            </Field>
            <Field label="Details" error={e.message?.message} className="sm:col-span-2">
              <textarea rows={4} className="w-full rounded-lg border border-input bg-card px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                {...form.register('message')} />
            </Field>
            {kind === 'APPROVAL' && (
              <Field label="Amount (AED, optional)" error={e.amount?.message}>
                <Input inputMode="decimal" {...form.register('amount')} />
              </Field>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={write.isPending}>{write.isPending && <Loader2 className="animate-spin" />} Submit</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
