import { categoryOf, classifyArtist, categoryLabel, requestCategories, roundFor } from '../request/categories.mjs';
import { catalog } from '../request/catalog.mjs';

export class Problem extends Error {
  constructor(message, status = 400, code) { super(message); this.status = status; this.code = code; }
}
export const normalize = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s・･._\-’']/g, '');
export const nameKey = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export function text(value, label, max = 100) {
  if (typeof value !== 'string') throw new Problem(`${label}を入力してください。`);
  const clean = value.normalize('NFKC').trim();
  if (!clean || [...clean].length > max) throw new Problem(`${label}は1〜${max}文字で入力してください。`);
  if (/[\u0000-\u001f\u007f]|https?:\/\/|www\.|(.)\1{14,}/iu.test(clean)) throw new Problem('URLや無意味な連続文字は入力できません。');
  return clean;
}
export function songIdentity(artist, song, custom = []) {
  const a = normalize(artist), s = normalize(song);
  const item = [...catalog, ...custom].find(c => [c.artist, ...(c.artistAliases || [])].some(v => normalize(v) === a) && [c.song, ...(c.aliases || [])].some(v => normalize(v) === s));
  return item ? `${normalize(item.artist)}:${normalize(item.song)}` : `${a}:${s}`;
}
// Songs without backing tracks available for the stream.
const noAudioSongs = new Set([
  'DREAMING', 'One More Dance', 'あの夜', '消えないで', 'SURVIVE', '愛してると言うほど',
  'Perfect Storm', 'Perfect Storm (feat. TAEHYUN of TOMORROW X TOGETHER)',
  '声', '声 (feat. JUNGWON of ENHYPEN)'
].map(song => songIdentity('山下智久', song)));
const noAudioMessage = 'この曲は音源がないため歌えません。';
function checkSongRequestable(songKey) {
  if (noAudioSongs.has(songKey)) throw new Problem(noAudioMessage, 409, 'no_audio');
}
const hour = 60 * 60 * 1000;
const jstDay = now => new Date(now + 9 * hour).toISOString().slice(0, 10);
const sessionCutoffDay = now => jstDay(now - 15 * hour);
export function initialState(now = Date.now()) {
  return { round: 1, session: 1, sessionSwitchDate:sessionCutoffDay(now), open: true, entries: [], sung: [], held: [], unknown: {}, history: [], current: null, undo: null, suggestions: [], retentionDays: 30 };
}
export function rolloverSession(state, now = Date.now()) {
  const due = sessionCutoffDay(now);
  if (!state.sessionSwitchDate) {
    // Preserve the currently active session when an older save is first loaded.
    state.sessionSwitchDate = due;
    return true;
  }
  if (state.sessionSwitchDate >= due) return false;
  const current = state.entries.find(entry => entry.id === state.current);
  // A draw crossing the cutoff gets time to finish and display its result.
  const cutoff = Date.parse(due + 'T15:00:00+09:00');
  const recentWinner = current?.status === 'selected' || (current?.status === 'done' && current.autoDone);
  if (recentWinner && now < cutoff + 30_000 && now - current.drawnAt < 30_000) return false;
  if (current?.status === 'selected') {
    if (current.revealedAt) adminAction(state, {action:'done', id:current.id});
    else {
      current.status = 'pending';
      current.deferReason = null;
      delete current.drawnAt;
      delete current.manualPick;
    }
  }
  adminAction(state, {action:'session'}, now);
  state.sessionSwitchDate = due;
  return true;
}
function drawBlock(state, entry) {
  if (state.sung.includes(entry.songKey) && !entry.allowRepeat) return 'sung';
  if (state.held?.includes(entry.songKey) && !entry.retryHeld) return 'unknown';
  return null;
}
export function eligible(state, category = 'all') {
  return state.entries.filter(entry => entry.status === 'pending' && entry.round <= roundFor(state, categoryOf(entry))
    && (category === 'all' || categoryOf(entry) === category) && !drawBlock(state, entry));
}
// Each category advances after its eligible songs and selected song are handled.
export function finishRounds(state, undoable = true) {
  const from = Object.fromEntries(requestCategories.map(category => [category, roundFor(state, category)]));
  state.rounds = {...from};
  for (const category of requestCategories) {
    const entries = state.entries.filter(entry => categoryOf(entry) === category);
    while (!eligible(state, category).length
      && !entries.some(entry => entry.round <= state.rounds[category] && entry.status === 'selected')
      && entries.some(entry => entry.round === state.rounds[category])) {
      state.rounds[category]++;
    }
  }
  state.round = Math.max(...Object.values(state.rounds));
  if (requestCategories.some(category => state.rounds[category] !== from[category])) {
    if (undoable && state.undo) state.undo = { type:'roundAdvance', from, action:state.undo };
    else state.undo = null;
  }
}
export function unavailableReasons(record) {
  if (!record) return [];
  return Object.entries(record.reasons || { unknown: record.at }).map(([reason, at]) => ({ reason, at }));
}
export function seedChallengeSongs(state, archived = []) {
  state.challengeSongs ??= Object.fromEntries([...archived, ...state.entries]
    .filter(entry => entry.status === 'challenged')
    .map(({artist, song}) => [songIdentity(artist, song, state.suggestions), {artist, song}]));
}
export function activeChallengeSongs(state) {
  seedChallengeSongs(state);
  return Object.entries(state.challengeSongs).map(([songKey, song]) => ({songKey, ...song}));
}
function recordChallengeSong(state, entry, undo) {
  const key = entry.songKey;
  undo.challenge = {key, previous:state.challengeSongs[key]};
  state.challengeSongs[key] = {artist:entry.artist, song:entry.song};
}
function checkSongConfirmation(state, songKey, input) {
  checkSongRequestable(songKey);
  seedChallengeSongs(state);
  if (state.challengeSongs[songKey] && input.challengeAcknowledged !== true) {
    throw new Problem('この曲はチャレンジ中です。案内を確認してからリクエストしてください。', 409, 'challenge_confirmation_required');
  }
}
export function songStatus(state, artist, song) {
  const key = songIdentity(text(artist, 'アーティスト名'), text(song, '曲名'), state.suggestions);
  seedChallengeSongs(state);
  const record = state.unknown?.[key];
  return { songKey: key, ...(noAudioSongs.has(key) ? { blockedReason:'no_audio' } : {}), ...(state.challengeSongs[key] ? {challenging:true} : {}), unknownAt: record?.at || null, reasons: unavailableReasons(record) };
}
export function hasRecentPerformance(state, songKey) {
  return (state.history || []).some(entry =>
    (entry.songKey || songIdentity(entry.artist, entry.song, state.suggestions)) === songKey);
}
function collectedSongs(state, performances) {
  const songs = new Map((state.repertoire || []).map(song => [song.songKey, song]));
  for (const {artist, song, songKey} of performances) {
    const key = songKey || songIdentity(artist, song, state.suggestions);
    songs.set(key, {artist, song, songKey:key});
  }
  return [...songs.values()];
}
export function playableSongs(state) {
  return collectedSongs(state, state.history || [])
    .filter(entry => !state.unknown?.[entry.songKey])
    .map(({artist, song}) => ({artist, song, category:classifyArtist(artist)}));
}
function playedForRound(state, current) {
  const completed = state.entries.filter(entry => entry.status === 'done');
  const byId = new Map(completed.map(entry => [entry.id, entry]));
  const recorded = new Set();
  const played = [];
  for (const item of state.history || []) {
    let entry = byId.get(item.requestId);
    if (!item.requestId) {
      // Before request IDs were stored, match the last draw before this performance.
      for (const candidate of completed) {
        if (candidate.song !== item.song || candidate.artist !== item.artist || recorded.has(candidate.id)
          || !candidate.drawnAt || candidate.drawnAt > item.performedAt) continue;
        if (!entry || candidate.drawnAt > entry.drawnAt) entry = candidate;
      }
    }
    if (entry) recorded.add(entry.id);
    if ((item.round ?? entry?.round) === roundFor(state, categoryOf(item))) {
      played.push({ song:item.song, artist:item.artist, performedAt:item.performedAt });
    }
  }
  for (const entry of completed) {
    if (entry.round === roundFor(state, categoryOf(entry)) && !recorded.has(entry.id)) {
      played.push({ song:entry.song, artist:entry.artist, performedAt:entry.revealedAt ?? null });
    }
  }
  for (const entry of state.entries) {
    if (entry.round === roundFor(state, categoryOf(entry)) && entry.status === 'challenged') {
      played.push({ song:entry.song, artist:entry.artist, performedAt:entry.revealedAt ?? entry.drawnAt ?? null, status:'challenged' });
    }
  }
  if (current?.status === 'selected' && current.round === roundFor(state, categoryOf(current)) && current.revealedAt) {
    played.push({ song:current.song, artist:current.artist, performedAt:current.revealedAt });
  }
  return played.sort((a, b) => (a.performedAt ?? 0) - (b.performedAt ?? 0));
}
function latestRevealedWinner(state, current) {
  const revealed = entry => ({
    id:entry.id, song:entry.song, artist:entry.artist,
    revealedAt:entry.revealedAt, drawnAt:entry.drawnAt ?? entry.revealedAt
  });
  const fromHistory = (state.history || []).filter(item => item.session === state.session && item.requestId && item.performedAt)
    .map(item => ({id:item.requestId, song:item.song, artist:item.artist, revealedAt:item.performedAt, drawnAt:item.performedAt}));
  const fromDraws = state.entries.filter(entry => entry.revealedAt
    && (entry.drawSession === state.session || (entry.drawSession == null && entry === current))
    && ['selected', 'done', 'challenged', 'skipped', 'deferred'].includes(entry.status)).map(revealed);
  return [...fromDraws, ...fromHistory].reduce((latest, entry) =>
    !latest || entry.revealedAt > latest.revealedAt ? entry : latest, null);
}
export function publicState(state) {
  const current = state.entries.find(e => e.id === state.current);
  const played = (state.history || []).filter(e => e.session === state.session).map(e => ({ song: e.song, artist: e.artist, performedAt: e.performedAt }));
  // Older saves have song keys but no timestamps. Keep their visible history without inventing a date.
  for (const key of state.sung) if (!played.some(e => songIdentity(e.artist, e.song, state.suggestions) === key)) {
    const entry = state.entries.findLast(e => e.songKey === key && e.status === 'done');
    if (entry) played.push({ song: entry.song, artist: entry.artist, performedAt: null });
  }
  if (current?.status === 'selected' && current.revealedAt) {
    played.push({ song: current.song, artist: current.artist, performedAt: current.revealedAt });
  }
  const candidates = eligible(state).map(({song, artist}) => ({song, artist}));
  return { round: state.round, rounds: state.rounds, session: state.session, open: true, nextRound: state.round + 1, reserved: state.entries.filter(e => e.round === roundFor(state, categoryOf(e)) + 1 && !['done','removed','skipped','challenged'].includes(e.status)).length, remaining: candidates.length, candidates, latestWinner:latestRevealedWinner(state, current), played, roundPlayed:playedForRound(state, current), result: current ? { id: current.id, song: current.song, artist: current.artist, status: current.status, drawnAt: current.drawnAt } : null };
}
export function ownRequests(state, hashes) {
  const allowed = new Set(hashes);
  return state.entries.filter(e => allowed.has(e.tokenHash)).map(e => listenerRequest(state, e));
}
export function listenerRequest(state, entry) {
  const { id, artist, song, round, status, deferReason, createdAt } = entry;
  return { id, artist, song, category: categoryOf(entry), round, status, deferReason, createdAt, playedThisSession: state.sung.includes(entry.songKey) };
}
export function requestsByName(state, name) {
  const key = nameKey(text(name, 'Pocochaの名前', 50));
  const entries = state.entries.filter(entry => !entry.encoreOf && nameKey(entry.name) === key)
    .map(entry => listenerRequest(state, entry));
  const occupiedSlots = state.entries.filter(entry => [0, 1].includes(entry.round - roundFor(state, categoryOf(entry)))
    && entry.usedNames.includes(key))
    .map(entry => ({round:entry.round, category:categoryOf(entry)}));
  return {entries, occupiedSlots, round:state.round, rounds:state.rounds};
}
export function canRename(state, entry) {
  return [0, 1].includes(entry.round - roundFor(state, categoryOf(entry))) && ['pending', 'deferred'].includes(entry.status);
}
function canEditSong(state, entry) {
  return canRename(state, entry) && (entry.status === 'pending' || !entry.drawnAt);
}
export function receipt(state, tokenHash) {
  const entry = state.entries.findLast(e => e.tokenHash === tokenHash);
  return entry ? listenerReceipt(state, entry, !entry.accountId) : null;
}
export function listenerReceipt(state, entry, canManage) {
  const { id, name, artist, song, round, status, deferReason } = entry;
  const reasons = status === 'deferred' && deferReason === 'unknown' ? unavailableReasons(state.unknown[entry.songKey]) : [];
  const unavailable = reasons.find(item => item.reason === entry.unavailableReason) || (reasons.length === 1 ? reasons[0] : null);
  return { id, name, artist, song, category: categoryOf(entry), round, status, deferReason,
    ...(unavailable ? {unavailableReason: unavailable.reason} : {}),
    editable: canManage && canRename(state, entry), songEditable: canManage && canEditSong(state, entry) };
}
export function accountRequests(state, accountId) {
  const entries = state.entries.filter(entry => entry.accountId === accountId);
  return {
    name: entries.at(-1)?.name || '',
    entries: entries.map(entry => listenerRequest(state, entry)),
    receipts: entries.filter(entry => [0, 1].includes(entry.round - roundFor(state, categoryOf(entry))))
      .map(entry => listenerReceipt(state, entry, true))
  };
}
export function submit(state, input, tokenHash, now = Date.now(), accountId = null) {
  const name = text(input.name, 'Pocochaの名前', 50), artist = text(input.artist, 'アーティスト名'), song = text(input.song, '曲名');
  const key = nameKey(name), category = classifyArtist(artist);
  if (input.category !== undefined && input.category !== category) throw new Problem('アーティスト名に合うカテゴリを選んでください。');
  const currentRound = roundFor(state, category);
  const round = input.round === undefined ? currentRound : input.round;
  if (!Number.isInteger(round) || ![currentRound, currentRound + 1].includes(round)) throw new Problem('受付回が切り替わりました。画面を更新して選び直してください。',409);
  const roundLabel = round === currentRound ? '今の抽選枠' : '次の抽選枠';
  if (state.entries.some(e => categoryOf(e) === category && e.round === round && (e.tokenHash === tokenHash || (accountId && e.accountId === accountId)))) {
    throw new Problem(`${roundLabel}の「${categoryLabel(category)}」はリクエスト済みです。`, 409, 'duplicate_request');
  }
  if (state.entries.some(e => categoryOf(e) === category && e.round === round && e.usedNames.includes(key))) {
    throw new Problem(`この名前では、${roundLabel}の「${categoryLabel(category)}」はリクエスト済みです。`, 409, 'duplicate_request');
  }
  if (state.entries.length >= 3000) throw new Problem('リクエストが上限に達しました。配信者にお知らせください。', 409);
  const songKey = songIdentity(artist, song, state.suggestions);
  checkSongConfirmation(state, songKey, input);
  const unknownAt = state.unknown?.[songKey]?.at;
  if (unknownAt && input.unknownAcknowledgedAt !== unknownAt) throw new Problem('この曲の「歌えない理由」の記録を確認してから、もう一度リクエストしてください。', 409);
  const deferReason = state.sung.includes(songKey) ? 'sung' : (state.held || []).includes(songKey) ? 'unknown' : null;
  const entry = { id: crypto.randomUUID(), name, usedNames: [key], artist, song, songKey, category, tokenHash, round, status: deferReason ? 'deferred' : 'pending', deferReason, createdAt: now };
  if (accountId) entry.accountId = accountId;
  state.entries.push(entry);
  rememberSong(state, artist, song);
  return entry;
}
export function rename(state, entry, value) {
  if (!canRename(state, entry)) throw new Problem('名前の修正受付は終了しました。配信者にお知らせください。', 409);
  const name = text(value, 'Pocochaの名前', 50), key = nameKey(name);
  if (state.entries.some(e => e.id !== entry.id && e.round === entry.round && categoryOf(e) === categoryOf(entry) && e.usedNames.includes(key))) throw new Problem('その名前は今の抽選枠の同じカテゴリにリクエスト済みです。', 409);
  entry.name = name;
  if (!entry.usedNames.includes(key)) entry.usedNames.push(key);
}
function rememberSong(state, artist, song) {
  if (![...catalog, ...state.suggestions].some(c => normalize(c.artist) === normalize(artist) && normalize(c.song) === normalize(song))) state.suggestions.push({ id: crypto.randomUUID(), artist, song, count: 1 });
}
export function editSong(state, entry, input) {
  if (!canEditSong(state, entry)) throw new Problem('このリクエストの曲は変更できません。', 409);
  const artist = text(input.artist, 'アーティスト名'), song = text(input.song, '曲名');
  if (classifyArtist(artist) !== categoryOf(entry)) throw new Problem('同じカテゴリの曲を選んでください。');
  const songKey = songIdentity(artist, song, state.suggestions);
  checkSongConfirmation(state, songKey, input);
  const unknownAt = state.unknown?.[songKey]?.at;
  if (unknownAt && input.unknownAcknowledgedAt !== unknownAt) throw new Problem('この曲の「歌えない理由」の記録を確認してください。', 409);
  const sameSong = entry.songKey === songKey;
  if (!sameSong) { delete entry.allowRepeat; delete entry.retryHeld; }
  const deferReason = ['manual', 'temporary'].includes(entry.deferReason) ? entry.deferReason : drawBlock(state, { ...entry, songKey });
  Object.assign(entry, {artist, song, songKey, deferReason, status: deferReason ? 'deferred' : 'pending'});
  rememberSong(state, artist, song);
  finishRounds(state, false);
}
function pick(length) {
  const ceiling = Math.floor(4294967296 / length) * length;
  let n; do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= ceiling);
  return n % length;
}
function byId(state, id) {
  const entry = state.entries.find(item => item.id === id);
  if (!entry) throw new Problem('リクエストが見つかりません。', 404);
  return entry;
}
const queueFields = ['round', 'drawSession', 'status', 'deferReason', 'retryHeld', 'allowRepeat', 'drawnAt', 'revealedAt', 'manualPick', 'autoDone', 'unavailableReason', 'unavailableAt', 'processedAt'];
function rememberQueueChange(state, entries) {
  const undo = { type:'queue', current:state.current, entries:entries.map(entry => ({
    id:entry.id, fields:Object.fromEntries(queueFields.filter(key => key in entry).map(key => [key, entry[key]]))
  })) };
  state.undo = undo;
  return undo;
}
function sameListener(left, right) {
  return (left.accountId && left.accountId === right.accountId)
    || (left.tokenHash && left.tokenHash === right.tokenHash)
    || left.usedNames.some(name => right.usedNames.includes(name));
}
function destinationConflict(state, entry, input) {
  const conflicts = state.entries.filter(item => item !== entry && !item.encoreOf && item.round === roundFor(state, categoryOf(entry))
    && categoryOf(item) === categoryOf(entry) && ['pending','selected','deferred'].includes(item.status) && sameListener(entry, item));
  if (!conflicts.length) return null;
  const [conflict] = conflicts;
  if (conflicts.length > 1 || conflict.status === 'selected') throw new Problem('同じ枠に処理中のリクエストがあります。先にその曲を処理してください。', 409);
  if (input.replaceId === conflict.id) return conflict;
  const error = new Problem('同じ人が今の抽選枠の同じカテゴリに別の曲をリクエストしています。', 409, 'request_slot_conflict');
  error.details = { id:conflict.id, song:conflict.song };
  throw error;
}
function queueForThisDraw(state, entry, replaced) {
  if (replaced) replaced.status = 'removed';
  entry.round = roundFor(state, categoryOf(entry));
  entry.status = 'pending';
  entry.deferReason = null;
  delete entry.revealedAt;
  delete entry.drawnAt;
  delete entry.manualPick;
  delete entry.autoDone;
  if (state.current === entry.id || (replaced && state.current === replaced.id)) state.current = null;
}
function chooseEntry(state, entry, manual = false) {
  state.undo = { type:'draw', id:entry.id, previous:state.current };
  delete entry.revealedAt;
  entry.status = 'selected';
  entry.drawnAt = Date.now();
  entry.drawSession = state.session;
  entry.manualPick = manual;
  if (manual) entry.revealedAt = entry.drawnAt;
  state.current = entry.id;
}
function performanceFor(state, entry) {
  const linked = state.history.find(item => item.requestId === entry.id);
  if (linked || !entry.drawnAt) return linked;
  return state.history.filter(item => !item.requestId && item.song === entry.song && item.artist === entry.artist
    && item.performedAt >= entry.drawnAt).sort((a, b) => a.performedAt - b.performedAt)[0];
}
function recordUnavailableSong(state, entry, reason, now) {
  const key = entry.songKey;
  const previous = state.unknown[key];
  const at = Math.max(now, (previous?.at || 0) + 1);
  const reasons = Object.fromEntries(unavailableReasons(previous).map(item => [item.reason, item.at]));
  reasons[reason] = at;
  entry.unavailableReason = reason;
  entry.unavailableAt = at;
  state.unknown[key] = {at, reasons, artist:entry.artist, song:entry.song};
  if (!state.held.includes(key)) state.held.push(key);
}
export function adminAction(state, input, now = Date.now()) {
  const before = new Map(state.entries.map(entry => [entry.id, [entry.status, entry.deferReason, entry.unavailableAt]]));
  applyAdminAction(state, input, now);
  if (input.action === 'undo') return;
  for (const entry of state.entries) {
    if (entry.status === 'pending' || entry.status === 'selected') continue;
    const previous = before.get(entry.id);
    if (previous && (previous[0] !== entry.status || previous[1] !== entry.deferReason || previous[2] !== entry.unavailableAt)) entry.processedAt = now;
  }
}
function applyAdminAction(state, input, now = Date.now()) {
  state.held ||= []; state.unknown ||= {}; state.history ||= [];
  seedChallengeSongs(state);
  const current = state.entries.find(e => e.id === state.current);
  const category = input.category ?? 'all';
  if (['draw','advance'].includes(input.action) && !['all','yamapi','other'].includes(category)) throw new Problem('抽選対象を選んでください。');
  const overridesWinner = ['cantSing', 'challenge'].includes(input.action) || (input.action === 'defer' && input.selected);
  if (overridesWinner && current?.status === 'done' && current.autoDone) {
    if (input.id !== current.id || (input.drawnAt !== undefined && input.drawnAt !== current.drawnAt)) {
      throw new Problem('当選曲が変わりました。確認してから操作してください。', 409);
    }
    if (input.action === 'cantSing' && !['unknown','no_audio'].includes(input.reason)) {
      throw new Problem('歌えない理由を選んでください。');
    }
    state.undo = current.autoDone;
    applyAdminAction(state, {action:'undo'});
    applyAdminAction(state, input);
    state.undo = {type:'autoOverride', id:current.id, action:state.undo};
    return;
  }
  switch (input.action) {
    case 'open': state.open = true; break;
    case 'close': throw new Problem('リクエストは常時受け付けています。');
    case 'advance': {
      let completed = null;
      if (current?.status === 'selected') { applyAdminAction(state, { action: 'done' }); completed = state.undo; }
      if (!eligible(state,category).length) {
        if (!completed) throw new Problem('抽選できるリクエストがありません。', 409);
        state.undo = { type: 'advance', completed, drawn: null }; break;
      }
      applyAdminAction(state, { action: 'draw', category });
      state.undo = { type: 'advance', completed, drawn: state.undo }; break;
    }
    case 'draw': {
      if (current?.status === 'selected') throw new Problem('今の曲を歌唱済みか見送りにしてください。', 409);
      const pool = eligible(state,category);
      if (!pool.length) throw new Problem('抽選できるリクエストがありません。', 409);
      const entry = pool[pick(pool.length)];
      chooseEntry(state, entry);
      break;
    }
    case 'selectSong': {
      if (current?.status === 'selected') throw new Problem('今の当選曲を先に処理してください。', 409);
      const entry = eligible(state).find(item => item.id === input.id);
      if (!entry) throw new Problem('今の抽選枠で抽選待ちの曲を選んでください。', 409);
      chooseEntry(state, entry, true);
      break;
    }
    case 'reveal':
      if (current?.status !== 'selected' || current.id !== input.id || current.drawnAt !== input.drawnAt) {
        throw new Problem('当選曲が変わりました。確認してから操作してください。', 409);
      }
      current.revealedAt ??= Date.now();
      return;
    case 'completeDraw': {
      if (current?.id !== input.id || current?.drawnAt !== input.drawnAt || !current) {
        throw new Problem('当選曲が変わりました。確認してから操作してください。', 409);
      }
      if (current.status === 'done' && current.autoDone) return;
      if (current.status !== 'selected') throw new Problem('抽選中の曲がありません。', 409);
      const previous = state.undo;
      const lastDraw = previous?.type === 'advance' ? previous.drawn : previous;
      const drawn = lastDraw?.type === 'draw' && lastDraw.id === current.id ? previous : null;
      current.revealedAt ??= Date.now();
      applyAdminAction(state, {action:'done', id:current.id});
      const completed = state.undo;
      current.autoDone = completed.type === 'roundAdvance' ? completed.action : completed;
      state.undo = {type:'autoDraw', drawn, completed};
      return;
    }
    case 'done': {
      if (current?.status !== 'selected') throw new Problem('抽選中の曲がありません。', 409);
      if (input.id && current.id !== input.id) throw new Problem('当選曲が変わりました。', 409);
      const key = current.songKey;
      const historyId = crypto.randomUUID();
      state.undo = { type: 'done', id: current.id, key, historyId, newlySung: !state.sung.includes(key), unknownBefore: state.unknown[key] || null };
      current.status = 'done';
      state.history.push({ id: historyId, requestId:current.id, round:current.round, songKey:key, unknownBefore:state.undo.unknownBefore, session: state.session, song: current.song, artist: current.artist, performedAt: current.revealedAt ?? Date.now() });
      delete state.unknown[key];
      if (!state.sung.includes(key)) state.sung.push(key);
      for (const e of state.entries) if (e.status === 'pending' && e.songKey === key && !e.allowRepeat) { e.status = 'deferred'; e.deferReason = 'sung'; }
      break;
    }
    case 'cantSing':
    case 'unknown': {
      const reason = input.action === 'unknown' ? 'unknown' : input.reason;
      if (!['unknown', 'no_audio'].includes(reason)) throw new Problem('歌えない理由を選んでください。');
      if (current?.status !== 'selected') throw new Problem('抽選中の曲がありません。', 409);
      if (input.id && current.id !== input.id) throw new Problem('当選曲が変わりました。確認してから操作してください。', 409);
      const key = current.songKey, previous = state.unknown[key] || null;
      const affected = state.entries.filter(e => e.songKey === key && ['pending', 'selected'].includes(e.status)).map(e => ({ id: e.id, status: e.status, deferReason: e.deferReason }));
      state.undo = { type: 'unknown', id: current.id, key, previous, hadHold: state.held.includes(key), affected };
      state.undo.previousReason = current.unavailableReason;
      state.undo.previousAt = current.unavailableAt;
      recordUnavailableSong(state, current, reason, now);
      for (const e of state.entries) if (affected.some(a => a.id === e.id)) { e.status = 'deferred'; e.deferReason = 'unknown'; }
      break;
    }
    case 'challenge': {
      if (current?.status !== 'selected' || input.id !== current.id || input.drawnAt !== current.drawnAt) {
        throw new Problem('当選曲が変わりました。確認してから操作してください。', 409);
      }
      recordChallengeSong(state, current, rememberQueueChange(state, [current]));
      current.status = 'challenged';
      break;
    }
    case 'skip':
      if (current?.status !== 'selected') throw new Problem('抽選中の曲がありません。', 409);
      current.status = 'skipped'; state.undo = { type: 'skip', id: current.id }; break;
    case 'undo': {
      const u = state.undo;
      if (!u) throw new Problem('戻せる操作がありません。', 409);
      if (u.type === 'roundAdvance') {
        state.rounds = typeof u.from === 'number' ? {yamapi:u.from, other:u.from} : u.from;
        state.round = Math.max(...Object.values(state.rounds));
        state.undo = u.action; applyAdminAction(state,{action:'undo'}); break;
      }
      if (u.type === 'autoDraw') {
        state.undo = u.completed;
        applyAdminAction(state, {action:'undo'});
        if (u.drawn) {
          state.undo = u.drawn;
          applyAdminAction(state, {action:'undo'});
        }
        break;
      }
      if (u.type === 'autoOverride') {
        state.undo = u.action;
        applyAdminAction(state, {action:'undo'});
        const entry = state.entries.find(item => item.id === u.id);
        if (entry?.status === 'selected' && state.current === entry.id) {
          applyAdminAction(state, {action:'completeDraw', id:entry.id, drawnAt:entry.drawnAt});
        }
        state.undo = null;
        break;
      }
      if (u.type === 'advance') {
        if (u.drawn) { state.undo = u.drawn; applyAdminAction(state, { action: 'undo' }); }
        if (u.completed) { state.undo = u.completed; applyAdminAction(state, { action: 'undo' }); }
        state.undo = null; break;
      }
      if (u.type === 'unknown') {
        if (u.previous) state.unknown[u.key] = u.previous; else delete state.unknown[u.key];
        if (!u.hadHold) state.held = state.held.filter(key => key !== u.key);
        for (const entry of state.entries) {
          const before = entry.songKey === u.key && u.affected.find(a => a.id === entry.id);
          if (before) { entry.status = before.status; entry.deferReason = before.deferReason; }
          else if (!u.hadHold && entry.songKey === u.key && entry.status === 'deferred' && entry.deferReason === 'unknown') { entry.status = 'pending'; entry.deferReason = null; }
        }
        const original = state.entries.find(entry => entry.id === u.id);
        if (original) {
          original.unavailableReason = u.previousReason;
          original.unavailableAt = u.previousAt;
        }
        state.current = u.id; state.undo = null; break;
      }
      if (u.type === 'queue') {
        if (u.challenge) {
          const {key, previous} = u.challenge;
          if (previous) state.challengeSongs[key] = previous;
          else delete state.challengeSongs[key];
        }
        if (u.addedId) state.entries = state.entries.filter(entry => entry.id !== u.addedId);
        for (const saved of u.entries) {
          const entry = state.entries.find(item => item.id === saved.id);
          if (!entry) continue;
          for (const key of queueFields) delete entry[key];
          Object.assign(entry, saved.fields);
        }
        if (u.performance) state.history.splice(u.historyIndex, 0, u.performance);
        if (u.sungKey && !state.sung.includes(u.sungKey)) {
          state.sung.push(u.sungKey);
          for (const entry of state.entries) if (entry.songKey === u.sungKey && entry.status === 'pending' && !entry.allowRepeat) {
            entry.status = 'deferred';
            entry.deferReason = 'sung';
          }
        }
        if (u.heldBefore === false) state.held = state.held.filter(key => key !== u.correctedKey);
        if (u.correctedKey) {
          if (u.previousRecord) state.unknown[u.correctedKey] = u.previousRecord;
          else delete state.unknown[u.correctedKey];
        }
        state.current = state.entries.some(entry => entry.id === u.current) ? u.current : null;
        state.undo = null;
        break;
      }
      const e = state.entries.find(e => e.id === u.id);
      if (u.type === 'draw') {
        if (e) {
          e.deferReason = drawBlock(state, e);
          e.status = e.deferReason ? 'deferred' : 'pending';
          delete e.manualPick;
          delete e.revealedAt;
        }
        state.current = u.previous;
      }
      if (u.type === 'skip' && e) e.status = 'selected';
      if (['defer', 'deferSelected'].includes(u.type) && e) {
        e.status = u.previousStatus ?? 'selected';
        e.deferReason = u.previousReason;
        if (e.status === 'selected') state.current = e.id;
      }
      if (u.type === 'done' && e) {
        delete e.autoDone;
        e.status = 'selected';
        state.history = state.history.filter(item => item.id !== u.historyId);
        if ('unknownBefore' in u) { if (u.unknownBefore) state.unknown[u.key] = u.unknownBefore; else delete state.unknown[u.key]; }
        if (u.newlySung) {
          state.sung = state.sung.filter(key => key !== u.key);
          for (const item of state.entries) if (item.status === 'deferred' && item.songKey === u.key && (!item.deferReason || item.deferReason === 'sung')) {
            item.deferReason = drawBlock(state, item);
            item.status = item.deferReason ? 'deferred' : 'pending';
          }
        }
      }
      state.undo = null; break;
    }
    case 'round': throw new Problem('その回のリクエストを処理すると自動で切り替わります。',409);
    case 'session':
      if (current?.status === 'selected') throw new Problem('今の曲を処理してから配信を切り替えてください。', 409);
      state.session++; state.sung = []; state.held = []; state.current = null; state.undo = null;
      state.sessionSwitchDate = jstDay(now);
      for (const e of state.entries) {
        delete e.allowRepeat;
        delete e.retryHeld;
        if (e.status === 'deferred') { e.status = 'pending'; e.deferReason = null; }
      }
      break;
    case 'edit': {
      const e = state.entries.find(e => e.id === input.id);
      if (!e) throw new Problem('リクエストが見つかりません。', 404);
      if (e.status !== 'pending') throw new Problem('抽選待ちに戻してから変更してください。', 409);
      const name = text(input.name, '名前', 50), key = nameKey(name);
      const artist = text(input.artist,'アーティスト名'), category = classifyArtist(artist);
      if (state.entries.some(v => v.id !== e.id && v.round === e.round && categoryOf(v) === category && v.usedNames.includes(key))) throw new Problem('その名前はリクエスト済みです。', 409);
      e.name = name; if (!e.usedNames.includes(key)) e.usedNames.push(key);
      e.artist = artist; e.category = category; e.song = text(input.song, '曲名');
      const songKey = songIdentity(e.artist, e.song, state.suggestions);
      if (songKey !== e.songKey) { delete e.allowRepeat; delete e.retryHeld; }
      e.songKey = songKey;
      e.deferReason = drawBlock(state, e);
      e.status = e.deferReason ? 'deferred' : 'pending';
      state.undo = null; break;
    }
    case 'defer': {
      const e = state.entries.find(e => e.id === input.id);
      const isSelected = e && e === current && e.status === 'selected';
      if (input.selected ? !isSelected : e?.status !== 'pending') throw new Problem(input.selected ? '当選曲が変わりました。確認してから操作してください。' : '抽選待ちのリクエストを選んでください。', 409);
      state.undo = { type: 'defer', id: e.id, previousStatus: e.status, previousReason: e.deferReason ?? null };
      e.status = 'deferred'; e.deferReason = 'manual'; break;
    }
    case 'hold': {
      const entry = byId(state, input.id);
      if (!eligible(state).includes(entry)) throw new Problem('今の抽選枠で抽選待ちの曲を選んでください。', 409);
      rememberQueueChange(state, [entry]);
      entry.status = 'deferred';
      entry.deferReason = 'temporary';
      break;
    }
    case 'bringForward':
    case 'restoreRequest': {
      const entry = byId(state, input.id);
      const moving = input.action === 'bringForward';
      const allowed = moving ? entry.status === 'pending' && entry.round === roundFor(state, categoryOf(entry)) + 1
        : ['deferred','skipped','removed','challenged'].includes(entry.status);
      if (!allowed) throw new Problem('リクエストの状態が変わりました。', 409);
      const replaced = destinationConflict(state, entry, input);
      rememberQueueChange(state, replaced ? [entry, replaced] : [entry]);
      if (!moving) {
        if (state.sung.includes(entry.songKey)) entry.allowRepeat = true;
        if (state.held.includes(entry.songKey)) entry.retryHeld = true;
      }
      queueForThisDraw(state, entry, replaced);
      break;
    }
    case 'correctReason': {
      const entry = byId(state, input.id);
      const previous = state.unknown[entry.songKey];
      const reasons = Object.fromEntries(unavailableReasons(previous).map(item => [item.reason, item.at]));
      const oldReason = entry.unavailableReason || (Object.keys(reasons).length === 1 ? Object.keys(reasons)[0] : null);
      if (entry.status !== 'deferred' || entry.deferReason !== 'unknown' || !reasons[oldReason]
        || !['unknown','no_audio'].includes(input.reason) || input.reason === oldReason) {
        throw new Problem('訂正できる理由がありません。', 409);
      }
      const originalAt = entry.unavailableAt ?? reasons[oldReason];
      if (reasons[oldReason] !== originalAt) throw new Problem('この曲の理由は別の操作で更新されています。', 409);
      Object.assign(rememberQueueChange(state, [entry]), { correctedKey:entry.songKey, previousRecord:previous });
      delete reasons[oldReason];
      reasons[input.reason] = Math.max(reasons[input.reason] ?? 0, originalAt);
      entry.unavailableReason = input.reason;
      entry.unavailableAt = reasons[input.reason];
      state.unknown[entry.songKey] = { ...previous, at:Math.max(Date.now(), previous.at + 1), reasons };
      break;
    }
    case 'recordChallenge':
    case 'recordUnavailable':
    case 'cancelPerformance': {
      const entry = byId(state, input.id);
      if (entry.status !== 'done') throw new Problem('歌唱済みの曲を選んでください。', 409);
      const challenge = input.action === 'recordChallenge';
      const unavailable = input.action === 'recordUnavailable';
      if (unavailable && !['unknown', 'no_audio'].includes(input.reason)) throw new Problem('歌えない理由を選んでください。');
      const replaced = challenge || unavailable ? null : destinationConflict(state, entry, input);
      const performance = performanceFor(state, entry);
      const otherPerformances = state.history.filter(item => item !== performance
        && (item.songKey ?? songIdentity(item.artist, item.song, state.suggestions)) === entry.songKey);
      const remainingPerformance = otherPerformances.some(item => item.session === state.session);
      const clearSung = state.sung.includes(entry.songKey) && !remainingPerformance
        && (performance ? performance.session === state.session : !state.entries.some(item => item !== entry && item.status === 'done' && item.songKey === entry.songKey));
      const related = clearSung ? state.entries.filter(item => item !== replaced && item.songKey === entry.songKey
        && item.status === 'deferred' && (!item.deferReason || item.deferReason === 'sung')) : [];
      const pending = unavailable ? state.entries.filter(item => item.songKey === entry.songKey
        && item.status === 'pending' && !item.retryHeld) : [];
      const undo = rememberQueueChange(state, [entry, ...(replaced ? [replaced] : []), ...related, ...pending]);
      if (unavailable) {
        undo.correctedKey = entry.songKey;
        undo.previousRecord = state.unknown[entry.songKey] || null;
        undo.heldBefore = state.held.includes(entry.songKey);
      }
      if (performance) {
        undo.performance = performance;
        undo.historyIndex = state.history.indexOf(performance);
        state.history.splice(undo.historyIndex, 1);
        if (!unavailable && performance.unknownBefore && !state.unknown[entry.songKey]
          && !otherPerformances.some(item => item.performedAt >= performance.performedAt)) {
          Object.assign(undo, {correctedKey:entry.songKey, previousRecord:null});
          state.unknown[entry.songKey] = performance.unknownBefore;
        }
      }
      if (clearSung) {
        undo.sungKey = entry.songKey;
        state.sung = state.sung.filter(key => key !== entry.songKey);
        for (const item of related) {
          item.deferReason = drawBlock(state, item);
          item.status = item.deferReason ? 'deferred' : 'pending';
        }
      }
      if (unavailable) {
        recordUnavailableSong(state, entry, input.reason, now);
        entry.status = 'deferred';
        entry.deferReason = 'unknown';
        for (const item of [...related, ...pending]) {
          const reason = drawBlock(state, item);
          item.deferReason = reason;
          item.status = reason ? 'deferred' : 'pending';
        }
        break;
      }
      if (challenge) {
        recordChallengeSong(state, entry, undo);
        entry.status = 'challenged';
        break;
      }
      if (state.sung.includes(entry.songKey)) entry.allowRepeat = true;
      if (state.held.includes(entry.songKey)) entry.retryHeld = true;
      queueForThisDraw(state, entry, replaced);
      break;
    }
    case 'encore': {
      const entry = byId(state, input.id);
      if (entry.status !== 'done') throw new Problem('歌唱済みの曲を選んでください。', 409);
      if (state.entries.some(item => item.encoreOf && item.songKey === entry.songKey && ['pending','selected'].includes(item.status))) {
        throw new Problem('この曲はすでに再演用に追加されています。', 409);
      }
      if (state.entries.length >= 3000) throw new Problem('リクエストが上限に達しています。', 409);
      const id = crypto.randomUUID();
      rememberQueueChange(state, []).addedId = id;
      state.entries.push({ id, encoreOf:entry.id, name:entry.name, usedNames:[], artist:entry.artist, song:entry.song,
        songKey:entry.songKey, category:categoryOf(entry), round:roundFor(state, categoryOf(entry)), status:'pending', deferReason:null,
        allowRepeat:true, retryHeld:true, createdAt:Date.now() });
      break;
    }
    case 'remove': {
      const e = state.entries.find(e => e.id === input.id);
      if (!e) throw new Problem('リクエストが見つかりません。', 404);
      if (e.status !== 'pending') throw new Problem('抽選待ちのリクエストを選んでください。', 409);
      rememberQueueChange(state, [e]);
      e.status = 'removed'; if (state.current === e.id) state.current = null; break;
    }
    case 'resetRequest': {
      const entry = byId(state, input.id);
      const expected = input.expected;
      if (!expected || entry.name !== expected.name || entry.artist !== expected.artist || entry.song !== expected.song || entry.status !== expected.status) {
        throw new Problem('リクエストが更新されました。最新の内容を確認してください。', 409);
      }
      if (entry.status === 'done') {
        const performance = performanceFor(state, entry);
        if (performance) {
          performance.requestId = entry.id;
          performance.round ??= entry.round;
        } else {
          // Old records can store a sung request without a separate performance.
          const {round, songKey, song, artist, createdAt} = entry;
          state.history.push({requestId:entry.id, round, songKey, song, artist, createdAt,
            session:state.sung.includes(songKey) ? state.session : null, performedAt:entry.revealedAt ?? null});
        }
      }
      state.entries.splice(state.entries.indexOf(entry), 1);
      if (state.current === entry.id) state.current = null;
      state.undo = null;
      // Keep the same round open so the listener can fill the vacated slot.
      return;
    }
    case 'finishChallenge': {
      const songKey = text(input.songKey, '曲', 210);
      const song = state.challengeSongs[songKey];
      if (!song) throw new Problem('この曲はチャレンジ中ではありません。', 409);
      checkSongRequestable(songKey);
      state.repertoire = collectedSongs(state, [{...song, songKey}]);
      delete state.challengeSongs[songKey];
      delete state.unknown[songKey];
      state.undo = null;
      return;
    }
    case 'removeSuggestion': state.suggestions = state.suggestions.filter(s => s.id !== input.id); break;
    default: throw new Problem('操作を確認してください。');
  }
  if (!['undo','open'].includes(input.action)) finishRounds(state);
}
export function prune(state, now = Date.now()) {
  const cutoff = now - state.retentionDays * 86400000;
  if (state.history) {
    const expired = state.history.filter(entry => (entry.performedAt ?? entry.createdAt) < cutoff);
    if (expired.length) state.repertoire = collectedSongs(state, expired);
    state.history = state.history.filter(entry => (entry.performedAt ?? entry.createdAt) >= cutoff);
  }
  if (!state.entries.some(e => e.id === state.current)) state.current = null;
}
