import { CalendarDays, Flag, IdCard, Mail, Phone, UserPlus } from 'lucide-react'
import { Link } from 'react-router-dom'

import { LinkButton, PageHeader } from '@/components/common'
import { DataTable, IconText, type Column } from '@/components/DataTable'
import { formatDate } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { Paginated, Tenant } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'

const COLUMNS: Column<Tenant>[] = [
  {
    id: 'name', header: 'Name', hideable: false,
    cell: (t) => <Link to={`/tenants/${t.id}`} className="font-medium text-primary hover:underline">{t.full_name}</Link>,
  },
  { id: 'phone', header: 'Phone', cell: (t) => <IconText icon={<Phone />}>{t.phone}</IconText> },
  { id: 'email', header: 'Email', cell: (t) => <IconText icon={<Mail />} className="text-muted-foreground">{t.email || '—'}</IconText> },
  { id: 'id_number', header: 'ID number', defaultHidden: true, cell: (t) => <IconText icon={<IdCard />}>{t.id_number}</IconText> },
  { id: 'nationality', header: 'Nationality', cell: (t) => <IconText icon={<Flag />}>{t.nationality || '—'}</IconText> },
  { id: 'created', header: 'Registered', cell: (t) => <IconText icon={<CalendarDays />} className="text-muted-foreground">{formatDate(t.created_at)}</IconText> },
]

export function TenantsPage() {
  const { get, set, page } = useUrlParams()
  const search = get('search')
  const { data, error, isFetching } = useGet<Paginated<Tenant>>('/tenants/', { search, page })
  return (
    <>
      <PageHeader title="Tenants" description="Everyone with an agreement in your buildings."
        actions={<LinkButton to="/onboarding"><UserPlus /> New tenant</LinkButton>} />
      <DataTable
        tableId="tenants" title="All tenants" label="tenants" columns={COLUMNS} rowKey={(t) => t.id}
        data={data} error={error} isFetching={isFetching} onPage={(p) => set({ page: p }, false)}
        search={{ value: search, onChange: (v) => set({ search: v }), placeholder: 'Search by name, phone, email or ID' }}
        emptyTitle="No tenants found"
      />
    </>
  )
}
