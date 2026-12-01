import { faceCam } from './face';
import { net, netStore } from './net';
import { faceMesh } from './rtc';
import { mic } from './voice';

/**
 * The one place that ends a player's media when they are no longer in a room:
 * camera off, microphone off, speech recognition stopped, every peer connection closed.
 *
 * It runs on every way out of a room:
 *   - explicit leave (the Leave button)        -> leaveRoom()
 *   - navigating away from the room page        -> leaveRoom() (pages/Room.tsx)
 *   - kicked / replaced by another tab           -> server 'bye' (below)
 *   - the connection gave up for good            -> status 'error' after having been in a room (below)
 * A temporary drop ('reconnecting') does NOT stop media, so a short network blip doesn't
 * turn your camera off. A permission prompt that is answered after exit is handled in
 * face.ts / voice.ts: the late tracks are stopped straight away.
 */
export function stopRoomMedia() {
  faceCam.stop();
  mic.stop();
  faceMesh.hangUp();
}

export function leaveRoom() {
  net.leave();
  stopRoomMedia();
}

net.on((m) => { if (m.t === 'bye') stopRoomMedia(); });

let wasInRoom = false;
netStore.subscribe(() => {
  const st = netStore.get();
  if (st.myId) wasInRoom = true;
  if (wasInRoom && (st.status === 'error' || st.status === 'idle')) {
    wasInRoom = false;
    stopRoomMedia();
  }
});
