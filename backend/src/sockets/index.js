const { Server } = require('socket.io');
const env = require('../config/env');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const { userFromToken } = require('../utils/token');
const { parseCookies, COOKIE_NAME } = require('../utils/cookieAuth');
const logger = require('../utils/logger');

let io = null;

function initSockets(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.corsOrigins, credentials: true },
    maxHttpBufferSize: 1e4,
  });

  // Browsers authenticate with the HttpOnly session cookie sent automatically on the
  // handshake. Non-browser clients may still pass io(url, { auth: { token } }).
  io.use(async (socket, next) => {
    try {
      const cookieToken = parseCookies(socket.handshake.headers?.cookie)[COOKIE_NAME];
      const token = socket.handshake.auth?.token || cookieToken;
      if (!token) throw new Error('Missing session');
      const user = await userFromToken(token);
      socket.data.user = user;
      socket.data.expiresAt = JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).exp * 1000;
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', async (socket) => {
    const { user, expiresAt } = socket.data;
    const timer = setTimeout(() => socket.disconnect(true), Math.min(expiresAt - Date.now(), 2 ** 31 - 1));
    socket.on('disconnect', () => clearTimeout(timer));

    // Only platform admins may pick any clinic. Everyone else gets rooms derived from their own account.
    socket.on('clinic:join', async (clinicId, ack) => {
      const allowed = user.role === 'admin' && typeof clinicId === 'string' && /^[a-f\d]{24}$/i.test(clinicId)
        && Boolean(await Clinic.exists({ _id: clinicId }).catch(() => false));
      if (allowed) await socket.join(`clinic:${clinicId}`);
      if (typeof ack === 'function') ack({ success: allowed });
    });

    try {
      await socket.join(`user:${user.id}`);
      // Organization staff (front desk and org admins) receive their own organization's room only.
      if (['receptionist', 'org_admin'].includes(user.role) && user.clinic) await socket.join(`clinic:${user.clinic}`);
      if (user.role === 'doctor') {
        const doctor = await Doctor.findOne({ user: user._id });
        if (doctor) {
          await socket.join(`doctor:${doctor.id}`);
          await socket.join(`clinic:${doctor.clinic}`);
        }
      }
      socket.emit('ready');
    } catch (err) {
      logger.error(`Socket setup failed: ${err.message}`);
      socket.disconnect(true);
    }
  });

  return io;
}

// Returns true when the event was handed to connected clients (server sockets are running).
const emit = (rooms, event, payload) => {
  if (!io) return false;
  io.to(rooms).emit(event, payload);
  return true;
};
const disconnectUser = (userId) => io?.in(`user:${userId}`).disconnectSockets(true);
const closeSockets = () => new Promise((resolve) => (io ? io.close(() => resolve()) : resolve()));

module.exports = { initSockets, emit, disconnectUser, closeSockets };
