import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { ExportPanel, MissingPreset } from './export/ExportPanel'
import type { Artwork } from './art/ArtPanel'
import { PartsPanel } from './ui/PartsPanel'
import { History } from './project/history'
import { sample, type Pose } from './animation/pose'
import { isTextInput, useDocument } from './project/useDocument'
import { EditorHeader } from './ui/EditorHeader'
import { StatusBar } from './ui/StatusBar'
import { type Project, type Snapshot, type Transform } from './project/model'
import { Stage } from './stage/Stage'
import { StageToolbar, type StageTool } from './stage/StageToolbar'
import { defaults, frameAt, type Preview } from './animation/playback'
import { Timeline, useKeySelection } from './timeline/Timeline'
import { CurvePreview } from './timeline/CurvePreview'
import { ClipPanel, conflictMessage } from './timeline/ClipPanel'
import { editClip, type ClipEdit } from './timeline/edit'
import { Inspector } from './ui/Inspector'
import { RigPanel } from './rig/RigPanel'
import type { TransformEditor, TransformResult } from './rig/TransformControls'
import { previewRig, type RigEdit, type RigPreview } from './rig/edit'

const shortcuts = <>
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
</>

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
  const fieldRef = useRef<TransformEditor>(null)
  function prepareDocumentAction() {
    if (composing) return false
    const result = fieldRef.current?.apply() ?? 'unchanged'
    return result === 'unchanged' || result === 'committed'
  }
  const blocked = exporting || !!drag || artBusy || artDrag || composing || textInput || pointerDrag
  const file = useDocument(next => {
    setExporting(false)
    setHistory(new History(next))
    keys.filter(false)
    resetTools()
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
  }, manual ? 'pose' : pending ? 'rig' : undefined, blocked, prepareDocumentAction)
  const { snapshot } = file
  const [history, setHistory] = useState(() => new History(snapshot))
  const [tool, setTool] = useState<Artwork['tool']>(null)
  const [radius, setRadius] = useState(10)
  const [artError, setArtError] = useState('')
  const { project } = snapshot
  const [selected, setSelected] = useState('head')
  const [slotId, setSlotId] = useState<string>()
  const [grid, setGrid] = useState(true)
  const [bonesVisible, setBonesVisible] = useState<boolean>()
  const [zoom, setZoom] = useState(0)
  const [setup, setSetup] = useState(false)
  const [stageTool, setStageTool] = useState<StageTool>('select')
  function resetTools() {
    setBonesVisible(undefined)
    setStageTool('select')
  }
  const rig = bonesVisible ?? setup
  const view = {
    grid, rig, onZoom: setZoom, tool: stageTool,
    locked: pointerDrag || artDrag || artBusy || file.installing,
    toggleGrid: () => setGrid(!grid),
    toggleBones: () => { setBonesVisible(!rig); setStageTool('select') },
    choose(next: StageTool) {
      setStageTool(next)
      if (next !== 'pan') setBonesVisible(true)
      setTool(null)
    },
  }
  const [clipId, setClipId] = useState(project.clips[0].id)
  const clip = project.clips.find(c => c.id === clipId)!
  const keys = useKeySelection(project,clip,selected,setup)
  const timelineDisabled = !!manual || file.installing
  const [frame, setFrame] = useState(0)
  const [play, setPlay] = useState<{ from: number, start: number } | null>(null)
  useLayoutEffect(() => {
    if (!play) fieldRef.current?.discardInvalid()
  }, [clipId, frame, play])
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
    if (history.current !== snapshot || !file.commit(next)) return false
    history.commit(next)
    return true
  }

  function selectBone(id: string, part?: string) {
    if (id !== selected) keys.pick(undefined)
    setSelected(id)
    setSlotId(part)
  }

  function select(id: string, part?: string, target = project) {
    if (manual) return
    if (part === undefined && id === selected) {
      part = target.slots.find(s => s.id === slotId && s.boneId === id)?.id
    }
    selectBone(id, part)
    setDrag(undefined)
    setTool(null)
    setArtError('')
  }

  function switchMode() {
    if (manual) return
    setPlay(null)
    setTool(null)
    setArtError('')
    resetTools()
    setSetup(!setup)
  }

  function applyRig(next: Snapshot) {
    commit(next)
    setPending(undefined)
    const bound = next.project.slots.find(s => s.id === slotId)
    if (bound) select(bound.boneId, bound.id)
  }

  function editRig(edit: RigEdit): TransformResult {
    if (pending || history.current !== snapshot) return 'error'
    setArtError('')
    try {
      const result = previewRig(snapshot, edit)
      if (edit.type === 'bind') setSlotId(edit.id)
      if (result.affected.length) {
        setTool(null)
        resetTools()
        setSetup(true)
        setPending(result)
        return 'draft'
      }
      if (result.next === snapshot) return 'unchanged'
      if (!commit(result.next)) return 'error'
      if (edit.type === 'create') select(result.next.project.bones.at(-1)!.id)
      if (edit.type === 'bind') select(edit.boneId, edit.id)
      return 'committed'
    } catch (e) {
      setArtError(String(e))
      return 'error'
    }
  }

  function restore(next: Snapshot) {
    setPlay(null)
    const clip = next.project.clips.find(c => c.id === clipId) ?? next.project.clips[0]
    setClipId(clip.id)
    setFrame(Math.min(frame, clip.endFrame))
    const bound = next.project.slots.find(s => s.id === slotId)
    const id = bound?.boneId ?? (next.project.bones.some(b => b.id === selected) ? selected : next.project.bones.at(-1)?.id ?? '')
    select(id, bound?.id, next.project)
    file.commit(next)
  }
  const rigDragging = setup && pointerDrag
  const canRestore = !file.installing && !rigDragging
  const undo = canRestore && history.canUndo ? () => restore(history.undo()) : undefined
  const redo = canRestore && history.canRedo ? () => restore(history.redo()) : undefined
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
      selectBone(id, id === selected ? slotId : undefined)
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
    return commit({...snapshot,project:next}) ? current : undefined
  }

  function edit(action: ClipEdit, onError?: (message: string) => void) {
    if (manual) return
    const result = editClip(project, clipId, action)
    if (result.error) {
      const message = conflictMessage(result)
      onError ? onError(message) : setArtError(message)
      return
    }
    if (result.project === project) return clip
    return applyClips(result.project)
  }

  function transform(values?:Partial<Transform>, preview = false): TransformResult {
    if (!values || !canPose) {
      setDrag(undefined)
      return values ? 'error' : 'unchanged'
    }
    const result = editClip(manual ?? project,clipId,{type:'record',frame,boneId:selected,values})
    if (result.error) {
      setArtError(conflictMessage(result))
      return 'error'
    }
    setArtError('')
    if (preview) setDrag({base,pose:sample(result.project,clipId,frame)})
    else if (auto) return applyClips(result.project) ? 'committed' : 'error'
    else setManual(result.project)
    return 'draft'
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
      if (e.defaultPrevented || (e.code === 'Space' && e.target instanceof Element && e.target.closest('button,summary'))) return
      if (file.installing || document.querySelector('dialog[open]') || e.altKey || e.metaKey || e.isComposing ||
          (e.target instanceof Element && e.target.closest('input,textarea,select,details[open] > summary,[contenteditable]'))) return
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
        // Finish the original frame's edit in capture so key drags see the new clip
        // and a manual draft disables seeking before the lane handles pointerdown.
        if (e.target.closest('.timeline .lane')) fieldRef.current?.blur()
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
    <EditorHeader {...{ file, setup, switchMode, undo, redo, view, rigDragging }}
      rename={name => commit({ ...snapshot, project: { ...project, name } })}
      openExport={() => { setPlay(null); setMissing(undefined); setExporting(true) }}>
      {shortcuts}
    </EditorHeader>
    {exporting && <ExportPanel snapshot={snapshot} clipId={setup ? null : stageClip}
      frame={setup || !stageClip ? 0 : frame} close={() => setExporting(false)}
      updateScale={scale => commit({...snapshot,project:{...project,exportSettings:{scale}}})}
      navigate={issue => {
        setExporting(false)
        seek(0)
        resetTools()
        setSetup(!!issue.slotId)
        if (issue.missing) setMissing({id:issue.missing,base:snapshot})
        if (issue.clipId) choose(issue.clipId)
        const target = project.slots.find(s => s.id === issue.slotId)
        if (target) select(target.boneId,target.id)
      }} />}
    {missing?.base === snapshot && !pending && !manual && <MissingPreset id={missing.id} project={project}
      dismiss={() => setMissing(undefined)} apply={(next,slot) => {
        setMissing(undefined)
        resetTools()
        setSetup(!!slot)
        if (!slot) return applyClips(next)
        commit({...snapshot,project:next})
        select(slot.boneId,slot.id)
      }} />}
    {artError && <div role="alert" className="art-error"><span>{artError}</span>
      <button title="닫기" onClick={() => setArtError('')}><X /></button>
    </div>}
    {setup ? <RigPanel {...{snapshot,selected,slotId,select,view,pending,fieldRef}}
      switching={file.switching}
      statusBar={comparison => <StatusBar file={file} clip={comparison ?? clip} zoom={zoom} />}
      edit={editRig} cancel={() => setPending(undefined)} apply={() => pending && applyRig(pending.next)}
      report={setArtError} /> : <>
    <StatusBar {...{ file, clip, zoom }} />
    <PartsPanel key={project.id} {...{ art, selected, select, switchMode }} manual={!!manual} />
    <StageToolbar view={view} canSelect={!manual} painting={!!tool}
      canTransform={canPose && !bone.hidden} canScale={canPose} />
    <Stage {...{ snapshot, pose, selected, frame, art }} clipId={stageClip} guides={tool ? undefined : preview}
      select={manual ? undefined : select} view={view}
      controls={canPose ? {bone,pose:base,preview:values => transform(values,true),change:transform,report:setArtError} : undefined} />
    {bone ? <Inspector key={file.session} {...{project,selected,select,auto,setAuto,canPose,transform,fieldRef}}
      manual={!!manual} installing={file.installing} value={pose.bones[selected].local}
      cancel={() => finishPose(false)} record={() => manual ? finishPose(true)
        : edit({type:'record',frame,boneId:selected,values:base.bones[selected].local})}>
      <CurvePreview interval={keys.interval} reason={keys.reason} disabled={timelineDisabled}
        edit={() => { seek(frame); keys.open('curve') }} />
    </Inspector> : <aside className="right">뼈를 선택하세요.</aside>}
    <Timeline key={'timeline-' + project.id} {...{ project, clip, selected, frame, seek, toggle, select, edit, preview, configure, keys }}
      disabled={timelineDisabled} playing={!!play}>
      <ClipPanel {...{project,clip,choose,edit}} disabled={timelineDisabled} apply={applyClips} />
    </Timeline>
    </>}
  </main>
}
