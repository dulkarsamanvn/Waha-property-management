import { useEffect, useState } from 'react'

const API = import.meta.env.VITE_API_URL

export default function App() {
  const [status, setStatus] = useState('checking…')

  useEffect(() => {
    fetch(`${API}/health/`)
      .then((r) => r.json())
      .then((d) => setStatus(d.status))
      .catch(() => setStatus('unreachable'))
  }, [])

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="rounded-xl border bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold">Waha Residences ERP</h1>
        <p className="mt-2 text-slate-600">
          API status: <span className="font-mono">{status}</span>
        </p>
      </div>
    </main>
  )
}
