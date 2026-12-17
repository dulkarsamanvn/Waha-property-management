import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useAuth } from '@/auth/AuthProvider'
import { NativeSelect } from '@/components/common'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/** Building filter: owner sees all 9, a manager sees only their own (the API enforces the same). */
export function BuildingSelect({ value, onChange, className, allLabel = 'All my buildings' }: {
  value: string
  onChange: (v: string) => void
  className?: string
  allLabel?: string
}) {
  const { user, isOwner } = useAuth()
  return (
    <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} className={className} aria-label="Building">
      <option value="">{isOwner ? 'All buildings' : allLabel}</option>
      {user?.buildings.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
    </NativeSelect>
  )
}

/** Search box that waits 300 ms after typing before updating the filter. */
export function SearchInput({ value, onChange, placeholder, className }: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  className?: string
}) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  useEffect(() => {
    const t = setTimeout(() => { if (text !== value) onChange(text) }, 300)
    return () => clearTimeout(t)
  }, [text]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="bg-card pl-8" aria-label={placeholder} />
    </div>
  )
}

export function Tabs({ value, onChange, tabs }: {
  value: string
  onChange: (v: string) => void
  tabs: { value: string; label: string; count?: number }[]
}) {
  return (
    <div className="inline-flex rounded-lg border bg-card p-1" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
          className={cn('rounded-md px-3 py-1.5 text-sm font-medium transition',
            value === t.value ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}>
          {t.label}{t.count !== undefined && <span className="ml-1.5 tabular-nums opacity-75">{t.count.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  )
}

export function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">{children}</div>
}
