const express = require('express');
const bcrypt = require('bcryptjs');
const { authenticate, createToken, requireAuth, requireRole } = require('./auth');
const {
  filterRooms,
  maintenanceCategories,
  maintenanceStatuses,
  roles,
} = require('./domain');
const { HttpError, changeBookingStatus, createBooking, positiveId, recordPayment } = require('./services');

function createRouter(pool) {
  const router = express.Router();
  const auth = requireAuth(pool);
  const adminOnly = requireRole(roles.HOSTEL_ADMIN);

  router.get('/health', (_req, res) => res.json({ status: 'ok' }));

  router.post('/auth/register', async (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) {
      throw new HttpError(400, 'Enter your name, a valid email, and a password of at least 12 characters.');
    }
    const passwordHash = await bcrypt.hash(password, 12);
    try {
      const result = await pool.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, 'student') RETURNING id, name, email, role`,
        [name, email, passwordHash],
      );
      const user = result.rows[0];
      return res.status(201).json({ user, token: createToken(user) });
    } catch (error) {
      if (error.code === '23505') throw new HttpError(409, 'An account with that email already exists.');
      throw error;
    }
  });

  router.post('/auth/login', async (req, res) => {
    const body = req.body || {};
    const user = await authenticate(pool, body.email, body.password);
    if (!user) throw new HttpError(401, 'Email or password is incorrect.');
    return res.json({ user, token: createToken(user) });
  });

  router.get('/auth/me', auth, (req, res) => res.json({ user: req.user }));

  router.get('/rooms', auth, async (req, res) => {
    const result = await pool.query(
      `SELECT r.id, r.block, r.number, r.type, r.capacity, r.annual_fee,
              COUNT(b.id) FILTER (WHERE bk.status = 'approved')::int AS occupied_beds,
              COUNT(b.id) FILTER (WHERE bk.status = 'pending')::int AS reserved_beds,
              (r.capacity - COUNT(bk.id))::int AS free_beds,
              CASE
                WHEN COUNT(b.id) FILTER (WHERE bk.status = 'approved') >= r.capacity THEN 'Occupied'
                WHEN COUNT(bk.id) > 0 THEN 'Partially occupied'
                ELSE 'Available'
              END AS status
       FROM rooms r
       JOIN beds b ON b.room_id = r.id
       LEFT JOIN bookings bk ON bk.bed_id = b.id AND bk.status IN ('pending', 'approved')
       GROUP BY r.id
       ORDER BY r.block, r.number`,
    );
    return res.json({ rooms: filterRooms(result.rows, req.query) });
  });

  router.get('/rooms/:roomId/beds', auth, async (req, res) => {
    const roomId = positiveId(req.params.roomId, 'room');
    const result = await pool.query(
      `SELECT b.id, b.label,
              CASE bk.status WHEN 'pending' THEN 'Reserved' WHEN 'approved' THEN 'Occupied' ELSE 'Available' END AS status
       FROM beds b LEFT JOIN bookings bk ON bk.bed_id = b.id AND bk.status IN ('pending', 'approved')
       WHERE b.room_id = $1 ORDER BY b.label`,
      [roomId],
    );
    if (!result.rowCount) {
      const room = await pool.query('SELECT id FROM rooms WHERE id = $1', [roomId]);
      if (!room.rowCount) throw new HttpError(404, 'Room not found.');
    }
    return res.json({ beds: result.rows });
  });

  router.get('/bookings', auth, requireRole(roles.STUDENT, roles.HOSTEL_ADMIN), async (req, res) => {
    const values = [];
    const where = req.user.role === roles.STUDENT ? 'WHERE bk.student_id = $1' : '';
    if (where) values.push(req.user.id);
    const result = await pool.query(
      `SELECT bk.id, bk.status, bk.created_at, u.name AS student_name,
              r.block, r.number AS room_number, b.label AS bed_label, f.total_amount
       FROM bookings bk
       JOIN users u ON u.id = bk.student_id
       JOIN beds b ON b.id = bk.bed_id
       JOIN rooms r ON r.id = b.room_id
       LEFT JOIN fees f ON f.booking_id = bk.id
       ${where}
       ORDER BY bk.created_at DESC`,
      values,
    );
    return res.json({ bookings: result.rows });
  });

  router.post('/bookings', auth, requireRole(roles.STUDENT), async (req, res) => {
    const booking = await createBooking(pool, {
      studentId: req.user.id,
      bedId: Number((req.body || {}).bedId),
    });
    return res.status(201).json({ booking });
  });

  router.get('/maintenance', auth, requireRole(roles.STUDENT, roles.HOSTEL_ADMIN, roles.CLEANING_STAFF), async (req, res) => {
    const filters = [];
    const values = [];
    if (req.query.status && !maintenanceStatuses.includes(req.query.status)) {
      throw new HttpError(400, 'Choose a valid maintenance status filter.');
    }
    if (req.query.category && !maintenanceCategories.includes(req.query.category)) {
      throw new HttpError(400, 'Choose a valid maintenance category filter.');
    }
    if (req.user.role === roles.STUDENT) {
      values.push(req.user.id);
      filters.push(`m.student_id = $${values.length}`);
    }
    if (req.query.status) {
      values.push(req.query.status);
      filters.push(`m.status = $${values.length}`);
    }
    if (req.query.category) {
      values.push(req.query.category);
      filters.push(`m.category = $${values.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT m.id, m.title, m.category, m.description, m.status, m.created_at,
              u.name AS student_name, r.block, r.number AS room_number
       FROM maintenance_requests m
       JOIN users u ON u.id = m.student_id
       JOIN rooms r ON r.id = m.room_id
       ${where}
       ORDER BY m.created_at DESC`,
      values,
    );
    return res.json({ requests: result.rows });
  });

  router.post('/maintenance', auth, requireRole(roles.STUDENT), async (req, res) => {
    const body = req.body || {};
    const title = String(body.title || '').trim();
    const description = String(body.description || '').trim();
    if (!maintenanceCategories.includes(body.category) || title.length < 3 || title.length > 200 || description.length < 5 || description.length > 2000) {
      throw new HttpError(400, 'Enter a title, description, and valid maintenance category.');
    }
    const result = await pool.query(
      `INSERT INTO maintenance_requests (student_id, room_id, category, title, description)
       SELECT $1, r.id, $3, $4, $5 FROM rooms r
       WHERE r.id = $2 AND EXISTS (
         SELECT 1 FROM bookings bk JOIN beds b ON b.id = bk.bed_id
         WHERE bk.student_id = $1 AND b.room_id = r.id AND bk.status = 'approved'
       )
       RETURNING id, title, category, description, status, created_at`,
      [req.user.id, body.roomId, body.category, title, description],
    );
    if (!result.rowCount) throw new HttpError(400, 'Choose a valid room.');
    return res.status(201).json({ request: result.rows[0] });
  });

  router.patch('/maintenance/:requestId/status', auth, requireRole(roles.HOSTEL_ADMIN, roles.CLEANING_STAFF), async (req, res) => {
    const status = (req.body || {}).status;
    if (!maintenanceStatuses.includes(status)) throw new HttpError(400, 'Choose a valid ticket status.');
    const result = await pool.query(
      `UPDATE maintenance_requests SET status = $2, updated_at = NOW()
       WHERE id = $1 RETURNING id, status`,
      [positiveId(req.params.requestId, 'maintenance request'), status],
    );
    if (!result.rowCount) throw new HttpError(404, 'Maintenance request not found.');
    return res.json({ request: result.rows[0] });
  });

  router.get('/fees', auth, requireRole(roles.STUDENT, roles.HOSTEL_ADMIN, roles.MESS_ADMIN), async (req, res) => {
    const values = [];
    const where = req.user.role === roles.STUDENT ? 'WHERE bk.student_id = $1' : '';
    if (where) values.push(req.user.id);
    const result = await pool.query(
      `SELECT f.id, f.total_amount, bk.id AS booking_id, bk.status AS booking_status,
              u.name AS student_name, r.block, r.number AS room_number, b.label AS bed_label,
              COALESCE(
                json_agg(json_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'receipt_no', p.receipt_no)
                         ORDER BY p.paid_on DESC) FILTER (WHERE p.id IS NOT NULL),
                '[]'::json
              ) AS payments,
              COALESCE(SUM(p.amount), 0)::numeric AS total_paid,
              GREATEST(f.total_amount - COALESCE(SUM(p.amount), 0), 0)::numeric AS balance,
              CASE WHEN f.total_amount > 0
                THEN LEAST(100, ROUND(COALESCE(SUM(p.amount), 0) * 100 / f.total_amount))::int
                ELSE 0
              END AS progress_percent
       FROM fees f
       JOIN bookings bk ON bk.id = f.booking_id
       JOIN users u ON u.id = bk.student_id
       JOIN beds b ON b.id = bk.bed_id
       JOIN rooms r ON r.id = b.room_id
       LEFT JOIN payments p ON p.fee_id = f.id
       ${where}
       GROUP BY f.id, bk.id, u.id, r.id, b.id
       ORDER BY bk.created_at DESC`,
      values,
    );
    return res.json({ fees: result.rows });
  });

  router.post('/fees/:feeId/payments', auth, requireRole(roles.HOSTEL_ADMIN, roles.MESS_ADMIN), async (req, res) => {
    const payment = await recordPayment(pool, req.params.feeId, (req.body || {}).amount);
    return res.status(201).json({ payment });
  });

  router.get('/admin/summary', auth, adminOnly, async (_req, res) => {
    const [users, roomCount, beds, bookings, maintenance] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS students FROM users WHERE role = 'student'`),
      pool.query('SELECT COUNT(*)::int AS rooms FROM rooms'),
      pool.query(
        `SELECT COUNT(*) FILTER (
                  WHERE NOT EXISTS (
                    SELECT 1 FROM bookings bk
                    WHERE bk.bed_id = b.id AND bk.status IN ('pending', 'approved')
                  )
                )::int AS available_beds,
                COUNT(*) FILTER (
                  WHERE EXISTS (
                    SELECT 1 FROM bookings bk
                    WHERE bk.bed_id = b.id AND bk.status = 'approved'
                  )
                )::int AS occupied_beds
         FROM beds b`,
      ),
      pool.query(`SELECT COUNT(*)::int AS pending_bookings FROM bookings WHERE status = 'pending'`),
      pool.query(`SELECT COUNT(*)::int AS open_maintenance FROM maintenance_requests WHERE status != 'Resolved'`),
    ]);
    return res.json({
      students: users.rows[0].students,
      rooms: roomCount.rows[0].rooms,
      availableBeds: beds.rows[0].available_beds,
      occupiedBeds: beds.rows[0].occupied_beds,
      pendingBookings: bookings.rows[0].pending_bookings,
      openMaintenance: maintenance.rows[0].open_maintenance,
    });
  });

  router.post('/admin/bookings/assign', auth, adminOnly, async (req, res) => {
    const body = req.body || {};
    const studentId = positiveId(body.studentId, 'student');
    const student = await pool.query(`SELECT id FROM users WHERE id = $1 AND role = 'student'`, [studentId]);
    if (!student.rowCount) throw new HttpError(404, 'Student account not found.');
    const booking = await createBooking(pool, {
      studentId,
      bedId: Number(body.bedId),
      status: 'approved',
    });
    return res.status(201).json({ booking });
  });

  router.patch('/admin/bookings/:bookingId', auth, adminOnly, async (req, res) => {
    const booking = await changeBookingStatus(pool, req.params.bookingId, (req.body || {}).status);
    return res.json({ booking });
  });

  router.get('/admin/users', auth, adminOnly, async (req, res) => {
    const values = [];
    const filters = [];
    if (req.query.role && !Object.values(roles).includes(req.query.role)) {
      throw new HttpError(400, 'Choose a valid user role filter.');
    }
    if (req.query.role) {
      values.push(req.query.role);
      filters.push(`u.role = $${values.length}`);
    }
    if (req.query.search) {
      values.push(`%${String(req.query.search).trim()}%`);
      filters.push(`(u.name ILIKE $${values.length} OR u.email ILIKE $${values.length})`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.role, u.created_at,
              r.block, r.number AS room_number
       FROM users u
       LEFT JOIN bookings bk ON bk.student_id = u.id AND bk.status = 'approved'
       LEFT JOIN beds b ON b.id = bk.bed_id
       LEFT JOIN rooms r ON r.id = b.room_id
       ${where}
       ORDER BY u.name`,
      values,
    );
    return res.json({ users: result.rows });
  });

  router.patch('/admin/users/:userId/role', auth, adminOnly, async (req, res) => {
    const role = (req.body || {}).role;
    if (!Object.values(roles).includes(role)) throw new HttpError(400, 'Choose a valid user role.');
    if (String(req.user.id) === String(req.params.userId) && role !== roles.HOSTEL_ADMIN) {
      throw new HttpError(400, 'You cannot remove your own administrator access.');
    }
    const result = await pool.query(
      `UPDATE users SET role = $2 WHERE id = $1
       RETURNING id, name, email, role`,
      [positiveId(req.params.userId, 'user'), role],
    );
    if (!result.rowCount) throw new HttpError(404, 'User account not found.');
    return res.json({ user: result.rows[0] });
  });

  router.use((error, _req, res, _next) => {
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    console.error('Request failed:', error);
    return res.status(500).json({ error: 'The request could not be completed.' });
  });

  return router;
}

module.exports = { createRouter };
