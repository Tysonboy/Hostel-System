const { randomUUID } = require('node:crypto');
const { activeBookingStatuses, toMinorUnits } = require('./domain');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function positiveId(value, label) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, `Choose a valid ${label}.`);
  return id;
}

async function transaction(pool, action) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      throw new HttpError(409, 'That bed has already been requested or assigned.');
    }
    throw error;
  } finally {
    client.release();
  }
}

async function createBooking(pool, { studentId, bedId, status = 'pending' }) {
  bedId = positiveId(bedId, 'bed');
  if (!activeBookingStatuses.includes(status)) {
    throw new HttpError(400, 'Invalid initial booking status.');
  }

  return transaction(pool, async (client) => {
    const bed = await client.query(
      `SELECT b.id, r.annual_fee
       FROM beds b JOIN rooms r ON r.id = b.room_id
       WHERE b.id = $1 FOR UPDATE OF b`,
      [bedId],
    );
    if (!bed.rowCount) throw new HttpError(404, 'That bed could not be found.');

    const activeBooking = await client.query(
      `SELECT id FROM bookings WHERE bed_id = $1 AND status IN ('pending', 'approved')`,
      [bedId],
    );
    if (activeBooking.rowCount) throw new HttpError(409, 'That bed is no longer available.');

    const booking = await client.query(
      `INSERT INTO bookings (student_id, bed_id, status)
       VALUES ($1, $2, $3) RETURNING id, student_id, bed_id, status, created_at`,
      [studentId, bedId, status],
    );
    await client.query(
      'INSERT INTO fees (booking_id, total_amount) VALUES ($1, $2)',
      [booking.rows[0].id, bed.rows[0].annual_fee],
    );
    return booking.rows[0];
  });
}

async function changeBookingStatus(pool, bookingId, status) {
  bookingId = positiveId(bookingId, 'booking');
  if (!['approved', 'rejected', 'released'].includes(status)) {
    throw new HttpError(400, 'Choose Approved, Rejected, or Released.');
  }
  return transaction(pool, async (client) => {
    const booking = await client.query(
      'SELECT id, status FROM bookings WHERE id = $1 FOR UPDATE',
      [bookingId],
    );
    if (!booking.rowCount) throw new HttpError(404, 'Booking not found.');
    if (booking.rows[0].status !== 'pending' && status !== 'released') {
      throw new HttpError(409, 'Only pending bookings can be approved or rejected.');
    }
    const updated = await client.query(
      'UPDATE bookings SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING id, status',
      [bookingId, status],
    );
    return updated.rows[0];
  });
}

async function recordPayment(pool, feeId, amount) {
  feeId = positiveId(feeId, 'fee record');
  let paymentMinorUnits;
  try {
    paymentMinorUnits = toMinorUnits(amount);
  } catch {
    throw new HttpError(400, 'Enter a valid payment amount with no more than two decimal places.');
  }
  if (paymentMinorUnits <= 0) throw new HttpError(400, 'Enter a payment amount greater than zero.');
  return transaction(pool, async (client) => {
    const fee = await client.query(
      'SELECT total_amount FROM fees WHERE id = $1 FOR UPDATE',
      [feeId],
    );
    if (!fee.rowCount) throw new HttpError(404, 'Fee record not found.');
    const payments = await client.query('SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE fee_id = $1', [feeId]);
    const balanceMinorUnits = toMinorUnits(fee.rows[0].total_amount) - toMinorUnits(payments.rows[0].paid);
    if (paymentMinorUnits > balanceMinorUnits) throw new HttpError(400, 'Payment cannot exceed the remaining balance.');

    const receiptNo = `REC-${randomUUID().slice(0, 12).toUpperCase()}`;
    const paymentAmount = `${Math.floor(paymentMinorUnits / 100)}.${String(paymentMinorUnits % 100).padStart(2, '0')}`;
    const payment = await client.query(
      `INSERT INTO payments (fee_id, amount, receipt_no)
       VALUES ($1, $2, $3) RETURNING id, amount, paid_on, receipt_no`,
      [feeId, paymentAmount, receiptNo],
    );
    return payment.rows[0];
  });
}

module.exports = { HttpError, changeBookingStatus, createBooking, positiveId, recordPayment, transaction };
