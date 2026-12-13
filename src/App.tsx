import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Bone, DiamondPlus, Download, Keyboard, Layers3, Search, X } from 'lucide-react'
import { ExportPanel, MissingPreset } from './export/ExportPanel'
import { ArtPanel, type Artwork } from './art/ArtPanel'
import { History } from './project/history'
import { sample, type Pose } from './animation/pose'
import { FileControls, isTextInput, useDocument } from './project/useDocument'
import { type Project, type Snapshot, type Transform } from './project/model'
import { Stage } from './stage/Stage'
import { defaults, frameAt, type Preview } from './animation/playback'
import { Timeline } from './timeline/Timeline'
import { ClipPanel, conflictMessage } from './timeline/ClipPanel'
import { editClip, type ClipEdit } from './timeline/edit'
import { TransformFields } from './rig/TransformControls'
import { RigPanel } from './rig/RigPanel'
import { previewRig, type RigEdit, type RigPreview } from './rig/edit'

function Parts({ snapshot, selected, select, children }: {
  snapshot: Snapshot, selected: string, select: (id: string) => void
  children: React.ReactNode
}) {
  const [query, setQuery] = useState('')
  const [urls, setUrls] = useState(new Map<string, string>())
  const parts = snapshot.project.slots.filter(s => s.kind === 'art').reverse()
  useEffect(() => {
    const next = new Map<string, string>()
    for (const [id, bytes] of [...snapshot.assets, ...snapshot.masks]) {
      next.set(id, URL.createObjectURL(new Blob([new Uint8Array(bytes)])))
    }
    setUrls(next)
    return () => { for (const url of next.values()) URL.revokeObjectURL(url) }
  }, [snapshot.assets, snapshot.masks])

  const filtered = parts.filter(s => s.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <aside className="parts">
    <div className="bar"><h2><Layers3 />파츠</h2><span className="count">{parts.length}</span></div>
    {children}
    <label className="search"><Search /><input placeholder="파츠 검색" type="search" value={query}
      onChange={e => setQuery(e.target.value)} /></label>
    <div className="list grow">
      {filtered.map(slot => <button key={slot.id} aria-pressed={selected === slot.id}
        onClick={() => select(slot.id)}>
        <span className="thumbnail"><img alt="" src={urls.get(slot.assetId)} style={slot.maskId ? {
          mask: 'url(' + urls.get(slot.maskId) + ') center / contain no-repeat',
        } : undefined} /></span>
        <span className="truncate">{slot.name}</span>
      </button>)}
      {!filtered.length && <p>{parts.length ? '검색 결과가 없습니다.' : '그림이 없습니다.'}</p>}
    </div>
  </aside>
}

function Shortcuts() {
  return <details className="shortcuts" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
  }} onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}>
    <summary title="조작 방법"><Keyboard />조작 방법</summary>
    <div>
      <p>새 프로젝트 · 열기 <kbd>Ctrl+N · Ctrl+O</kbd></p>
      <p>저장 <kbd>Ctrl+S</kbd></p>
      <p>그림 붙여넣기 <kbd>Ctrl+V</kbd></p>
      <p>실행 취소 · 다시 실행 <kbd>Ctrl+Z · Ctrl+Y</kbd></p>
      <p>그림 도구 닫기 <kbd>Esc</kbd></p>
      <p>키 추가 선택 · 범위 <kbd>Ctrl · Shift</kbd></p>
      <p>여러 키 이동 <kbd>선택 후 드래그</kbd></p>
      <p>뼈 이동 · 회전 <kbd>뼈대 표시 켜기</kbd></p>
      <p>다른 이름으로 저장 <kbd>Ctrl+Shift+S</kbd></p>
      <p>재생 · 일시 정지 <kbd>Space</kbd></p>
      <p>이전 · 다음 프레임 <kbd>← &nbsp; →</kbd></p>
      <p>처음 · 끝으로 이동 <kbd>Home &nbsp; End</kbd></p>
      <p>화면 이동 <kbd>드래그</kbd></p>
      <p>확대 · 축소 <kbd>마우스 휠</kbd></p>
      <p>화면 맞춤 <kbd>더블 클릭</kbd></p>
    </div>
  </details>
}

export default function App() {
  const [exporting,setExporting] = useState(false)
  const [missing,setMissing] = useState<{id:string,base:Snapshot}>()
  const [manual,setManual] = useState<Project>()
  const [pending, setPending] = useState<RigPreview>()
  const [auto,setAuto] = useState(true)
  const [drag,setDrag] = useState<{base:Pose,pose:Pose}>()
  const [artBusy, setArtBusy] = useState(false)
  const [artDrag, setArtDrag] = useState(false)
  const [composing, setComposing] = useState(false)
  const [textInput, setTextInput] = useState(false)
  const [pointerDrag, setPointerDrag] = useState(false)
  const pointers = useRef(new Set<number>())
  const blocked = exporting || !!drag || artBusy || artDrag || composing || textInput || pointerDrag
  const file = useDocument(next => {
    setExporting(false)
    setHistory(new History(next))
    setSetup(false)
    setPending(undefined)
    setSlotId(undefined)
    setTool(null)
    setArtError('')
    setSelected(next.project.bones.find(b => b.id === 'head')?.id ?? next.project.bones[0]?.id ?? '')
    setClipId(next.project.clips[0].id)
    setPlay(null)
    setOptions(defaults)
    setRange(undefined)
    setFrame(0)
  }, manual ? 'pose' : pending ? 'rig' : undefined, blocked)
  const { snapshot } = file
  const [history, setHistory] = useState(() => new History(snapshot))
  const [tool, setTool] = useState<Artwork['tool']>(null)
  const [radius, setRadius] = useState(10)
  const [artError, setArtError] = useState('')
  const { project } = snapshot
  const [selected, setSelected] = useState('head')
  const [slotId, setSlotId] = useState<string>()
  const [setup, setSetup] = useState(false)
  const [clipId, setClipId] = useState(project.clips[0].id)
  const clip = project.clips.find(c => c.id === clipId)!
  const [frame, setFrame] = useState(0)
  const [play, setPlay] = useState<{ from: number, start: number } | null>(null)
  const [options,setOptions] = useState(defaults)
  const [range,setRange] = useState<{id:string,length:number}>()
  const preview = range?.id === clip.id && range.length === clip.endFrame ? options
    : {...options,start:0,end:clip.endFrame}
  function configure(next:Preview) {
    setOptions(next)
    setRange({id:clip.id,length:clip.endFrame})
    if (play) setPlay({from:frame,start:performance.now()})
  }
  const stageClip = tool === 'move' ? null : clipId
  const base = useMemo(() => sample(manual ?? project, stageClip, frame), [manual, project, stageClip, frame])
  const pose = drag?.base === base ? drag.pose : base
  const bone = project.bones.find(b => b.id === selected)
  const canPose = !!bone && !bone.locked && !play && !tool && !file.installing && (!file.switching || !!manual)
  const parts = project.slots.filter(s => s.kind === 'art')
  const slot = parts.find(s => s.id === slotId) ?? parts.find(s => s.boneId === selected)

  function commit(next: Snapshot) {
    if (history.current !== snapshot) return
    if (file.commit(next)) history.commit(next)
  }

  function select(id: string, part?: string) {
    if (manual) return
    setDrag(undefined)
    setSelected(id)
    setSlotId(part)
    setTool(null)
    setArtError('')
  }

  function switchMode() {
    if (manual) return
    setPlay(null)
    setTool(null)
    setArtError('')
    setSetup(!setup)
  }

  function applyRig(next: Snapshot) {
    commit(next)
    setPending(undefined)
    const bound = next.project.slots.find(s => s.id === slotId)
    if (bound) select(bound.boneId, bound.id)
  }

  function editRig(edit: RigEdit) {
    if (pending || history.current !== snapshot) return
    setArtError('')
    try {
      const result = previewRig(snapshot, edit)
      if (edit.type === 'bind') setSlotId(edit.id)
      if (result.affected.length) {
        setTool(null)
        setSetup(true)
        setPending(result)
      } else {
        commit(result.next)
        if (edit.type === 'create') select(result.next.project.bones.at(-1)!.id)
        if (edit.type === 'bind') select(edit.boneId, edit.id)
      }
    } catch (e) {
      setArtError(String(e))
    }
  }

  function restore(next: Snapshot) {
    setPlay(null)
    const clip = next.project.clips.find(c => c.id === clipId) ?? next.project.clips[0]
    setClipId(clip.id)
    setFrame(Math.min(frame, clip.endFrame))
    const bound = next.project.slots.find(s => s.id === slotId)
    select(bound?.boneId ?? (next.project.bones.some(b => b.id === selected) ? selected : next.project.bones.at(-1)?.id ?? ''), bound?.id)
    file.commit(next)
  }
  const undo = !file.installing && history.canUndo ? () => restore(history.undo()) : undefined
  const redo = !file.installing && history.canRedo ? () => restore(history.redo()) : undefined
  const art: Artwork = {
    snapshot, slot, tool, radius, setRadius, report: setArtError,
    setBusy: setArtBusy, setDragging: setArtDrag, disabled: file.installing,
    move: (id, values) => editRig({ type: 'transform', id, values }),
    choose(next) {
      setPlay(null)
      setTool(next === tool ? null : next)
      setArtError('')
    },
    apply(next, id) {
      if (history.current !== snapshot) {
        setArtError('작업이 변경되었습니다. 다시 시도하세요.')
        return
      }
      commit(next)
      setSelected(id)
      if (id !== selected) setSlotId(undefined)
      setArtError('')
    },
  }

  function seek(next: number) {
    if (manual) return
    setDrag(undefined)
    setTool(null)
    setPlay(null)
    setFrame(Math.max(0, Math.min(clip.endFrame, next)))
  }

  function choose(id: string) {
    if (manual) return
    seek(0)
    setClipId(id)
  }

  function toggle() {
    if (manual) return
    setDrag(undefined)
    setTool(null)
    const from = frame >= preview.start && frame < preview.end ? frame : preview.start
    if (!play) setFrame(from)
    setPlay(play ? null : { from, start: performance.now() })
  }

  function applyClips(next: Project) {
    if (manual || history.current !== snapshot) return
    const current = next.clips.length > project.clips.length ? next.clips.at(-1)!
      : next.clips.find(c => c.id === clipId) ?? next.clips[0]
    setClipId(current.id)
    seek(current.id === clipId ? Math.min(current.endFrame,frame) : 0)
    setArtError('')
    commit({...snapshot,project:next})
    return current
  }

  function edit(action:ClipEdit) {
    if (manual) return
    const result = editClip(project,clipId,action)
    if (result.error) {
      setArtError(conflictMessage(result))
      return
    }
    return applyClips(result.project)
  }

  function transform(values?:Partial<Transform>, preview = false) {
    if (!values || !canPose) return setDrag(undefined)
    const result = editClip(manual ?? project,clipId,{type:'record',frame,boneId:selected,values})
    if (result.error) return setArtError(conflictMessage(result))
    setArtError('')
    if (preview) setDrag({base,pose:sample(result.project,clipId,frame)})
    else if (auto) applyClips(result.project)
    else setManual(result.project)
  }

  function finishPose(record:boolean) {
    if (record && manual) commit({...snapshot,project:manual})
    setManual(undefined)
    setDrag(undefined)
    setArtError('')
  }

  useEffect(() => {
    if (!play) return
    let request: number
    const tick = (time: number) => {
      const elapsed = Math.max(0, time - play.start) / 1000
      setFrame(frameAt(elapsed,preview.start,preview.end,preview.speed,play.from))
      request = requestAnimationFrame(tick)
    }
    request = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(request)
  }, [play, preview.start, preview.end, preview.speed])

  const shortcut = useEffectEvent((e: KeyboardEvent) => {
      if (file.installing || document.querySelector('dialog[open]') || e.altKey || e.metaKey || e.isComposing ||
          (e.target instanceof Element && e.target.closest('input,textarea,select,summary,[contenteditable]'))) return
      if (manual) {
        if (e.code === 'Escape') finishPose(false)
        return
      }
      if (pending) {
        if (e.code === 'Escape') setPending(undefined)
        return
      }
      if (e.ctrlKey) {
        if (!['KeyZ', 'KeyY'].includes(e.code)) return
        e.preventDefault()
        if (e.code === 'KeyY' || e.shiftKey) redo?.()
        else undo?.()
        return
      }
      if (setup) return
      switch (e.code) {
        case 'Escape': setTool(null); setArtError(''); break
        case 'Space': if (!e.repeat) toggle(); break
        case 'ArrowRight': seek(frame + 1); break
        case 'ArrowLeft': seek(frame - 1); break
        case 'Home': seek(0); break
        case 'End': seek(clip.endFrame); break
        default: return
      }
      e.preventDefault()
  })
  useEffect(() => {
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  },[])

  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => setTextInput(isTextInput(e.target))
    const onFocusOut = (e: FocusEvent) => setTextInput(isTextInput(e.relatedTarget))
    const onCompStart = () => setComposing(true)
    const onCompEnd = () => setComposing(false)
    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0 && e.target instanceof Element
        && e.target.closest('.stage .viewport, .timeline .lane, .art-overlay, .curve-graph')) {
        pointers.current.add(e.pointerId)
        setPointerDrag(true)
      }
    }
    const onPointerEnd = (e: PointerEvent) => {
      if (pointers.current.delete(e.pointerId) && pointers.current.size === 0) setPointerDrag(false)
    }
    const onBlur = () => {
      if (pointers.current.size) {
        pointers.current.clear()
        setPointerDrag(false)
      }
    }
    window.addEventListener('focusin', onFocusIn, true)
    window.addEventListener('focusout', onFocusOut, true)
    window.addEventListener('compositionstart', onCompStart, true)
    window.addEventListener('compositionend', onCompEnd, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerup', onPointerEnd, true)
    window.addEventListener('pointercancel', onPointerEnd, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('focusin', onFocusIn, true)
      window.removeEventListener('focusout', onFocusOut, true)
      window.removeEventListener('compositionstart', onCompStart, true)
      window.removeEventListener('compositionend', onCompEnd, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerup', onPointerEnd, true)
      window.removeEventListener('pointercancel', onPointerEnd, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  return <main className={'editor' + (setup ? pending ? ' rig-comparing' : ' rig-editing' : '')}>
    <header>
      <h1><img src="/mark.svg" alt="" />MotionKit <span>Studio</span></h1>
      <span className="divider" />
      <input disabled={!!pending || !!manual || file.installing} className="project-name truncate" aria-label="프로젝트 이름" placeholder="프로젝트 이름"
        title={file.path ?? '프로젝트 이름 변경'} value={project.name}
        onChange={e => commit({ ...snapshot, project: { ...project, name: e.target.value } })}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      <FileControls file={file} />
      <button className="export-open" title="내보내기 · PNG와 Spine ZIP" disabled={file.busy || !!pending || file.installing}
        onClick={() => { setPlay(null); setMissing(undefined); setExporting(true) }}><Download />내보내기</button>
      <Shortcuts />
    </header>
    {exporting && <ExportPanel snapshot={snapshot} clipId={setup ? null : stageClip}
      frame={setup || !stageClip ? 0 : frame} close={() => setExporting(false)}
      updateScale={scale => commit({...snapshot,project:{...project,exportSettings:{scale}}})}
      navigate={issue => {
        setExporting(false)
        seek(0)
        setSetup(!!issue.slotId)
        if (issue.missing) setMissing({id:issue.missing,base:snapshot})
        if (issue.clipId) choose(issue.clipId)
        const target = project.slots.find(s => s.id === issue.slotId)
        if (target) select(target.boneId,target.id)
      }} />}
    {missing?.base === snapshot && !pending && !manual && <MissingPreset id={missing.id} project={project}
      dismiss={() => setMissing(undefined)} apply={(next,slot) => {
        setMissing(undefined)
        setSetup(!!slot)
        if (!slot) return applyClips(next)
        commit({...snapshot,project:next})
        select(slot.boneId,slot.id)
      }} />}
    {artError && <div role="alert" className="art-error"><span>{artError}</span>
      <button title="닫기" onClick={() => setArtError('')}><X /></button>
    </div>}
    {setup ? <RigPanel {...{snapshot,selected,slotId,select,switchMode,pending,undo,redo}}
      edit={editRig} cancel={() => setPending(undefined)} apply={() => pending && applyRig(pending.next)}
      report={setArtError} /> : <>
    <Parts key={project.id} snapshot={snapshot} selected={slot?.id ?? ''} select={id =>
      select(parts.find(s => s.id === id)!.boneId, id)}>
      {manual ? <p className="pose-tip">임시 자세를 키로 기록하거나 취소하세요.</p> : <ArtPanel {...{ art, undo, redo }} />}
    </Parts>
    <Stage {...{ snapshot, pose, selected, frame, art }} clipId={stageClip} guides={tool ? undefined : preview}
      select={manual ? undefined : select} switchMode={manual ? undefined : switchMode}
      controls={canPose ? {bone,pose:base,preview:values => transform(values,true),change:transform,report:setArtError} : undefined} />
    <ClipPanel {...{project,clip,choose,edit}} disabled={!!manual || file.installing} apply={applyClips}>
      {bone && <section className="inspector pose-fields">
        <h2><Bone /><select aria-label="애니메이션 뼈" value={selected} disabled={!!manual || file.installing} onChange={e => select(e.target.value)}>
          {project.bones.map(b => <option key={b.id} value={b.id}>{b.name}{b.locked ? ' · 잠김' : ''}</option>)}
        </select></h2>
        <TransformFields key={selected} value={pose.bones[selected].local} disabled={!canPose} change={transform} />
        <div className="pose-buttons">
          {manual ? <button title="임시 자세 취소 (Esc)" onClick={() => finishPose(false)}><X />취소</button>
            : <button title="자동 키" disabled={file.installing} aria-pressed={auto} onClick={() => setAuto(!auto)}>자동 키 {auto ? '켬' : '끔'}</button>}
          <button title="키 기록" disabled={!canPose} onClick={() => manual ? finishPose(true)
            : edit({type:'record',frame,boneId:selected,values:base.bones[selected].local})}><DiamondPlus />키 기록</button>
        </div>
      </section>}
    </ClipPanel>
    <Timeline key={'timeline-' + project.id} {...{ project, clip, selected, frame, seek, toggle, select, edit, preview, configure }} disabled={!!manual || file.installing} playing={!!play} />
    </>}
  </main>
}
