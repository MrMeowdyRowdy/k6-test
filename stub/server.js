// Local stand-in for the four fakestoreapi.com endpoints the journey uses (Node built-ins only).
// It keeps the public API's contract: POST /auth/login answers 201 with a JWT whose "sub" is the user id,
// 401 on bad credentials; carts are filtered by user. Run: node stub/server.js
'use strict';
const http = require('node:http');
const { createHmac } = require('node:crypto');

const PORT = Number(process.env.PORT || 8787);
const LATENCY_MS = Number(process.env.STUB_LATENCY_MS || 0); // raise it to see the latency thresholds fail

// The public demo users, kept here and not read from data/users.csv, so a wrong CSV fails the login.
const USERS = {
  johnd: { id: 1, password: 'm38rmF$' },
  mor_2314: { id: 2, password: '83r5^_' },
  kevinryan: { id: 3, password: 'kev02937@' },
  donero: { id: 4, password: 'ewedon' },
  derek: { id: 5, password: 'jklg*_56' },
};

const CATEGORIES = ["men's clothing", 'jewelery', 'electronics', "women's clothing"]; // "jewelery" is the API's spelling
const PRODUCTS = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  title: `Stub product ${i + 1}`,
  price: Number((7.95 + i * 12.5).toFixed(2)),
  description: 'Deterministic catalogue entry served by stub/server.js. '.repeat(4).trim(),
  category: CATEGORIES[i % CATEGORIES.length],
  image: `https://example.com/img/${i + 1}.jpg`,
  rating: { rate: 3 + (i % 20) / 10, count: 100 + i },
}));

// Same owners as the public data: some users have two carts, derek (5) has none.
const CARTS = [1, 1, 2, 3, 3, 4].map((userId, i) => ({
  id: i + 1,
  userId,
  date: '2020-03-02T00:00:00.000Z',
  products: [{ productId: i + 1, quantity: 1 + (i % 3) }],
}));

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function signToken(username, id) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, user: username, iat: Math.floor(Date.now() / 1000) })}`;
  return `${body}.${createHmac('sha256', 'stub-only-key').update(body).digest('base64url')}`;
}

function login(raw) {
  let credentials;
  try {
    credentials = JSON.parse(raw);
  } catch {
    return [400, { message: 'invalid JSON' }];
  }
  const { username, password } = credentials ?? {};
  const user = Object.hasOwn(USERS, username) ? USERS[username] : null;
  if (!user || user.password !== password) return [401, 'username or password is incorrect'];
  return [201, { token: signToken(username, user.id) }];
}

function route(method, path, body) {
  if (method === 'POST' && path === '/auth/login') return login(body);
  if (method === 'GET') {
    if (path === '/products') return [200, PRODUCTS];
    let match = path.match(/^\/products\/(\d+)$/);
    if (match) {
      const product = PRODUCTS.find((p) => p.id === Number(match[1]));
      return product ? [200, product] : [404, { message: 'product not found' }];
    }
    match = path.match(/^\/carts\/user\/(\d+)$/);
    if (match) return [200, CARTS.filter((c) => c.userId === Number(match[1]))];
  }
  return [404, { message: `no stub for ${method} ${path}` }];
}

const server = http.createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    const [status, payload] = route(req.method, req.url, body);
    const isText = typeof payload === 'string';
    setTimeout(() => {
      res.writeHead(status, { 'Content-Type': isText ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8' });
      res.end(isText ? payload : JSON.stringify(payload));
    }, LATENCY_MS);
  });
});

// loopback only: this is a test double, not a service
server.listen(PORT, '127.0.0.1', () => console.log(`stub listening on http://127.0.0.1:${PORT}`));
