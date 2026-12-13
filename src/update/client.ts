import { check, type DownloadEvent, type Update } from '@tauri-apps/plugin-updater'

export const CHECK_TIMEOUT_MS = 10_000
export const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000

const PLATFORM_KEY = 'windows-x86_64'
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/

export type Candidate = {
  update: Update
  version: string
  url: string
  signature: string
  notes: string
}

interface ParsedSemver {
  major: number
  minor: number
  patch: number
  prerelease?: string
  build?: string
}

const disposedUpdates = new WeakSet<Update>()

function createAbortError(message = 'Update operation aborted'): Error {
  const err = new Error(message)
  err.name = 'AbortError'
  return err
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseSemver(version: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(version)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4],
    build: match[5],
  }
}

function isStableSemver(parsed: ParsedSemver): boolean {
  return parsed.prerelease === undefined && parsed.build === undefined
}

function isNewerVersion(remote: ParsedSemver, current: ParsedSemver): boolean {
  if (remote.major !== current.major) return remote.major > current.major
  if (remote.minor !== current.minor) return remote.minor > current.minor
  if (remote.patch !== current.patch) return remote.patch > current.patch
  // A stable version (no prerelease) is newer than the same numeric version with a prerelease.
  return current.prerelease !== undefined
}

function expectedDownloadUrl(version: string): string {
  return `https://github.com/Leeeecw/motionkit-studio/releases/download/v${version}/MotionKit-Studio-${version}-x64-setup.exe`
}

async function closeUpdate(update: Update | null | undefined): Promise<void> {
  if (!update || disposedUpdates.has(update)) return
  disposedUpdates.add(update)
  await Promise.resolve(update.close?.()).catch(() => {})
}

/**
 * Releases the underlying Tauri updater resource handle (and any downloaded bytes).
 * Safe to call multiple times or with null/undefined.
 */
export async function disposeCandidate(candidate: Candidate | null | undefined): Promise<void> {
  if (!candidate) return
  await closeUpdate(candidate.update)
}

function validateAndBuildCandidate(update: Update): Candidate | null {
  if (typeof update.version !== 'string' || typeof update.currentVersion !== 'string') {
    throw new Error('업데이트 버전 정보가 올바르지 않습니다.')
  }

  const remote = parseSemver(update.version)
  const current = parseSemver(update.currentVersion)
  if (!remote || !current) {
    throw new Error('업데이트 버전 형식이 올바르지 않습니다.')
  }

  if (!isStableSemver(remote) || !isNewerVersion(remote, current)) {
    return null
  }

  const raw = update.rawJson
  if (!isPlainObject(raw)) {
    throw new Error('업데이트 응답 형식이 올바르지 않습니다.')
  }

  if (raw.version !== undefined && raw.version !== update.version) {
    throw new Error('업데이트 버전 정보가 일치하지 않습니다.')
  }

  if (!isPlainObject(raw.platforms)) {
    throw new Error('업데이트 플랫폼 정보가 없습니다.')
  }

  const platform = raw.platforms[PLATFORM_KEY]
  if (!isPlainObject(platform)) {
    throw new Error('Windows x64 업데이트 정보를 찾을 수 없습니다.')
  }

  const url = platform.url
  if (typeof url !== 'string' || url !== expectedDownloadUrl(update.version)) {
    throw new Error('업데이트 다운로드 주소가 올바르지 않습니다.')
  }

  const signature = platform.signature
  if (typeof signature !== 'string' || signature.trim().length === 0) {
    throw new Error('업데이트 서명 정보가 비어 있습니다.')
  }

  if (update.body !== undefined && typeof update.body !== 'string') {
    throw new Error('업데이트 설명 형식이 올바르지 않습니다.')
  }
  if (raw.notes !== undefined && typeof raw.notes !== 'string') {
    throw new Error('업데이트 설명 형식이 올바르지 않습니다.')
  }

  const notes =
    typeof update.body === 'string'
      ? update.body
      : typeof raw.notes === 'string'
        ? raw.notes
        : ''

  return {
    update,
    version: update.version,
    url,
    signature,
    notes,
  }
}

function raceAbort<T>(
  operation: () => Promise<T>,
  signal: AbortSignal | undefined,
  onLateResolve?: (value: T) => void,
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError())
  }

  return new Promise<T>((resolve, reject) => {
    let aborted = false
    const onAbort = () => {
      aborted = true
      signal?.removeEventListener('abort', onAbort)
      reject(createAbortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    operation().then(
      value => {
        signal?.removeEventListener('abort', onAbort)
        if (aborted) {
          onLateResolve?.(value)
          return
        }
        resolve(value)
      },
      err => {
        signal?.removeEventListener('abort', onAbort)
        if (aborted) return
        reject(err)
      },
    )
  })
}

/**
 * Checks the configured stable endpoint for a newer Windows x64 release.
 * Returns `null` when already up-to-date or when only non-stable/older releases exist;
 * throws on network errors or malformed manifests.
 */
export async function checkStable(options?: { signal?: AbortSignal }): Promise<Candidate | null> {
  const update = await raceAbort(
    () => check({ timeout: CHECK_TIMEOUT_MS }),
    options?.signal,
    lateUpdate => {
      void closeUpdate(lateUpdate)
    },
  )

  if (!update) return null

  try {
    const candidate = validateAndBuildCandidate(update)
    if (!candidate) {
      await closeUpdate(update)
      return null
    }
    return candidate
  } catch (err) {
    await closeUpdate(update)
    throw err
  }
}

/**
 * Downloads and verifies the update package using the plugin's download timeout.
 * Resolves only after the plugin finishes and verifies the download; never marks
 * verification ready on `Finished` event alone if the plugin promise rejects.
 */
export async function download(
  candidate: Candidate,
  progress: (received: number, total?: number) => void,
  options?: { signal?: AbortSignal },
): Promise<void> {
  if (disposedUpdates.has(candidate.update)) {
    throw new Error('업데이트 핸들이 이미 정리되었습니다.')
  }
  if (options?.signal?.aborted) {
    throw createAbortError()
  }

  let received = 0
  let total: number | undefined
  let active = true

  const onEvent = (event: DownloadEvent) => {
    if (!active || options?.signal?.aborted || disposedUpdates.has(candidate.update)) return
    if (event.event === 'Started') {
      const length = event.data?.contentLength
      total = typeof length === 'number' && Number.isFinite(length) && length > 0 ? length : undefined
      progress(received, total)
    } else if (event.event === 'Progress') {
      const chunk = event.data?.chunkLength
      if (typeof chunk === 'number' && Number.isFinite(chunk) && chunk > 0) {
        received += chunk
      }
      progress(received, total)
    }
  }

  try {
    await raceAbort(
      () => candidate.update.download(onEvent, { timeout: DOWNLOAD_TIMEOUT_MS }),
      options?.signal,
      () => {
        // If update.download resolved after abort, close again to release newly attached downloadedBytes.
        void Promise.resolve(candidate.update.close?.()).catch(() => {})
      },
    )
  } catch (err) {
    active = false
    if (options?.signal?.aborted) {
      await disposeCandidate(candidate)
    }
    throw err
  } finally {
    active = false
  }
}

/**
 * Re-queries the stable endpoint right before install and returns `true` only if the
 * exact version, URL, and signature still match. Always closes only the fresh recheck handle.
 */
export async function isCurrent(candidate: Candidate, signal?: AbortSignal): Promise<boolean> {
  if (disposedUpdates.has(candidate.update)) return false

  const latest = await checkStable({ signal })
  if (!latest) return false

  try {
    return (
      latest.version === candidate.version &&
      latest.url === candidate.url &&
      latest.signature === candidate.signature
    )
  } finally {
    if (latest.update !== candidate.update) {
      await disposeCandidate(latest)
    }
  }
}
