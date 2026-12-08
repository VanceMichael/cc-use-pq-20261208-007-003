import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DISTRICT, handover, manifest, noted, rawNote, shiftNote, tile } from './fixtures';
import { receive } from './desk/import';
import { Journal } from './desk/journal';
import { briefing, exportCycle } from './desk/release';
import { encodeArchive, scanArchive } from './wire/archive';

const work = mkdtempSync(join(tmpdir(), 'ice-desk-'));
try {
  const desk = new Journal(work);
  const files = handover();
  for (const file of files) {
    const received = receive(desk, file.bytes);
    assert.equal(received.state, 'committed');
    console.log(file.name, received.state);
  }
  assert.equal(receive(desk, files[0].bytes).state, 'duplicate');
  const before = briefing(desk, DISTRICT);
  assert.equal(before?.routes[0]?.gate, 'watch');
  const patch = encodeArchive(manifest('station'), [tile({ revision: 2 }, 32), tile({ revision: 2 }, 45)], false);
  const first = scanArchive(patch).entries[0];
  patch[first.offset + 18] ^= 1;
  const received = receive(desk, patch);
  assert.equal(received.state, 'committed');
  assert.equal(scanArchive(patch).issues[0]?.code, 'checksum');
  assert.deepEqual(briefing(desk, DISTRICT)?.counts, { tile: 2, track: 1, advisory: 1 });
  const stationExport = scanArchive(exportCycle(desk, DISTRICT, 'station'));
  assert.equal(stationExport.entries.length, 2);
  const origin = stationExport.entries.find(item => item.item.key === 11);
  assert.deepEqual(origin?.item.notes, [shiftNote()]);
  const gated = receive(desk, encodeArchive(manifest('station'), [noted(tile({ revision: 3 }, 61), [rawNote(77, [1], true)])]));
  if (!('receipt' in gated)) throw new Error('必需注记未产生回执');
  assert.equal(gated.receipt.decisions[0].action, 'withheld');
  assert.match(gated.receipt.decisions[0].reason, /无法识别/);
  assert.deepEqual(briefing(desk, DISTRICT)?.counts, { tile: 2, track: 1, advisory: 1 });
  console.log('交接台完成来源核对、损坏记录隔离、注记旁路保存和离线再导出');
} finally {
  rmSync(work, { recursive: true, force: true });
}

