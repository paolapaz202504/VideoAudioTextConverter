import { loadConfig } from './config/env.js';
import { AppServer } from './server.js';

try {
  const config = loadConfig();
  const server = new AppServer({
    port: config.port,
    concurrency: config.concurrency,
    config
  });

  server.start().catch((err) => {
    console.error('Fatal error starting server:', err);
    process.exit(1);
  });
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
