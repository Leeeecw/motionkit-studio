import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadImage } from '@napi-rs/canvas'
import { invoke } from '@tauri-apps/api/core'
import lumi from '../fixtures/lumi.motion.json'
import { importLegacy } from '../src/project/legacy'
import { createProject, type Snapshot } from '../src/project/model'
import {
  canLeave, createStorage, documentFor, edit, open, recover, saved, startRecovery, validate, type WriteRequest,
} from '../src/project/storage'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

beforeEach(() => {
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
    await loadImage(Buffer.from(await blob.arrayBuffer()))
    return { close() {} }
  })
})
afterEach(() => vi.unstubAllGlobals())

function sample(): Snapshot {
  return { project: createProject(), assets: new Map(), masks: new Map() }
}

it('keeps later edits dirty', async () => {
  let finish!: () => void
  const gate = new Promise<void>(resolve => { finish = resolve })
  const written: string[] = []
  const storage = createStorage(async request => {
    written.push(request.project.name)
    await gate
    return request.revision
  })
  let doc = documentFor(sample())
  function rename(name: string) {
    doc = edit(doc, { ...doc.snapshot, project: { ...doc.snapshot.project, name } })
  }
  for (let i = 1; i <= 7; i++) rename('작업 ' + i)
  const path = '한글 폴더/저장.mks'
  const seven = storage.save(doc.snapshot, doc.revision, path)
  rename('작업 8')
  const eight = storage.save(doc.snapshot, doc.revision, path)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(written).toEqual(['작업 7'])
  finish()
  doc = saved(doc, await seven, path)
  const { savedRevision, revision, dirty } = doc
  expect([savedRevision,revision,dirty]).toEqual([7,8,true])
  doc = saved(doc, await eight, path)
  expect(doc.dirty).toBe(false)
  expect(written).toEqual(['작업 7', '작업 8'])
})

it('retries failed byte transfers and only sends changed images or masks', async () => {
  let fail = true
  const requests: WriteRequest[] = []
  const storage = createStorage(async request => {
    requests.push(request)
    if (fail) throw new Error('disk')
    return request.revision
  })
  const snapshot = sample()
  snapshot.assets.set('body', new Uint8Array([0, 1, 255]))
  snapshot.masks.set('arm', new Uint8Array([123]))
  await expect(storage.save(snapshot, 1, 'demo.mks')).rejects.toThrow('disk')
  fail = false
  await storage.save(snapshot, 1, 'demo.mks')
  snapshot.masks.get('arm')![0] = 42
  await storage.backup(snapshot, 2, 'demo.mks')
  snapshot.assets.set('body', new Uint8Array([1]))
  await storage.save(snapshot, 3, 'demo.mks')
  expect(requests.map(r => [r.assets, r.masks])).toEqual([
    [{body: 'AAH/'}, {arm: 'ew=='}], [{body: 'AAH/'}, {arm: 'ew=='}],
    [{}, {arm: 'Kg=='}], [{body: 'AQ=='}, {}],
  ])
  await expect(storage.save(snapshot, 4, 'demo.motion.json')).rejects.toThrow()
})

it('backs up dirty untitled work every 60s without marking edits saved', async () => {
  vi.useFakeTimers()
  const requests: WriteRequest[] = []
  const storage = createStorage(async request => {
    requests.push(request)
    return request.revision
  })
  let doc = documentFor(sample())
  const stop = startRecovery(() => doc, storage.backup, error => { throw error })
  try {
    await vi.advanceTimersByTimeAsync(60000)
    doc = edit(doc, sample())
    await vi.advanceTimersByTimeAsync(59999)
    expect(requests).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(60001)
    expect(requests.map(r => [r.backup, r.path, r.revision])).toEqual([[true,null,1],[true,null,1]])
    expect(doc.dirty).toBe(true)
  } finally {
    stop()
    vi.useRealTimers()
  }
})

it('rejects broken references, cycles, invalid scales and out-of-range keys', () => {
  expect(() => validate(sample())).not.toThrow()
  const brokenArt = importLegacy(lumi)
  brokenArt.project.slots[0].boneId = 'gone'
  expect(() => validate(brokenArt)).toThrow()
  for (const corrupt of [
    (s: Snapshot) => { s.project.bones[0].parentId = s.project.bones[0].id },
    (s: Snapshot) => { s.project.bones[0].sy = 0 },
    (s: Snapshot) => { s.project.clips[0].tracks['eye_anchor.x'] = [{frame:61, value:0, curve:'ease'}] },
  ]) {
    const damaged = sample()
    corrupt(damaged)
    expect(() => validate(damaged)).toThrow()
  }
})

it('drops invalid recovered data without obscuring an older good copy', async () => {
  const project = createProject()
  const bad = {project: {...project, clips: []}, assets: {}, masks: {}}
  const good = {project, assets: {}, masks: {}, modified: 1783308330000}
  vi.mocked(invoke).mockResolvedValueOnce(bad).mockResolvedValueOnce([bad, good])
  await expect(open('test.mks')).rejects.toThrow()
  const copies = await recover(project.id)
  expect(copies.map(s => s.project)).toEqual([project])
  expect(copies[0].modified).toBe(1783308330000)
})

it('imports Lumi without changing its JSON and keeps native clip lengths outside the legacy range', async () => {
  vi.mocked(invoke).mockResolvedValueOnce(JSON.stringify(lumi))
  const snapshot = await open('기존 그림.motion.json')
  expect(snapshot.assets.size).toBe(10)
  expect(snapshot.project.clips).toHaveLength(8)
  snapshot.project.clips[0].endFrame = 720
  expect(() => validate(snapshot)).not.toThrow()
})

it('refuses a legacy PNG containing just its signature before opening the document', async () => {
  const legacy = structuredClone(lumi)
  legacy.images.demo1 = 'data:image/png;base64,iVBORw0KGgo='
  vi.mocked(invoke).mockResolvedValueOnce(JSON.stringify(legacy))
  await expect(open('잘린 그림.motion.json').then(() => 'opened')).rejects.toThrow(/demo1/)
})

it('never switches documents after cancellation, failed save, or further edits during save', async () => {
  const initial = documentFor(sample())
  const read = () => doc
  let doc = edit(initial, sample())
  await expect(canLeave(read, async () => 'Cancel', async () => {})).resolves.toBe(false)
  await expect(canLeave(read, async () => 'No', async () => {})).resolves.toBe(true)
  await expect(canLeave(read, async () => 'Yes', async () => {})).resolves.toBe(false)
  await expect(canLeave(read, async () => 'Yes', async () => {
    doc = saved(edit(doc, sample()), 1, 'test.mks')
  })).resolves.toBe(false)
  await expect(canLeave(read, async () => 'Yes', async () => {
    doc = saved(doc, 2, 'test.mks')
  })).resolves.toBe(true)
})

it('validates drawOrder rules across project versions and roundtrips version 2', async () => {
  const s = sample()
  const base = s.project.slots.map(slot => slot.id)
  const swapped = [...base].reverse()

  for (const v1DrawOrder of [[], null, [{ frame: 12, ids: swapped }]]) {
    const v1Bad = sample()
    ;(v1Bad.project.clips[0] as unknown as Record<string, unknown>).drawOrder = v1DrawOrder
    expect(() => validate(v1Bad)).toThrow()
  }

  const v2 = sample()
  v2.project.version = 2
  v2.project.clips[0].drawOrder = [{ frame: 12, ids: swapped }, { frame: 24, ids: base }]
  expect(() => validate(v2)).not.toThrow()

  const storage = createStorage(async request => request.revision)
  await storage.save(v2, 1, 'v2.mks')
  vi.mocked(invoke).mockResolvedValueOnce({
    project: structuredClone(v2.project), assets: {}, masks: {},
  })
  const reopened = await open('v2.mks')
  expect(reopened.project).toEqual(v2.project)

  for (const bad of [
    null,
    [{ frame: 12, ids: [base[0], base[0]] }],
    [{ frame: 12, ids: [base[0]] }],
    [{ frame: 12, ids: [base[0], 'unknown'] }],
    [{ frame: 12, ids: swapped }, { frame: 12, ids: base }],
    [{ frame: -1, ids: swapped }],
    [{ frame: 12.5, ids: swapped }],
    [{ frame: 61, ids: swapped }],
  ]) {
    const invalid = sample()
    invalid.project.version = 2
    ;(invalid.project.clips[0] as unknown as Record<string, unknown>).drawOrder = bad
    expect(() => validate(invalid)).toThrow()
  }

  const v3 = sample()
  ;(v3.project as unknown as Record<string, unknown>).version = 3
  expect(() => validate(v3)).toThrow()
})
