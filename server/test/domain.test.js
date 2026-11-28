const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const {
  canAccess,
  calculateFeeBalance,
  filterRooms,
  roles,
} = require('../domain');
const { createBooking, recordPayment } = require('../services');
const { requireRole } = require('../auth');

test('room filters combine block, type, and availability', () => {
  const rooms = [
    { block: 'B', type: 'Double', free_beds: 2, status: 'Partially occupied' },
    { block: 'B', type: 'Single', free_beds: 0, status: 'Occupied' },
    { block: 'A', type: 'Double', free_beds: 1, status: 'Partially occupied' },
  ];

  assert.deepEqual(filterRooms(rooms, { type: 'DOUBLE', availability: 'available' }), [rooms[0], rooms[2]]);
  assert.deepEqual(filterRooms(rooms, { block: 'B', availability: 'occupied' }), [rooms[1]]);
});

test('active booking prevents a second request and rolls back the transaction', async () => {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes('SELECT b.id, r.annual_fee')) return { rowCount: 1, rows: [{ id: 8, annual_fee: '4800' }] };
      if (sql.includes('SELECT id FROM bookings')) return { rowCount: 1, rows: [{ id: 77 }] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client };

  await assert.rejects(createBooking(pool, { studentId: 3, bedId: 8 }), { status: 409 });
  assert.ok(statements.includes('BEGIN'));
  assert.ok(statements.includes('ROLLBACK'));
  assert.ok(statements.some((sql) => sql.includes('FOR UPDATE OF b')));
  assert.ok(!statements.some((sql) => sql.includes('INSERT INTO bookings')));

  const migration = await fs.readFile(path.join(__dirname, '..', 'migrations', '001_initial.sql'), 'utf8');
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS one_active_booking_per_bed[\s\S]+WHERE status IN \('pending', 'approved'\)/);
});

test('payment service compares and writes exact cents', async () => {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (sql.includes('SELECT total_amount FROM fees')) return { rowCount: 1, rows: [{ total_amount: '0.30' }] };
      if (sql.includes('SELECT COALESCE(SUM(amount)')) return { rowCount: 1, rows: [{ paid: '0.20' }] };
      if (sql.includes('INSERT INTO payments')) return { rowCount: 1, rows: [{ id: 1, amount: values[1] }] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client };

  const payment = await recordPayment(pool, 1, '0.10');
  assert.equal(payment.amount, '0.10');
  await assert.rejects(recordPayment(pool, 1, '0.11'), { status: 400 });
  await assert.rejects(recordPayment(pool, 1, '0.101'), { status: 400 });
});

test('fee totals calculate partial balances and cap paid progress', () => {
  assert.deepEqual(calculateFeeBalance(4800, [{ amount: '1800' }, { amount: '1400' }]), {
    total: 4800,
    paid: 3200,
    balance: 1600,
    progress: 67,
  });
  assert.equal(calculateFeeBalance(120, [{ amount: 150 }]).balance, 0);
  assert.deepEqual(calculateFeeBalance('0.30', [{ amount: '0.10' }, { amount: '0.20' }]), {
    total: 0.3,
    paid: 0.3,
    balance: 0,
    progress: 100,
  });
});

test('roles restrict admin, cleaning, and fee routes', () => {
  assert.equal(canAccess(roles.STUDENT, 'admin'), false);
  assert.equal(canAccess(roles.CLEANING_STAFF, 'maintenance'), true);
  assert.equal(canAccess(roles.CLEANING_STAFF, 'fees'), false);
  assert.equal(canAccess(roles.MESS_ADMIN, 'fees'), true);
  assert.equal(canAccess(roles.MESS_ADMIN, 'maintenance'), false);
});

test('role middleware responds with 403 when a role is not permitted', () => {
  let statusCode = 200;
  let payload;
  let continued = false;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(value) {
      payload = value;
      return this;
    },
  };
  requireRole('hostel_admin')({ user: { role: 'student' } }, response, () => { continued = true });
  assert.equal(statusCode, 403);
  assert.equal(payload.error, 'You do not have permission to perform this action.');
  assert.equal(continued, false);
});
