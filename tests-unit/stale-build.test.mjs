// Yeni sürüm yayınlanınca sayfa bir kez yenilenir, döngüye girmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installStaleBuildReload } from '../src/lib/staleBuild.js'

function fakeWindow(storage = new Map()) {
  let handler
  const win = {
    reloads: 0,
    addEventListener: (name, fn) => { if (name === 'vite:preloadError') handler = fn },
    sessionStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    location: { reload: () => { win.reloads += 1 } },
  }
  installStaleBuildReload(win)
  win.fail = () => { let prevented = false; handler({ preventDefault: () => { prevented = true } }); return prevented }
  return win
}

test('ilk hatada yeniler, bir dakika içindeki ikinci hatada hatayı ekrana bırakır', () => {
  const win = fakeWindow()
  assert.equal(win.fail(), true)
  assert.equal(win.fail(), false)
  assert.equal(win.reloads, 1)
})

test('bir dakikadan eski yenileme yeni sürümü engellemez', () => {
  const win = fakeWindow(new Map([['stale-build-reload', String(Date.now() - 61000)]]))
  assert.equal(win.fail(), true)
  assert.equal(win.reloads, 1)
})
