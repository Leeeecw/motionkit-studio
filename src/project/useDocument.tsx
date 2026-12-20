import { useModal } from '../ui/useModal'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { documentDir, join } from '@tauri-apps/api/path'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { message, open as pick, save as destination } from '@tauri-apps/plugin-dialog'
import { FilePlus2, FolderOpen, History, Save, SaveAll, Sparkles, X } from 'lucide-react'
import lumi from '../../fixtures/lumi.motion.json'
import { createProject, type Snapshot } from './model'
import { importLegacy } from './legacy'
import { backup, canLeave, documentFor, edit, open, recover, save, saved, startRecovery, storageStatus, subscribeStorage, type RecoveryCopy } from './storage'
import './files.css'

const format = { name: 'MotionKit Studio', extensions: ['mks'] }

export function isTextInput(target: EventTarget | null) {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLTextAreaElement) return true
  if (target instanceof HTMLElement && target.isContentEditable) return true
  if (target instanceof HTMLInputElement) {
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'hidden', 'range', 'color'].includes(target.type)
  }
  return false
}

export function useDocument(onOpen: (snapshot: Snapshot) => void, draft?: 'pose' | 'rig', blocked = false,
  prepareDocumentAction: () => boolean = () => true) {
  const [doc, setDoc] = useState(() => documentFor(importLegacy(lumi)))
  const current = useRef(doc)
  const session = useRef(0)
  const active = useRef<'switch' | 'save' | null>(null)
  const tail = useRef(Promise.resolve(true))
  const [busy, setBusy] = useState<typeof active.current>(null)
  const [error, setError] = useState('')
  const [copies, setCopies] = useState<RecoveryCopy[]>([])
  const [recoveryReady, setRecoveryReady] = useState(() => !isTauri())
  const recoveryReadyRef = useRef(recoveryReady)
  const [installing, setInstalling] = useState(false)
  const installingRef = useRef(false)
  const preparingRef = useRef(false)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const blockedRef = useRef(blocked)
  blockedRef.current = blocked
  const copiesRef = useRef(copies)
  copiesRef.current = copies
  const [storageBusy, setStorageBusy] = useState(() => {
    const s = storageStatus()
    return s.pending > 0 || s.active > 0
  })
  useEffect(() => {
    const sync = () => {
      const s = storageStatus()
      setStorageBusy(s.pending > 0 || s.active > 0)
    }
    sync()
    return subscribeStorage(sync)
  }, [])
  function update(next: typeof doc) {
    current.current = next
    setDoc(next)
  }
  function commit(next: Snapshot) {
    if (installingRef.current) return false
    if (doc.snapshot === current.current.snapshot && next !== doc.snapshot) {
      update(edit(current.current, next))
      return true
    }
    return false
  }
  function command(operation: () => Promise<void | boolean>, kind: 'switch' | 'save' = 'switch') {
    if (installingRef.current) return
    if (active.current && (kind !== 'save' || active.current !== 'save')) return
    const previous = active.current ? tail.current : Promise.resolve(true)
    active.current = kind
    setBusy(kind)
    const task = previous.then(async succeeded => {
      try {
        // A queued save depends on the destination established by its predecessor.
        // Stop the batch on cancellation or failure, preserving the original error.
        if (!succeeded) return false
        setError('')
        return (await operation()) !== false
      } catch (e) {
        setError(String(e))
        return false
      } finally {
        if (tail.current === task) {
          active.current = null
          setBusy(null)
        }
      }
    })
    tail.current = task
    return task
  }
  function store(as = false) {
    if (installingRef.current || active.current === 'switch' || draft || copies.length || document.querySelector('dialog[open]')) return
    // The focused field can commit a revision or start a draft before React renders again.
    if (!prepareDocumentAction()) return
    // Capture this edit now. A pending Save As may establish the destination.
    const requested = current.current
    return command(() => write(as, requested), 'save')
  }
  async function write(as = false, previous = current.current) {
    const name = previous.snapshot.project.name.trim().replace(/[\\/:*?"<>|]/g, '_') || '새 캐릭터'
    let path = as ? null : current.current.path
    if (!path) {
      const filename = name + '.mks'
      const defaultPath = isTauri() ? await join(await documentDir(), filename) : filename
      path = await destination({ title: '프로젝트 저장', defaultPath, filters: [format] })
    }
    if (!path) return false
    try {
      const revision = await save(previous.snapshot, previous.revision, path, current.current.path === null)
      update(saved(current.current, revision, path))
      return true
    } catch (e) {
      throw new Error(path + ' 저장 실패 · ' + String(e))
    }
  }
  function leave() {
    return canLeave(() => current.current, async () => {
      if (!isTauri()) return window.confirm('저장하지 않고 계속할까요?') ? 'No' : 'Cancel'
      const name = current.current.snapshot.project.name.trim() || '새 캐릭터'
      const buttons = { yes: '저장', no: '버리기', cancel: '취소' }
      const answer = await message('‘' + name + '’의 변경 사항을 저장할까요?', {
        title: 'MotionKit Studio', buttons,
      })
      return answer === buttons.yes ? 'Yes' : answer === buttons.no ? 'No' : 'Cancel'
    }, async () => { await write() })
  }
  function switchTo(kind: 'new' | 'example' | 'open' | Snapshot) {
    if (installingRef.current || active.current || draft) return
    // Switching disables the field, so finish it before starting the command.
    if (!prepareDocumentAction()) return
    return command(async () => {
      let path: string | null = null
      if (kind === 'open') {
        path = await pick({ title: '프로젝트 열기', filters: [
          { name: 'MotionKit 프로젝트', extensions: ['mks','json'] },
        ] })
        if (!path) return
      }
      if (!await leave()) return
      const previous = current.current
      let next: Snapshot
      if (path) {
        try {
          next = await open(path)
        } catch (e) {
          throw new Error(path + ' 열기 실패 · ' + String(e))
        }
      } else if (typeof kind !== 'string') {
        next = { ...kind, project: { ...kind.project, name: kind.project.name.replace(/ \(복구본\)$/, '') + ' (복구본)' } }
      } else {
        next = kind === 'example' ? importLegacy(lumi)
          : {project: createProject(), assets: new Map(), masks: new Map()}
      }
      // A rig comparison can start during a save or read without changing the revision.
      if (previous !== current.current || draftRef.current) throw new Error('편집 내용이 바뀌어 열기를 중단했습니다.')
      session.current += 1
      update(documentFor(next, path && /\.mks$/i.test(path) ? path : null, typeof kind !== 'string'))
      onOpen(next)
      setCopies([])
    })
  }

  const prepareClose = useEffectEvent(prepareDocumentAction)
  const hasDraft = useEffectEvent(() => {
    if (!draft) return false
    setError(draft === 'pose' ? '임시 자세를 기록하거나 취소한 후 닫아 주세요.'
      : '뼈대 변경을 적용하거나 취소한 후 닫아 주세요.')
    return true
  })
  useEffect(() => {
    if (!isTauri()) {
      recoveryReadyRef.current = true
      setRecoveryReady(true)
      return
    }
    let cancelled = false
    recoveryReadyRef.current = false
    setRecoveryReady(false)
    const app = getCurrentWindow()
    const listen = app.onCloseRequested(event => {
      if (installingRef.current) return
      if (active.current || hasDraft() || !prepareClose()) {
        event.preventDefault()
        return
      }
      if (!current.current.dirty) return
      event.preventDefault()
      void command(async () => { if (await leave() && !hasDraft()) await app.destroy() })
    })
    const stop = startRecovery(() => current.current, async (...args) => {
      if (active.current || installingRef.current) return args[1]
      return backup(...args)
    }, e => setError('복구본 저장 실패 · ' + String(e)))
    async function load() {
      try {
        const drafts: RecoveryCopy[] = []
        for (const id of await invoke<string[]>('recovery_ids')) {
          drafts.push(...await recover(id))
        }
        if (!cancelled) setCopies(drafts.sort((a, b) => b.modified - a.modified))
      } catch (e) {
        if (!cancelled) setError('복구본 조회 실패 · ' + String(e))
      } finally {
        if (!cancelled) {
          recoveryReadyRef.current = true
          setRecoveryReady(true)
        }
      }
    }
    void load()
    return () => {
      cancelled = true
      stop()
      void listen.then(unlisten => unlisten())
    }
  }, [])

  function isBlocked() {
    const s = storageStatus()
    return !recoveryReadyRef.current
      || copiesRef.current.length > 0
      || !!active.current
      || s.pending > 0
      || s.active > 0
      || !!draftRef.current
      || blockedRef.current
      || (typeof document !== 'undefined' && (!!document.querySelector('dialog[open]') || isTextInput(document.activeElement)))
  }

  async function prepareInstall(recheck: () => Promise<boolean>, handoff: () => Promise<void>, signal?: AbortSignal) {
    if (signal?.aborted || preparingRef.current || installingRef.current || isBlocked()) return false
    preparingRef.current = true
    const requestedSession = session.current
    const requested = current.current
    const unchanged = () => !signal?.aborted && session.current === requestedSession
      && current.current.snapshot === requested.snapshot
      && current.current.revision === requested.revision
    try {
      if (!await recheck()) return false
      if (isBlocked() || !unchanged()) return false
      if (current.current.dirty) {
        const savedOk = await command(() => write(false, requested), 'save')
        if (!savedOk || isBlocked() || !unchanged() || current.current.dirty) return false
      }
      if (isBlocked() || !unchanged() || current.current.dirty) return false
      installingRef.current = true
      setInstalling(true)
      let handedOff = false
      try {
        await handoff()
        handedOff = true
        return true
      } finally {
        if (!handedOff) {
          installingRef.current = false
          setInstalling(false)
        }
      }
    } finally {
      preparingRef.current = false
    }
  }

  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!event.ctrlKey || event.altKey || event.isComposing) return
    const action = event.code
    if (!['KeyS', 'KeyO', 'KeyN'].includes(action)) return
    event.preventDefault()
    if (event.repeat || draft || copies.length || document.querySelector('dialog[open]') || installingRef.current) return
    if (action === 'KeyS') void store(event.shiftKey)
    else void switchTo(action === 'KeyN' ? 'new' : 'open')
  })
  useEffect(() => {
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  },[])
  function dismiss() {
    if (installingRef.current) return
    setCopies([])
  }
  return {
    ...doc, session: session.current, busy: !!busy || !!draft, switching: busy === 'switch' || !!draft, draft, commit, switchTo, store,
    error, clearError: () => setError(''), copies, dismiss,
    recoveryReady, installing, ioBusy: !recoveryReady || !!busy || storageBusy || installing, prepareInstall,
  }
}

export function FileControls({ file }: {file: ReturnType<typeof useDocument>}) {
  const dialog = useModal(file.copies.length > 0)
  return <>
    <details className="command-menu">
      <summary>파일</summary>
      <nav aria-label="프로젝트">
        <button disabled={file.busy || file.installing} title="새 프로젝트 (Ctrl+N)" onClick={() => file.switchTo('new')}><FilePlus2 />새로 만들기</button>
        <button disabled={file.busy || file.installing} title="프로젝트 열기 (Ctrl+O)" onClick={() => file.switchTo('open')}><FolderOpen />열기</button>
        <button disabled={file.switching || file.installing} aria-label="저장" title="현재 프로젝트 저장 (Ctrl+S)" onClick={() => file.store()}><Save />저장</button>
        <button disabled={file.switching || file.installing} title="다른 이름으로 저장 (Ctrl+Shift+S)" onClick={() => file.store(true)}><SaveAll />다른 이름으로 저장</button>
        <button disabled={file.busy || file.installing} title="루미 예제 열기" onClick={() => file.switchTo('example')}><Sparkles />루미 예제</button>
      </nav>
    </details>
    {file.error && <div className="file-error" role="alert">
      <span>{file.error}</span><button onClick={file.clearError} title="닫기"><X /></button>
    </div>}
    <dialog aria-label="작업 복구" className="recovery" ref={dialog} onCancel={file.dismiss}>
      <h2><History />복구할 작업이 있습니다</h2>
      <p>원본보다 최근에 저장한 작업을 복사본으로 엽니다.</p>
      <div className="dialog-body copies">
        {file.copies.map((copy, i) => <button key={i} disabled={file.busy || file.installing} onClick={() => file.switchTo(copy)}>
          <span className="truncate">{copy.project.name || '새 캐릭터'}</span>
          <small>{new Date(copy.modified).toLocaleString('ko-KR')}</small>
        </button>)}
      </div>
      <button disabled={file.installing} onClick={file.dismiss}>지금은 열지 않기</button>
    </dialog>
  </>
}
