const bcrypt = require('bcryptjs');

const demoRooms = [
  { block: 'A', number: 'A-101', type: 'Single', capacity: 1, fee: 5600 },
  { block: 'A', number: 'A-102', type: 'Double', capacity: 2, fee: 4800 },
  { block: 'B', number: 'B-204', type: 'Double', capacity: 4, fee: 4800 },
  { block: 'B', number: 'B-205', type: 'Single', capacity: 1, fee: 5600 },
  { block: 'C', number: 'C-101', type: 'Triple', capacity: 3, fee: 4200 },
];

async function ensureUser(pool, { name, email, password, role }) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await pool.query(
    'SELECT id, name, email, role FROM users WHERE email = $1',
    [normalizedEmail],
  );
  if (existing.rowCount) return existing.rows[0];
  if (String(password).length < 12) {
    throw new Error(`The configured password for ${normalizedEmail} must contain at least 12 characters.`);
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const result = await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, name, email, role`,
    [name, normalizedEmail, passwordHash, role],
  );
  if (result.rowCount) return result.rows[0];
  const concurrentInsert = await pool.query(
    'SELECT id, name, email, role FROM users WHERE email = $1',
    [normalizedEmail],
  );
  if (!concurrentInsert.rowCount) throw new Error(`Could not create configured account ${normalizedEmail}.`);
  return concurrentInsert.rows[0];
}

async function seedDemoData(pool) {
  for (const room of demoRooms) {
    const result = await pool.query(
      `INSERT INTO rooms (block, number, type, capacity, annual_fee)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (block, number) DO NOTHING
       RETURNING id`,
      [room.block, room.number, room.type, room.capacity, room.fee],
    );
    const roomId = result.rows[0]?.id
      || (await pool.query('SELECT id FROM rooms WHERE block = $1 AND number = $2', [room.block, room.number])).rows[0].id;
    for (let index = 1; index <= room.capacity; index += 1) {
      await pool.query(
        'INSERT INTO beds (room_id, label) VALUES ($1, $2) ON CONFLICT (room_id, label) DO NOTHING',
        [roomId, `Bed ${index}`],
      );
    }
  }

  if (Boolean(process.env.ADMIN_EMAIL) !== Boolean(process.env.ADMIN_PASSWORD)) {
    throw new Error('Set both ADMIN_EMAIL and ADMIN_PASSWORD to seed the hostel administrator.');
  }
  if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 12) {
    throw new Error('ADMIN_PASSWORD must contain at least 12 characters.');
  }
  if (process.env.ADMIN_EMAIL) {
    await ensureUser(pool, {
      name: 'Hostel Administrator',
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
      role: 'hostel_admin',
    });
  }

  if (!process.env.DEMO_STUDENT_PASSWORD) return;
  if (!process.env.DEMO_STUDENT_EMAIL) {
    throw new Error('Set DEMO_STUDENT_EMAIL when configuring DEMO_STUDENT_PASSWORD.');
  }
  if (process.env.DEMO_STUDENT_PASSWORD.length < 12) {
    throw new Error('DEMO_STUDENT_PASSWORD must contain at least 12 characters.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingStudent = await client.query(
      'SELECT id, role FROM users WHERE email = $1',
      [process.env.DEMO_STUDENT_EMAIL.trim().toLowerCase()],
    );
    if (existingStudent.rowCount && existingStudent.rows[0].role !== 'student') {
      console.warn('Demo sample data was skipped because DEMO_STUDENT_EMAIL belongs to an existing non-student account.');
      await client.query('COMMIT');
      return;
    }

    const marker = await client.query(
      `INSERT INTO seed_markers (name) VALUES ('figma-sample-student-v1')
       ON CONFLICT (name) DO NOTHING RETURNING name`,
    );
    if (!marker.rowCount) {
      await client.query('COMMIT');
      return;
    }

    const student = await ensureUser(client, {
      name: 'Ama Serwaa Mensah',
      email: process.env.DEMO_STUDENT_EMAIL,
      password: process.env.DEMO_STUDENT_PASSWORD,
      role: 'student',
    });
    if (student.role !== 'student') throw new Error('The configured sample account already exists with a non-student role.');

    const bed = await client.query(
      `SELECT b.id, r.id AS room_id
       FROM beds b JOIN rooms r ON r.id = b.room_id
       WHERE r.block = 'B' AND r.number = 'B-204' AND b.label = 'Bed 2'`,
    );
    if (!bed.rowCount) throw new Error('Sample room Block B B-204 Bed 2 could not be found.');
    const active = await client.query(
      `SELECT id FROM bookings
       WHERE bed_id = $1 AND student_id = $2 AND status IN ('pending', 'approved')`,
      [bed.rows[0].id, student.id],
    );
    let bookingId = active.rows[0]?.id;
    if (!bookingId) {
      const otherOccupant = await client.query(
        `SELECT id FROM bookings WHERE bed_id = $1 AND status IN ('pending', 'approved')`,
        [bed.rows[0].id],
      );
      if (otherOccupant.rowCount) {
        console.warn('Sample booking for Ama was skipped because Block B Room B-204 Bed 2 is assigned to another student.');
        await client.query('COMMIT');
        return;
      }
      const booking = await client.query(
        `INSERT INTO bookings (student_id, bed_id, status)
         VALUES ($1, $2, 'approved') RETURNING id`,
        [student.id, bed.rows[0].id],
      );
      bookingId = booking.rows[0].id;
    }
    const fee = await client.query(
      `INSERT INTO fees (booking_id, total_amount) VALUES ($1, 4800)
       ON CONFLICT (booking_id) DO UPDATE SET total_amount = EXCLUDED.total_amount
       RETURNING id`,
      [bookingId],
    );
    await client.query(
      `INSERT INTO payments (fee_id, amount, paid_on, receipt_no)
       VALUES ($1, 1800, '2026-08-15', 'SAMPLE-AMA-001'),
              ($1, 1400, '2026-09-10', 'SAMPLE-AMA-002')
       ON CONFLICT (receipt_no) DO NOTHING`,
      [fee.rows[0].id],
    );

    const tickets = [
      { title: 'Leaking tap', category: 'Plumbing', description: 'The bathroom tap is dripping.', status: 'In Progress' },
      { title: 'Wi-Fi drops in room', category: 'Wi-Fi', description: 'The connection drops several times a day.', status: 'Resolved' },
      { title: 'Broken ceiling light', category: 'Electrical', description: 'The main ceiling light is not working.', status: 'Open' },
    ];
    for (const ticket of tickets) {
      await client.query(
        `INSERT INTO maintenance_requests (student_id, room_id, category, title, description, status)
         SELECT $1, $2, $3, $4, $5, $6
         WHERE NOT EXISTS (
           SELECT 1 FROM maintenance_requests WHERE student_id = $1 AND title = $4
         )`,
        [student.id, bed.rows[0].room_id, ticket.category, ticket.title, ticket.description, ticket.status],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { demoRooms, ensureUser, seedDemoData };
