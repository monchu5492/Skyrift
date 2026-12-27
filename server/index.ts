import { SKYRIFT_DATA } from '../src/shared/index.js';
import { createSkyriftApp } from './app.js';
import { createStore } from './db.js';
import { initServerSentry } from './sentry.js';

// No-op unless SENTRY_DSN is set.
initServerSentry();

const PORT = Number(process.env.PORT ?? 3001);

async function main(): Promise<void> {
  const store = await createStore(process.env);
  console.log(`[skyrift] persistence backend: ${store.backend}`);

  const { server, close } = createSkyriftApp(SKYRIFT_DATA, store);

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
}

void main();
