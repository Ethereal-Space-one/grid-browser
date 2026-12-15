import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const architecture = process.arch === 'x64' ? 'x86_64' : process.arch;

export async function verifyArchiveChecksum(archive) {
  const sidecar = archive + '.sha256';
  const manifest = existsSync(sidecar) ? sidecar : path.join(path.dirname(archive), 'SHA256SUMS.txt');
  const matches = readFileSync(manifest, 'utf8').split(/\r?\n/)
    .map(line => /^([a-fA-F0-9]{64}) [ *](.+)$/.exec(line))
    .filter(entry => entry?.[2] === path.basename(archive));
  assert.equal(matches.length, 1, 'Expected one checksum for this exact ZIP filename');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  const actual = hash.digest('hex');
  assert.equal(actual, matches[0][1].toLowerCase(), 'ZIP checksum mismatch');
  return actual;
}

export function checkReleaseRef(ref, { version, build, label }) {
  if (!ref?.startsWith('refs/tags/') || !ref.includes('-explore.')) return;
  const expected = /^refs\/tags\/(v(\d+\.\d+\.\d+)-explore\.([1-9]\d{0,3}))$/.exec(ref);
  assert.ok(expected, 'Explore tag must use vX.Y.Z-explore.N');
  assert.equal(version, expected[2], 'Explore tag and packaged version differ');
  assert.equal(build, expected[3], 'Explore tag and packaged build number differ');
  assert.equal(label, expected[1], 'Explore tag and packaged build label differ');
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 60_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, command + ' failed: ' + result.stderr);
  return result.stdout.trim();
}

async function main() {
  assert.equal(process.platform, 'darwin', 'ZIP launch checks require macOS');
  const expected = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const archive = path.resolve(process.argv[2] ?? path.join(root, '.local', 'explore',
    'Grid-Explore-' + expected.version + '-mac-' + architecture + '.zip'));
  const sha256 = await verifyArchiveChecksum(archive);
  const destination = mkdtempSync(path.join(tmpdir(), 'grid-explore-zip-'));
  try {
    run('/usr/bin/ditto', ['-x', '-k', archive, destination]);
    const bundle = path.join(destination, 'Grid Explore.app');
    const plist = path.join(bundle, 'Contents', 'Info.plist');
    const binary = path.join(bundle, 'Contents', 'MacOS', 'Grid Explore');
    const app = path.join(bundle, 'Contents', 'Resources', 'app');
    const metadata = JSON.parse(readFileSync(path.join(app, 'build-info.json'), 'utf8'));
    const staged = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
    const property = key => run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist]);
    assert.equal(property('CFBundleIdentifier'), 'org.etherealspace.grid.explore');
    assert.equal(property('CFBundleExecutable'), 'Grid Explore');
    assert.equal(property('CFBundleShortVersionString'), expected.version);
    assert.equal(property('CFBundleVersion'), metadata.build);
    assert.equal(metadata.version, expected.version);
    assert.equal(staged.version, expected.version);
    assert.equal(staged.main, 'dist/explore/main.js');
    assert.equal(metadata.architecture, architecture);
    assert.equal(run('/usr/bin/lipo', ['-archs', binary]), architecture);
    checkReleaseRef(process.env.GITHUB_REF, metadata);
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
    const smoke = run(process.execPath, [path.join(root, 'scripts', 'smoke-explore-package.cjs'), bundle]);
    console.log(smoke);
    console.log(JSON.stringify({ archive: path.basename(archive), sha256, architecture, version: metadata.version, build: metadata.build }));
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
