import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkReleaseRef, verifyArchiveChecksum } from './smoke-explore-zip.mjs';

test('ZIP digest binds contents to the exact filename in either supported manifest', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'grid-zip-hash-'));
  try {
    const name = 'Grid Explore.zip';
    const archive = path.join(dir, name);
    const bytes = Buffer.from('synthetic archive contents only');
    const hash = createHash('sha256').update(bytes).digest('hex');
    const manifest = path.join(dir, 'SHA256SUMS.txt');
    writeFileSync(archive, bytes);
    writeFileSync(manifest, hash + '  another.zip\n' + hash + '  ' + name + '\n');
    assert.equal(await verifyArchiveChecksum(archive), hash);
    writeFileSync(manifest, (hash + '  ' + name + '\n').repeat(2));
    await assert.rejects(verifyArchiveChecksum(archive), /one checksum/);
    writeFileSync(archive + '.sha256', hash + ' *' + name + '\r\n');
    assert.equal(await verifyArchiveChecksum(archive), hash);
    writeFileSync(archive, 'changed archive');
    await assert.rejects(verifyArchiveChecksum(archive), /checksum mismatch/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Explore release tags must match the actual packaged version, build and label', () => {
  const ref = 'refs/tags/v0.3.0-explore.2';
  const metadata = { version: '0.3.0', build: '2', label: 'v0.3.0-explore.2' };
  assert.doesNotThrow(() => checkReleaseRef(ref, metadata));
  assert.doesNotThrow(() => checkReleaseRef('refs/heads/explore', metadata));
  assert.throws(() => checkReleaseRef(ref, { ...metadata, version:'0.2.3' }), /version differ/);
  assert.throws(() => checkReleaseRef(ref, { ...metadata, build:'1' }), /build number differ/);
  assert.throws(() => checkReleaseRef(ref, { ...metadata, label:'local-preview' }), /label differ/);
  assert.throws(() => checkReleaseRef('refs/tags/v0.3.0-explore.00', metadata), /Explore tag must/);
});
