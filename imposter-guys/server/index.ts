import { createGameServer } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const game = createGameServer(config);

if (!config.allowedOrigins.length) {
  console.warn('ALLOWED_ORIGINS is not set: any website may open game connections. Set it in production (see README).');
}
void game.listen().then((port) => console.log(`IMPOSTER GUYS server on http://localhost:${port}`));

const stop = () => { void game.close().finally(() => process.exit(0)); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
