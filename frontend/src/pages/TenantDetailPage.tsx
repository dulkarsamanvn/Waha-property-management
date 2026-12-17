import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import { RefreshButton, ErrorState, LoadingBlock, Panel, Stat, StatePill } from '@/components/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, money, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { Agreement, Tenant } from '@/lib/types'
import { cn } from '@/lib/utils'

export function TenantDetailPage() {
  const { id } = useParams()
  const { data, error, isLoading } = useGet<Tenant & { agreements: Agreement[] }>(`/tenants/${id}/`)
  if (error) return <ErrorState error={error} />
  if (isLoading || !data) return <LoadingBlock rows={8} />
  const owed = data.agreements.reduce((s, a) => s + Math.max(a.balance, 0), 0)
  return (
    <>
      <Link to="/tenants" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Tenants
      </Link>
      <div className="mb-6 rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold text-foreground">{data.full_name}</h1>
          <RefreshButton />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Stat label="Phone" value={data.phone} />
          <Stat label="Email" value={data.email || '—'} />
          <Stat label="ID number" value={data.id_number} />
          <Stat label="Nationality" value={data.nationality || '—'} />
          <Stat label="Total owed" value={<span className={owed > 0 ? 'text-maintenance' : ''}>{money(owed)}</span>} />
        </div>
      </div>
      <Panel title="Agreements" bodyClassName="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Room</TableHead>
              <TableHead>Term</TableHead>
              <TableHead className="text-right">Rent</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead className="pr-4">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.agreements.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="pl-4"><Link to={`/agreements/${a.id}`} className="font-medium text-primary hover:underline">{a.building_code} · {a.room_number}</Link></TableCell>
                <TableCell>{formatDate(a.start_date)} – {formatDate(a.end_date)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(a.rent_amount)} · {titleCase(a.frequency)}</TableCell>
                <TableCell className={cn('text-right tabular-nums', a.balance > 0 && 'font-semibold text-maintenance')}>{money(a.balance)}</TableCell>
                <TableCell className="pr-4"><StatePill value={a.status} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </>
  )
}
