const roles = Object.freeze({
  STUDENT: 'student',
  HOSTEL_ADMIN: 'hostel_admin',
  CLEANING_STAFF: 'cleaning_staff',
  MESS_ADMIN: 'mess_admin',
});

const activeBookingStatuses = Object.freeze(['pending', 'approved']);
const maintenanceCategories = Object.freeze(['Cleaning', 'Plumbing', 'Electrical', 'Wi-Fi']);
const maintenanceStatuses = Object.freeze(['Open', 'In Progress', 'Resolved']);

const permissions = Object.freeze({
  dashboard: Object.values(roles),
  rooms: Object.values(roles),
  booking: [roles.STUDENT],
  'my-bookings': [roles.STUDENT, roles.HOSTEL_ADMIN],
  maintenance: [roles.STUDENT, roles.HOSTEL_ADMIN, roles.CLEANING_STAFF],
  fees: [roles.STUDENT, roles.HOSTEL_ADMIN, roles.MESS_ADMIN],
  notifications: [roles.STUDENT],
  profile: Object.values(roles),
  admin: [roles.HOSTEL_ADMIN],
});

function canAccess(role, resource) {
  return Boolean(permissions[resource]?.includes(role));
}

function filterRooms(rooms, filters = {}) {
  const block = String(filters.block || '').trim().toLowerCase();
  const type = String(filters.type || '').trim().toLowerCase();
  const availability = String(filters.availability || '').trim().toLowerCase();

  return rooms.filter((room) => {
    const matchesBlock = !block || String(room.block).toLowerCase() === block;
    const matchesType = !type || String(room.type).toLowerCase() === type;
    const status = room.status?.toLowerCase();
    const matchesAvailability = !availability
      || (availability === 'available' && (room.free_beds ?? 0) > 0)
      || (availability === 'occupied' && status === 'occupied')
      || availability === status;
    return matchesBlock && matchesType && matchesAvailability;
  });
}

function toMinorUnits(value) {
  const text = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) {
    throw new TypeError('Currency amounts must be non-negative and have at most two decimal places.');
  }
  const [whole, fraction = ''] = text.split('.');
  const minorUnits = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(minorUnits)) throw new TypeError('Currency amount is outside the supported range.');
  return minorUnits;
}

function calculateFeeBalance(totalAmount, payments) {
  const totalMinor = toMinorUnits(totalAmount);
  const paidMinor = payments.reduce((sum, payment) => sum + toMinorUnits(payment.amount), 0);
  const total = totalMinor / 100;
  const paid = paidMinor / 100;
  const balanceMinor = Math.max(0, totalMinor - paidMinor);
  return {
    total,
    paid,
    balance: balanceMinor / 100,
    progress: totalMinor > 0 ? Math.min(100, Math.round((paidMinor / totalMinor) * 100)) : 0,
  };
}

module.exports = {
  activeBookingStatuses,
  canAccess,
  calculateFeeBalance,
  filterRooms,
  maintenanceCategories,
  maintenanceStatuses,
  permissions,
  roles,
  toMinorUnits,
};
