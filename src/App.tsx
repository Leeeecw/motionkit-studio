import { useEffect, useMemo, useState } from 'react'
import { Clapperboard, Film, Keyboard, Layers3, Scan, Search, Sparkles } from 'lucide-react'
import { sample, type Pose } from './animation/pose'
import { FileControls, useDocument } from './project/useDocument'
import { FPS, type Project, type Snapshot } from './project/model'
import { Stage } from './stage/Stage'
import { loopFrame } from './stage/preview'
import { PreviewTimeline } from './stage/PreviewTimeline'

function Parts({ snapshot, selected, select }: {
  snapshot: Snapshot, selected: string, select: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [urls, setUrls] = useState(new Map<string, string>())
  const parts = snapshot.project.slots.filter(s => s.kind === 'art').reverse()
  useEffect(() => {
    const next = new Map<string, string>()
    for (const [id, bytes] of snapshot.assets) {
      next.set(id, URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' })))
    }
    setUrls(next)
    return () => { for (const url of next.values()) URL.revokeObjectURL(url) }
  }, [snapshot.assets])

  const filtered = parts.filter(s => s.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <aside className="parts">
    <div className="bar"><h2><Layers3 />파츠</h2><span className="count">{parts.length}</span></div>
    <label className="search"><Search /><input placeholder="파츠 검색" type="search" value={query}
      onChange={e => setQuery(e.target.value)} /></label>
    <div className="list grow">
      {filtered.map(slot => <button key={slot.id} aria-pressed={selected === slot.boneId}
        onClick={() => select(slot.boneId)}>
        <span className="thumbnail"><img alt="" src={urls.get(slot.assetId)} /></span>
        <span className="truncate">{slot.name}</span>
      </button>)}
      {!filtered.length && <p>{parts.length ? '검색 결과가 없습니다.' : '그림이 없습니다.'}</p>}
    </div>
  </aside>
}

function Inspector({ project, pose, selected }: { project: Project, pose: Pose, selected: string }) {
  const bone = project.bones.find(b => b.id === selected)
  if (!bone) return null
  const { x, y, r } = pose.bones[selected].local
  return <section className="inspector">
    <h2><Scan /><span className="truncate">{bone.name}</span><small>로컬 좌표</small></h2>
    <div className="properties">
      <span>X <b>{+x.toFixed(1)}</b></span><span>Y <b>{+y.toFixed(1)}</b></span>
      <span>회전 <b>{+r.toFixed(1)}°</b></span>
    </div>
  </section>
}

function Shortcuts() {
  return <details className="shortcuts" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
  }} onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}>
    <summary title="조작 방법"><Keyboard />조작 방법</summary>
    <div>
      <p>새 프로젝트 · 열기 <kbd>Ctrl+N · Ctrl+O</kbd></p>
      <p>저장 <kbd>Ctrl+S</kbd></p>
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
  const file = useDocument(next => {
    setSelected(next.project.bones.find(b => b.id === 'head')?.id ?? next.project.bones[0]?.id ?? '')
    setClipId(next.project.clips[0].id)
    setPlay(null)
    setFrame(0)
  })
  const { snapshot, commit } = file
  const { project } = snapshot
  const [selected, setSelected] = useState('head')
  const [clipId, setClipId] = useState(project.clips[0].id)
  const clip = project.clips.find(c => c.id === clipId)!
  const [frame, setFrame] = useState(0)
  const [play, setPlay] = useState<{ from: number, start: number } | null>(null)
  const pose = useMemo(() => sample(project, clipId, frame), [project, clipId, frame])

  function seek(next: number) {
    setPlay(null)
    setFrame(Math.max(0, Math.min(clip.endFrame, next)))
  }

  function choose(id: string) {
    seek(0)
    setClipId(id)
  }

  function toggle() {
    setPlay(play ? null : { from: frame, start: performance.now() })
  }

  useEffect(() => {
    if (!play) return
    let request: number
    const tick = (time: number) => {
      const elapsed = Math.max(0, time - play.start) / 1000
      setFrame(loopFrame(elapsed, play.from, clip.endFrame))
      request = requestAnimationFrame(tick)
    }
    request = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(request)
  }, [play, clip.endFrame])

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey || e.isComposing ||
          (e.target instanceof Element && e.target.closest('input,textarea,select,summary,[contenteditable]'))) return
      switch (e.code) {
        case 'Space': if (!e.repeat) toggle(); break
        case 'ArrowRight': seek(frame + 1); break
        case 'ArrowLeft': seek(frame - 1); break
        case 'Home': seek(0); break
        case 'End': seek(clip.endFrame); break
        default: return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })

  return <main className="editor">
    <header>
      <h1><img src="/mark.svg" alt="" />MotionKit <span>Studio</span></h1>
      <span className="divider" />
      <input className="project-name truncate" aria-label="프로젝트 이름" placeholder="프로젝트 이름"
        title={file.path ?? '프로젝트 이름 변경'} value={project.name}
        onChange={e => commit({ ...snapshot, project: { ...project, name: e.target.value } })}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      <FileControls file={file} />
      <Shortcuts />
    </header>
    <Parts key={project.id} snapshot={snapshot} selected={selected} select={setSelected} />
    <Stage snapshot={snapshot} pose={pose} clipId={clipId} selected={selected} />
    <aside className="right">
      <div className="bar"><h2><Clapperboard />동작</h2><span className="count">{project.clips.length}</span></div>
      <div className="list clips grow">
        {project.clips.map(c => <button key={c.id} aria-pressed={c === clip} onClick={() => choose(c.id)}>
          {c === clip ? <Sparkles /> : <Film />}
          <span className="truncate">{c.name}</span>
          <small>{(c.endFrame / FPS).toFixed(2)}초</small>
        </button>)}
      </div>
      <Inspector project={project} pose={pose} selected={selected} />
    </aside>
    <PreviewTimeline {...{ project, clip, selected, frame, seek, toggle }} select={setSelected} playing={!!play} />
  </main>
}
