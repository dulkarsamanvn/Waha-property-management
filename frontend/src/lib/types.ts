export type Role = 'OWNER' | 'MANAGER'
export type RoomStatus = 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE'
export type Frequency = 'MONTHLY' | 'QUARTERLY' | 'YEARLY'
export type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD'
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'
export type MaintenanceStatus = 'OPEN' | 'IN_PROGRESS' | 'DONE'

export interface Paginated<T> {
  count: number
  page: number
  total_pages: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface BuildingRef {
  id: number
  code: string
  name: string
}

export interface User {
  id: number
  email: string
  name: string
  role: Role
  buildings: BuildingRef[]
}

export interface BuildingStats {
  id: number
  code: string
  name: string
  area: string
  floors: number
  manager: number | null
  manager_name: string | null
  total_rooms: number
  occupied_rooms: number
  vacant_rooms: number
  reserved_rooms: number
  maintenance_rooms: number
  occupancy_rate: number
  expected_monthly_income: number
  due_this_month: number
  collected_this_month: number
  outstanding: number
  collection_rate: number
  due_last_90_days: number
  expenses_this_month: number
  operating_profit: number
  open_maintenance: number
  health_score: number
}

export interface FloorSummary {
  floor: number
  total: number
  available: number
  occupied: number
  reserved: number
  maintenance: number
}

export interface BuildingDetail extends BuildingStats {
  floor_summary: FloorSummary[]
}

export interface Room {
  id: number
  building: number
  building_code: string
  number: string
  floor: number
  room_type: string
  monthly_rent: number
  status: RoomStatus
  tenant_name: string | null
  agreement_id: number | null
  agreement_end: string | null
}

export interface Tenant {
  id: number
  full_name: string
  phone: string
  email: string
  id_number: string
  nationality: string
  created_at: string
}

export interface Agreement {
  id: number
  tenant: number
  tenant_name: string
  tenant_phone: string
  room: number
  room_number: string
  building: number
  building_code: string
  start_date: string
  end_date: string
  rent_amount: number
  frequency: Frequency
  deposit: number
  status: 'ACTIVE' | 'ENDED'
  renewed_from: number | null
  balance: number
  created_at: string
}

export interface RentCharge {
  id: number
  due_date: string
  amount: number
}

export interface Payment {
  id: number
  agreement: number
  amount: number
  paid_on: string
  method: PaymentMethod
  reference: string
  recorded_by_name: string
  tenant_name: string
  room_number: string
  building_code: string
  created_at: string
}

export interface AgreementDetail extends Agreement {
  tenant_detail: Tenant
  charges: RentCharge[]
  payments: Payment[]
  oldest_unpaid_due: string | null
  days_overdue: number
}

export interface OverdueRow extends Agreement {
  charged_to_date: number
  paid_to_date: number
  oldest_unpaid_due: string | null
  days_overdue: number
  last_payment_on: string | null
}

export interface MaintenanceItem {
  id: number
  room: number
  room_number: string
  room_status: RoomStatus
  building: number
  building_code: string
  description: string
  priority: Priority
  assignee: string
  status: MaintenanceStatus
  blocks_room: boolean
  previous_room_status: string
  estimated_cost: number | null
  actual_cost: number | null
  created_by_name: string | null
  created_at: string
  completed_at: string | null
  expense_id: number | null
}

export interface RoomDetail extends Room {
  building_name: string
  agreement: Agreement | null
  tenant: Tenant | null
  charges?: RentCharge[]
  payments?: Payment[]
  maintenance: Pick<MaintenanceItem, 'id' | 'description' | 'priority' | 'status' | 'blocks_room' | 'assignee' |
    'estimated_cost' | 'actual_cost' | 'created_at' | 'completed_at'>[]
  history: Agreement[]
}

export interface Expense {
  id: number
  building: number
  building_code: string
  category: string
  amount: number
  date: string
  description: string
  maintenance_request: number | null
  recorded_by_name: string | null
  created_at: string
}

export interface ReviewRequest {
  id: number
  building: number
  building_code: string
  kind: 'APPROVAL' | 'REPORT' | 'ISSUE'
  title: string
  message: string
  amount: number | null
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ACKNOWLEDGED'
  submitted_by_name: string
  owner_comment: string
  reviewed_by_name: string | null
  reviewed_at: string | null
  created_at: string
}

export interface AlertItem {
  severity: 'high' | 'medium' | 'low'
  type: string
  title: string
  detail: string
  link: string
  building_id?: number
}

export interface TrendRow {
  month: string
  label: string
  due: number
  collected: number
  expenses: number
  profit: number
}

export interface Kpis {
  buildings: number
  total_rooms: number
  occupied_rooms: number
  vacant_rooms: number
  reserved_rooms: number
  maintenance_rooms: number
  occupancy_rate: number
  expected_monthly_income: number
  due_this_month: number
  collected_this_month: number
  outstanding: number
  collection_rate: number
  expenses_this_month: number
  operating_profit: number
  open_maintenance: number
}

export interface ManagerRow {
  manager: number | null
  manager_name: string
  buildings: string[]
  total_rooms: number
  occupancy_rate: number
  collection_rate: number
  outstanding: number
  collected_this_month: number
  expenses_this_month: number
  operating_profit: number
  open_maintenance: number
  avg_health_score: number
  credited_this_month: number // payments this month, credited to whoever managed the building that day
}

export interface ActivityItem {
  id: number
  action: string
  user: string | null
  building: string | null
  details: Record<string, unknown>
  created_at: string
}

export interface Dashboard {
  as_of: string
  kpis: Kpis
  buildings: BuildingStats[]
  managers: ManagerRow[]
  trend: TrendRow[]
  alerts: AlertItem[]
  alert_counts: Record<string, number>
  pending_reviews: { id: number; building: string; kind: string; title: string; amount: number | null;
    submitted_by: string; created_at: string }[]
  recent_activity: ActivityItem[]
}

export interface AuditLogItem {
  id: number
  action: string
  entity: string
  entity_id: string
  user_name: string | null
  building: number | null
  building_code: string | null
  details: Record<string, unknown>
  created_at: string
}
