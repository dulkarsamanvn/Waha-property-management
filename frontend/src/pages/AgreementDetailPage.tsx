import { ArrowLeft, CalendarClock, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { RefreshButton, ErrorState, LoadingBlock, Panel, Pill, Stat, StatePill } from '@/components/common'
import { CheckoutDialog, RecordPaymentDialog, ReminderButton, RenewDialog } from '@/components/dialogs'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, isoDate, money, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { AgreementDetail, RentCharge } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Payments are applied to the oldest charge first; returns each charge's state. */
function allocate(charges: RentCharge[], paidTotal: number) {
  let remaining = paidTotal
  const today = isoDate()
  return charges.map((c) => {
    const paid = Math.min(remaining, c.amount)
    remaining -= paid
    const state = paid >= c.amount ? 'PAID' : c.due_date > today ? 'UPCOMING' : paid > 0 ? 'PART_PAID' : 'OVERDUE'
    return { ...c, paid, state }
  })
}

const STATE_CLASS: Record<string, string> = {
  PAID: 'bg-available-bg text-available border-available/25',
  PART_PAID: 'bg-reserved-bg text-reserved border-reserved/25',
  OVERDUE: 'bg-maintenance-bg text-maintenance border-maintenance/25',
  UPCOMING: 'bg-muted text-muted-foreground',
}

export function AgreementDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, error, isLoading, refetch } = useGet<AgreementDetail>(`/agreements/${id}/`)
  const [dialog, setDialog] = useState<'pay' | 'renew' | 'checkout' | null>(null)

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (isLoading || !data) return <LoadingBlock rows={10} />

  const paidTotal = data.payments.reduce((s, p) => s + p.amount, 0)
  const rows = allocate(data.charges, paidTotal)
  const active = data.status === 'ACTIVE'

  return (
    <>
      <button type="button" onClick={() => navigate(-1)}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back
      </button>

      <div className="mb-6 rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2"><StatePill value={data.status} />
              {data.renewed_from && <Link to={`/agreements/${data.renewed_from}`}><Pill className="bg-muted hover:underline">Renewal of #{data.renewed_from}</Pill></Link>}</div>
            <h1 className="mt-1 text-2xl font-semibold text-foreground">{data.tenant_name}</h1>
            <p className="text-sm text-muted-foreground">
              <Link to={`/buildings/${data.building}?room=${data.room}`} className="text-primary hover:underline">{data.building_code} · Room {data.room_number}</Link>
              {' · '}{data.tenant_detail.phone} · {data.tenant_detail.email || 'no email'} ·{' '}
              <Link to={`/tenants/${data.tenant}`} className="hover:underline">tenant profile</Link>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <RefreshButton />
            {data.balance > 0 && <ReminderButton agreementId={data.id} />}
            <Button onClick={() => setDialog('pay')}><Wallet /> Record payment</Button>
            {active && <Button variant="outline" onClick={() => setDialog('renew')}><CalendarClock /> Renew</Button>}
            {active && <Button variant="destructive" onClick={() => setDialog('checkout')}>Check out</Button>}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Balance due" value={<span className={data.balance > 0 ? 'text-maintenance' : 'text-available'}>{money(data.balance)}</span>} />
          <Stat label="Days overdue" value={data.days_overdue > 0 ? `${data.days_overdue} days` : '—'} />
          <Stat label="Term" value={`${formatDate(data.start_date)} – ${formatDate(data.end_date)}`} className="col-span-2" />
          <Stat label="Rent" value={`${money(data.rent_amount)} · ${titleCase(data.frequency)}`} />
          <Stat label="Deposit held" value={money(data.deposit)} />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Panel title="Rent schedule" bodyClassName="p-0"
          action={<span className="text-xs text-muted-foreground">Payments are applied to the oldest charge first</span>}>
          <div className="max-h-[520px] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Due date</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="pr-4">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow key={c.id} className={cn(c.state === 'UPCOMING' && 'text-muted-foreground')}>
                    <TableCell className="pl-4">{formatDate(c.due_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(c.amount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(c.paid)}</TableCell>
                    <TableCell className="pr-4"><Pill className={STATE_CLASS[c.state]}>{titleCase(c.state)}</Pill></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Panel>

        <Panel title={`Payments (${data.payments.length})`} bodyClassName="p-0"
          action={<span className="text-xs font-medium text-foreground">Total {money(paidTotal)}</span>}>
          {data.payments.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No payments recorded yet.</p> : (
            <ul className="max-h-[520px] divide-y overflow-auto">
              {data.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <div>
                    <p className="font-medium text-foreground">{formatDate(p.paid_on)} · {titleCase(p.method)}</p>
                    <p className="text-xs text-muted-foreground">{p.reference || 'No reference'} · by {p.recorded_by_name}</p>
                  </div>
                  <span className="font-semibold tabular-nums">{money(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <RecordPaymentDialog open={dialog === 'pay'} onOpenChange={(o) => setDialog(o ? 'pay' : null)} agreementId={data.id}
        tenantName={data.tenant_name} balance={data.balance} />
      <RenewDialog open={dialog === 'renew'} onOpenChange={(o) => setDialog(o ? 'renew' : null)} agreement={data}
        onDone={(newId) => navigate(`/agreements/${newId}`)} />
      <CheckoutDialog open={dialog === 'checkout'} onOpenChange={(o) => setDialog(o ? 'checkout' : null)} agreement={data} />
    </>
  )
}
