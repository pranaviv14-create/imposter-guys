import { createStore } from './store';

/**
 * Per-player safety controls, for this room only (they reset when you join another room).
 *  - mute:  you stop hearing that player's voice.
 *  - block: muted, their chat is hidden from you, and their camera face is replaced by the cartoon face.
 * Reporting and the host's "remove" go to the server (see server/reports.ts and Room 'kick').
 */
export interface Moderation { room: string | null; muted: string[]; blocked: string[] }
export const moderationStore = createStore<Moderation>({ room: null, muted: [], blocked: [] });

export function forRoom(code: string) {
  if (moderationStore.get().room !== code) moderationStore.set({ room: code, muted: [], blocked: [] });
}
export const isBlocked = (id: string) => moderationStore.get().blocked.includes(id);
/** true when you should not hear this player */
export const isSilenced = (id: string) => isBlocked(id) || moderationStore.get().muted.includes(id);

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
export function toggleMute(id: string) { const m = moderationStore.get(); moderationStore.set({ ...m, muted: toggle(m.muted, id) }); }
export function toggleBlock(id: string) { const m = moderationStore.get(); moderationStore.set({ ...m, blocked: toggle(m.blocked, id) }); }
