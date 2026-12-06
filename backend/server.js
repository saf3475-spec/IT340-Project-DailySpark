require('dotenv').config();
const crypto = require('crypto');
const { generateSecret, generateURI, verify: verifyTotp } = require('otplib');
const QRCode = require('qrcode');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const express = require('express');
const bcrypt = require('bcrypt');
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const HOST = '192.168.56.11';
const PORT = 3000;
const ALLOWED_SOURCES = ['192.168.56.10'];      // only the front-end VM
const BCRYPT_ROUNDS = 12;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const pool = new Pool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: 5432,
});

// Simple log: timestamp, event, details (never passwords)
fs.mkdirSync(path.join(__dirname, 'logs'), { recursive: true });
function log(event, details = {}) {
  const line = `${new Date().toISOString()} ${event} ${JSON.stringify(details)}\n`;
  process.stdout.write(line);
  fs.appendFile(path.join(__dirname, 'logs', 'app.log'), line, () => { });
}

//JSON Web Token configuration
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  log('CONFIG_ERROR', { message: 'JWT_SECRET missing or too short' });
  process.exit(1);
}
const COOKIE_NAME = 'ds_token';
const TOKEN_TTL_SECONDS = 60 * 60; // 1 hour
const COOKIE_OPTS = {
  httpOnly: true,       // JavaScript in the browser cannot read it
  sameSite: 'strict',   // not sent on requests started by other sites
  secure: false,        // set to true if we add HTTPS
  path: '/',
};

// ---- MFA config ----
const MFA_KEY_HEX = process.env.MFA_ENC_KEY;
if (!MFA_KEY_HEX || !/^[0-9a-fA-F]{64}$/.test(MFA_KEY_HEX)) {
  log('CONFIG_ERROR', { message: 'MFA_ENC_KEY missing or not 64 hex characters' });
  process.exit(1);
}
const MFA_KEY = Buffer.from(MFA_KEY_HEX, 'hex');   // 32 bytes = AES-256
const PENDING_COOKIE = 'ds_pending';
const PENDING_TTL_SECONDS = 5 * 60;
const MFA_ISSUER = 'Daily Spark';
const MFA_MAX_FAILS = 5;
const MFA_LOCK_MS = 5 * 60 * 1000;

// Encrypt the TOTP secret before it goes in the database (AES-256-GCM)
function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MFA_KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}
function decryptSecret(stored) {
  const buf = Buffer.from(stored, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', MFA_KEY, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}

// ---- Token helpers ----
function issueSession(res, user) {
  const token = jwt.sign(
    { sub: String(user.id), username: user.username },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: TOKEN_TTL_SECONDS }
  );
  res.cookie(COOKIE_NAME, token, { ...COOKIE_OPTS, maxAge: TOKEN_TTL_SECONDS * 1000 });
}
function issuePending(res, user, purpose) {   // purpose: 'setup' or 'verify'
  const token = jwt.sign(
    { sub: String(user.id), username: user.username, purpose },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: PENDING_TTL_SECONDS }
  );
  res.cookie(PENDING_COOKIE, token, { ...COOKIE_OPTS, maxAge: PENDING_TTL_SECONDS * 1000 });
}
function finishLogin(res, user) {
  res.clearCookie(PENDING_COOKIE, COOKIE_OPTS);
  issueSession(res, user);
  log('LOGIN_OK', { username: user.username });
}

// ---- Wrong-code lockout (in memory, resets if the service restarts) ----
const mfaFails = new Map();   // username -> { count, lockedUntil }
function mfaIsLocked(username) {
  const e = mfaFails.get(username);
  return Boolean(e && e.lockedUntil > Date.now());
}
function mfaRecordFail(username) {
  const e = mfaFails.get(username) || { count: 0, lockedUntil: 0 };
  e.count += 1;
  if (e.count >= MFA_MAX_FAILS) {
    e.lockedUntil = Date.now() + MFA_LOCK_MS;
    e.count = 0;
    log('MFA_LOCKED', { username });
  }
  mfaFails.set(username, e);
}

// Returns 'ok', 'bad' or 'locked'
async function checkMfaCode(username, encryptedSecret, code) {
  if (mfaIsLocked(username)) return 'locked';
  const secret = decryptSecret(encryptedSecret);
  const result = await verifyTotp({ secret, token: code, epochTolerance: 30 });
  if (result.valid) {
    mfaFails.delete(username);
    return 'ok';
  }
  mfaRecordFail(username);
  return 'bad';
}

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser()); //middleware

// Only accept requests that come from the front-end VM
app.use((req, res, next) => {
  const ip = (req.socket.remoteAddress || '').replace('::ffff:', '');
  if (!ALLOWED_SOURCES.includes(ip)) {
    log('REJECTED_SOURCE', { ip, path: req.path });
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', server: 'be01' });
});

// updated requireAuth and two routes
// Runs before any route that needs a logged-in user
function requireAuth(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Not logged in' });
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    log('AUTH_FAIL', { path: req.path, reason: err.name });
    return res.status(401).json({ error: 'Session expired or invalid' });
  }
  // A pending (half-finished MFA) token must never count as a real login
  if (payload.purpose) {
    log('AUTH_FAIL', { path: req.path, reason: 'PendingTokenUsedAsSession' });
    return res.status(401).json({ error: 'Session expired or invalid' });
  }
  req.user = payload;
  next();
}

function requirePending(purpose) {
  return (req, res, next) => {
    const token = req.cookies && req.cookies[PENDING_COOKIE];
    if (!token) return res.status(401).json({ error: 'Please log in again' });
    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    } catch (err) {
      log('AUTH_FAIL', { path: req.path, reason: err.name });
      return res.status(401).json({ error: 'Please log in again' });
    }
    if (payload.purpose !== purpose) {
      log('AUTH_FAIL', { path: req.path, reason: 'WrongPurpose' });
      return res.status(401).json({ error: 'Please log in again' });
    }
    req.pending = payload;
    next();
  };
}

// Lets the React app ask "who am I?" (e.g. after a page reload)
app.get('/api/me', requireAuth, (req, res) => {
  res.json({ id: Number(req.user.sub), username: req.user.username });
});

app.post('/api/logout', (req, res) => {
  res.clearCookie(PENDING_COOKIE, COOKIE_OPTS);
  log('LOGOUT', {});
  res.json({ message: 'Logged out' });
});

// Start enrollment: make a new secret and a QR code. MFA stays OFF until confirmed.
app.post('/api/mfa/setup', requirePending('setup'), async (req, res) => {
  try {
    const secret = generateSecret();
    const uri = generateURI({ issuer: MFA_ISSUER, label: req.pending.username, secret });
    const qr = await QRCode.toDataURL(uri);
    await pool.query(
      'UPDATE users SET mfa_secret = $1 WHERE id = $2 AND mfa_enabled = FALSE',
      [encryptSecret(secret), Number(req.pending.sub)]
    );
    log('MFA_SETUP_STARTED', { username: req.pending.username });
    res.json({ qr, secret });   // secret is shown once for manual entry
  } catch (err) {
    log('MFA_ERROR', { message: err.message });
    res.status(500).json({ error: 'Server error' });
  }
});

// Finish enrollment: the user proves the app works by entering a correct code.
app.post('/api/mfa/confirm', requirePending('setup'), async (req, res) => {
  const code = req.body && req.body.code;
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Invalid input' });
  }
  const user = { id: Number(req.pending.sub), username: req.pending.username };
  try {
    const r = await pool.query('SELECT mfa_secret, mfa_enabled FROM users WHERE id = $1', [user.id]);
    const row = r.rows[0];
    if (!row || !row.mfa_secret || row.mfa_enabled) {
      return res.status(400).json({ error: 'Start setup again' });
    }
    const outcome = await checkMfaCode(user.username, row.mfa_secret, code);
    if (outcome === 'locked') return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    if (outcome === 'bad') {
      log('MFA_FAIL', { username: user.username, stage: 'setup' });
      return res.status(401).json({ error: 'Incorrect code' });
    }
    await pool.query('UPDATE users SET mfa_enabled = TRUE WHERE id = $1', [user.id]);
    log('MFA_ENABLED', { username: user.username });
    finishLogin(res, user);
    res.json({ message: 'Two-step login enabled', username: user.username });
  } catch (err) {
    log('MFA_ERROR', { message: err.message });
    res.status(500).json({ error: 'Server error' });
  }
});

// Every login after enrollment: password was OK, now check the 6-digit code.
app.post('/api/mfa/verify', requirePending('verify'), async (req, res) => {
  const code = req.body && req.body.code;
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Invalid input' });
  }
  const user = { id: Number(req.pending.sub), username: req.pending.username };
  try {
    const r = await pool.query('SELECT mfa_secret, mfa_enabled FROM users WHERE id = $1', [user.id]);
    const row = r.rows[0];
    if (!row || !row.mfa_enabled || !row.mfa_secret) {
      return res.status(400).json({ error: 'Please log in again' });
    }
    const outcome = await checkMfaCode(user.username, row.mfa_secret, code);
    if (outcome === 'locked') return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    if (outcome === 'bad') {
      log('MFA_FAIL', { username: user.username, stage: 'login' });
      return res.status(401).json({ error: 'Incorrect code' });
    }
    finishLogin(res, user);
    res.json({ message: 'Login successful', username: user.username });
  } catch (err) {
    log('MFA_ERROR', { message: err.message });
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/register', async (req, res) => {
  const { username, email, password } = req.body || {};
  if (typeof username !== 'string' || !USERNAME_RE.test(username) ||
    typeof email !== 'string' || email.length > 255 || !EMAIL_RE.test(email) ||
    typeof password !== 'string' || password.length < 12 || password.length > 72) {
    return res.status(400).json({ error: 'Invalid input' });
  }
  try {
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    // Hash proof for the custom log: describes the hash, never contains the password or full hash
    log('PASSWORD_HASHED', {
      username,
      hash_algo: 'bcrypt',
      cost: bcrypt.getRounds(hash),
      hash_prefix: hash.slice(0, 7),
      hash_length: hash.length,
    });
    const ins = await pool.query(
      'INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [username, email, hash]
    );
    issuePending(res, { id: ins.rows[0].id, username }, 'setup');
    log('REGISTER_OK', { username });
    res.status(201).json({ message: 'Account created', next: 'mfa_setup' });
  } catch (err) {
    if (err.code === '23505') {
      log('REGISTER_DUPLICATE', { username });
      return res.status(409).json({ error: 'Username or email already in use' });
    }
    log('REGISTER_ERROR', { message: err.message });
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' ||
    username.length > 20 || password.length > 72) {
    return res.status(400).json({ error: 'Invalid input' });
  }
  try {
    const result = await pool.query(
      'SELECT id, username, password_hash, mfa_enabled FROM users WHERE username = $1',
      [username]
    );
    const user = result.rows[0];
    // Compare even when the user doesn't exist, so response time doesn't reveal valid usernames
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    // checks token as well for a successful login
    if (user && ok) {
      log('LOGIN_PASSWORD_OK', { username });
      if (user.mfa_enabled) {
        issuePending(res, user, 'verify');
        return res.json({ next: 'mfa_verify' });
      }
      issuePending(res, user, 'setup');   // not enrolled yet: must scan the QR code
      return res.json({ next: 'mfa_setup' });
    }
    log('LOGIN_FAIL', { username });
    res.status(401).json({ error: 'Incorrect username or password' });
  } catch (err) {
    log('LOGIN_ERROR', { message: err.message });
    res.status(500).json({ error: 'Server error' });
  }
});

app.listen(PORT, HOST, () => {
  log('SERVER_START', { host: HOST, port: PORT });
});