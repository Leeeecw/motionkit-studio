import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater'
import {
  checkStable,
  disposeCandidate,
  download,
  isCurrent,
  type Candidate,
} from '../src/update/client'

const mockCheck = vi.hoisted(() => vi.fn())

vi.mock('@tauri-apps/plugin-updater', () => ({
  check: mockCheck,
}))

function expectedUrl(version: string) {
  return `https://github.com/Leeeecw/motionkit-studio/releases/download/v${version}/MotionKit-Studio-${version}-x64-setup.exe`
}

interface FakeUpdateOptions {
  version?: string
  currentVersion?: string
  body?: unknown
  rawJson?: unknown
  downloadImpl?: (
    onEvent?: (event: DownloadEvent) => void,
    options?: { timeout?: number },
  ) => Promise<void>
}

function makeUpdate(options: FakeUpdateOptions = {}) {
  const version = options.version ?? '0.2.1'
  const currentVersion = options.currentVersion ?? '0.2.0'
  const close = vi.fn(async () => {})
  const downloadMock = vi.fn(
    options.downloadImpl ??
      (async (onEvent?: (event: DownloadEvent) => void) => {
        onEvent?.({ event: 'Started', data: { contentLength: 100 } })
        onEvent?.({ event: 'Progress', data: { chunkLength: 40 } })
        onEvent?.({ event: 'Progress', data: { chunkLength: 60 } })
        onEvent?.({ event: 'Finished' })
      }),
  )
  const install = vi.fn(async () => {})

  const rawJson =
    options.rawJson !== undefined
      ? options.rawJson
      : {
          version,
          notes: typeof options.body === 'string' ? options.body : '안정성 개선',
          pub_date: '2026-12-13T12:00:00Z',
          platforms: {
            'windows-x86_64': {
              url: expectedUrl(version),
              signature: `sig-${version}`,
            },
          },
        }

  const update = {
    available: true,
    currentVersion,
    version,
    body: options.body !== undefined ? options.body : '안정성 개선',
    rawJson,
    download: downloadMock,
    install,
    close,
  } as unknown as Update

  return { update, close, downloadMock, install }
}

beforeEach(() => {
  mockCheck.mockReset()
})

describe('update client', () => {
  it('returns a validated stable candidate with timeout and plain-text notes', async () => {
    const { update, close } = makeUpdate({
      version: '0.2.1',
      currentVersion: '0.2.0',
      body: '<b>효과</b> 개선 & 안정화',
    })
    mockCheck.mockResolvedValueOnce(update)

    const candidate = await checkStable()

    expect(mockCheck).toHaveBeenCalledWith({ timeout: 10_000 })
    expect(candidate).toEqual<Candidate>({
      update,
      version: '0.2.1',
      url: expectedUrl('0.2.1'),
      signature: 'sig-0.2.1',
      notes: '<b>효과</b> 개선 & 안정화',
    })
    expect(close).not.toHaveBeenCalled()
  })

  it('distinguishes up-to-date null from network errors', async () => {
    mockCheck.mockResolvedValueOnce(null)
    await expect(checkStable()).resolves.toBeNull()

    mockCheck.mockRejectedValueOnce(new Error('network timeout'))
    await expect(checkStable()).rejects.toThrow('network timeout')
  })

  it('rejects a replaced artifact and handles withdrawal or newer versions without closing old handle', async () => {
    const oldMock = makeUpdate({ version: '0.2.1' })
    mockCheck.mockResolvedValueOnce(oldMock.update)
    const oldCandidate = (await checkStable())!

    const sameMock = makeUpdate({ version: '0.2.1' })
    mockCheck.mockResolvedValueOnce(sameMock.update)
    await expect(isCurrent(oldCandidate)).resolves.toBe(true)
    expect(sameMock.close).toHaveBeenCalledTimes(1)
    expect(oldMock.close).not.toHaveBeenCalled()

    const diffUrlMock = makeUpdate({
      version: '0.2.1',
      rawJson: {
        version: '0.2.1',
        platforms: {
          'windows-x86_64': {
            url: expectedUrl('0.2.2'),
            signature: 'sig-0.2.1',
          },
        },
      },
    })
    // Mismatched tag in URL for 0.2.1 fails validation or mismatches candidate;
    // test a replaced URL that would otherwise pass format if tag matched, plus signature swap.
    mockCheck.mockResolvedValueOnce(diffUrlMock.update)
    await expect(isCurrent(oldCandidate)).rejects.toThrow()
    expect(diffUrlMock.close).toHaveBeenCalledTimes(1)
    expect(oldMock.close).not.toHaveBeenCalled()

    // Same version, different signature
    const diffSigMock = makeUpdate({
      version: '0.2.1',
      rawJson: {
        version: '0.2.1',
        platforms: {
          'windows-x86_64': {
            url: expectedUrl('0.2.1'),
            signature: 'sig-0.2.1-repacked',
          },
        },
      },
    })
    mockCheck.mockResolvedValueOnce(diffSigMock.update)
    await expect(isCurrent(oldCandidate)).resolves.toBe(false)
    expect(diffSigMock.close).toHaveBeenCalledTimes(1)
    expect(oldMock.close).not.toHaveBeenCalled()

    // Same version, different URL (represented by comparing an older candidate whose URL differs)
    const otherUrlCandidate: Candidate = {
      ...oldCandidate,
      url: 'https://github.com/Leeeecw/motionkit-studio/releases/download/v0.2.1/MotionKit-Studio-0.2.1-x64-alt.exe',
    }
    const currentAgain = makeUpdate({ version: '0.2.1' })
    mockCheck.mockResolvedValueOnce(currentAgain.update)
    await expect(isCurrent(otherUrlCandidate)).resolves.toBe(false)
    expect(currentAgain.close).toHaveBeenCalledTimes(1)
    expect(oldMock.close).not.toHaveBeenCalled()

    // Newer version published
    const newerMock = makeUpdate({ version: '0.2.2' })
    mockCheck.mockResolvedValueOnce(newerMock.update)
    await expect(isCurrent(oldCandidate)).resolves.toBe(false)
    expect(newerMock.close).toHaveBeenCalledTimes(1)
    expect(oldMock.close).not.toHaveBeenCalled()

    // Withdrawn (server returns null)
    mockCheck.mockResolvedValueOnce(null)
    await expect(isCurrent(oldCandidate)).resolves.toBe(false)
    expect(oldMock.close).not.toHaveBeenCalled()

    // Network error during recheck rejects so caller defers rather than discarding
    mockCheck.mockRejectedValueOnce(new Error('offline'))
    await expect(isCurrent(oldCandidate)).rejects.toThrow('offline')
    expect(oldMock.close).not.toHaveBeenCalled()
  })

  it('ignores same/older versions and prereleases while closing their handles', async () => {
    for (const version of ['0.2.0', '0.1.9', '0.2.1-rc.1', '0.2.1-alpha.2', '0.2.1+build1']) {
      const { update, close } = makeUpdate({ version, currentVersion: '0.2.0' })
      mockCheck.mockResolvedValueOnce(update)
      await expect(checkStable()).resolves.toBeNull()
      expect(close).toHaveBeenCalledTimes(1)
    }
  })

  it('rejects missing platform, invalid URLs, empty signatures, and malformed responses', async () => {
    const badCases: FakeUpdateOptions[] = [
      // Missing platforms object
      { rawJson: { version: '0.2.1' } },
      // Missing windows-x86_64 platform
      { rawJson: { version: '0.2.1', platforms: { 'darwin-aarch64': { url: expectedUrl('0.2.1'), signature: 'sig' } } } },
      // Non-object rawJson
      { rawJson: null },
      // Mismatched rawJson.version
      { version: '0.2.1', rawJson: { version: '0.2.2', platforms: { 'windows-x86_64': { url: expectedUrl('0.2.1'), signature: 'sig' } } } },
      // Empty signature
      { rawJson: { version: '0.2.1', platforms: { 'windows-x86_64': { url: expectedUrl('0.2.1'), signature: '   ' } } } },
      // Non-string notes
      { body: { html: '<p>bad</p>' }, rawJson: { version: '0.2.1', notes: { html: '<p>bad</p>' }, platforms: { 'windows-x86_64': { url: expectedUrl('0.2.1'), signature: 'sig' } } } },
      // HTTP instead of HTTPS
      { rawJson: { version: '0.2.1', platforms: { 'windows-x86_64': { url: expectedUrl('0.2.1').replace('https://', 'http://'), signature: 'sig' } } } },
      // Wrong repository
      { rawJson: { version: '0.2.1', platforms: { 'windows-x86_64': { url: 'https://github.com/evil/motionkit-studio/releases/download/v0.2.1/MotionKit-Studio-0.2.1-x64-setup.exe', signature: 'sig' } } } },
      // Spaces in filename
      { rawJson: { version: '0.2.1', platforms: { 'windows-x86_64': { url: 'https://github.com/Leeeecw/motionkit-studio/releases/download/v0.2.1/MotionKit%20Studio-0.2.1-x64-setup.exe', signature: 'sig' } } } },
      // Query string on URL
      { rawJson: { version: '0.2.1', platforms: { 'windows-x86_64': { url: expectedUrl('0.2.1') + '?raw=1', signature: 'sig' } } } },
      // Invalid version string
      { version: 'not-semver', rawJson: { version: 'not-semver', platforms: { 'windows-x86_64': { url: expectedUrl('not-semver'), signature: 'sig' } } } },
    ]

    for (const bad of badCases) {
      const { update, close } = makeUpdate(bad)
      mockCheck.mockResolvedValueOnce(update)
      await expect(checkStable()).rejects.toThrow()
      expect(close).toHaveBeenCalledTimes(1)
    }
  })

  it('does not mark failed verification ready even if Finished event fired before rejection', async () => {
    let ready = false
    const { update, downloadMock } = makeUpdate({
      downloadImpl: async onEvent => {
        onEvent?.({ event: 'Started', data: { contentLength: 200 } })
        onEvent?.({ event: 'Progress', data: { chunkLength: 200 } })
        onEvent?.({ event: 'Finished' })
        throw new Error('signature verification failed')
      },
    })
    mockCheck.mockResolvedValueOnce(update)
    const candidate = (await checkStable())!
    const progress = vi.fn()

    await expect(
      download(candidate, progress).then(() => {
        ready = true
      }),
    ).rejects.toThrow('signature verification failed')

    expect(ready).toBe(false)
    expect(downloadMock).toHaveBeenCalledWith(expect.any(Function), { timeout: 30 * 60 * 1000 })
    expect(progress).toHaveBeenCalledWith(0, 200)
    expect(progress).toHaveBeenCalledWith(200, 200)
  })

  it('reports cumulative bytes when content length is unknown and resolves on success', async () => {
    const { update, downloadMock } = makeUpdate({
      downloadImpl: async onEvent => {
        onEvent?.({ event: 'Started', data: {} })
        onEvent?.({ event: 'Progress', data: { chunkLength: 128 } })
        onEvent?.({ event: 'Progress', data: { chunkLength: 256 } })
        onEvent?.({ event: 'Finished' })
      },
    })
    mockCheck.mockResolvedValueOnce(update)
    const candidate = (await checkStable())!
    const progress = vi.fn()

    await download(candidate, progress)

    expect(downloadMock).toHaveBeenCalledWith(expect.any(Function), { timeout: 30 * 60 * 1000 })
    expect(progress.mock.calls).toEqual([
      [0, undefined],
      [128, undefined],
      [384, undefined],
    ])
  })

  it('supports idempotent candidate disposal and aborts in-flight checks or downloads cleanly', async () => {
    const { update, close } = makeUpdate({ version: '0.2.1' })
    mockCheck.mockResolvedValueOnce(update)
    const candidate = (await checkStable())!

    await disposeCandidate(candidate)
    await disposeCandidate(candidate)
    expect(close).toHaveBeenCalledTimes(1)
    await expect(isCurrent(candidate)).resolves.toBe(false)

    // Aborting an in-flight download stops progress and closes late-resolving resources
    let finishSlowDownload!: () => void
    const slow = makeUpdate({
      downloadImpl: async onEvent => {
        onEvent?.({ event: 'Started', data: { contentLength: 100 } })
        await new Promise<void>(resolve => {
          finishSlowDownload = resolve
        })
        onEvent?.({ event: 'Progress', data: { chunkLength: 100 } })
      },
    })
    mockCheck.mockResolvedValueOnce(slow.update)
    const slowCandidate = (await checkStable())!
    const controller = new AbortController()
    const progress = vi.fn()

    const pendingDownload = download(slowCandidate, progress, { signal: controller.signal })
    controller.abort()
    await expect(pendingDownload).rejects.toMatchObject({ name: 'AbortError' })

    finishSlowDownload()
    await Promise.resolve()
    await Promise.resolve()
    expect(progress).toHaveBeenCalledTimes(1)
    expect(slow.close).toHaveBeenCalled()

    // Aborting an in-flight check closes any late-resolved update handle
    let resolveLateCheck!: (u: Update | null) => void
    const late = makeUpdate({ version: '0.2.2' })
    mockCheck.mockReturnValueOnce(
      new Promise<Update | null>(resolve => {
        resolveLateCheck = resolve
      }),
    )
    const checkController = new AbortController()
    const pendingCheck = checkStable({ signal: checkController.signal })
    checkController.abort()
    await expect(pendingCheck).rejects.toMatchObject({ name: 'AbortError' })

    resolveLateCheck(late.update)
    await Promise.resolve()
    await Promise.resolve()
    expect(late.close).toHaveBeenCalledTimes(1)
  })
})
