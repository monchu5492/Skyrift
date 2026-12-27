import { createSkyriftApp } from './app.js';
import { initServerSentry } from './sentry.js';

// No-op unless SENTRY_DSN is set.
initServerSentry();

const PORT = Number(process.env.PORT ?? 3001);
const { server, close } = createSkyriftApp();

server.listen(PORT, () => {
  console.log(`[skyrift] server listening on http://localhost:${PORT}`);
});

const shutdown = async () => {
  await close();
  process.exit(0);
};

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
