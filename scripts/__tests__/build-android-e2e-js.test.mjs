import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { nativeMark } from '../build-android-e2e-js.mjs';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'build-android-e2e-js.mjs');

function checkout() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'e2e-js-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  mkdirSync(path.join(root, 'apps/mobile/app'), { recursive: true });
  mkdirSync(path.join(root, 'apps/mobile/assets'), { recursive: true });
  writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'lock 1\n');
  writeFileSync(path.join(root, 'apps/mobile/package.json'), '{}\n');
  writeFileSync(path.join(root, 'apps/mobile/app/index.tsx'), 'export default 1;\n');
  writeFileSync(path.join(root, 'apps/mobile/assets/logo.png'), 'png 1');
  return root;
}

test('the mark holds while only JavaScript changes', () => {
  const root = checkout();
  const before = nativeMark(root);
  writeFileSync(path.join(root, 'apps/mobile/app/index.tsx'), 'export default 2;\n');
  assert.equal(nativeMark(root), before);
});

test('a dependency, the native config or an image moves the mark', () => {
  const root = checkout();
  const before = nativeMark(root);
  writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'lock 2\n');
  const afterLock = nativeMark(root);
  assert.notEqual(afterLock, before);
  writeFileSync(path.join(root, 'apps/mobile/assets/logo.png'), 'png 2');
  const afterImage = nativeMark(root);
  assert.notEqual(afterImage, afterLock);
  writeFileSync(path.join(root, 'apps/mobile/package.json'), '{"a":1}\n');
  assert.notEqual(nativeMark(root), afterImage);
});

test('a base with no mark, or another checkout\'s, is refused', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'e2e-js-apk-'));
  const base = path.join(dir, 'base.apk');
  writeFileSync(base, 'not an apk');
  const unmarked = spawnSync('node', [SCRIPT, path.join(dir, 'out.apk'), base], { encoding: 'utf8' });
  assert.equal(unmarked.status, 1);
  assert.match(unmarked.stderr, /was not built from this checkout/);
  writeFileSync(`${base}.native`, 'somebody else\n');
  const foreign = spawnSync('node', [SCRIPT, path.join(dir, 'out.apk'), base], { encoding: 'utf8' });
  assert.equal(foreign.status, 1);
  assert.match(foreign.stderr, /was not built from this checkout/);
});
