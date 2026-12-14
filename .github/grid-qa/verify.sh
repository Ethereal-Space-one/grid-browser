#!/usr/bin/env bash
# QA only. Both arguments are absolute paths: a clean preview checkout, and a nonexistent output directory.
set -euo pipefail
export LC_ALL=en_US.UTF-8
unset DEEPSEEK_API_KEY DeepSeek_ApiKeyN ELECTRON_RUN_AS_NODE NODE_OPTIONS
test "$(uname -s)" = Darwin && test "$(uname -m)" = arm64 || exit 1
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
test "$(id -u)" != 0
gate="$(cd "$(dirname "$0")" && pwd)"
repo="$1"
out="$2"
test ! -e "$out"
cd "$repo"
rev="$(git rev-parse HEAD)"
test "$(git rev-parse HEAD^{tree})" = 0a5787fefeaa81ff9edef13a3f5757a65f47dc5e
test "$(git rev-parse HEAD^)" = 56a96dd4e685f56bc8b1cfd263805baa6e9dc402
test -z "$(git status --porcelain --ignored)"
echo "Grid preview source: $rev"
cd prototypes/electron-m0
npm ci --no-audit --no-fund
npm test
npm run test:e2e:storage
npm run package:mac -- --build-number 2026.12.14 --label "v0.2.3@$rev"
release="$PWD/.local/release"
zip=Grid-0.2.3-mac-arm64.zip
test -s "$release/$zip"
(cd "$release" && shasum -a 256 -c "$zip.sha256")
unpacked="$PWD/.local/unpacked"
mkdir "$unpacked"
ditto -x -k "$release/$zip" "$unpacked"
bundle="$unpacked/Grid Preview.app"
app="$bundle/Contents/Resources/app"
codesign --verify --deep --strict --verbose=2 "$bundle"
test "$(lipo -archs "$bundle/Contents/MacOS/Grid Preview")" = arm64
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$bundle/Contents/Info.plist")" = 0.2.3
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$bundle/Contents/Info.plist")" = 2026.12.14
cmp "$app/build-info.json" "$release/build-info.json"
python3 - "$app" "$rev" <<'PY'
import json, hashlib, pathlib, sys
app = pathlib.Path(sys.argv[1])
build=json.loads((app/'build-info.json').read_text())
assert build['version']=='0.2.3' and build['build']=='2026.12.14' and build['architecture']=='arm64'
assert build['label']=='v0.2.3@'+sys.argv[2]
pkg=json.loads((app/'package.json').read_text())
assert pkg['version']=='0.2.3' and pkg['name']=='grid-preview' and not pkg['scripts'] and not pkg['devDependencies']
assert json.loads(pathlib.Path('package-lock.json').read_text())['packages']['']['version']=='0.2.3'
staged=sorted(f.relative_to(app) for f in (app/'dist').rglob('*') if f.is_file())
expected=sorted(f for f in pathlib.Path('dist').rglob('*') if f.is_file() and not f.match('*.test.js'))
assert staged == expected
h=hashlib.sha256()
for f in staged:
    data=(app/f).read_bytes()
    assert f.read_bytes()==data, f
    h.update(f.as_posix().encode()+b'\0'+data)
h.update((app/'package.json').read_bytes())
assert h.hexdigest()==build['sourceSha256']
print('Packaged source:', build)
PY
npm run test:package:mac -- "$bundle"
npm run test:package:flow -- "$bundle"
node "$gate/retry.cjs" "$bundle" "$PWD/.local"
# Supplementary deterministic race: source Electron harness imports the ZIP's unmodified modules.
# This test controls timing, unlike the real application test above; do not describe it as a binary launch.
export GRID_STAGED_DIST="$app/dist"
export GRID_RACE_PROFILE="$(node -e 'process.stdout.write(require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"grid-race-")))')"
for phase in candidate restore; do
  GRID_RACE_PHASE="$phase" node_modules/.bin/electron "$gate/race.cjs" | tee ".local/race-$phase.log"
  grep -Fx "race-complete $phase" ".local/race-$phase.log"
done
codesign --verify --deep --strict "$bundle"
git diff --exit-code
mkdir "$out"
cp "$release/$zip" "$release/$zip.sha256" "$release/build-info.json" "$out/"
(cd "$out" && shasum -a 256 -c "$zip.sha256" && shasum -a 256 "$zip" "$zip.sha256" build-info.json)
