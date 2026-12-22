/**
 * Script checkpoint: the place a take starts from.
 *
 * It is stored as a character index into the script, not a scroll offset, so
 * it stays on the same words when the font size, card or script changes. The
 * native text layout tells which line that character is on.
 */

/** One rendered line, as reported by the native text layout. */
export interface TextLine {
  text: string;
  y: number;
}

export interface ScriptLine {
  /** Index in the script of the line's first character. */
  start: number;
  /** Top of the line, in px from the top of the text. */
  y: number;
}

/**
 * Match the rendered lines back to positions in the script. Returns null when
 * they do not match it (e.g. a layout reported for an older script).
 */
export function mapLinesToScript(script: string, lines: readonly TextLine[]): ScriptLine[] | null {
  if (lines.length === 0) return null;
  const mapped: ScriptLine[] = [];
  let position = 0;
  for (const line of lines) {
    let start = position;
    let length = line.text.length;
    if (!script.startsWith(line.text, position)) {
      // Some platforms trim the spaces or line break at a wrap.
      const trimmed = line.text.trim();
      start = trimmed.length > 0 ? script.indexOf(trimmed, position) : position;
      if (start < 0 || script.slice(position, start).trim().length > 0) return null;
      length = trimmed.length;
    }
    mapped.push({ start, y: line.y });
    position = start + length;
    if (!line.text.endsWith('\n')) {
      if (script[position] === '\r') position += 1;
      if (script[position] === '\n') position += 1;
    }
  }
  return script.slice(position).trim().length === 0 ? mapped : null;
}

/** First non-blank character at or after `index`; null if only blanks follow. */
function nextTextIndex(script: string, index: number): number | null {
  const found = script.slice(index).search(/\S/);
  return found < 0 ? null : index + found;
}

/** Start of the last line with words on it (or of the last word). */
function lastTextIndex(script: string, lines: readonly ScriptLine[] | null): number {
  const end = script.trimEnd();
  let index = end.length - (/\S*$/.exec(end)?.[0].length ?? 0);
  for (const line of lines ?? []) {
    if (line.start < end.length) index = line.start;
  }
  return nextTextIndex(script, index) ?? 0;
}

/**
 * The script position at a scroll offset: the start of the line nearest the
 * top of the card (the next line with words, if that one is blank). Without
 * line positions it is estimated from the text height. 0 means the top.
 */
export function checkpointAtOffset(
  script: string,
  offset: number,
  lines: readonly ScriptLine[] | null,
  textHeight: number,
): number {
  const first = nextTextIndex(script, 0) ?? 0;
  let index = 0;
  if (lines && lines.length > 0) {
    let nearest = lines[0];
    for (const line of lines) {
      if (Math.abs(line.y - offset) < Math.abs(nearest.y - offset)) nearest = line;
    }
    index = nearest.start;
  } else if (textHeight > 0) {
    const guess = Math.floor(Math.min(Math.max(offset / textHeight, 0), 1) * script.length);
    // Back up to the start of the word.
    index = guess - (/\S*$/.exec(script.slice(0, guess))?.[0].length ?? 0);
  }
  // Past the last words (blank lines at the end): use their line.
  const text = nextTextIndex(script, index) ?? lastTextIndex(script, lines);
  return text <= first ? 0 : text;
}

/** Where a script position is drawn, in px from the top of the text. */
export function offsetOfCheckpoint(
  script: string,
  checkpoint: number | null,
  lines: readonly ScriptLine[] | null,
  textHeight: number,
): number {
  if (checkpoint === null || checkpoint <= 0 || script.length === 0) return 0;
  if (lines && lines.length > 0) {
    let y = lines[0].y;
    for (const line of lines) {
      if (line.start > checkpoint) break;
      y = line.y;
    }
    return Math.max(0, y);
  }
  return Math.max(0, (checkpoint / script.length) * textHeight);
}

/** A stored checkpoint, or null when it does not point at words past the top. */
export function sanitizeCheckpoint(value: unknown, script: string): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  if (value <= 0 || value >= script.length) return null;
  return script.slice(value).trim().length > 0 ? value : null;
}

/**
 * How many characters after the checkpoint are used to find it again: the
 * longest match is the surest, a shorter one survives edits close by.
 */
const SNIPPET_LENGTHS = [48, 24, 12];
/** Shorter than this could match anywhere, so it finds nothing. */
const MIN_SNIPPET_LENGTH = 6;
/** Characters leading up to it, when the words after it were rewritten. */
const LEADING_LENGTH = 24;

/** The occurrence of `snippet` starting closest to `near`, within [from, to]. */
function nearestIndexOf(
  text: string,
  snippet: string,
  near: number,
  from = 0,
  to = text.length,
): number {
  let nearest = -1;
  for (let at = text.indexOf(snippet, from); at >= 0 && at <= to; at = text.indexOf(snippet, at + 1)) {
    if (nearest < 0 || Math.abs(at - near) < Math.abs(nearest - near)) nearest = at;
  }
  return nearest;
}

/** A remapped position: 0 when those words now open the script. */
function placed(index: number, script: string): number | null {
  const first = nextTextIndex(script, 0);
  return first !== null && index <= first ? 0 : sanitizeCheckpoint(index, script);
}

/**
 * Keep the checkpoint on the same words after the script is edited. Returns
 * null when those words are gone, and 0 when they are now the first ones.
 */
export function remapCheckpoint(
  before: string,
  after: string,
  checkpoint: number | null,
): number | null {
  if (checkpoint === null || before === after) return checkpoint;

  // Everything from the checkpoint on is unchanged: it moves with its words.
  const shifted = checkpoint + after.length - before.length;
  if (shifted >= 0 && after.slice(shifted) === before.slice(checkpoint)) {
    return placed(shifted, after);
  }

  const shortest = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shortest && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  // The edit is after it. A few matching letters are not enough: a paragraph
  // added in front of it may simply start with the same ones.
  if (prefix - checkpoint >= MIN_SNIPPET_LENGTH || (checkpoint < prefix && prefix === shortest)) {
    return placed(checkpoint, after);
  }

  // Edited around the checkpoint: look for the words that follow it, but only
  // where the text changed (a match elsewhere is another line that was already
  // there), then for the ones that lead up to it.
  const near = Math.min(checkpoint, after.length);
  for (const length of SNIPPET_LENGTHS) {
    const following = before.slice(checkpoint, checkpoint + length).trimEnd();
    if (following.length < MIN_SNIPPET_LENGTH) break;
    const found = nearestIndexOf(
      after,
      following,
      near,
      Math.max(0, prefix - following.length + 1),
      after.length - suffix - 1,
    );
    if (found >= 0) return placed(found, after);
  }
  const leading = before.slice(Math.max(0, checkpoint - LEADING_LENGTH), checkpoint);
  if (leading.trim().length < MIN_SNIPPET_LENGTH) return null;
  const lead = nearestIndexOf(after, leading, Math.max(0, near - leading.length));
  return lead >= 0 ? placed(lead + leading.length, after) : null;
}
