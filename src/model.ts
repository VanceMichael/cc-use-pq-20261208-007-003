export type Kind = 'tile' | 'track' | 'advisory';

export const ISSUERS = ['station', 'survey', 'dispatch'] as const;
export type Issuer = typeof ISSUERS[number];
export const KINDS: readonly Kind[] = ['tile', 'track', 'advisory'];

export interface Tile {
  kind: 'tile';
  revision: number;
  width: number;
  height: number;
  confidence: number;
  cells: number[];
}

export interface Point {
  east: number;
  north: number;
  minute: number;
}

export interface Track {
  kind: 'track';
  revision: number;
  tileKey: number;
  draft: number;
  points: Point[];
}

export type Level = 'watch' | 'hold' | 'open';

export interface Advisory {
  kind: 'advisory';
  revision: number;
  tileKey: number;
  trackKey: number;
  level: Level;
  expires: number;
  reason: string;
}

export type Payload = Tile | Track | Advisory;

export interface Note {
  id: number;
  critical: boolean;
  hex: string;
}

export interface Entry {
  key: number;
  value: Payload;
  notes?: Note[];
}

export interface Manifest {
  district: string;
  issuer: Issuer;
  cycle: number;
}

export interface Footprint {
  bytes: number;
  expandedBytes: number;
  acceptedBytes: number;
  frames: number;
}

export const LIMITS = {
  archiveBytes: 4 * 1024 * 1024,
  storedFrameBytes: 96 * 1024,
  expandedFrameBytes: 128 * 1024,
  expansionPerArchive: 8 * 1024 * 1024,
  frames: 768,
  cells: 8192,
  points: 1024,
  reasonBytes: 512,
  notes: 8,
  noteBytes: 512,
  maxMinute: 0xffffffff,
} as const;

export const MAX_REVISION = 65535;
export const LEVELS: readonly Level[] = ['watch', 'hold', 'open'];

export const NOTE_SHIFT = 1;
export const KNOWN_NOTES: ReadonlySet<number> = new Set([NOTE_SHIFT]);

export function isIssuer(value: unknown): value is Issuer {
  return typeof value === 'string' && ISSUERS.includes(value as Issuer);
}

export function textLabel(value: unknown, maximum: number): value is string {
  return typeof value === 'string'
    && value.length > 0
    && Buffer.byteLength(value, 'utf8') <= maximum
    && !/[\x00-\x1f\x7f]/u.test(value);
}

export function validDistrict(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z][A-Z0-9-]{1,23}$/u.test(value);
}

export function integerIn(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum;
}

const shiftTextDecoder = new TextDecoder('utf-8', { fatal: true });

export function noteProblem(note: Note): string | undefined {
  if (note.id !== NOTE_SHIFT) return undefined;
  let text: string;
  try {
    text = shiftTextDecoder.decode(Buffer.from(note.hex, 'hex'));
  } catch {
    return '观测班次注记不是有效 UTF-8 文本';
  }
  if (!textLabel(text, 64)) return '观测班次注记文本无效';
  return undefined;
}

export function cloneEntry(entry: Entry): Entry {
  const value = entry.value;
  let cloned: Entry;
  if (value.kind === 'tile') {
    cloned = { key: entry.key, value: { ...value, cells: [...value.cells] } };
  } else if (value.kind === 'track') {
    cloned = { key: entry.key, value: { ...value, points: value.points.map(point => ({ ...point })) } };
  } else {
    cloned = { key: entry.key, value: { ...value } };
  }
  if (entry.notes !== undefined) {
    cloned.notes = entry.notes.map(note => ({ ...note }));
  }
  return cloned;
}

export function assertManifest(manifest: Manifest): void {
  if (!validDistrict(manifest.district)) {
    throw new InputError('区段编号无效');
  }
  if (!isIssuer(manifest.issuer)) {
    throw new InputError('来源类型无效');
  }
  if (!integerIn(manifest.cycle, 1, LIMITS.maxMinute)) {
    throw new InputError('周期分钟无效');
  }
}

export function assertEntry(entry: Entry): void {
  const { key, value } = entry;
  if (!integerIn(key, 1, 0xffffffff)) {
    throw new InputError('记录编号无效');
  }
  if (!integerIn(value.revision, 1, MAX_REVISION)) {
    throw new InputError('记录修订号无效');
  }
  switch (value.kind) {
    case 'tile':
      assertTile(value);
      break;
    case 'track':
      assertTrack(value);
      break;
    case 'advisory':
      assertAdvisory(value);
      break;
    default:
      throw new InputError('记录类型无效');
  }
  assertNotes(entry.notes);
}

function assertNotes(notes: Note[] | undefined): void {
  if (notes === undefined) return;
  if (!Array.isArray(notes) || notes.length < 1 || notes.length > LIMITS.notes) {
    throw new InputError('记录注记数量无效');
  }
  const seen = new Set<number>();
  for (const note of notes) {
    if (!note || !integerIn(note.id, 1, 65535) || typeof note.critical !== 'boolean'
        || typeof note.hex !== 'string' || !/^[0-9a-f]+$/u.test(note.hex)
        || note.hex.length % 2 !== 0 || note.hex.length > LIMITS.noteBytes * 2) {
      throw new InputError('记录注记格式无效');
    }
    if (seen.has(note.id)) throw new InputError('记录注记编号重复');
    seen.add(note.id);
    const problem = noteProblem(note);
    if (problem) throw new InputError(problem);
  }
}

function assertTile(tile: Tile): void {
  const { width, height, cells, confidence } = tile;
  if (!integerIn(width, 1, 255) || !integerIn(height, 1, 255)) {
    throw new InputError('网格尺寸无效');
  }
  if (!Array.isArray(cells) || cells.length !== width * height || cells.length > LIMITS.cells) {
    throw new InputError('网格单元数量与尺寸不符');
  }
  if (!integerIn(confidence, 0, 100) || cells.some(cell => !integerIn(cell, 0, 100))) {
    throw new InputError('冰量或置信度超出百分比范围');
  }
}

function assertTrack(track: Track): void {
  if (!integerIn(track.tileKey, 1, 0xffffffff) || !integerIn(track.draft, 1, 240)) {
    throw new InputError('航迹引用或吃水无效');
  }
  if (!Array.isArray(track.points) || track.points.length < 2 || track.points.length > LIMITS.points) {
    throw new InputError('航迹点数无效');
  }
  let prior = -1;
  for (const point of track.points) {
    if (!integerIn(point.east, -30000, 30000) || !integerIn(point.north, -30000, 30000)) {
      throw new InputError('航迹坐标超出区段范围');
    }
    if (!integerIn(point.minute, 0, 65535) || point.minute <= prior) {
      throw new InputError('航迹分钟不严格递增');
    }
    prior = point.minute;
  }
}

function assertAdvisory(advisory: Advisory): void {
  if (!integerIn(advisory.tileKey, 1, 0xffffffff) || !integerIn(advisory.trackKey, 1, 0xffffffff)) {
    throw new InputError('通告引用编号无效');
  }
  if (!LEVELS.includes(advisory.level) || !integerIn(advisory.expires, 1, LIMITS.maxMinute)) {
    throw new InputError('通告级别或截止分钟无效');
  }
  if (!textLabel(advisory.reason, LIMITS.reasonBytes)) {
    throw new InputError('通告理由无效');
  }
}

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

export class WireError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'WireError';
  }
}

export function compareEntries(left: Entry, right: Entry): number {
  return KINDS.indexOf(left.value.kind) - KINDS.indexOf(right.value.kind)
    || left.key - right.key
    || left.value.revision - right.value.revision;
}

export function sameEntry(left: Entry, right: Entry): boolean {
  return JSON.stringify(cloneEntry(left)) === JSON.stringify(cloneEntry(right));
}

