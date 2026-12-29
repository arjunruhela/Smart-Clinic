// Process lifecycle flags used by readiness probes and graceful shutdown.
// `ready` starts true so tests that exercise the Express app directly (without the HTTP
// server bootstrap) still report readiness when MongoDB is reachable; server.js marks
// the instance ready once it is listening and not-ready as soon as shutdown begins.
const state = { ready: true, shuttingDown: false };

module.exports = {
  isReady: () => state.ready && !state.shuttingDown,
  isShuttingDown: () => state.shuttingDown,
  setReady: (value) => { state.ready = Boolean(value); },
  beginShutdown: () => { state.ready = false; state.shuttingDown = true; },
  reset: () => { state.ready = true; state.shuttingDown = false; },
};
