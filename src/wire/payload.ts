import { Advisory, assertEntry, Entry, Kind, LEVELS, LIMITS, Note, noteProblem, Point, Tile, Track, WireError } from '../model';
import { Cursor, Writer } from './cursor';

export function encodePayload(entry: Entry): Buffer {
  assertEntry(entry);
  const writer = new Writer();
  writer.u16(entry.value.revision);
  switch (entry.value.kind) {
    case 'tile':
      writeTile(writer, entry.value);
      break;
    case 'track':
      writeTrack(writer, entry.value);
      break;
    case 'advisory':
      writeAdvisory(writer, entry.value);
      break;
  }
  if (entry.notes) writeNotes(writer, entry.notes);
  return writer.finish();
}

function writeTile(writer: Writer, value: Tile): void {
  writer.u8(value.width);
  writer.u8(value.height);
  writer.u8(value.confidence);
  let start = 0;
  while (start < value.cells.length) {
    const cell = value.cells[start];
    let length = 1;
    while (value.cells[start + length] === cell && length < 255) {
      length += 1;
    }
    writer.u8(length);
    writer.u8(cell);
    start += length;
  }
}

function writeTrack(writer: Writer, value: Track): void {
  writer.u32(value.tileKey);
  writer.u8(value.draft);
  writer.u16(value.points.length);
  for (const point of value.points) {
    writer.i16(point.east);
    writer.i16(point.north);
    writer.u16(point.minute);
  }
}

function writeAdvisory(writer: Writer, value: Advisory): void {
  writer.u32(value.tileKey);
  writer.u32(value.trackKey);
  writer.u8(LEVELS.indexOf(value.level));
  writer.u32(value.expires);
  writer.text(value.reason);
}

function writeNotes(writer: Writer, notes: Note[]): void {
  for (const note of notes) {
    const content = Buffer.from(note.hex, 'hex');
    writer.u16(note.id);
    writer.u8(note.critical ? 1 : 0);
    writer.u16(content.length);
    writer.add(content);
  }
}

function readTile(input: Cursor, revision: number): Tile {
  const width = input.u8();
  const height = input.u8();
  const confidence = input.u8();
  const total = width * height;
  if (total === 0 || total > LIMITS.cells) {
    throw new WireError('tile-size', '冰量网格尺寸超出允许范围');
  }
  const cells = new Array<number>(total);
  let used = 0;
  while (used < total && input.remaining > 0) {
    const run = input.u8();
    const value = input.u8();
    if (run === 0 || used + run > total || value > 100) {
      throw new WireError('tile-run', '网格游程无效');
    }
    cells.fill(value, used, used + run);
    used += run;
  }
  if (used !== total) {
    throw new WireError('tile-run', '网格覆盖与声明尺寸不符');
  }
  return { kind: 'tile', revision, width, height, confidence, cells };
}

function readTrack(input: Cursor, revision: number): Track {
  const tileKey = input.u32();
  const draft = input.u8();
  const count = input.u16();
  if (count < 2 || count > LIMITS.points) {
    throw new WireError('track-size', '航迹点数无效');
  }
  if (input.remaining < count * 6) {
    throw new WireError('track-length', '航迹点体积与数量不符');
  }
  const points: Point[] = [];
  for (let index = 0; index < count; index += 1) {
    points.push({ east: input.i16(), north: input.i16(), minute: input.u16() });
  }
  return { kind: 'track', revision, tileKey, draft, points };
}

function readAdvisory(input: Cursor, revision: number): Advisory {
  const tileKey = input.u32();
  const trackKey = input.u32();
  const level = LEVELS[input.u8()];
  const expires = input.u32();
  const length = input.u16();
  if (!level || length > LIMITS.reasonBytes) {
    throw new WireError('advisory-header', '通告级别或文本长度无效');
  }
  const reason = input.utf8(length);
  return { kind: 'advisory', revision, tileKey, trackKey, level, expires, reason };
}

function readNotes(input: Cursor): Note[] {
  const notes: Note[] = [];
  const seen = new Set<number>();
  while (input.remaining > 0) {
    if (input.remaining < 5) {
      throw new WireError('trailing', '结构尾部出现多余数据');
    }
    const id = input.u16();
    const flags = input.u8();
    const length = input.u16();
    if (id < 1) {
      throw new WireError('extension-id', '注记编号无效');
    }
    if (flags & ~1) {
      throw new WireError('extension-flags', '注记标记含有未定义位');
    }
    if (length < 1 || length > LIMITS.noteBytes) {
      throw new WireError('extension-length', '注记内容长度无效');
    }
    if (length > input.remaining) {
      throw new WireError('extension-truncated', '注记内容未完整到达');
    }
    if (seen.has(id)) {
      throw new WireError('extension-duplicate', '注记编号重复');
    }
    seen.add(id);
    const note: Note = { id, critical: (flags & 1) === 1, hex: input.take(length).toString('hex') };
    const problem = noteProblem(note);
    if (problem) {
      throw new WireError('extension-content', problem);
    }
    notes.push(note);
    if (notes.length > LIMITS.notes) {
      throw new WireError('extension-count', '注记数量超出上限');
    }
  }
  return notes;
}

export function decodePayload(kind: Kind, key: number, buffer: Buffer): Entry {
  const input = new Cursor(buffer);
  const revision = input.u16();
  let value: Tile | Track | Advisory;
  switch (kind) {
    case 'tile':
      value = readTile(input, revision);
      break;
    case 'track':
      value = readTrack(input, revision);
      break;
    case 'advisory':
      value = readAdvisory(input, revision);
      break;
  }
  const entry: Entry = { key, value };
  if (input.remaining > 0) {
    entry.notes = readNotes(input);
  }
  input.finish();
  assertEntry(entry);
  return entry;
}

