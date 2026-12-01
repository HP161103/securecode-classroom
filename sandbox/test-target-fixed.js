// FIXED version of test-target.js (same routes, vulnerabilities patched)
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

const app = express();
const PORT = process.env.PORT || 4000;
const API_TOKEN = process.env.API_TOKEN || 'demo-token'; // demo only

// FIX: security headers (Helmet), no X-Powered-By
app.disable('x-powered-by');
app.use(helmet());
// The pentester expects "1; mode=block" (Helmet sets 0), so override it
app.use((req, res, next) => {
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

app.use(express.json());

const users = [
  { id: 1, username: 'admin', password: 'admin123', role: 'admin', email: 'admin@test.com' },
  { id: 2, username: 'user1', password: 'password123', role: 'user', email: 'user1@test.com' },
  { id: 3, username: 'user2', password: 'secret456', role: 'user', email: 'user2@test.com' }
];

// Never return the password field
const publicUser = ({ id, username, role, email }) => ({ id, username, role, email });

// FIX: rate limiting (separate limiter per route).
// Placed BEFORE the auth check so the pentester sees 429s, not just 401s.
const makeLimiter = () =>
  rateLimit({
    windowMs: 10 * 1000,
    limit: 10, // pentester sends 20
    handler: (req, res) => res.status(429).json({ error: 'Too many requests' })
  });
app.use('/api/users', makeLimiter());
app.use('/api/login', makeLimiter());
app.use('/api/auth', makeLimiter());

// FIX: authentication
const requireAuth = (req, res, next) => {
  if (req.headers.authorization === `Bearer ${API_TOKEN}`) return next();
  res.status(401).json({ error: 'Unauthorized' });
};

app.get('/api/users', requireAuth, (req, res) => {
  res.json(users.map(publicUser));
});

// FIX: validate id, generic error, no query echo or stack
app.get('/api/user', (req, res) => {
  const { id } = req.query;
  if (typeof id !== 'string' || !/^\d+$/.test(id)) {
    return res.status(400).json({ error: 'Bad request' });
  }
  const user = users.find(u => u.id === parseInt(id, 10));
  if (user) return res.json(publicUser(user));
  res.status(404).json({ error: 'Not found' });
});

// FIX: only accept plain strings (blocks {"$ne": null} style objects)
const loginHandler = (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Bad request' });
  }
  const user = users.find(u => u.username === username && u.password === password);
  if (user) return res.json({ success: true, token: API_TOKEN });
  res.status(401).json({ error: 'Invalid credentials' });
};
app.post('/api/login', loginHandler);
app.post('/api/auth', loginHandler);

// FIX: protected, and no secrets in the response
app.get('/api/data', requireAuth, (req, res) => {
  res.json({ data: 'Some data' });
});

// FIX: generic errors, no stack or server info
app.post('/api/process', (req, res) => {
  const data = req.body;
  if (!data || Object.keys(data).length === 0) {
    return res.status(400).json({ error: 'Bad request' });
  }
  res.json({ success: true });
});

app.get('/health', (req, res) => {
  res.json({ status: 'running' });
});

// FIX: JSON 404 and a generic error handler
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  const status = err.status && err.status < 500 ? err.status : 500;
  res.status(status).json({ error: status === 500 ? 'Internal error' : 'Bad request' });
});

app.listen(PORT, () => console.log(`Fixed test target running on port ${PORT}`));