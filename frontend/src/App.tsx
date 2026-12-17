import { Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { AppLayout } from '@/components/AppLayout'
import { ActivityPage } from '@/pages/ActivityPage'
import { AgreementDetailPage } from '@/pages/AgreementDetailPage'
import { AgreementsPage } from '@/pages/AgreementsPage'
import { AssignmentsPage } from '@/pages/AssignmentsPage'
import { BuildingDetailPage } from '@/pages/BuildingDetailPage'
import { BuildingsPage } from '@/pages/BuildingsPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { ExpensesPage } from '@/pages/ExpensesPage'
import { FinancePage } from '@/pages/FinancePage'
import { LoginPage } from '@/pages/LoginPage'
import { MaintenancePage } from '@/pages/MaintenancePage'
import { OnboardingPage } from '@/pages/OnboardingPage'
import { PaymentsPage } from '@/pages/PaymentsPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { ReviewsPage } from '@/pages/ReviewsPage'
import { TenantDetailPage } from '@/pages/TenantDetailPage'
import { TenantsPage } from '@/pages/TenantsPage'

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth()
  const location = useLocation()
  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center text-muted-foreground">
        <Loader2 className="size-6 animate-spin" />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return children
}

/** Hides owner pages in the UI. The API enforces it anyway (IsOwner → 403). */
function OwnerOnly({ children }: { children: ReactNode }) {
  const { isOwner } = useAuth()
  return isOwner ? children : <Navigate to="/dashboard" replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/buildings" element={<BuildingsPage />} />
        <Route path="/buildings/:id" element={<BuildingDetailPage />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="/tenants" element={<TenantsPage />} />
        <Route path="/tenants/:id" element={<TenantDetailPage />} />
        <Route path="/agreements" element={<AgreementsPage />} />
        <Route path="/agreements/:id" element={<AgreementDetailPage />} />
        <Route path="/payments" element={<PaymentsPage />} />
        <Route path="/maintenance" element={<MaintenancePage />} />
        <Route path="/expenses" element={<ExpensesPage />} />
        <Route path="/finance" element={<FinancePage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/assignments" element={<OwnerOnly><AssignmentsPage /></OwnerOnly>} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  )
}
