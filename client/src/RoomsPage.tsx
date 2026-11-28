import { useEffect, useMemo, useState } from 'react'
import { api, formatMoney } from './api'
import type { Bed, Room } from './types'

interface RoomsPageProps {
  onBookBed: (roomId: number) => void
}

export function RoomsPage({ onBookBed }: RoomsPageProps) {
  const [rooms, setRooms] = useState<Room[]>([])
  const [block, setBlock] = useState('')
  const [type, setType] = useState('')
  const [availability, setAvailability] = useState('')
  const [search, setSearch] = useState('')
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null)
  const [beds, setBeds] = useState<Bed[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<{ rooms: Room[] }>('/rooms')
      .then(({ rooms: result }) => setRooms(result))
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!selectedRoom) return
    api<{ beds: Bed[] }>(`/rooms/${selectedRoom.id}/beds`)
      .then(({ beds: result }) => setBeds(result))
      .catch((cause: Error) => setError(cause.message))
  }, [selectedRoom])

  const visibleRooms = useMemo(() => rooms.filter((room) => {
    const matchesText = `${room.number} ${room.block}`.toLowerCase().includes(search.toLowerCase())
    return matchesText
      && (!block || room.block === block)
      && (!type || room.type === type)
      && (!availability || (
        availability === 'Available'
          ? room.free_beds > 0
          : availability === 'Occupied'
            ? room.status === 'Occupied'
            : room.status === availability
      ))
  }), [rooms, block, type, availability, search])

  function showDetails(room: Room) {
    setBeds([])
    setSelectedRoom(room)
  }

  return (
    <section className="page-section" aria-labelledby="rooms-heading">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Hostel accommodation</p>
          <h1 id="rooms-heading">Rooms</h1>
          <p className="muted">Browse rooms, check bed availability and view room details.</p>
        </div>
      </div>

      <div className="filter-bar" aria-label="Room filters">
        <label className="search-field">
          <span className="sr-only">Search rooms</span>
          <span aria-hidden="true">⌕</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by room number or block" />
        </label>
        <label>
          <span className="sr-only">Filter by block</span>
          <select value={block} onChange={(event) => setBlock(event.target.value)}>
            <option value="">All blocks</option>
            {[...new Set(rooms.map((room) => room.block))].sort().map((item) => (
              <option key={item} value={item}>Block {item}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Filter by room type</span>
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">All room types</option>
            {[...new Set(rooms.map((room) => room.type))].sort().map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Filter by availability</span>
          <select value={availability} onChange={(event) => setAvailability(event.target.value)}>
            <option value="">Any availability</option>
            <option value="Available">Available</option>
            <option value="Partially occupied">Partially occupied</option>
            <option value="Occupied">Occupied</option>
          </select>
        </label>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {loading ? <p className="empty-state">Loading rooms…</p> : (
        <div className="rooms-layout">
          <div className="room-grid">
            {visibleRooms.map((room) => (
              <button
                type="button"
                key={room.id}
                className={`room-card ${selectedRoom?.id === room.id ? 'selected' : ''}`}
                onClick={() => showDetails(room)}
                aria-pressed={selectedRoom?.id === room.id}
              >
                <div className="room-card-top">
                  <span className="room-icon" aria-hidden="true">⌂</span>
                  <span className={`status-pill ${room.status === 'Available' ? 'success' : room.status === 'Occupied' ? 'danger' : 'warning'}`}>{room.status}</span>
                </div>
                <h2>{room.number}</h2>
                <p className="muted">Block {room.block} · {room.type}</p>
                <div className="room-card-meta">
                  <span>{room.occupied_beds}/{room.capacity} occupied</span>
                  <strong>{room.free_beds} free</strong>
                </div>
                <div className="room-meter" aria-label={`${room.occupied_beds} of ${room.capacity} beds occupied`}>
                  <span style={{ width: `${Math.min(100, ((room.occupied_beds + room.reserved_beds) / room.capacity) * 100)}%` }} />
                </div>
                <p className="room-price">{formatMoney(room.annual_fee)} <span>/ academic year</span></p>
              </button>
            ))}
            {!visibleRooms.length && <p className="empty-state">No rooms match those filters.</p>}
          </div>

          {selectedRoom && (
            <aside className="room-detail-panel" aria-label={`Details for ${selectedRoom.number}`}>
              <div className="detail-heading">
                <div>
                  <p className="eyebrow">Room details</p>
                  <h2>{selectedRoom.number}</h2>
                  <p className="muted">Block {selectedRoom.block} · {selectedRoom.type}</p>
                </div>
                <button className="icon-button" type="button" onClick={() => { setSelectedRoom(null); setBeds([]) }} aria-label="Close room details">×</button>
              </div>
              <div className="detail-stats">
                <div><strong>{selectedRoom.capacity}</strong><span>Capacity</span></div>
                <div><strong>{selectedRoom.occupied_beds}</strong><span>Occupied</span></div>
                <div><strong>{selectedRoom.free_beds}</strong><span>Free beds</span></div>
              </div>
              <h3>Bed availability</h3>
              <div className="bed-list">
                {beds.map((bed) => (
                  <div key={bed.id} className="bed-row">
                    <span>{bed.label}</span>
                    <span className={`status-pill ${bed.status === 'Available' ? 'success' : bed.status === 'Occupied' ? 'danger' : 'warning'}`}>{bed.status}</span>
                  </div>
                ))}
                {!beds.length && <p className="muted">No bed records found.</p>}
              </div>
              <p className="detail-fee"><span>Annual fee</span><strong>{formatMoney(selectedRoom.annual_fee)}</strong></p>
              <button className="button button-primary full-width" type="button" onClick={() => onBookBed(selectedRoom.id)} disabled={!selectedRoom.free_beds}>
                {selectedRoom.free_beds ? 'Choose a bed' : 'No beds available'}
              </button>
            </aside>
          )}
        </div>
      )}
    </section>
  )
}
