import { UserPlus } from 'lucide-react'
import { Link } from 'react-router-dom'

import { EmptyState, ErrorState, LinkButton, LoadingBlock, PageHeader, Pager, Panel } from '@/components/common'
import { FilterBar, SearchInput } from '@/components/filters'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { Paginated, Tenant } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'

export function TenantsPage() {
  const { get, set, page } = useUrlParams()
  const search = get('search')
  const { data, error } = useGet<Paginated<Tenant>>('/tenants/', { search, page })
  return (
    <>
      <PageHeader title="Tenants" description="Everyone with an agreement in your buildings."
        actions={<LinkButton to="/onboarding"><UserPlus /> New tenant</LinkButton>} />
      <FilterBar>
        <SearchInput value={search} onChange={(v) => set({ search: v })} placeholder="Name, phone, email or ID" className="sm:w-80" />
      </FilterBar>
      <Panel bodyClassName="p-0">
        {error ? <div className="p-4"><ErrorState error={error} /></div> : !data ? <div className="p-4"><LoadingBlock /></div>
          : data.results.length === 0 ? <EmptyState title="No tenants found" /> : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Name</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Nationality</TableHead>
                    <TableHead className="pr-4">Registered</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.results.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="pl-4"><Link to={`/tenants/${t.id}`} className="font-medium text-primary hover:underline">{t.full_name}</Link></TableCell>
                      <TableCell>{t.phone}</TableCell>
                      <TableCell className="text-muted-foreground">{t.email || '—'}</TableCell>
                      <TableCell>{t.nationality || '—'}</TableCell>
                      <TableCell className="pr-4 text-muted-foreground">{formatDate(t.created_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        {data && <div className="px-4 pb-3"><Pager page={data.page} totalPages={data.total_pages} count={data.count} label="tenants"
          onPage={(p) => set({ page: p }, false)} /></div>}
      </Panel>
    </>
  )
}
