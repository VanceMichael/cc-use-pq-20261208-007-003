import { Advisory, Entry, Manifest, Note, NOTE_SHIFT, Tile, Track } from './model';
import { encodeArchive } from './wire/archive';

export const DISTRICT = 'LDW-EAST';
export const CYCLE = 25_000;

export function shiftNote(text = '夜班-02', critical = false): Note {
  return { id: NOTE_SHIFT, critical, hex: Buffer.from(text, 'utf8').toString('hex') };
}

export function rawNote(id: number, content: number[] | Buffer, critical = false): Note {
  return { id, critical, hex: Buffer.from(content).toString('hex') };
}

export function noted(entry: Entry, notes: Note[]): Entry {
  return { ...entry, notes };
}

export function manifest(issuer: Manifest['issuer'], cycle = CYCLE, district = DISTRICT): Manifest {
  return { district, issuer, cycle };
}

export function tile(overrides: Partial<Tile> = {}, key = 11): Entry {
  const value: Tile = {
    kind: 'tile', revision: 1, width: 4, height: 3, confidence: 76,
    cells: [5, 20, 60, 72, 10, 25, 45, 55, 20, 44, 63, 79],
    ...overrides,
  };
  return { key, value };
}

export function track(overrides: Partial<Track> = {}, key = 22): Entry {
  const value: Track = {
    kind: 'track', revision: 1, tileKey: 11, draft: 50,
    points: [{ east: 0, north: 0, minute: 1 }, { east: 1, north: 1, minute: 5 }],
    ...overrides,
  };
  return { key, value };
}

export function advisory(overrides: Partial<Advisory> = {}, key = 33): Entry {
  const value: Advisory = {
    kind: 'advisory', revision: 1, tileKey: 11, trackKey: 22, level: 'watch',
    expires: CYCLE + 60, reason: '观察外缘漂移，收到更新后复核',
    ...overrides,
  };
  return { key, value };
}

export function handover(cycle = CYCLE): Array<{ name: string; bytes: Buffer }> {
  return [
    { name: 'station.iced', bytes: encodeArchive(manifest('station', cycle), [noted(tile(), [shiftNote()])]) },
    { name: 'survey.iced', bytes: encodeArchive(manifest('survey', cycle), [track()]) },
    { name: 'dispatch.iced', bytes: encodeArchive(manifest('dispatch', cycle), [advisory({ expires: cycle + 60 })]) },
  ];
}

