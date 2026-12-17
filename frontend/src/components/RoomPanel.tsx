import { CalendarClock, FileText, Phone, UserPlus, Wallet, Wrench } from 'lucide-react'
import { useState } from 'react'

import { ErrorState, LinkButton, LoadingBlock, Pill, StatePill, StatusBadge } from '@/components/common'
import {
  CheckoutDialog, NewMaintenanceDialog, RecordPaymentDialog, ReminderButton, RenewDialog,
} from '@/components/dialogs'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { formatDate, money, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { RoomDetail } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Side panel for one room: tenant, agreement, balance, and the actions a manager needs. */
export function RoomPanel({ roomId, onClose }: { roomId: string | null; onClose: () => void }) {
  const { data, error, isLoading } = useGet<RoomDetail>(roomId ? `/rooms/${roomId}/` : null)
  const [dialog, setDialog] = useState<'pay' | 'renew' | 'checkout' | 'maint' | null>(null)
  const ag = data?.agreement
  const bookable = data && (data.status === 'AVAILABLE' || data.status === 'RESERVED')

  return (
    <>
      <Sheet open={!!roomId} onOpenChange={(o) => { if (!o) onClose() }}>
        <SheetContent side="right" className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          {error ? <div className="p-4"><ErrorState error={error} /></div> : isLoading || !data ? (
            <div className="p-4"><LoadingBlock rows={8} /></div>
          ) : (
            <>
              <SheetHeader className="border-b">
                <div className="flex items-center gap-2"><StatusBadge status={data.status} /><Pill className="bg-muted">{data.room_type}</Pill></div>
                <SheetTitle className="text-xl text-foreground">Room {data.number}</SheetTitle>
                <SheetDescription>{data.building_code} {data.building_name} · Floor {data.floor} · {money(data.monthly_rent)} / month</SheetDescription>
              </SheetHeader>

              <div className="space-y-5 px-4 pb-6">
                {ag && data.tenant ? (
                  <>
                    <section>
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tenant</h3>
                      <p className="font-semibold text-foreground">{data.tenant.full_name}</p>
                      <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Phone className="size-3.5" /> {data.tenant.phone}</p>
                      <p className="text-sm text-muted-foreground">{data.tenant.email} · {data.tenant.nationality}</p>
                    </section>

                    <section className={cn('rounded-xl border p-4', ag.balance > 0 ? 'border-maintenance/30 bg-maintenance-bg/60' : 'bg-available-bg/60 border-available/20')}>
                      <p className="text-xs font-medium text-muted-foreground">Balance due today</p>
                      <p className={cn('text-2xl font-semibold tabular-nums', ag.balance > 0 ? 'text-maintenance' : 'text-available')}>{money(ag.balance)}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => setDialog('pay')}><Wallet /> Record payment</Button>
                        {ag.balance > 0 && <ReminderButton agreementId={ag.id} />}
                      </div>
                    </section>

                    <section>
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Agreement</h3>
                      <dl className="grid grid-cols-2 gap-y-2 text-sm">
                        <dt className="text-muted-foreground">Term</dt><dd>{formatDate(ag.start_date)} – {formatDate(ag.end_date)}</dd>
                        <dt className="text-muted-foreground">Rent</dt><dd>{money(ag.rent_amount)} · {titleCase(ag.frequency)}</dd>
                        <dt className="text-muted-foreground">Deposit</dt><dd>{money(ag.deposit)}</dd>
                      </dl>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <LinkButton to={`/agreements/${ag.id}`} variant="outline" size="sm"><FileText /> Charges & payments</LinkButton>
                        <Button variant="outline" size="sm" onClick={() => setDialog('renew')}><CalendarClock /> Renew</Button>
                        <Button variant="destructive" size="sm" onClick={() => setDialog('checkout')}>Check out</Button>
                      </div>
                    </section>

                    {data.payments && data.payments.length > 0 && (
                      <section>
                        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recent payments</h3>
                        <ul className="divide-y rounded-lg border text-sm">
                          {data.payments.slice(0, 5).map((p) => (
                            <li key={p.id} className="flex justify-between px-3 py-2">
                              <span>{formatDate(p.paid_on)} · {titleCase(p.method)}</span>
                              <span className="font-medium tabular-nums">{money(p.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </>
                ) : (
                  <section className="rounded-xl border border-dashed p-4 text-center">
                    <p className="text-sm text-muted-foreground">
                      {data.status === 'MAINTENANCE' ? 'This room is under maintenance and cannot be let until the work is completed.'
                        : 'No tenant. This room can be let now.'}
                    </p>
                    {bookable && (
                      <LinkButton to={`/onboarding?room=${data.id}&building=${data.building}`} className="mt-3"><UserPlus /> Onboard a tenant</LinkButton>
                    )}
                  </section>
                )}

                <section>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Maintenance</h3>
                    <Button variant="ghost" size="xs" onClick={() => setDialog('maint')}><Wrench /> New request</Button>
                  </div>
                  {data.maintenance.length === 0 ? <p className="text-sm text-muted-foreground">No maintenance history.</p> : (
                    <ul className="divide-y rounded-lg border text-sm">
                      {data.maintenance.map((m) => (
                        <li key={m.id} className="px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-foreground">{m.description}</span>
                            <StatePill value={m.status} />
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {formatDate(m.created_at)} · {titleCase(m.priority)}{m.assignee ? ` · ${m.assignee}` : ''}
                            {m.actual_cost != null ? ` · ${money(m.actual_cost)}` : ''}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <LinkButton to={`/maintenance?building=${data.building}`} variant="link" size="xs" className="px-0">Open maintenance list</LinkButton>
                </section>

                {data.history.length > 0 && (
                  <section>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Previous tenants</h3>
                    <ul className="space-y-1 text-sm text-muted-foreground">
                      {data.history.map((h) => <li key={h.id}>{h.tenant_name} · {formatDate(h.start_date)} – {formatDate(h.end_date)}</li>)}
                    </ul>
                  </section>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {ag && data?.tenant && (
        <>
          <RecordPaymentDialog open={dialog === 'pay'} onOpenChange={(o) => setDialog(o ? 'pay' : null)}
            agreementId={ag.id} tenantName={data.tenant.full_name} balance={ag.balance} />
          <RenewDialog open={dialog === 'renew'} onOpenChange={(o) => setDialog(o ? 'renew' : null)} agreement={ag} />
          <CheckoutDialog open={dialog === 'checkout'} onOpenChange={(o) => setDialog(o ? 'checkout' : null)} agreement={ag} />
        </>
      )}
      {data && (
        <NewMaintenanceDialog open={dialog === 'maint'} onOpenChange={(o) => setDialog(o ? 'maint' : null)} buildings={[]}
          preset={{ building: data.building, room: data.id, roomNumber: data.number }} />
      )}
    </>
  )
}
