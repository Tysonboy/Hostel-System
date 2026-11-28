import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { api, formatDate, formatMoney } from './api'
import { RoomsPage } from './RoomsPage'
import type {
  AdminSummary,
  Bed,
  Booking,
  Fee,
  MaintenanceRequest,
  ManagedUser,
  Page,
  Role,
  Room,
  User,
} from './types'
import './App.css'

const navigation: { page: Page; label: string; mark: string }[] = [
  { page: 'dashboard', label: 'Dashboard', mark: 'D' },
  { page: 'rooms', label: 'Rooms', mark: 'R' },
  { page: 'booking', label: 'Book a Bed', mark: 'B' },
  { page: 'my-bookings', label: 'My Bookings', mark: 'M' },
  { page: 'maintenance', label: 'Maintenance Requests', mark: '!' },
  { page: 'fees', label: 'Fee Payments', mark: 'G' },
  { page: 'notifications', label: 'Notifications', mark: 'N' },
  { page: 'profile', label: 'Profile', mark: 'P' },
  { page: 'admin', label: 'Admin Management', mark: 'A' },
]

const roleLabels: Record<Role, string> = {
  student: 'Student',
  hostel_admin: 'Hostel Administrator',
  cleaning_staff: 'Cleaning Staff',
  mess_admin: 'Mess Administrator',
}

function canOpenPage(role: Role, page: Page): boolean {
  if (page === 'dashboard' || page === 'rooms' || page === 'profile') return true
  if (page === 'admin') return role === 'hostel_admin'
  if (page === 'booking') return role === 'student'
  if (page === 'my-bookings') return role === 'student' || role === 'hostel_admin'
  if (page === 'maintenance') return ['student', 'hostel_admin', 'cleaning_staff'].includes(role)
  if (page === 'fees') return ['student', 'hostel_admin', 'mess_admin'].includes(role)
  return page === 'notifications' && role === 'student'
}

function StatusBadge({ children }: { children: string }) {
  const key = children.toLowerCase()
  const className = key.includes('approved') || key.includes('resolved') || key === 'available'
    ? 'success'
    : key.includes('pending') || key.includes('progress') || key.includes('partially')
      ? 'warning'
      : key.includes('rejected') || key.includes('occupied') || key === 'open'
        ? 'danger'
        : 'neutral'
  return <span className={`status-pill ${className}`}>{children}</span>
}

function Authentication({ onAuthenticated }: { onAuthenticated: (user: User, token: string) => void }) {
  const [registering, setRegistering] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const path = registering ? '/auth/register' : '/auth/login'
      const result = await api<{ user: User; token: string }>(path, {
        method: 'POST',
        body: JSON.stringify(registering ? { name, email, password } : { email, password }),
      })
      onAuthenticated(result.user, result.token)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="brand-mark large-mark" aria-hidden="true">H</div>
        <p className="eyebrow">Hostel Portal</p>
        <h1 id="auth-title">{registering ? 'Create your account' : 'Welcome back'}</h1>
        <p className="muted">{registering ? 'Register as a student to access the hostel portal.' : 'Sign in to manage your hostel stay.'}</p>
        <form className="form-stack auth-form" onSubmit={(event) => void submit(event)}>
          {registering && (
            <label>
              Full name
              <input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          <label>
            Email address
            <input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label>
            Password
            <input required type="password" minLength={registering ? 12 : undefined} autoComplete={registering ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} />
            {registering && <span className="field-note">Use at least 12 characters.</span>}
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary full-width" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <button className="text-button auth-switch" type="button" onClick={() => { setError(''); setRegistering(!registering) }}>
          {registering ? 'Already have an account? Sign in' : 'New student? Create an account'}
        </button>
      </section>
    </main>
  )
}

function DashboardPage({ user, onViewFees }: { user: User; onViewFees: () => void }) {
  const [rooms, setRooms] = useState<Room[]>([])
  const [bookings, setBookings] = useState<Booking[]>([])
  const [fees, setFees] = useState<Fee[]>([])
  const [requests, setRequests] = useState<MaintenanceRequest[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const jobs: Promise<void>[] = [
      api<{ rooms: Room[] }>('/rooms').then((result) => { if (active) setRooms(result.rooms) }),
    ]
    if (canOpenPage(user.role, 'my-bookings')) {
      jobs.push(api<{ bookings: Booking[] }>('/bookings').then((result) => { if (active) setBookings(result.bookings) }))
    }
    if (canOpenPage(user.role, 'fees')) {
      jobs.push(api<{ fees: Fee[] }>('/fees').then((result) => { if (active) setFees(result.fees) }))
    }
    if (canOpenPage(user.role, 'maintenance')) {
      jobs.push(api<{ requests: MaintenanceRequest[] }>('/maintenance').then((result) => { if (active) setRequests(result.requests) }))
    }
    Promise.all(jobs).catch((cause: Error) => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [user])

  const booking = bookings.find((item) => item.status === 'approved') || bookings.find((item) => item.status === 'pending')
  const feeSummary = fees.reduce((summary, fee) => {
    return { total: summary.total + Number(fee.total_amount), paid: summary.paid + Number(fee.total_paid) }
  }, { total: 0, paid: 0 })
  const recentRequests = requests.slice(0, 3)

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Welcome back, {user.name.split(' ')[0]}</p>
          <h1>{user.role === 'student' ? 'Student Dashboard' : `${roleLabels[user.role]} Dashboard`}</h1>
          <p className="muted">Here is your hostel summary for the current academic year.</p>
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dashboard-grid">
        <article className="card profile-summary">
          <div className="avatar avatar-large">{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</div>
          <div>
            <p className="eyebrow">Student profile</p>
            <h2>{user.name}</h2>
            <p className="muted">{user.email}</p>
            <StatusBadge>{roleLabels[user.role]}</StatusBadge>
          </div>
        </article>
        {user.role === 'student' && <article className="card allocation-card">
          <div className="card-heading"><p className="eyebrow">Room allocation</p><span className="quiet-icon" aria-hidden="true">⌂</span></div>
          {booking ? (
            <>
              <h2>Block {booking.block} · Room {booking.room_number}</h2>
              <p className="muted">{booking.bed_label}</p>
              <StatusBadge>{booking.status === 'approved' ? 'Approved' : 'Pending'}</StatusBadge>
            </>
          ) : <><h2>No room assigned</h2><p className="muted">Browse rooms and request an available bed.</p></>}
        </article>}
        {canOpenPage(user.role, 'fees') && <article className="card fee-summary-card">
          <div className="card-heading"><p className="eyebrow">Hostel fees 2026/27</p><span className="quiet-icon" aria-hidden="true">₵</span></div>
          <div className="fee-numbers">
            <div><span>Paid</span><strong>{formatMoney(feeSummary.paid)}</strong></div>
            <div><span>Balance</span><strong className="text-danger">{formatMoney(Math.max(0, feeSummary.total - feeSummary.paid))}</strong></div>
          </div>
          <button className="button button-secondary small-button" type="button" onClick={onViewFees}>View instalments</button>
        </article>}
        {canOpenPage(user.role, 'maintenance') && <article className="card dashboard-table-card">
          <div className="card-heading"><div><p className="eyebrow">Recent maintenance requests</p><h2>Maintenance</h2></div></div>
          {recentRequests.length ? (
            <div className="compact-list">
              {recentRequests.map((request) => (
                <div className="compact-row" key={request.id}>
                  <div><strong>{request.title}</strong><span>{request.category}</span></div>
                  <StatusBadge>{request.status}</StatusBadge>
                </div>
              ))}
            </div>
          ) : <p className="muted">No maintenance requests yet.</p>}
        </article>}
        {user.role === 'student' && <article className="card announcements-card">
          <div className="card-heading"><div><p className="eyebrow">Updates</p><h2>Notifications and announcements</h2></div><span className="notification-dot" aria-hidden="true" /></div>
          <div className="announcement">
            <strong>Water supply interruption</strong>
            <p>Block B. Saturday 29 Nov, 8:00–14:00.</p>
          </div>
          <div className="announcement">
            <strong>Instalment 3 due 12 Dec</strong>
            <p>GH₵800 due at the bursary or by mobile money.</p>
          </div>
          <div className="announcement">
            <strong>Room inspection</strong>
            <p>Hall wardens will inspect Block B on 5 Dec.</p>
          </div>
        </article>}
      </div>
      <div className="sr-only" aria-label={`${rooms.length} hostel rooms available to browse`} />
    </section>
  )
}

function BookingPage({ onSuccess }: { onSuccess: () => void }) {
  const [rooms, setRooms] = useState<Room[]>([])
  const [roomId, setRoomId] = useState(() => sessionStorage.getItem('hostel-selected-room') || '')
  const [beds, setBeds] = useState<Bed[]>([])
  const [bedId, setBedId] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ rooms: Room[] }>('/rooms').then(({ rooms: result }) => {
      setRooms(result)
      const available = result.find((room) => room.free_beds > 0)
      const requestedRoom = result.find((room) => String(room.id) === sessionStorage.getItem('hostel-selected-room') && room.free_beds > 0)
      if (requestedRoom) setRoomId(String(requestedRoom.id))
      else if (available) setRoomId(String(available.id))
      sessionStorage.removeItem('hostel-selected-room')
    }).catch((cause: Error) => setError(cause.message))
  }, [])

  useEffect(() => {
    if (!roomId) return
    api<{ beds: Bed[] }>(`/rooms/${roomId}/beds`)
      .then(({ beds: result }) => { setBeds(result); setBedId(null) })
      .catch((cause: Error) => setError(cause.message))
  }, [roomId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!bedId) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api('/bookings', { method: 'POST', body: JSON.stringify({ bedId }) })
      setMessage('Your bed request has been submitted for administrator approval.')
      setBedId(null)
      const { beds: refreshedBeds } = await api<{ beds: Bed[] }>(`/rooms/${roomId}/beds`)
      setBeds(refreshedBeds)
      onSuccess()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The request could not be submitted.')
    } finally {
      setBusy(false)
    }
  }

  const selectedRoom = rooms.find((room) => String(room.id) === roomId)

  return (
    <section className="page-section narrow-page">
      <div className="page-heading"><div><p className="eyebrow">Accommodation</p><h1>Book a Bed</h1><p className="muted">Choose a room and request an available bed.</p></div></div>
      <form className="card booking-form" onSubmit={(event) => void submit(event)}>
        <label>
          Select a room
          <select required value={roomId} onChange={(event) => setRoomId(event.target.value)}>
            <option value="" disabled>Choose a room</option>
            {rooms.filter((room) => room.free_beds > 0).map((room) => (
              <option key={room.id} value={room.id}>Block {room.block} · {room.number} · {room.free_beds} free</option>
            ))}
          </select>
        </label>
        {selectedRoom && <p className="inline-note">Annual hostel fee: <strong>{formatMoney(selectedRoom.annual_fee)}</strong></p>}
        <fieldset className="bed-picker">
          <legend>Choose an available bed</legend>
          <div className="bed-options">
            {beds.map((bed) => (
              <button
                type="button"
                key={bed.id}
                className={`bed-option ${bed.status.toLowerCase()} ${bedId === bed.id ? 'chosen' : ''}`}
                disabled={bed.status !== 'Available'}
                onClick={() => setBedId(bed.id)}
                aria-pressed={bedId === bed.id}
              >
                <span aria-hidden="true">▦</span>{bed.label}<small>{bed.status}</small>
              </button>
            ))}
            {!beds.length && roomId && <p className="muted">No bed information is available for this room.</p>}
          </div>
        </fieldset>
        <p className="inline-note">Requests remain pending until approved by the Hostel Administrator.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {message && <p className="form-success" role="status">{message}</p>}
        <button className="button button-primary" type="submit" disabled={!bedId || busy}>{busy ? 'Submitting…' : 'Submit booking request'}</button>
      </form>
    </section>
  )
}

function BookingsPage({ user, refreshKey }: { user: User; refreshKey: number }) {
  const [bookings, setBookings] = useState<Booking[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    api<{ bookings: Booking[] }>('/bookings')
      .then(({ bookings: result }) => setBookings(result))
      .catch((cause: Error) => setError(cause.message))
  }, [refreshKey, user])

  return (
    <section className="page-section">
      <div className="page-heading"><div><p className="eyebrow">{user.role === 'student' ? 'Your requests' : 'Room assignments'}</p><h1>My Bookings</h1><p className="muted">Track your bed booking requests and current room allocation.</p></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="card table-card">
        <div className="table-scroll"><table>
          <thead><tr>{user.role === 'hostel_admin' && <th>Student</th>}<th>Room</th><th>Bed</th><th>Fee</th><th>Requested</th><th>Status</th></tr></thead>
          <tbody>{bookings.map((booking) => (
            <tr key={booking.id}>
              {user.role === 'hostel_admin' && <td>{booking.student_name}</td>}
              <td>Block {booking.block} · {booking.room_number}</td><td>{booking.bed_label}</td>
              <td>{formatMoney(booking.total_amount || 0)}</td><td>{formatDate(booking.created_at)}</td><td><StatusBadge>{booking.status[0].toUpperCase() + booking.status.slice(1)}</StatusBadge></td>
            </tr>
          ))}</tbody>
        </table></div>
        {!bookings.length && <p className="empty-state">No bookings yet. Choose an available bed to submit a request.</p>}
      </div>
    </section>
  )
}

function MaintenancePage({ user, refreshKey }: { user: User; refreshKey: number }) {
  const [requests, setRequests] = useState<MaintenanceRequest[]>([])
  const [rooms, setRooms] = useState<Room[]>([])
  const [statusFilter, setStatusFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [roomId, setRoomId] = useState('')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('Cleaning')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const staffCanUpdate = user.role === 'hostel_admin' || user.role === 'cleaning_staff'

  async function loadRequests() {
    const query = new URLSearchParams()
    if (statusFilter) query.set('status', statusFilter)
    if (categoryFilter) query.set('category', categoryFilter)
    const { requests: result } = await api<{ requests: MaintenanceRequest[] }>(`/maintenance?${query}`)
    setRequests(result)
  }

  useEffect(() => {
    const query = new URLSearchParams()
    if (statusFilter) query.set('status', statusFilter)
    if (categoryFilter) query.set('category', categoryFilter)
    api<{ requests: MaintenanceRequest[] }>(`/maintenance?${query}`)
      .then(({ requests: result }) => setRequests(result))
      .catch((cause: Error) => setError(cause.message))
  }, [statusFilter, categoryFilter, refreshKey, user])

  useEffect(() => {
    if (user.role === 'student') {
      Promise.all([
        api<{ rooms: Room[] }>('/rooms'),
        api<{ bookings: Booking[] }>('/bookings'),
      ]).then(([{ rooms: allRooms }, { bookings }]) => {
        const allocation = bookings.find((booking) => booking.status === 'approved')
        const assigned = allRooms.find((room) => room.number === allocation?.room_number && room.block === allocation.block)
        const availableRoom = assigned ? [assigned] : []
        setRooms(availableRoom)
        if (assigned) setRoomId(String(assigned.id))
      }).catch((cause: Error) => setError(cause.message))
    }
  }, [user])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await api('/maintenance', { method: 'POST', body: JSON.stringify({ roomId: Number(roomId), title, category, description }) })
      setMessage('Your maintenance request has been sent.')
      setTitle('')
      setDescription('')
      await loadRequests()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The request could not be sent.')
    }
  }

  async function updateStatus(requestId: number, nextStatus: string) {
    setError('')
    try {
      await api(`/maintenance/${requestId}/status`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) })
      await loadRequests()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The status could not be updated.')
    }
  }

  return (
    <section className="page-section">
      <div className="page-heading"><div><p className="eyebrow">Hostel services</p><h1>Maintenance Requests</h1><p className="muted">Report an issue and follow its progress.</p></div></div>
      {user.role === 'student' && <form className="card maintenance-form" onSubmit={(event) => void submit(event)}>
        <h2>Report a problem</h2>
        <div className="form-grid">
          <label>Room number<select required value={roomId} onChange={(event) => setRoomId(event.target.value)}><option value="" disabled>Select room</option>{rooms.map((room) => <option key={room.id} value={room.id}>{room.number} · Block {room.block}</option>)}</select></label>
          <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}><option>Cleaning</option><option>Plumbing</option><option>Electrical</option><option>Wi-Fi</option></select></label>
          <label className="wide-field">Title<input required minLength={3} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Briefly describe the issue" /></label>
          <label className="wide-field">Description<textarea required minLength={5} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Add helpful details for the maintenance team" /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="form-success" role="status">{message}</p>}
        <button className="button button-primary" type="submit">Submit request</button>
      </form>}
      <div className="section-toolbar">
        <h2>{staffCanUpdate ? 'All maintenance tickets' : 'Your requests'}</h2>
        <div className="filter-bar compact-filters">
          <label><span className="sr-only">Filter by status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option>Open</option><option>In Progress</option><option>Resolved</option></select></label>
          <label><span className="sr-only">Filter by category</span><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">All categories</option><option>Cleaning</option><option>Plumbing</option><option>Electrical</option><option>Wi-Fi</option></select></label>
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="card table-card"><div className="table-scroll"><table>
        <thead><tr><th>Ticket</th><th>Room</th><th>Category</th><th>Submitted</th><th>Status</th>{staffCanUpdate && <th>Update status</th>}</tr></thead>
        <tbody>{requests.map((request) => <tr key={request.id}>
          <td><strong>{request.title}</strong><small className="table-subtext">{request.description}</small></td>
          <td>{request.room_number ? `${request.room_number} · Block ${request.block}` : '—'}</td>
          <td>{request.category}</td><td>{formatDate(request.created_at)}</td><td><StatusBadge>{request.status}</StatusBadge></td>
          {staffCanUpdate && <td><label className="sr-only" htmlFor={`status-${request.id}`}>Update status for {request.title}</label><select id={`status-${request.id}`} value={request.status} onChange={(event) => void updateStatus(request.id, event.target.value)}><option>Open</option><option>In Progress</option><option>Resolved</option></select></td>}
        </tr>)}</tbody>
      </table></div>{!requests.length && <p className="empty-state">No requests match this filter.</p>}</div>
    </section>
  )
}

function FeesPage({ user }: { user: User }) {
  const [fees, setFees] = useState<Fee[]>([])
  const [error, setError] = useState('')
  const [paymentAmounts, setPaymentAmounts] = useState<Record<number, string>>({})
  const [message, setMessage] = useState('')
  const canRecord = user.role === 'hostel_admin' || user.role === 'mess_admin'

  const loadFees = useCallback(async () => {
    const { fees: result } = await api<{ fees: Fee[] }>('/fees')
    setFees(result)
  }, [])
  useEffect(() => {
    api<{ fees: Fee[] }>('/fees')
      .then(({ fees: result }) => setFees(result))
      .catch((cause: Error) => setError(cause.message))
  }, [user])

  async function recordInstallment(event: FormEvent<HTMLFormElement>, feeId: number) {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await api(`/fees/${feeId}/payments`, { method: 'POST', body: JSON.stringify({ amount: paymentAmounts[feeId] }) })
      setPaymentAmounts((current) => ({ ...current, [feeId]: '' }))
      setMessage('Instalment recorded and receipt generated.')
      await loadFees()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The payment could not be recorded.')
    }
  }

  const totals = fees.reduce((summary, fee) => {
    return { total: summary.total + Number(fee.total_amount), paid: summary.paid + Number(fee.total_paid) }
  }, { total: 0, paid: 0 })
  const balance = Math.max(0, totals.total - totals.paid)
  const progress = totals.total ? Math.min(100, Math.round((totals.paid / totals.total) * 100)) : 0

  return (
    <section className="page-section">
      <div className="page-heading"><div><p className="eyebrow">Accounts</p><h1>Fee Payments</h1><p className="muted">Review hostel fee instalments and outstanding balances.</p></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="form-success" role="status">{message}</p>}
      <div className="fee-overview card">
        <div className="fee-metric"><span>Total fees</span><strong>{formatMoney(totals.total)}</strong></div>
        <div className="fee-metric"><span>Total paid</span><strong className="text-success">{formatMoney(totals.paid)}</strong></div>
        <div className="fee-metric"><span>Outstanding balance</span><strong className="text-danger">{formatMoney(balance)}</strong></div>
        <div className="progress-info"><span>Payment progress</span><strong>{progress}%</strong></div>
        <div className="progress-track" role="progressbar" aria-label="Fee payment progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div>
      </div>
      {fees.map((fee) => {
        const paid = Number(fee.total_paid)
        const due = Number(fee.balance)
        return <article className="card fee-record" key={fee.id}>
          <div className="section-toolbar"><div><p className="eyebrow">{user.role === 'student' ? 'Your booking' : fee.student_name}</p><h2>Block {fee.block} · Room {fee.room_number} · {fee.bed_label}</h2></div><StatusBadge>{due === 0 ? 'Paid' : 'Balance due'}</StatusBadge></div>
          <div className="fee-record-totals"><span>Total <strong>{formatMoney(fee.total_amount)}</strong></span><span>Paid <strong>{formatMoney(paid)}</strong></span><span>Balance <strong>{formatMoney(due)}</strong></span></div>
          {canRecord && due > 0 && <form className="installment-form" onSubmit={(event) => void recordInstallment(event, fee.id)}>
            <label htmlFor={`amount-${fee.id}`}>Record instalment</label>
            <input id={`amount-${fee.id}`} type="number" min="0.01" max={due} step="0.01" required value={paymentAmounts[fee.id] || ''} onChange={(event) => setPaymentAmounts((current) => ({ ...current, [fee.id]: event.target.value }))} placeholder="Amount in GH₵" />
            <button type="submit" className="button button-primary small-button">Record payment</button>
          </form>}
          <h3>Payment history</h3>
          <div className="table-scroll"><table><thead><tr><th>Receipt number</th><th>Date paid</th><th>Amount</th></tr></thead>
            <tbody>{fee.payments.map((payment) => <tr key={payment.id}><td>{payment.receipt_no}</td><td>{formatDate(payment.paid_on)}</td><td>{formatMoney(payment.amount)}</td></tr>)}</tbody>
          </table></div>
          {!fee.payments.length && <p className="muted">No instalments recorded yet.</p>}
        </article>
      })}
      {!fees.length && <div className="card empty-state">No fee records yet. A fee record is created when a bed is booked.</div>}
    </section>
  )
}

function AdminManagement() {
  const [summary, setSummary] = useState<AdminSummary | null>(null)
  const [bookings, setBookings] = useState<Booking[]>([])
  const [requests, setRequests] = useState<MaintenanceRequest[]>([])
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [rooms, setRooms] = useState<Room[]>([])
  const [assignRoomId, setAssignRoomId] = useState('')
  const [assignBeds, setAssignBeds] = useState<Bed[]>([])
  const [assignBedId, setAssignBedId] = useState('')
  const [assignStudentId, setAssignStudentId] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    const [stats, bookingData, maintenanceData, userData, roomData] = await Promise.all([
      api<AdminSummary>('/admin/summary'),
      api<{ bookings: Booking[] }>('/bookings'),
      api<{ requests: MaintenanceRequest[] }>('/maintenance'),
      api<{ users: ManagedUser[] }>(`/admin/users?search=${encodeURIComponent(search)}`),
      api<{ rooms: Room[] }>('/rooms'),
    ])
    setSummary(stats)
    setBookings(bookingData.bookings)
    setRequests(maintenanceData.requests)
    setUsers(userData.users)
    setRooms(roomData.rooms)
  }, [search])

  useEffect(() => {
    let active = true
    Promise.all([
      api<AdminSummary>('/admin/summary'),
      api<{ bookings: Booking[] }>('/bookings'),
      api<{ requests: MaintenanceRequest[] }>('/maintenance'),
      api<{ users: ManagedUser[] }>(`/admin/users?search=${encodeURIComponent(search)}`),
      api<{ rooms: Room[] }>('/rooms'),
    ]).then(([stats, bookingData, maintenanceData, userData, roomData]) => {
      if (!active) return
      setSummary(stats)
      setBookings(bookingData.bookings)
      setRequests(maintenanceData.requests)
      setUsers(userData.users)
      setRooms(roomData.rooms)
    }).catch((cause: Error) => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [search])

  useEffect(() => {
    if (!assignRoomId) return
    api<{ beds: Bed[] }>(`/rooms/${assignRoomId}/beds`)
      .then(({ beds }) => setAssignBeds(beds))
      .catch((cause: Error) => setError(cause.message))
  }, [assignRoomId])

  async function changeBooking(id: number, status: 'approved' | 'rejected' | 'released') {
    setError('')
    try {
      await api(`/admin/bookings/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      setMessage(`Booking ${status}.`)
      setAssignRoomId('')
      setAssignBeds([])
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Booking could not be updated.')
    }
  }

  async function updateRole(id: number, role: Role) {
    setError('')
    try {
      await api(`/admin/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) })
      setMessage('User role updated.')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Role could not be updated.')
    }
  }

  async function assignBed(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      await api('/admin/bookings/assign', { method: 'POST', body: JSON.stringify({ studentId: assignStudentId, bedId: assignBedId }) })
      setMessage('Bed assigned to the student.')
      setAssignBedId('')
      setAssignRoomId('')
      setAssignBeds([])
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Bed could not be assigned.')
    }
  }

  async function updateTicket(id: number, status: string) {
    try {
      await api(`/maintenance/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ticket could not be updated.')
    }
  }

  const statCards = summary ? [
    { label: 'Students', value: summary.students, note: 'Registered accounts', mark: 'ST' },
    { label: 'Rooms', value: summary.rooms, note: 'Across all blocks', mark: 'RM' },
    { label: 'Available beds', value: summary.availableBeds, note: 'Ready to assign', mark: 'AB' },
    { label: 'Occupied beds', value: summary.occupiedBeds, note: 'Currently assigned', mark: 'OB' },
    { label: 'Pending bookings', value: summary.pendingBookings, note: 'Awaiting approval', mark: 'PB' },
    { label: 'Open maintenance', value: summary.openMaintenance, note: 'Needs attention', mark: 'MR' },
  ] : []
  const students = users.filter((item) => item.role === 'student')

  return (
    <section className="page-section">
      <div className="page-heading"><div><p className="eyebrow">Hostel operations</p><h1>Admin Management</h1><p className="muted">Monitor occupancy, approve bookings and manage hostel accounts.</p></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="form-success" role="status">{message}</p>}
      <div className="admin-stats">{statCards.map((item) => <article className="card stat-card" key={item.label}><span className="stat-mark">{item.mark}</span><span>{item.label}</span><strong>{item.value}</strong><small>{item.note}</small></article>)}</div>
      <div className="admin-grid">
        <section className="card admin-panel">
          <div className="section-toolbar"><div><p className="eyebrow">Review and respond</p><h2>Booking requests</h2></div><span className="counter-chip">{bookings.filter((item) => item.status === 'pending').length} pending</span></div>
          <div className="admin-list">{bookings.filter((item) => item.status === 'pending').map((booking) => <article className="admin-list-row" key={booking.id}>
            <div><strong>{booking.student_name}</strong><span>Block {booking.block} · {booking.room_number} · {booking.bed_label}</span></div>
            <div className="inline-actions"><button className="button button-primary small-button" type="button" onClick={() => void changeBooking(booking.id, 'approved')}>Approve</button><button className="button button-secondary small-button" type="button" onClick={() => void changeBooking(booking.id, 'rejected')}>Reject</button></div>
          </article>)}{!bookings.some((item) => item.status === 'pending') && <p className="empty-state">No booking requests awaiting approval.</p>}</div>
        </section>
        <section className="card admin-panel">
          <div className="section-toolbar"><div><p className="eyebrow">Room allocation</p><h2>Assign a bed</h2></div></div>
          <form className="form-stack" onSubmit={(event) => void assignBed(event)}>
            <label>Student<select required value={assignStudentId} onChange={(event) => setAssignStudentId(event.target.value)}><option value="">Select a student</option>{students.map((student) => <option key={student.id} value={student.id}>{student.name}</option>)}</select></label>
            <label>Room<select required value={assignRoomId} onChange={(event) => { setAssignRoomId(event.target.value); setAssignBedId('') }}><option value="">Select a room</option>{rooms.filter((room) => room.free_beds > 0).map((room) => <option key={room.id} value={room.id}>{room.number} · Block {room.block}</option>)}</select></label>
            <label>Available bed<select required value={assignBedId} onChange={(event) => setAssignBedId(event.target.value)}><option value="">Select a bed</option>{assignBeds.filter((bed) => bed.status === 'Available').map((bed) => <option key={bed.id} value={bed.id}>{bed.label}</option>)}</select></label>
            <button className="button button-primary" type="submit" disabled={!students.length}>Assign bed</button>
          </form>
        </section>
        <section className="card admin-panel">
          <div className="section-toolbar"><div><p className="eyebrow">Service desk</p><h2>Maintenance requests</h2></div></div>
          <div className="admin-list">{requests.filter((item) => item.status !== 'Resolved').slice(0, 6).map((request) => <article className="admin-list-row" key={request.id}>
            <div><strong>{request.title}</strong><span>{request.room_number} · {request.category}</span></div>
            <label><span className="sr-only">Update ticket status for {request.title}</span><select value={request.status} onChange={(event) => void updateTicket(request.id, event.target.value)}><option>Open</option><option>In Progress</option><option>Resolved</option></select></label>
          </article>)}{!requests.some((item) => item.status !== 'Resolved') && <p className="empty-state">No open maintenance requests.</p>}</div>
        </section>
        <section className="card admin-panel users-panel">
          <div className="section-toolbar"><div><p className="eyebrow">Access and accounts</p><h2>Student accounts and roles</h2></div>
            <label className="search-field user-search"><span className="sr-only">Search accounts</span><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" /></label>
          </div>
          <div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Room</th><th>Role</th><th>Manage role</th></tr></thead><tbody>
            {users.map((managedUser) => <tr key={managedUser.id}><td>{managedUser.name}</td><td>{managedUser.email}</td><td>{managedUser.room_number || '—'}</td><td><StatusBadge>{roleLabels[managedUser.role]}</StatusBadge></td>
              <td><label className="sr-only" htmlFor={`role-${managedUser.id}`}>Role for {managedUser.name}</label><select id={`role-${managedUser.id}`} value={managedUser.role} onChange={(event) => void updateRole(managedUser.id, event.target.value as Role)}>{Object.entries(roleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}</select></td>
            </tr>)}
          </tbody></table></div>
          {!users.length && <p className="empty-state">No accounts match your search.</p>}
        </section>
      </div>
      <div className="card booking-history-panel">
        <div className="section-toolbar"><div><p className="eyebrow">Recent allocations</p><h2>Booking history</h2></div></div>
        <div className="table-scroll"><table><thead><tr><th>Student</th><th>Room</th><th>Bed</th><th>Status</th><th>Action</th></tr></thead><tbody>
          {bookings.filter((item) => item.status !== 'pending').slice(0, 8).map((booking) => <tr key={booking.id}><td>{booking.student_name}</td><td>{booking.room_number} · Block {booking.block}</td><td>{booking.bed_label}</td><td><StatusBadge>{booking.status}</StatusBadge></td><td>{booking.status === 'approved' && <button className="text-button" type="button" onClick={() => void changeBooking(booking.id, 'released')}>Release bed</button>}</td></tr>)}
        </tbody></table></div>
      </div>
    </section>
  )
}

function NotificationsPage() {
  const notices = [
    { title: 'Water supply interruption', body: 'Block B. Saturday 29 Nov, 8:00–14:00. Please store water in advance.', date: '28 Nov 2026', kind: 'Facilities' },
    { title: 'Instalment 3 due 12 Dec', body: 'GH₵800 is due at the bursary or by mobile money.', date: '24 Nov 2026', kind: 'Fees' },
    { title: 'Room inspection', body: 'Hall wardens will inspect rooms in Block B on 5 Dec.', date: '22 Nov 2026', kind: 'Hostel notice' },
  ]
  return <section className="page-section"><div className="page-heading"><div><p className="eyebrow">Updates</p><h1>Notifications</h1><p className="muted">Important updates from your hostel.</p></div></div><div className="notification-list">{notices.map((notice) => <article className="card notice-card" key={notice.title}><div className="notice-icon" aria-hidden="true">i</div><div><div className="notice-meta"><StatusBadge>{notice.kind}</StatusBadge><span>{notice.date}</span></div><h2>{notice.title}</h2><p className="muted">{notice.body}</p></div></article>)}</div></section>
}

function ProfilePage({ user }: { user: User }) {
  return <section className="page-section narrow-page"><div className="page-heading"><div><p className="eyebrow">Account settings</p><h1>Profile</h1><p className="muted">Your account information and access level.</p></div></div><article className="card profile-card"><div className="avatar avatar-large">{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</div><div className="profile-details"><div><span>Full name</span><strong>{user.name}</strong></div><div><span>Email address</span><strong>{user.email}</strong></div><div><span>Account role</span><strong>{roleLabels[user.role]}</strong></div></div></article></section>
}

function MainPage({ page, user, refresh, refreshKey, setPage }: { page: Page; user: User; refresh: () => void; refreshKey: number; setPage: (page: Page) => void }) {
  if (page === 'dashboard' && user.role === 'hostel_admin') return <AdminManagement />
  if (page === 'dashboard') return <DashboardPage user={user} onViewFees={() => setPage('fees')} />
  if (page === 'rooms') return <RoomsPage onBookBed={(roomId) => { sessionStorage.setItem('hostel-selected-room', String(roomId)); setPage('booking') }} />
  if (page === 'booking') return <BookingPage onSuccess={refresh} />
  if (page === 'my-bookings') return <BookingsPage user={user} refreshKey={refreshKey} />
  if (page === 'maintenance') return <MaintenancePage user={user} refreshKey={refreshKey} />
  if (page === 'fees') return <FeesPage user={user} />
  if (page === 'notifications') return <NotificationsPage />
  if (page === 'profile') return <ProfilePage user={user} />
  return <AdminManagement />
}

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(() => !sessionStorage.getItem('hostel-token'))
  const [page, setPage] = useState<Page>('dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    const token = sessionStorage.getItem('hostel-token')
    if (!token) return
    api<{ user: User }>('/auth/me')
      .then(({ user: currentUser }) => {
        setUser(currentUser)
        setPage(currentUser.role === 'hostel_admin' ? 'admin' : 'dashboard')
      })
      .catch(() => sessionStorage.removeItem('hostel-token'))
      .finally(() => setReady(true))
  }, [])

  const items = useMemo(() => navigation.filter((item) => canOpenPage(user?.role || 'student', item.page)), [user])

  function signOut() {
    sessionStorage.removeItem('hostel-token')
    setUser(null)
    setPage('dashboard')
  }

  function onAuthenticated(currentUser: User, token: string) {
    sessionStorage.setItem('hostel-token', token)
    setUser(currentUser)
    setPage(currentUser.role === 'hostel_admin' ? 'admin' : 'dashboard')
  }

  function refresh() {
    setRefreshKey((current) => current + 1)
  }

  if (!ready) return <div className="startup-state">Loading your hostel portal…</div>
  if (!user) return <Authentication onAuthenticated={onAuthenticated} />

  return (
    <div className="app-shell">
      {sidebarOpen && <button type="button" className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="brand"><div className="brand-mark">H</div><div><strong>Hostel Portal</strong><span>Student services</span></div></div>
        <div className="sidebar-user"><div className="avatar">{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</div><div><strong>{user.name}</strong><span>{roleLabels[user.role]}</span></div></div>
        <nav className="main-nav" aria-label="Main navigation">
          <p className="nav-caption">MENU</p>
          {items.map((item) => (
            <button key={item.page} type="button" className={`nav-item ${page === item.page ? 'active' : ''}`} onClick={() => { setPage(item.page); setSidebarOpen(false) }} aria-current={page === item.page ? 'page' : undefined}>
              <span className="nav-mark" aria-hidden="true">{item.mark}</span><span>{item.label}</span>
              {item.page === 'notifications' && <span className="nav-indicator" aria-label="Unread notifications">3</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="support-note"><strong>Need help?</strong><span>Contact the hostel office</span></div>
          <button className="signout-button" type="button" onClick={signOut}><span aria-hidden="true">↪</span> Sign out</button>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu icon-button" type="button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>☰</button>
          <div className="breadcrumb"><span>Hostel Portal</span><span aria-hidden="true">/</span><strong>{navigation.find((item) => item.page === page)?.label}</strong></div>
          <div className="topbar-actions"><span className="academic-year">2026/27 Academic Year</span><button className="top-avatar" type="button" onClick={() => setPage('profile')} aria-label="Open profile">{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</button></div>
        </header>
        <div className="content-wrap"><MainPage page={page} user={user} refresh={refresh} refreshKey={refreshKey} setPage={setPage} /></div>
      </main>
    </div>
  )
}

export default App
