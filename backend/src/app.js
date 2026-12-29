const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const env = require('./config/env');
const routes = require('./routes');
const { apiLimiter } = require('./middleware/rateLimit');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();
app.set('trust proxy', env.trustProxy);

// Explicit, environment-aware Content-Security-Policy for the single-origin deployment:
// - scripts remain same-origin only (no inline/eval);
// - leaflet loads OpenStreetMap raster tiles as images (tile.openstreetmap.org);
// - organization logos may be local data: URLs or https: images (the server never fetches them);
// - websocket/API connections are limited to this origin and configured CORS origins;
// - upgrade-insecure-requests is only emitted in production where HTTPS is expected.
const connectOrigins = new Set(["'self'"]);
for (const origin of env.corsOrigins) {
  try {
    const url = new URL(origin);
    connectOrigins.add(url.origin);
    connectOrigins.add(`${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}`);
  } catch { /* ignore malformed origin */ }
}
const cspDirectives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
  imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.org', 'https:'],
  connectSrc: [...connectOrigins],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
  ...(env.isProduction ? { upgradeInsecureRequests: [] } : { upgradeInsecureRequests: null }),
};
app.use(helmet({
  contentSecurityPolicy: { useDefaults: false, directives: cspDirectives },
  // Leaflet map tiles are loaded from OSM; keep sane referrer and framing protections.
  crossOriginEmbedderPolicy: false,
}));
app.use(cors({ origin: env.corsOrigins, credentials: true }));
// The raw body is kept for Razorpay webhook signature verification (HMAC over exact bytes).
// The 512kb cap allows small logo data URLs while keeping abuse surface small.
app.use(express.json({
  limit: '512kb',
  verify: (req, _res, buf) => { req.rawBody = buf; },
}));
// Responses can contain health records, so they must not be cached.
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, apiLimiter, routes);

// Optional single-origin mode: if the frontend has been built, serve it from the API.
// In development Vite serves the app on :5173 and this block simply does nothing.
const distDir = path.resolve(__dirname, '../../frontend/dist');
const indexHtml = path.join(distDir, 'index.html');
if (fs.existsSync(indexHtml)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(indexHtml);
  });
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;
