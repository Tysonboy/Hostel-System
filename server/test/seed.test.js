const assert = require('node:assert/strict');
const test = require('node:test');
const { seedDemoData } = require('../seed');

test('skips demo data when its configured email belongs to a non-student', async () => {
  const originalEnvironment = {
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    DEMO_STUDENT_EMAIL: process.env.DEMO_STUDENT_EMAIL,
    DEMO_STUDENT_PASSWORD: process.env.DEMO_STUDENT_PASSWORD,
  };
  process.env.ADMIN_EMAIL = '';
  process.env.ADMIN_PASSWORD = '';
  process.env.DEMO_STUDENT_EMAIL = 'occupied@example.com';
  process.env.DEMO_STUDENT_PASSWORD = 'a-valid-demo-password';

  const clientQueries = [];
  const pool = {
    async query(query) {
      if (query.startsWith('INSERT INTO rooms')) return { rows: [{ id: 1 }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    async connect() {
      return {
        async query(query) {
          clientQueries.push(query);
          if (query === 'SELECT id, role FROM users WHERE email = $1') {
            return { rows: [{ id: 1, role: 'hostel_admin' }], rowCount: 1 };
          }
          return { rows: [], rowCount: 1 };
        },
        release() {},
      };
    },
  };
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(message);

  try {
    await seedDemoData(pool);
  } finally {
    console.warn = originalWarn;
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  assert.ok(clientQueries.includes('COMMIT'));
  assert.ok(!clientQueries.some((query) => query.includes('seed_markers')));
  assert.equal(warnings.length, 1);
});
