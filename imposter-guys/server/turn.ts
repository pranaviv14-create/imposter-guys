import { createHmac, randomBytes } from 'node:crypto';
import type { RTCIceServerLike } from '../shared/types.ts';
import type { ServerConfig } from './config.ts';

/**
 * ICE servers for one player, handed out only after they have joined a room.
 *
 * With TURN_SECRET + TURN_URLS the server mints short-lived TURN credentials using the
 * standard TURN REST scheme (coturn `use-auth-secret`, and compatible with most managed TURN
 * services): username = "<expiry>:<random>", credential = base64(HMAC-SHA1(secret, username)).
 * The secret never leaves the server and credentials stop working after TURN_TTL_SECONDS.
 */
export function iceServersFor(cfg: ServerConfig['turn'], now = Date.now()): RTCIceServerLike[] {
  if (cfg.iceJson) {
    try { return JSON.parse(cfg.iceJson) as RTCIceServerLike[]; } catch { console.error('ICE_SERVERS is not valid JSON; ignoring it'); }
  }
  const list: RTCIceServerLike[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (cfg.secret && cfg.urls.length) {
    const expiry = Math.floor(now / 1000) + cfg.ttlSeconds;
    const username = `${expiry}:${randomBytes(6).toString('hex')}`;
    const credential = createHmac('sha1', cfg.secret).update(username).digest('base64');
    list.push({ urls: cfg.urls, username, credential });
  } else if (cfg.staticUrl) {
    list.push({ urls: cfg.staticUrl, username: cfg.staticUser, credential: cfg.staticPass });
  }
  return list;
}
