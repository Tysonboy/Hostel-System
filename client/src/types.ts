export type Role = 'student' | 'hostel_admin' | 'cleaning_staff' | 'mess_admin'
export type Page =
  | 'dashboard'
  | 'rooms'
  | 'booking'
  | 'my-bookings'
  | 'maintenance'
  | 'fees'
  | 'notifications'
  | 'profile'
  | 'admin'

export interface User {
  id: number
  name: string
  email: string
  role: Role
}

export interface Room {
  id: number
  block: string
  number: string
  type: string
  capacity: number
  annual_fee: number
  occupied_beds: number
  reserved_beds: number
  free_beds: number
  status: 'Available' | 'Partially occupied' | 'Occupied'
}

export interface Bed {
  id: number
  label: string
  status: 'Available' | 'Reserved' | 'Occupied'
}

export interface Booking {
  id: number
  status: 'pending' | 'approved' | 'rejected' | 'released'
  created_at: string
  student_name: string
  block: string
  room_number: string
  bed_label: string
  total_amount: number
}

export interface MaintenanceRequest {
  id: number
  title: string
  category: string
  description: string
  status: 'Open' | 'In Progress' | 'Resolved'
  created_at: string
  student_name: string
  block: string
  room_number: string
}

export interface Payment {
  id: number
  amount: number
  paid_on: string
  receipt_no: string
}

export interface Fee {
  id: number
  total_amount: number
  total_paid: number
  balance: number
  progress_percent: number
  booking_id: number
  booking_status: string
  student_name: string
  block: string
  room_number: string
  bed_label: string
  payments: Payment[]
}

export interface AdminSummary {
  students: number
  rooms: number
  availableBeds: number
  occupiedBeds: number
  pendingBookings: number
  openMaintenance: number
}

export interface ManagedUser extends User {
  created_at: string
  room_number: string | null
  block: string | null
}
