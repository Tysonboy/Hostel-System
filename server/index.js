require('dotenv').config();
const cors = require('cors');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { getJwtSecret } = require('./auth');
const { createPool } = require('./db');
const { migrate } = require('./migrate');
const { createRouter } = require('./routes');
const { seedDemoData } = require('./seed');

async function start() {
  getJwtSecret();
  const pool = createPool();
  try {
    await migrate(pool);
    await seedDemoData(pool);
  } catch (error) {
    await pool.end();
    throw error;
  }

  const app = express();
  app.use(cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const allowedOrigin = process.env.CLIENT_ORIGIN;
      const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
      const isRender = /^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin);
      if (isLocal || isRender || (allowedOrigin && origin === allowedOrigin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin is not allowed.'));
    },
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', createRouter(pool));
  const clientBuild = path.join(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(clientBuild)) app.use(express.static(clientBuild));

  const port = Number(process.env.PORT || 3001);
  const server = app.listen(port, () => console.log(`Hostel API listening on http://localhost:${port}`));
  const shutdown = () => {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('Hostel API could not start:', error);
  process.exitCode = 1;
});
