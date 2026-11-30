import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scoreRound } from '../shared/scoring.ts';
import type { PublicState, ServerMsg } from '../shared/types.ts';
import { clueGivesAwayWord } from '../shared/words.ts';
import { Room, type Member } from '../server/room.ts';

function setup(n: number, hooks: Partial<ConstructorParameters<typeof Room>[1]> = {}) {
  const results: unknown[] = [];
  const room = new Room('TESTS', { onEmpty: () => {}, onResult: (_r, res) => results.push(res), dropLobbyMs: 30, dropGameMs: 30, ...hooks });
  const inbox: ServerMsg[][] = [];
  const sends: ((m: ServerMsg) => void)[] = [];
  const members: Member[] = [];
  for (let i = 0; i < n; i++) {
    const box: ServerMsg[] = [];
    const send = (m: ServerMsg) => box.push(m);
    inbox.push(box);
    sends.push(send);
    members.push(room.join({ token: `token-${i}-xxxxxxxxxxxx`, profile: `prof-${i}`, name: `P${i}`, look: {} }, send) as Member);
  }
  const state = (i: number): PublicState => room.viewFor(members[i]);
  const errors = (i: number) => inbox[i].filter((m) => m.t === 'error').map((m) => (m as { code: string }).code);
  const start = () => { for (let i = 1; i < n; i++) room.handle(members[i], { t: 'ready', v: true }); room.handle(members[0], { t: 'start' }); };
  return { room, members, inbox, sends, state, errors, start, results };
}
const toVoting = (t: ReturnType<typeof setup>) => {
  t.start();
  for (const m of t.members) t.room.handle(m, { t: 'ack' });
  while (t.room.phase === 'clues') { const id = t.room.turnOrder[t.room.turnIndex]; t.room.handle(t.room.get(id)!, { t: 'clue', text: 'hmm' }); }
  t.room.handle(t.members[0], { t: 'skip' });
};

test('scoring: caught, escape, tie', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const caught = scoreRound({ playerIds: ids, imposterId: 'a', word: 'w', category: 'c', votes: { b: 'a', c: 'a', d: 'b', a: 'b' } });
  assert.equal(caught.caught, false, '2-2 tie lets the imposter escape');
  assert.deepEqual(caught.deltas, { a: 2, b: 0, c: 0, d: 0 });
  const clear = scoreRound({ playerIds: ids, imposterId: 'a', word: 'w', category: 'c', votes: { b: 'a', c: 'a', d: 'a', a: 'b' } });
  assert.equal(clear.caught, true);
  assert.deepEqual(clear.deltas, { a: 0, b: 1, c: 1, d: 1 });
  const self = scoreRound({ playerIds: ids, imposterId: 'a', word: 'w', category: 'c', votes: { a: 'a', z: 'a', b: 'zzz' } });
  assert.deepEqual(self.votes, {}, 'self votes, outsiders and unknown targets are ignored');
  assert.equal(self.deltas.a, 2);
});

test('clue filter', () => {
  assert.ok(clueGivesAwayWord('ice-cream!', 'Ice Cream'));
  assert.ok(!clueGivesAwayWord('cold', 'Ice Cream'));
});

test('start requires host, 2+ players and everyone ready', () => {
  const t = setup(3);
  t.room.handle(t.members[1], { t: 'start' });
  assert.deepEqual(t.errors(1), ['forbidden']);
  t.room.handle(t.members[0], { t: 'start' });
  assert.deepEqual(t.errors(0), ['unready']);
  assert.equal(t.room.phase, 'lobby');
  const one = setup(1);
  one.room.handle(one.members[0], { t: 'start' });
  assert.deepEqual(one.errors(0), ['few']);
});

test('roles are private: exactly one imposter, who never receives the word', () => {
  const t = setup(5);
  t.start();
  assert.equal(t.room.phase, 'reveal');
  const views = t.members.map((_, i) => t.state(i));
  const imps = views.filter((v) => v.you.role === 'imposter');
  assert.equal(imps.length, 1);
  assert.equal(imps[0].you.word, null);
  const words = new Set(views.filter((v) => v.you.role === 'crew').map((v) => v.you.word));
  assert.equal(words.size, 1);
  const word = [...words][0]!;
  // nothing the imposter has ever been sent contains the word or anyone's role
  const impIdx = views.findIndex((v) => v.you.role === 'imposter');
  const everything = JSON.stringify(t.inbox[impIdx]);
  assert.ok(!everything.includes(`"${word}"`), 'word leaked to imposter');
  for (const v of views) assert.equal(v.result, null);
  assert.ok(!JSON.stringify(views[0].players).includes('imposter'));
});

test('clue order is enforced and the word itself is rejected', () => {
  const t = setup(4);
  t.start();
  for (const m of t.members) t.room.handle(m, { t: 'ack' });
  assert.equal(t.room.phase, 'clues');
  const first = t.room.turnOrder[0];
  const other = t.members.find((m) => m.id !== first)!;
  const oi = t.members.indexOf(other);
  t.room.handle(other, { t: 'clue', text: 'nope' });
  assert.ok(t.errors(oi).includes('turn'));
  assert.equal(t.room.clues.length, 0);
  // a crewmate cannot type the word
  const crewIdx = t.members.findIndex((_, i) => t.state(i).you.role === 'crew');
  const word = t.state(crewIdx).you.word!;
  while (t.room.turnOrder[t.room.turnIndex] !== t.members[crewIdx].id) t.room.handle(t.room.get(t.room.turnOrder[t.room.turnIndex])!, { t: 'clue', text: 'x' });
  const before = t.room.clues.length;
  t.room.handle(t.members[crewIdx], { t: 'clue', text: word });
  // refused either as the secret word or, for two-word secrets, as more than one word
  assert.equal(t.room.clues.length, before, `typing the secret word "${word}" was accepted`);
  assert.ok(t.errors(crewIdx).some((c) => c !== 'turn'));
  t.room.handle(t.members[crewIdx], { t: 'clue', text: 'fine' });
  assert.equal(t.room.clues.at(-1)!.text, 'fine');
});

test('voting: no duplicates, no self votes, hidden until the end, then scored', () => {
  const t = setup(4);
  toVoting(t);
  assert.equal(t.room.phase, 'voting');
  const impIdx = t.members.findIndex((_, i) => t.state(i).you.role === 'imposter');
  const imp = t.members[impIdx];
  const crew = t.members.filter((m) => m !== imp);
  t.room.handle(crew[0], { t: 'vote', target: crew[0].id });
  assert.ok(t.errors(t.members.indexOf(crew[0])).includes('self'));
  t.room.handle(crew[0], { t: 'vote', target: imp.id });
  t.room.handle(crew[0], { t: 'vote', target: crew[1].id });
  assert.ok(t.errors(t.members.indexOf(crew[0])).includes('dup'));
  // other players can see THAT crew[0] voted but not for whom
  const seen = t.state(t.members.indexOf(crew[1]));
  assert.equal(seen.players.find((p) => p.id === crew[0].id)!.voted, true);
  assert.equal(seen.you.vote, null);
  assert.equal(seen.result, null);
  assert.ok(!JSON.stringify(seen).includes(`"${crew[0].id}":"${imp.id}"`));
  t.room.handle(crew[1], { t: 'vote', target: imp.id });
  t.room.handle(crew[2], { t: 'vote', target: imp.id });
  t.room.handle(imp, { t: 'vote', target: crew[0].id });
  assert.equal(t.room.phase, 'results');
  const res = t.state(0).result!;
  assert.equal(res.caught, true);
  assert.equal(res.imposterId, imp.id);
  assert.equal(imp.score, 0);
  for (const c of crew) assert.equal(c.score, 1);
  assert.equal(t.results.length, 1);
});

test('late joiner spectates until the next round', () => {
  const t = setup(3);
  t.start();
  const box: ServerMsg[] = [];
  const late = t.room.join({ token: 'late-token-xxxxxxxxxxxx', profile: 'p', name: 'Late', look: {} }, (m) => box.push(m)) as Member;
  const v = t.room.viewFor(late);
  assert.equal(v.you.role, 'spectator');
  assert.equal(v.you.word, null);
  assert.ok(!t.room.turnOrder.includes(late.id));
  for (const m of t.members) t.room.handle(m, { t: 'ack' });
  while (t.room.phase === 'clues') t.room.handle(t.room.get(t.room.turnOrder[t.room.turnIndex])!, { t: 'clue', text: 'x' });
  t.room.handle(t.members[0], { t: 'skip' });
  t.room.handle(late, { t: 'vote', target: t.members[0].id });
  assert.ok(box.some((m) => m.t === 'error' && m.code === 'spectator'));
  for (const m of t.members) t.room.handle(m, { t: 'vote', target: t.members[(t.members.indexOf(m) + 1) % 3].id });
  assert.equal(t.room.phase, 'results');
  t.room.handle(t.members[0], { t: 'next' });
  assert.ok(t.room.turnOrder.includes(late.id), 'late joiner plays the next round');
});

test('reconnect keeps the seat; host leaving hands over; dropped imposter cancels the round', async () => {
  const t = setup(4);
  t.start();
  const hostId = t.room.hostId;
  // host disconnects -> someone else becomes host immediately
  t.room.disconnect(t.members[0], t.sends[0]);
  assert.notEqual(t.room.hostId, hostId);
  // ...and can come back with the same token, keeping role
  const before = t.room.viewFor(t.members[0]).you;
  const again = t.room.join({ token: 'token-0-xxxxxxxxxxxx', profile: 'prof-0', name: 'Other', look: {} }, () => {}) as Member;
  assert.equal(again, t.members[0]);
  assert.equal(again.connected, true);
  assert.deepEqual(t.room.viewFor(again).you.role, before.role);
  assert.equal(t.room.members.length, 4);
  // the imposter vanishes for good -> round is cancelled, nobody is stuck
  const impIdx = t.members.findIndex((_, i) => t.state(i).you.role === 'imposter');
  t.room.handle(t.members[impIdx], { t: 'leave' });
  assert.equal(t.room.phase, 'lobby');
  assert.match(t.room.notice ?? '', /imposter/);
  assert.equal(t.room.members.length, 3);
});

test('a player who drops during voting does not block the result', async () => {
  const t = setup(4);
  toVoting(t);
  const impIdx = t.members.findIndex((_, i) => t.state(i).you.role === 'imposter');
  const crew = t.members.filter((_, i) => i !== impIdx);
  t.room.handle(t.members[impIdx], { t: 'vote', target: crew[0].id });
  t.room.handle(crew[0], { t: 'vote', target: t.members[impIdx].id });
  t.room.handle(crew[1], { t: 'vote', target: t.members[impIdx].id });
  assert.equal(t.room.phase, 'voting');
  t.room.disconnect(crew[2], t.sends[t.members.indexOf(crew[2])]);
  assert.equal(t.room.phase, 'results');
  await new Promise((r) => setTimeout(r, 60)); // grace period passes -> removed
  assert.equal(t.room.members.length, 3);
});

const playGame = (t: ReturnType<typeof setup>) => {
  for (const m of t.members) t.room.handle(m, { t: 'ack' });
  while (t.room.phase === 'clues') { const id = t.room.turnOrder[t.room.turnIndex]; t.room.handle(t.room.get(id)!, { t: 'clue', text: 'hmm' }); }
  assert.equal(t.room.phase, 'voting', 'the vote opens straight after the last round of words');
  for (const m of t.members) t.room.handle(m, { t: 'vote', target: t.members[(t.members.indexOf(m) + 1) % t.members.length].id });
  assert.equal(t.room.phase, 'results');
};

test('players play as many games as they like; the starting player moves one seat round the circle each game', () => {
  const t = setup(4);
  t.room.handle(t.members[0], { t: 'settings', settings: { clueRounds: 2, discussSecs: 0 } });
  t.start();
  const ids = t.members.map((m) => m.id);
  for (let g = 1; g <= 5; g++) {
    assert.equal(t.state(0).game, g);
    const first = (g - 1) % 4;
    assert.deepEqual(t.room.turnOrder, [...ids.slice(first), ...ids.slice(0, first)], `game ${g} starts with player ${first + 1}`);
    for (const m of t.members) t.room.handle(m, { t: 'ack' });
    let said = 0;
    while (t.room.phase === 'clues') { const id = t.room.turnOrder[t.room.turnIndex]; t.room.handle(t.room.get(id)!, { t: 'clue', text: 'hmm' }); said++; }
    assert.equal(said, 8, 'two rounds of words: everyone speaks twice');
    for (const m of t.members) t.room.handle(m, { t: 'vote', target: t.members[(t.members.indexOf(m) + 1) % 4].id });
    assert.equal(t.room.phase, 'results');
    assert.equal(t.state(0).matchOver, false);
    if (g < 5) t.room.handle(t.members[0], { t: 'next' });
  }
  assert.equal(t.results.length, 5);
  assert.ok(t.members.reduce((a, m) => a + m.score, 0) > 0, 'points add up across games');
  // rules can be changed between games, but only by the host
  t.room.handle(t.members[1], { t: 'settings', settings: { clueRounds: 3 } });
  assert.equal(t.room.settings.clueRounds, 2);
  t.room.handle(t.members[0], { t: 'settings', settings: { clueRounds: 3 } });
  assert.equal(t.room.settings.clueRounds, 3);
  // the host ends the match: final rankings, then a new match starts from zero
  t.room.handle(t.members[1], { t: 'end' });
  assert.equal(t.state(0).matchOver, false);
  t.room.handle(t.members[0], { t: 'end' });
  assert.equal(t.state(2).matchOver, true);
  t.room.handle(t.members[0], { t: 'next' });
  assert.equal(t.state(0).game, 1);
  assert.equal(t.state(0).matchOver, false);
  assert.ok(t.members.every((m) => m.score === 0));
});

test('hints: off, category, or category plus a clue word for the imposter', () => {
  for (const hints of [0, 1, 2]) {
    const t = setup(3);
    t.room.handle(t.members[0], { t: 'settings', settings: { hints } });
    t.start();
    const views = t.members.map((_, i) => t.state(i));
    const imp = views.find((v) => v.you.role === 'imposter')!;
    const crew = views.find((v) => v.you.role === 'crew')!;
    assert.ok(crew.category, 'the crew always sees the category');
    assert.equal(crew.you.hint, null);
    assert.equal(!!imp.category, hints >= 1);
    assert.equal(!!imp.you.hint, hints === 2);
    if (imp.you.hint) assert.notEqual(imp.you.hint.toLowerCase(), crew.you.word!.toLowerCase());
  }
});

test('several imposters: none of them gets the word; the host picks how many freely', () => {
  const t = setup(5);
  t.room.handle(t.members[0], { t: 'settings', settings: { imposters: 3, discussSecs: 0 } });
  t.start();
  const views = t.members.map((_, i) => t.state(i));
  const imps = views.filter((v) => v.you.role === 'imposter');
  assert.equal(imps.length, 3, '3 imposters with 5 players, as the host chose');
  for (const v of imps) assert.equal(v.you.word, null);
  playGame(t);
  const r = t.state(0).result!;
  assert.equal(r.imposterIds.length, 3);
});

test('scoring with two imposters', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const r = scoreRound({ playerIds: ids, imposterIds: ['a', 'b'], word: 'w', category: 'c', votes: { c: 'a', d: 'a', e: 'c', a: 'c', b: 'd' } });
  assert.deepEqual(r.caughtIds, [], 'a 2-2 tie with a crewmate lets the imposter escape');
  const r2 = scoreRound({ playerIds: ids, imposterIds: ['a', 'b'], word: 'w', category: 'c', votes: { c: 'a', d: 'a', e: 'a', a: 'c', b: 'd' } });
  assert.deepEqual(r2.caughtIds, ['a']);
  assert.equal(r2.caught, false, 'the crew only wins when every imposter is caught');
  assert.deepEqual(r2.deltas, { a: 0, b: 2, c: 0, d: 0, e: 0 });
});

test('one word only, and a misheard word can be fixed by its owner', () => {
  const t = setup(3);
  t.start();
  for (const m of t.members) t.room.handle(m, { t: 'ack' });
  const first = t.room.get(t.room.turnOrder[0])!;
  const fi = t.members.indexOf(first);
  t.room.handle(first, { t: 'clue', text: 'two words' });
  assert.ok(t.errors(fi).includes('long'));
  t.room.handle(first, { t: 'clue', text: 'cald' });
  assert.equal(t.room.clues[0].text, 'cald');
  const other = t.members.find((m) => m !== first)!;
  t.room.handle(other, { t: 'edit', round: 1, text: 'hack' });
  assert.equal(t.room.clues[0].text, 'cald', "nobody can edit someone else's word");
  t.room.handle(first, { t: 'edit', round: 1, text: 'cold' });
  assert.deepEqual(t.room.clues[0], { playerId: first.id, text: 'cold', round: 1, edited: true });
  if (t.state(fi).you.role === 'crew') {
    t.room.handle(first, { t: 'edit', round: 1, text: t.state(fi).you.word!.replace(/ /g, '') });
    assert.equal(t.room.clues[0].text, 'cold', 'an edit cannot sneak the secret word in');
  }
});

test('scoring: imposter wins -> only the imposter scores 2; crew wins -> correct voters score 1', async () => {
  const { scoreRound } = await import('../shared/scoring.ts');
  const ids = ['a', 'b', 'c', 'd'];
  const escaped = scoreRound({ playerIds: ids, imposterIds: ['a'], word: 'w', category: 'c', votes: { b: 'a', c: 'd', d: 'c', a: 'b' } });
  assert.equal(escaped.caught, false);
  assert.deepEqual(escaped.deltas, { a: 2, b: 0, c: 0, d: 0 }, 'b voted right but the imposter won, so b gets nothing');
  const caught = scoreRound({ playerIds: ids, imposterIds: ['a'], word: 'w', category: 'c', votes: { b: 'a', c: 'a', d: 'c', a: 'b' } });
  assert.equal(caught.caught, true);
  assert.deepEqual(caught.deltas, { a: 0, b: 1, c: 1, d: 0 });
});

test('imposter count is the host choice, not limited by player count', async () => {
  const { maxImposters } = await import('../shared/types.ts');
  assert.equal(maxImposters(3), 3);
  assert.equal(maxImposters(4), 4);
});

test('imposters are random but evened out over many games', async () => {
  const { pickImposters } = await import('../shared/scoring.ts');
  const ids = ['a', 'b', 'c', 'd'];
  const times: Record<string, number> = {};
  let last = new Set<string>();
  let repeats = 0;
  for (let g = 0; g < 400; g++) {
    const [pick] = pickImposters(ids, 1, times, last);
    if (last.has(pick)) repeats++;
    times[pick] = (times[pick] ?? 0) + 1;
    last = new Set([pick]);
  }
  for (const id of ids) assert.ok(times[id] > 80 && times[id] < 120, `${id} was imposter ${times[id]}/400 times`);
  assert.ok(repeats > 0 && repeats < 80, `same imposter twice in a row ${repeats}/400 times`);
});

test('words: large list, every word has a hint, no repeats, no category twice in a row', async () => {
  const { WORD_BANK, WORD_COUNT, hintFor, pickWord } = await import('../shared/words.ts');
  const all = Object.values(WORD_BANK).flat();
  assert.ok(WORD_COUNT >= 400, `only ${WORD_COUNT} words`);
  assert.equal(new Set(all.map((w) => w.toLowerCase())).size, all.length, 'duplicate word');
  for (const w of all) assert.ok(hintFor(w), `no hint for ${w}`);
  const used = new Set<string>();
  const seen = new Set<string>();
  let lastCat = '';
  for (let i = 0; i < 300; i++) {
    const w = pickWord(used, Math.random, lastCat);
    assert.notEqual(w.category, lastCat);
    assert.ok(!seen.has(w.word), `repeated ${w.word}`);
    seen.add(w.word);
    lastCat = w.category;
  }
});
