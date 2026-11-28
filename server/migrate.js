require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const { createPool } = require('./db');

async function migrate(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  const directory = path.join(__dirname, 'migrations');
  const migrations = (await fs.readdir(directory)).filter((name) => name.endsWith('.sql')).sort();

  for (const name of migrations) {
    const { rowCount } = await pool.query('SELECT name FROM schema_migrations WHERE name = $1', [name]);
    if (rowCount) continue;

    const sql = await fs.readFile(path.join(directory, name), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
      console.log(`Applied migration ${name}`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

if (require.main === module) {
  const pool = createPool();
  migrate(pool)
    .then(() => pool.end())
    .catch(async (error) => {
      console.error('Database migration failed:', error);
      await pool.end();
      process.exitCode = 1;
    });
}

module.exports = { migrate };
