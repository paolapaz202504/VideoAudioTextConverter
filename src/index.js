import { AppServer } from './server.js';

const PORT = process.env.PORT || 3000;
const CONCURRENCY = parseInt(process.env.CONCURRENCY, 10) || 2;

const server = new AppServer({
  port: PORT,
  concurrency: CONCURRENCY
});

server.start().catch((err) => {
  console.error('Fatal error starting server:', err);
  process.exit(1);
});
