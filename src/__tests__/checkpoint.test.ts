import {
  checkpointAtOffset,
  mapLinesToScript,
  offsetOfCheckpoint,
  remapCheckpoint,
  sanitizeCheckpoint,
} from '../engine/checkpoint';

const SCRIPT = 'First line here\nSecond part starts\n\nThird part ends';
const LINES = [
  { text: 'First line ', y: 0 },
  { text: 'here\n', y: 50 },
  { text: 'Second part ', y: 100 },
  { text: 'starts\n', y: 150 },
  { text: '\n', y: 200 },
  { text: 'Third part ends', y: 250 },
];

describe('mapLinesToScript', () => {
  it('finds where each rendered line starts in the script', () => {
    const mapped = mapLinesToScript(SCRIPT, LINES);
    expect(mapped?.map((line) => line.start)).toEqual([0, 11, 16, 28, 35, 36]);
    expect(mapped?.map((line) => line.y)).toEqual([0, 50, 100, 150, 200, 250]);
  });

  it('also accepts lines without their trailing spaces and line breaks', () => {
    const trimmed = LINES.map((line) => ({ ...line, text: line.text.trimEnd() }));
    expect(mapLinesToScript(SCRIPT, trimmed)?.map((line) => line.start)).toEqual([
      0, 11, 16, 28, 35, 36,
    ]);
    const windows = SCRIPT.replace(/\n/g, '\r\n');
    const starts = mapLinesToScript(windows, trimmed)?.map((line) => line.start) ?? [];
    expect(windows.slice(starts[5])).toBe('Third part ends');
  });

  it('keeps repeated lines apart', () => {
    const mapped = mapLinesToScript('Go\nGo\nGo', [
      { text: 'Go\n', y: 0 },
      { text: 'Go\n', y: 50 },
      { text: 'Go', y: 100 },
    ]);
    expect(mapped?.map((line) => line.start)).toEqual([0, 3, 6]);
  });

  it('rejects lines from a different script', () => {
    expect(mapLinesToScript('Something else', LINES)).toBeNull();
    expect(mapLinesToScript(`${SCRIPT} and more`, LINES)).toBeNull();
    expect(mapLinesToScript(`New ${SCRIPT}`, LINES)).toBeNull();
    expect(mapLinesToScript(SCRIPT, [])).toBeNull();
  });
});

describe('placing the checkpoint', () => {
  const lines = mapLinesToScript(SCRIPT, LINES);

  it('snaps to the line nearest the top of the card', () => {
    expect(checkpointAtOffset(SCRIPT, 104, lines, 300)).toBe(16);
    expect(checkpointAtOffset(SCRIPT, 80, lines, 300)).toBe(16);
    expect(checkpointAtOffset(SCRIPT, 130, lines, 300)).toBe(28);
  });

  it('skips a blank line and reports the top as 0', () => {
    expect(checkpointAtOffset(SCRIPT, 200, lines, 300)).toBe(36);
    expect(checkpointAtOffset(SCRIPT, 10, lines, 300)).toBe(0);
    expect(checkpointAtOffset('\n\nHello there', 0, null, 300)).toBe(0);
  });

  it('uses the last line with words when only blank lines follow', () => {
    const script = `${SCRIPT}\n\n`;
    const padded = [...LINES.slice(0, 5), { text: 'Third part ends\n', y: 250 }, { text: '\n', y: 300 }, { text: '', y: 350 }];
    const mapped = mapLinesToScript(script, padded);
    expect(mapped).not.toBeNull();
    expect(checkpointAtOffset(script, 350, mapped, 400)).toBe(36);
  });

  it('draws it on its line, whatever the line breaks are now', () => {
    expect(offsetOfCheckpoint(SCRIPT, 36, lines, 300)).toBe(250);
    expect(offsetOfCheckpoint(SCRIPT, 20, lines, 300)).toBe(100);
    expect(offsetOfCheckpoint(SCRIPT, null, lines, 300)).toBe(0);
  });

  it('estimates from the text height until the lines are known', () => {
    const index = checkpointAtOffset(SCRIPT, 150, null, 300);
    expect(index).toBeGreaterThan(0);
    // The start of a word.
    expect(SCRIPT[index - 1]).toMatch(/\s/);
    expect(offsetOfCheckpoint(SCRIPT, index, null, 300)).toBeCloseTo(
      (index / SCRIPT.length) * 300,
      5,
    );
  });
});

describe('sanitizeCheckpoint', () => {
  it('only keeps a position with words after it', () => {
    expect(sanitizeCheckpoint(16, SCRIPT)).toBe(16);
    expect(sanitizeCheckpoint(0, SCRIPT)).toBeNull();
    expect(sanitizeCheckpoint(-4, SCRIPT)).toBeNull();
    expect(sanitizeCheckpoint(2.5, SCRIPT)).toBeNull();
    expect(sanitizeCheckpoint('16', SCRIPT)).toBeNull();
    expect(sanitizeCheckpoint(SCRIPT.length, SCRIPT)).toBeNull();
    expect(sanitizeCheckpoint(6, 'Hello   ')).toBeNull();
  });
});

describe('remapCheckpoint', () => {
  const at = (script: string, words: string) => script.indexOf(words);
  const cp = at(SCRIPT, 'Second');

  it('follows its words when text before it changes', () => {
    const longer = SCRIPT.replace('First line', 'A much longer first line');
    expect(remapCheckpoint(SCRIPT, longer, cp)).toBe(at(longer, 'Second'));
    const shorter = SCRIPT.replace('First line here\n', '');
    // Now the first words of the script: that is simply the top.
    expect(remapCheckpoint(SCRIPT, shorter, cp)).toBe(0);
  });

  it('stays put when text after it changes', () => {
    expect(remapCheckpoint(SCRIPT, `${SCRIPT} and more`, cp)).toBe(cp);
    expect(remapCheckpoint(SCRIPT, SCRIPT.replace('Third part', '3rd'), cp)).toBe(cp);
  });

  it('follows its words when text on both sides changes', () => {
    const edited = SCRIPT.replace('First', 'My very first').replace('Third', 'Last');
    expect(remapCheckpoint(SCRIPT, edited, cp)).toBe(at(edited, 'Second'));
  });

  it('is not fooled by a new paragraph starting with the same letters', () => {
    const before = 'Intro words here.\n\nThis is part two of the video.\n';
    const added = 'Today we also add a new paragraph.\n\nThis is part two';
    const after = before.replace('This is part two', added);
    const start = at(before, 'This');
    expect(remapCheckpoint(before, after, start)).toBe(at(after, 'This'));
    // Also when the same save changes something further down.
    const both = after.replace('video', 'clip');
    expect(remapCheckpoint(before, both, start)).toBe(at(both, 'This'));
  });

  it('does not jump to a similar line when its own is deleted', () => {
    const before = [
      'Welcome to the channel.',
      'Now let us look at the camera.',
      'Some middle text here.',
      'Now let us look at the sound.',
      'Final words are here.',
    ].join('\n\n');
    const after = before.replace('Now let us look at the sound.\n\n', '');
    expect(remapCheckpoint(before, after, at(before, 'Now let us look at the sound'))).toBe(
      at(after, 'Final words'),
    );
  });

  it('stays when the words on its own line are corrected', () => {
    const after = SCRIPT.replace('Second part', 'Sekond part');
    expect(remapCheckpoint(SCRIPT, after, cp)).toBe(cp);
  });

  it('is dropped when its words are gone', () => {
    expect(remapCheckpoint(SCRIPT, 'Completely new text for another video', cp)).toBeNull();
    expect(remapCheckpoint(SCRIPT, '', cp)).toBeNull();
    expect(remapCheckpoint(SCRIPT, 'First line here\n', cp)).toBeNull();
    expect(remapCheckpoint(SCRIPT, SCRIPT, null)).toBeNull();
  });
});
