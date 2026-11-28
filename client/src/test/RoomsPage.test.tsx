import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RoomsPage } from '../RoomsPage'
import type { Room } from '../types'

const rooms: Room[] = [
  { id: 1, block: 'B', number: 'B-204', type: 'Double', capacity: 4, annual_fee: 4800, occupied_beds: 1, reserved_beds: 1, free_beds: 2, status: 'Partially occupied' },
  { id: 2, block: 'A', number: 'A-101', type: 'Single', capacity: 1, annual_fee: 5600, occupied_beds: 1, reserved_beds: 0, free_beds: 0, status: 'Occupied' },
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('RoomsPage', () => {
  it('renders room capacity and filters by room type', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      const payload = url.includes('/beds')
        ? { beds: [{ id: 20, label: 'Bed 1', status: 'Available' }] }
        : { rooms }
      return { ok: true, json: async () => payload } as Response
    }))

    render(<RoomsPage onBookBed={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'Rooms' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /B-204/ })).toHaveTextContent('1/4 occupied')

    fireEvent.change(screen.getByLabelText('Filter by room type'), { target: { value: 'Single' } })
    expect(screen.getByRole('button', { name: /A-101/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /B-204/ })).not.toBeInTheDocument()
  })

  it('shows bed details after selecting a room', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const payload = String(input).includes('/beds')
        ? { beds: [{ id: 20, label: 'Bed 1', status: 'Available' }] }
        : { rooms }
      return { ok: true, json: async () => payload } as Response
    }))
    const onBookBed = vi.fn()
    render(<RoomsPage onBookBed={onBookBed} />)

    fireEvent.click(await screen.findByRole('button', { name: /B-204/ }))
    expect(await screen.findByRole('complementary', { name: 'Details for B-204' })).toBeInTheDocument()
    expect(screen.getByText('Bed 1')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('complementary')).getByRole('button', { name: 'Choose a bed' }))
    expect(onBookBed).toHaveBeenCalledWith(1)
  })
})
