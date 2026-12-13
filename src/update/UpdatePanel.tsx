import { useEffect, useRef, useState, type ReactNode } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { Download, Keyboard, RefreshCw, Sparkles, X } from 'lucide-react'
import pkg from '../../package.json'
import type { useDocument } from '../project/useDocument'
import { checkStable, disposeCandidate, download, isCurrent, type Candidate } from './client'
import './update.css'

const AUTO_KEY = 'motionkit.updates.auto'

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error'

function getStorage(): Storage | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch { /* ignore */ }
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage
  } catch { /* ignore */ }
  return undefined
}

function readAutoPref(): boolean {
  try {
    return getStorage()?.getItem(AUTO_KEY) !== 'false'
  } catch {
    return true
  }
}

function writeAutoPref(enabled: boolean) {
  try {
    getStorage()?.setItem(AUTO_KEY, String(enabled))
  } catch { /* ignore */ }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function formatError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  return String(err || '알 수 없는 오류')
}

export function UpdatePanel({ file, children }: {
  file: ReturnType<typeof useDocument>
  children?: ReactNode
}) {
  const [version, setVersion] = useState(pkg.version)
  const [updatesAvailable, setUpdatesAvailable] = useState<boolean | null>(() => (isTauri() ? null : false))
  const [auto, setAuto] = useState(readAutoPref)
  const [status, setStatus] = useState<UpdateStatus>('idle')
  const [candidate, setCandidate] = useState<Candidate | null>(null)
  const [progress, setProgress] = useState<{ received: number; total?: number }>({ received: 0 })
  const [error, setError] = useState('')
  const [holdNote, setHoldNote] = useState('')
  const [upToDate, setUpToDate] = useState(false)
  const [suppressed, setSuppressed] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)

  const unmountedRef = useRef(false)
  const autoRef = useRef(auto)
  autoRef.current = auto
  const statusRef = useRef(status)
  statusRef.current = status
  const candidateRef = useRef<Candidate | null>(candidate)
  candidateRef.current = candidate
  const inFlightCheckRef = useRef<Promise<void> | null>(null)
  const manualRequestedRef = useRef(false)
  const checkAbortRef = useRef<AbortController | null>(null)
  const downloadAbortRef = useRef<AbortController | null>(null)
  const autoRanRef = useRef(false)
  const installRequest = useRef<AbortController | null>(null)
  const [preparing, setPreparing] = useState(false)
  const suppressedVersionRef = useRef('')

  async function replaceCandidate(next: Candidate | null) {
    const prev = candidateRef.current
    candidateRef.current = next
    if (!unmountedRef.current) setCandidate(next)
    if (prev && prev !== next) {
      await disposeCandidate(prev)
    }
  }

  useEffect(() => {
    unmountedRef.current = false
    if (isTauri()) {
      void getVersion().then(v => {
        if (!unmountedRef.current && v) setVersion(v)
      }).catch(() => {})
      void invoke<boolean>('updates_available').then(ok => {
        if (!unmountedRef.current) setUpdatesAvailable(!!ok)
      }).catch(() => {
        if (!unmountedRef.current) setUpdatesAvailable(false)
      })
    }
    return () => {
      unmountedRef.current = true
      checkAbortRef.current?.abort()
      downloadAbortRef.current?.abort()
      installRequest.current?.abort()
      const current = candidateRef.current
      candidateRef.current = null
      void disposeCandidate(current)
    }
  }, [])

  async function runCheck(mode: 'auto' | 'manual') {
    if (updatesAvailable !== true || installRequest.current) return
    if (statusRef.current === 'downloading' || statusRef.current === 'installing' || file.installing) return

    if (inFlightCheckRef.current) {
      if (mode === 'manual') {
        manualRequestedRef.current = true
        setSuppressed(false)
        setError('')
        setHoldNote('')
        setUpToDate(false)
        setStatus('checking')
      }
      return inFlightCheckRef.current
    }

    const wasReady = statusRef.current === 'ready'
    manualRequestedRef.current = mode === 'manual'
    if (mode === 'manual') {
      setSuppressed(false)
      setError('')
      setHoldNote('')
      setUpToDate(false)
      setStatus('checking')
    }

    const controller = new AbortController()
    checkAbortRef.current = controller

    let task!: Promise<void>
    task = (async () => {
      try {
        const next = await checkStable({ signal: controller.signal })
        if (unmountedRef.current || (!manualRequestedRef.current && !autoRef.current)) {
          await disposeCandidate(next)
          return
        }
        if (!next) {
          await replaceCandidate(null)
          setStatus('idle')
          if (manualRequestedRef.current) setUpToDate(true)
          return
        }
        if (!manualRequestedRef.current && suppressedVersionRef.current === next.version) {
          await disposeCandidate(next)
          return
        }
        const prev = candidateRef.current
        if (wasReady && prev && prev.version === next.version && prev.url === next.url && prev.signature === next.signature) {
          await disposeCandidate(next)
          setStatus('ready')
          return
        }
        suppressedVersionRef.current = ''
        await replaceCandidate(next)
        setProgress({ received: 0, total: undefined })
        setHoldNote('')
        setError('')
        setStatus('available')
      } catch (err) {
        if (unmountedRef.current || (!manualRequestedRef.current && !autoRef.current)) return
        if (manualRequestedRef.current) {
          setError(formatError(err))
          setStatus('error')
        } else {
          setStatus(wasReady ? 'ready' : 'idle')
        }
      } finally {
        if (checkAbortRef.current === controller) checkAbortRef.current = null
        if (inFlightCheckRef.current === task) inFlightCheckRef.current = null
        manualRequestedRef.current = false
      }
    })()

    inFlightCheckRef.current = task
    return task
  }

  useEffect(() => {
    if (updatesAvailable !== true || !file.recoveryReady || autoRanRef.current) return
    autoRanRef.current = true
    if (autoRef.current) void runCheck('auto')
  }, [updatesAvailable, file.recoveryReady])

  function onToggleAuto(next: boolean) {
    autoRef.current = next
    setAuto(next)
    writeAutoPref(next)
    if (!next && inFlightCheckRef.current && !manualRequestedRef.current) {
      checkAbortRef.current?.abort()
      if (statusRef.current === 'checking') setStatus('idle')
    }
  }

  async function startDownload() {
    const active = candidateRef.current
    if (!active || statusRef.current !== 'available') return
    setSuppressed(false)
    setError('')
    setHoldNote('')
    setProgress({ received: 0, total: undefined })
    setStatus('downloading')
    const controller = new AbortController()
    downloadAbortRef.current = controller
    try {
      await download(active, (received, total) => {
        if (!unmountedRef.current && !controller.signal.aborted) {
          setProgress({ received, total })
        }
      }, { signal: controller.signal })
      if (unmountedRef.current || controller.signal.aborted || candidateRef.current !== active) return
      setStatus('ready')
    } catch (err) {
      if (unmountedRef.current || controller.signal.aborted) return
      await replaceCandidate(null)
      setError(formatError(err))
      setStatus('error')
    } finally {
      if (downloadAbortRef.current === controller) downloadAbortRef.current = null
    }
  }

  async function suppressNotice() {
    setSuppressed(true)
    setHoldNote('')
    if (statusRef.current === 'downloading') {
      downloadAbortRef.current?.abort()
      await replaceCandidate(null)
      setStatus('idle')
      return
    }
    if (statusRef.current === 'available') {
      suppressedVersionRef.current = candidateRef.current?.version ?? ''
      await replaceCandidate(null)
      setStatus('idle')
      return
    }
    if (statusRef.current === 'ready') {
      installRequest.current?.abort()
      suppressedVersionRef.current = candidateRef.current?.version ?? ''
      return
    }
    if (statusRef.current === 'error') {
      setError('')
      setStatus('idle')
    }
  }

  async function startInstall() {
    if (installRequest.current || file.installing || file.ioBusy) return
    const active = candidateRef.current
    if (!active || statusRef.current !== 'ready') return
    const request = new AbortController()
    installRequest.current = request
    setPreparing(true)
    setHoldNote('')
    setError('')
    let recheckState: { outcome: 'ok' | 'replaced' | 'network-error'; error: string } = {
      outcome: 'ok',
      error: '',
    }
    let beganUpdate = false
    let installFailed = false
    try {
      const ok = await file.prepareInstall(
        async () => {
          try {
            const current = await isCurrent(active, request.signal)
            if (!current) {
              recheckState = { outcome: 'replaced', error: '' }
              return false
            }
            return true
          } catch (err) {
            recheckState = { outcome: 'network-error', error: formatError(err) }
            return false
          }
        },
        async () => {
          await invoke('begin_update')
          beganUpdate = true
          try {
            await active.update.install({ restartAfterInstall: true })
          } catch (err) {
            installFailed = true
            await invoke('cancel_update').catch(() => {})
            throw err
          }
        },
        request.signal,
      )
      if (unmountedRef.current || request.signal.aborted) return
      if (ok) {
        setStatus('installing')
        return
      }
      if (recheckState.outcome === 'replaced') {
        await replaceCandidate(null)
        setError('새 업데이트가 게시되었거나 철회되어 기존 다운로드를 폐기했습니다. 다시 확인해 주세요.')
        setStatus('error')
      } else if (recheckState.outcome === 'network-error') {
        setHoldNote('업데이트를 다시 확인하지 못해 설치를 보류했습니다. 계속 편집하거나 나중에 다시 시도하세요. · ' + recheckState.error)
      }
    } catch (err) {
      if (unmountedRef.current) return
      if (beganUpdate && installFailed) {
        await replaceCandidate(null)
        setError('설치 시작 실패 · ' + formatError(err))
        setStatus('error')
      } else {
        setHoldNote(formatError(err))
      }
    } finally {
      installRequest.current = null
      if (!unmountedRef.current) setPreparing(false)
    }
  }

  const effectiveStatus: UpdateStatus = file.installing ? 'installing' : status
  const showBanner = !suppressed && (
    effectiveStatus === 'available'
    || effectiveStatus === 'downloading'
    || effectiveStatus === 'ready'
    || effectiveStatus === 'installing'
    || effectiveStatus === 'error'
  )
  const progressText = progress.total && progress.total > 0
    ? `${Math.min(100, Math.round((progress.received / progress.total) * 100))}% (${formatBytes(progress.received)} / ${formatBytes(progress.total)})`
    : formatBytes(progress.received)
  const installLabel = file.dirty ? '저장 후 설치하고 다시 시작' : '설치하고 다시 시작'
  const installDisabled = file.ioBusy || file.installing || preparing
  const badgeText = !suppressed && candidate
    ? (effectiveStatus === 'ready' ? '설치 준비' : effectiveStatus === 'downloading' ? '다운로드 중' : `새 버전 ${candidate.version}`)
    : !suppressed && effectiveStatus === 'error' ? '확인 오류' : ''

  function renderNoticeContent() {
    if (effectiveStatus === 'available' && candidate) {
      return <>
        <strong className="update-title"><Sparkles />새 버전 {candidate.version}</strong>
        <p className="update-notes">{candidate.notes.trim() || '안정 버전 업데이트가 준비되었습니다.'}</p>
        <div className="update-actions">
          <button type="button" onClick={() => void suppressNotice()}>나중에</button>
          <button type="button" className="example" onClick={() => void startDownload()}><Download />다운로드</button>
        </div>
      </>
    }
    if (effectiveStatus === 'downloading' && candidate) {
      return <>
        <strong className="update-title">새 버전 {candidate.version} 다운로드 중</strong>
        <span className="update-progress number">{progressText}</span>
        <div className="update-actions">
          <button type="button" onClick={() => void suppressNotice()}>나중에</button>
        </div>
      </>
    }
    if (effectiveStatus === 'ready' && candidate) {
      return <>
        <strong className="update-title"><Sparkles />다운로드 완료 · 서명 확인됨 ({candidate.version})</strong>
        {holdNote && <span className="update-hold" role="status">{holdNote}</span>}
        <div className="update-actions">
          <button type="button" disabled={file.installing} onClick={() => void suppressNotice()}>계속 편집</button>
          <button type="button" className="update-install" disabled={installDisabled} onClick={() => void startInstall()}>
            {installLabel}
          </button>
        </div>
      </>
    }
    if (effectiveStatus === 'installing') {
      return <strong className="update-title">설치 프로그램을 실행하는 중…</strong>
    }
    if (effectiveStatus === 'error') {
      return <>
        <span className="update-error" role="alert">{error}</span>
        <div className="update-actions">
          <button type="button" onClick={() => void suppressNotice()}><X />닫기</button>
          <button type="button" className="example" disabled={updatesAvailable !== true} onClick={() => void runCheck('manual')}>
            <RefreshCw />다시 확인
          </button>
        </div>
      </>
    }
    return null
  }

  return <div className="update-panel">
    <details className="shortcuts" onToggle={e => setHelpOpen(e.currentTarget.open)} onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
    }} onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}>
      <summary title={badgeText ? `조작 방법 · ${badgeText}` : '조작 방법'}>
        <Keyboard />조작 방법{badgeText && <span className="update-help-badge">{badgeText}</span>}
      </summary>
      <div>
        {children}
        <section className="update-help" aria-label="업데이트">
          <p><span>현재 버전</span><strong className="number">{version}</strong></p>
          <label className="update-auto">
            <input type="checkbox" aria-label="자동 업데이트 확인" checked={auto}
              onChange={e => onToggleAuto(e.target.checked)} />
            <span>자동 업데이트 확인</span>
          </label>
          <div className="update-help-row">
            <button type="button" disabled={updatesAvailable !== true || effectiveStatus === 'checking' || effectiveStatus === 'downloading' || file.installing || preparing}
              onClick={() => void runCheck('manual')}>
              <RefreshCw />{effectiveStatus === 'checking' ? '확인 중…' : '지금 확인'}
            </button>
            {updatesAvailable === false && <small>업데이트 비활성 빌드</small>}
            {upToDate && effectiveStatus === 'idle' && <small>최신 버전입니다.</small>}
          </div>
          {helpOpen && showBanner && <div className="update-help-card">{renderNoticeContent()}</div>}
        </section>
      </div>
    </details>
    {showBanner && <div className="update-banner" role="region" aria-label="업데이트 알림">
      {renderNoticeContent()}
    </div>}
  </div>
}
