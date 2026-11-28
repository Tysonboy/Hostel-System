const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32 || secret.toLowerCase().includes('replace-with')) {
    throw new Error('JWT_SECRET must be set to a unique random value of at least 32 characters.');
  }
  return secret;
}

function createToken(user) {
  return jwt.sign({ sub: String(user.id) }, getJwtSecret(), { expiresIn: '8h' });
}

async function authenticate(pool, email, password) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const result = await pool.query(
    'SELECT id, name, email, role, password_hash FROM users WHERE email = $1',
    [normalizedEmail],
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(String(password || ''), user.password_hash))) {
    return null;
  }
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

function requireAuth(pool) {
  return async (req, res, next) => {
    const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Authentication required.' });

    let claims;
    try {
      claims = jwt.verify(token, getJwtSecret());
    } catch {
      return res.status(401).json({ error: 'Your session is invalid or has expired. Please sign in again.' });
    }

    const result = await pool.query(
      'SELECT id, name, email, role FROM users WHERE id = $1',
      [claims.sub],
    );
    if (!result.rowCount) return res.status(401).json({ error: 'This account is no longer available.' });
    req.user = result.rows[0];
    return next();
  };
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

module.exports = { authenticate, createToken, getJwtSecret, requireAuth, requireRole };
