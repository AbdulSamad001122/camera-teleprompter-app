/**
 * Reels: named folders that group takes inside the app. The videos themselves
 * stay in the phone's gallery; a take only remembers the gallery id and which
 * reel it was recorded for. Pure functions, so every rule here is unit tested.
 */

export const REEL_NAME_MAX_LENGTH = 40;

export interface Reel {
  id: string;
  name: string;
  /** ms since epoch. */
  createdAt: number;
}

export interface Take {
  /** Gallery id (a `content://` URI on Android). Unique per take. */
  assetId: string;
  /** The reel it was recorded for, or null when none was chosen. */
  reelId: string | null;
  /** Position within its reel ("Take 3"). Never reused or renumbered. */
  number: number;
  createdAt: number;
  best: boolean;
}

export interface ReelsState {
  reels: Reel[];
  takes: Take[];
  /** The reel new takes go into; null again at every start of the app. */
  currentReelId: string | null;
  /**
   * The highest number used in folders where takes were deleted, by reel id
   * (`NO_REEL` without one), so "Take 5" never means two different videos.
   */
  lastNumbers?: Record<string, number>;
}

const NO_REEL = 'none';

export const EMPTY_REELS: ReelsState = { reels: [], takes: [], currentReelId: null };

/** Trims, collapses whitespace and limits the length of a typed name. */
export function cleanReelName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, REEL_NAME_MAX_LENGTH).trim();
}

/** True when another reel (not `exceptId`) already has this name. */
export function isReelNameTaken(state: ReelsState, name: string, exceptId?: string): boolean {
  const wanted = cleanReelName(name).toLowerCase();
  return state.reels.some((reel) => reel.id !== exceptId && reel.name.toLowerCase() === wanted);
}

/**
 * Suggests a name for the next reel by counting on from the newest one:
 * "Day 4" → "Day 5". Without a number to follow it starts at "Day 1".
 */
export function suggestReelName(state: ReelsState): string {
  const newest = state.reels.reduce<Reel | null>(
    (latest, reel) => (latest === null || reel.createdAt >= latest.createdAt ? reel : latest),
    null,
  );
  const match = newest ? /^(.*?)(\d{1,6})$/.exec(newest.name) : null;
  const prefix = match ? match[1]! : 'Day ';
  let next = match ? Number(match[2]) + 1 : 1;
  while (isReelNameTaken(state, `${prefix}${next}`)) next += 1;
  return `${prefix}${next}`;
}

/** Adds a reel and makes it the current one. Ignores empty or used names. */
export function createReel(state: ReelsState, id: string, name: string, now: number): ReelsState {
  const clean = cleanReelName(name);
  if (!clean || isReelNameTaken(state, clean) || state.reels.some((reel) => reel.id === id)) {
    return state;
  }
  return {
    ...state,
    reels: [...state.reels, { id, name: clean, createdAt: now }],
    currentReelId: id,
  };
}

export function renameReel(state: ReelsState, id: string, name: string): ReelsState {
  const clean = cleanReelName(name);
  if (!clean || isReelNameTaken(state, clean, id)) return state;
  return {
    ...state,
    reels: state.reels.map((reel) => (reel.id === id ? { ...reel, name: clean } : reel)),
  };
}

/** Removes the reel and its list of takes. The videos are not touched. */
export function deleteReel(state: ReelsState, id: string): ReelsState {
  const { [id]: _removed, ...lastNumbers } = state.lastNumbers ?? {};
  return {
    ...state,
    reels: state.reels.filter((reel) => reel.id !== id),
    takes: state.takes.filter((take) => take.reelId !== id),
    currentReelId: state.currentReelId === id ? null : state.currentReelId,
    ...(state.lastNumbers ? { lastNumbers } : {}),
  };
}

export function selectReel(state: ReelsState, id: string | null): ReelsState {
  if (id !== null && !state.reels.some((reel) => reel.id === id)) return state;
  return state.currentReelId === id ? state : { ...state, currentReelId: id };
}

/** Records a finished take in the current reel. */
export function addTake(state: ReelsState, assetId: string, now: number): ReelsState {
  if (!assetId || state.takes.some((take) => take.assetId === assetId)) return state;
  const reelId = state.currentReelId;
  const number = lastNumberOf(state, reelId) + 1;
  return {
    ...state,
    takes: [...state.takes, { assetId, reelId, number, createdAt: now, best: false }],
  };
}

/** The highest number ever used in a reel, counting deleted takes. */
function lastNumberOf(state: ReelsState, reelId: string | null): number {
  return takesOfReel(state, reelId).reduce(
    (max, take) => Math.max(max, take.number),
    state.lastNumbers?.[reelId ?? NO_REEL] ?? 0,
  );
}

/** Forgets takes. Deleting their videos is up to the caller. */
export function deleteTakes(state: ReelsState, assetIds: string[]): ReelsState {
  const gone = new Set(assetIds);
  const removed = state.takes.filter((take) => gone.has(take.assetId));
  if (removed.length === 0) return state;
  const lastNumbers = { ...state.lastNumbers };
  for (const { reelId } of removed) lastNumbers[reelId ?? NO_REEL] = lastNumberOf(state, reelId);
  return { ...state, takes: state.takes.filter((take) => !gone.has(take.assetId)), lastNumbers };
}

export function setTakeBest(state: ReelsState, assetId: string, best: boolean): ReelsState {
  return {
    ...state,
    takes: state.takes.map((take) => (take.assetId === assetId ? { ...take, best } : take)),
  };
}

export function takesOfReel(state: ReelsState, reelId: string | null): Take[] {
  return state.takes.filter((take) => take.reelId === reelId);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toTime(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Turns any stored payload into a valid state, dropping broken entries. */
export function sanitizeReels(raw: unknown): ReelsState {
  if (!isRecord(raw)) return EMPTY_REELS;

  const reels: Reel[] = [];
  const reelIds = new Set<string>();
  for (const entry of Array.isArray(raw.reels) ? (raw.reels as unknown[]) : []) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.name !== 'string') continue;
    const name = cleanReelName(entry.name);
    if (!entry.id || !name || reelIds.has(entry.id)) continue;
    reelIds.add(entry.id);
    reels.push({ id: entry.id, name, createdAt: toTime(entry.createdAt) });
  }

  const takes: Take[] = [];
  const assetIds = new Set<string>();
  const lastNumber = new Map<string | null, number>();
  for (const entry of Array.isArray(raw.takes) ? (raw.takes as unknown[]) : []) {
    if (!isRecord(entry) || typeof entry.assetId !== 'string') continue;
    if (!entry.assetId || assetIds.has(entry.assetId)) continue;
    assetIds.add(entry.assetId);
    // A take whose reel is gone is kept, without a reel, rather than lost.
    const reelId =
      typeof entry.reelId === 'string' && reelIds.has(entry.reelId) ? entry.reelId : null;
    const last = lastNumber.get(reelId) ?? 0;
    const number =
      typeof entry.number === 'number' && Number.isInteger(entry.number) && entry.number > 0
        ? entry.number
        : last + 1;
    lastNumber.set(reelId, Math.max(last, number));
    takes.push({
      assetId: entry.assetId,
      reelId,
      number,
      createdAt: toTime(entry.createdAt),
      best: entry.best === true,
    });
  }

  const currentReelId =
    typeof raw.currentReelId === 'string' && reelIds.has(raw.currentReelId)
      ? raw.currentReelId
      : null;

  const lastNumbers: Record<string, number> = {};
  for (const [id, value] of Object.entries(isRecord(raw.lastNumbers) ? raw.lastNumbers : {})) {
    const known = id === NO_REEL || reelIds.has(id);
    if (known && Number.isInteger(value) && (value as number) > 0) lastNumbers[id] = value as number;
  }
  const kept = Object.keys(lastNumbers).length > 0 ? { lastNumbers } : {};
  return { reels, takes, currentReelId, ...kept };
}
