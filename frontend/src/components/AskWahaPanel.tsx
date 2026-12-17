import { ArrowUp, Database, Loader2, Maximize2, Minimize2, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { api, errorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'

interface Lookup { tool: string; label: string; error: boolean }
interface Turn { role: 'user' | 'assistant'; content: string; lookups?: Lookup[] }

const OWNER_PROMPTS = [
  'Which buildings are underperforming, and why?',
  'Who owes more than two months of rent?',
  'Compare the managers this month.',
  'Which leases end in the next 30 days?',
]
const MANAGER_PROMPTS = [
  'Who in my buildings owes more than AED 10,000?',
  'Which urgent maintenance jobs are still open?',
  'How much did we collect this month compared with last month?',
  'Which leases end in the next 30 days?',
]
const MAX_TURNS = 20 // the API accepts the last 20 messages

/** Markdown from the model, styled to match the app. Raw HTML is not rendered. */
const MD: Components = {
  p: ({ children }) => <p className="leading-relaxed [&:not(:first-child)]:mt-2">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  ul: ({ children }) => <ul className="mt-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mt-2 list-decimal space-y-1 pl-5">{children}</ol>,
  h1: ({ children }) => <p className="mt-3 font-semibold text-foreground">{children}</p>,
  h2: ({ children }) => <p className="mt-3 font-semibold text-foreground">{children}</p>,
  h3: ({ children }) => <p className="mt-3 font-semibold text-foreground">{children}</p>,
  code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{children}</code>,
  a: ({ children }) => <span className="font-medium text-primary">{children}</span>, // no outbound links from model text
  table: ({ children }) => (
    <div className="mt-2 overflow-x-auto rounded-lg border">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
  th: ({ children }) => <th className="border-b px-2.5 py-1.5 text-left font-semibold whitespace-nowrap text-muted-foreground">{children}</th>,
  td: ({ children }) => <td className="border-b px-2.5 py-1.5 align-top tabular-nums">{children}</td>,
}

function storageKey(userId: number) {
  return `waha:ask:${userId}`
}

export function AskWahaPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { user, isOwner } = useAuth()
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [model, setModel] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(() => localStorage.getItem('waha:ask-expanded') === '1')
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  // the conversation lasts for this browser tab, per user
  useEffect(() => {
    if (!user) return
    try { setTurns(JSON.parse(sessionStorage.getItem(storageKey(user.id)) ?? '[]')) } catch { setTurns([]) }
  }, [user])
  useEffect(() => {
    if (user) sessionStorage.setItem(storageKey(user.id), JSON.stringify(turns))
  }, [turns, user])
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
  }, [turns, pending, error])
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 150)
  }, [open])

  const send = async (question: string, history: Turn[] = turns) => {
    const q = question.trim()
    if (!q || pending) return
    const next: Turn[] = [...history, { role: 'user', content: q }]
    setTurns(next)
    setDraft('')
    setError(null)
    setPending(true)
    try {
      const messages = next.slice(-MAX_TURNS).map(({ role, content }) => ({ role, content }))
      if (messages[0]?.role !== 'user') messages.shift()
      const { data } = await api.post<{ reply: string; lookups: Lookup[]; model?: string }>('/assistant/ask/', { messages })
      if (data.model) setModel(data.model)
      setTurns([...next, { role: 'assistant', content: data.reply, lookups: data.lookups }])
    } catch (err) {
      setError(errorMessage(err, 'Ask Waha could not answer. Please try again.'))
    } finally {
      setPending(false)
      input.current?.focus()
    }
  }

  const retry = () => {
    const lastUser = [...turns].reverse().find((t) => t.role === 'user')
    if (!lastUser) return
    send(lastUser.content, turns.slice(0, turns.lastIndexOf(lastUser)))
  }

  const prompts = isOwner ? OWNER_PROMPTS : MANAGER_PROMPTS

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* data-[side=right]: variants are needed to override the Sheet's default narrow width */}
      <SheetContent side="right" className={cn('gap-0 p-0 transition-[max-width] duration-200 data-[side=right]:w-full',
        expanded ? 'data-[side=right]:sm:max-w-[min(1100px,94vw)]' : 'data-[side=right]:sm:max-w-xl')}>
        {/* header */}
        <div className="flex items-center gap-3 border-b px-5 py-4 pr-14">
          <span className="grid size-9 place-items-center rounded-xl bg-primary/12 text-primary"><Sparkles className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-base font-semibold text-foreground">Ask Waha</SheetTitle>
            <SheetDescription className="text-xs">
              Answers from live data for {isOwner ? 'all your buildings' : 'your buildings only'}.
            </SheetDescription>
          </div>
          {turns.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => { setTurns([]); setError(null) }} disabled={pending}>
              <RotateCcw /> New chat
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" className="hidden sm:inline-flex"
            aria-label={expanded ? 'Collapse panel' : 'Expand panel'} title={expanded ? 'Collapse' : 'Expand'}
            onClick={() => setExpanded((e) => { localStorage.setItem('waha:ask-expanded', e ? '0' : '1'); return !e })}>
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Button>
        </div>

        {/* conversation */}
        <div ref={scroller} className="flex-1 overflow-y-auto px-5 py-5" aria-live="polite">
          <div className="mx-auto max-w-4xl space-y-5">
          {turns.length === 0 && !pending && (
            <div className="flex flex-col items-center pt-6 text-center">
              <span className="grid size-12 place-items-center rounded-2xl bg-primary/12 text-primary"><Sparkles className="size-6" /></span>
              <p className="mt-4 font-semibold text-foreground">What would you like to know?</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Ask about rent, tenants, leases, maintenance or expenses in plain English.
              </p>
              <div className="mt-6 grid w-full gap-2">
                {prompts.map((p) => (
                  <button key={p} type="button" onClick={() => send(p)}
                    className="rounded-xl border bg-card px-4 py-3 text-left text-sm text-foreground transition-colors outline-none hover:border-primary/40 hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((t, i) => t.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground">{t.content}</p>
            </div>
          ) : (
            <div key={i} className="flex gap-3">
              <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary"><Sparkles className="size-4" /></span>
              <div className="min-w-0 flex-1 text-sm text-foreground">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>{t.content}</ReactMarkdown>
                {!!t.lookups?.length && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {t.lookups.map((l, j) => (
                      <span key={j} title={l.error ? 'This lookup was refused or failed' : 'Data looked up for this answer'}
                        className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                          l.error ? 'border-reserved/30 bg-reserved-bg text-reserved' : 'bg-muted/60 text-muted-foreground')}>
                        {l.error ? <TriangleAlert className="size-3" /> : <Database className="size-3" />} {l.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {pending && (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <span className="grid size-7 place-items-center rounded-lg bg-primary/12 text-primary"><Loader2 className="size-4 animate-spin" /></span>
              Looking that up…
            </div>
          )}
          {error && (
            <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={retry} className="shrink-0 font-medium underline-offset-2 hover:underline">Try again</button>
            </div>
          )}
          </div>
        </div>

        {/* composer */}
        <form className="border-t px-4 pt-3 pb-4" onSubmit={(e) => { e.preventDefault(); send(draft) }}>
          <div className="mx-auto flex max-w-4xl items-end gap-2 rounded-2xl border bg-card p-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
            <textarea ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} maxLength={2000}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(draft) } }}
              placeholder="Ask about your buildings…" aria-label="Your question"
              className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-muted-foreground [field-sizing:content]" />
            <Button type="submit" size="icon-sm" className="rounded-xl" disabled={pending || !draft.trim()} aria-label="Send">
              {pending ? <Loader2 className="animate-spin" /> : <ArrowUp />}
            </Button>
          </div>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            Read-only{model ? ` · ${model}` : ''}. AI can make mistakes: check important figures in the app.
          </p>
        </form>
      </SheetContent>
    </Sheet>
  )
}
