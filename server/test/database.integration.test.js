require('dotenv').config();
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const { Pool } = require('pg');
const { migrate } = require('../migrate');
const { createBooking, recordPayment } = require('../services');

test('PostgreSQL persists migrations and rejects duplicate active bed requests', {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const suffix = randomUUID();
  let userId;
  let roomId;
  let bedId;
  let bookingId;

  try {
    await migrate(pool);
    const user = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Booking Integration Test', $1, 'test-hash', 'student') RETURNING id`,
      [`booking-${suffix}@example.test`],
    );
    userId = user.rows[0].id;
    const room = await pool.query(
      `INSERT INTO rooms (block, number, type, capacity, annual_fee)
       VALUES ($1, $2, 'Single', 1, 4800) RETURNING id`,
      [`TEST-${suffix.slice(0, 8)}`, 'T-1'],
    );
    roomId = room.rows[0].id;
    const bed = await pool.query(
      `INSERT INTO beds (room_id, label) VALUES ($1, 'Bed 1') RETURNING id`,
      [roomId],
    );
    bedId = bed.rows[0].id;

    const attempts = await Promise.allSettled([
      createBooking(pool, { studentId: userId, bedId }),
      createBooking(pool, { studentId: userId, bedId }),
    ]);
    const successful = attempts.filter((result) => result.status === 'fulfilled');
    const rejected = attempts.filter((result) => result.status === 'rejected');
    assert.equal(successful.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.status, 409);
    bookingId = successful[0].value.id;

    const fee = await pool.query('SELECT id FROM fees WHERE booking_id = $1', [bookingId]);
    const payment = await recordPayment(pool, fee.rows[0].id, 1200);
    assert.equal(Number(payment.amount), 1200);
    await assert.rejects(recordPayment(pool, fee.rows[0].id, 3600.01), { status: 400 });
    const balance = await pool.query(
      `SELECT f.total_amount - COALESCE(SUM(p.amount), 0) AS balance
       FROM fees f LEFT JOIN payments p ON p.fee_id = f.id
       WHERE f.id = $1 GROUP BY f.id`,
      [fee.rows[0].id],
    );
    assert.equal(Number(balance.rows[0].balance), 3600);

    await migrate(pool);
    const persistedRoom = await pool.query('SELECT id FROM rooms WHERE id = $1', [roomId]);
    assert.equal(persistedRoom.rowCount, 1);
  } finally {
    if (bookingId) {
      await pool.query('DELETE FROM payments WHERE fee_id IN (SELECT id FROM fees WHERE booking_id = $1)', [bookingId]);
      await pool.query('DELETE FROM fees WHERE booking_id = $1', [bookingId]);
      await pool.query('DELETE FROM bookings WHERE id = $1', [bookingId]);
    }
    if (bedId) await pool.query('DELETE FROM beds WHERE id = $1', [bedId]);
    if (roomId) await pool.query('DELETE FROM rooms WHERE id = $1', [roomId]);
    if (userId) await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    await pool.end();
  }
});
