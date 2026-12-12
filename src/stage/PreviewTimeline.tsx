import { useMemo, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Diamond, Pause, Play, SkipBack, SkipForward, Timer } from 'lucide-react'
import { FPS, type Clip, type Project } from '../project/model'

interface Props {
  project: Project
  clip: Clip
  selected: string
  select: (id: string) => void
  frame: number
  seek: (frame: number) => void
  playing: boolean
  toggle: () => void
}

export function PreviewTimeline({ project, clip, selected, select, frame, seek, playing, toggle }: Props) {
  const rows = useMemo(() => {
    const byBone = new Map<string, Set<number>>()
    for (const [name, keys] of Object.entries(clip.tracks)) {
      const id = name.slice(0, name.lastIndexOf('.'))
      if (!byBone.has(id)) byBone.set(id, new Set())
      for (const key of keys) byBone.get(id)!.add(key.frame)
    }
    return Array.from(byBone, ([id, frames]) =>
      ({ id, frames: [...frames], name: project.bones.find(b => b.id === id)?.name }))
  }, [project.bones, clip.tracks])

  const end = clip.endFrame
  const left = (key: number) => (100 * key / end) + '%'
  const step = [1, 2, 5, 10, 20, 30, 60].find(s => end <= s * 12) ?? 60
  const ticks = [0]
  while (ticks[ticks.length - 1] + step * 1.5 <= end) ticks.push(ticks[ticks.length - 1] + step)
  ticks.push(end)

  function scrub(e: PointerEvent<HTMLDivElement>) {
    const { left, width } = e.currentTarget.getBoundingClientRect()
    seek(Math.round((e.clientX - left) / width * end))
  }
  const handlers = {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      e.currentTarget.setPointerCapture(e.pointerId)
      scrub(e)
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e)
    },
  }

  return <section className="timeline" aria-label="타임라인">
    <div className="transport">
      <h2><Timer /><span className="truncate">{clip.name}</span></h2>
      <button title="처음으로 (Home)" onClick={() => seek(0)}><SkipBack /></button>
      <button title="이전 프레임 (←)" onClick={() => seek(frame - 1)}><ChevronLeft /></button>
      <button className="play" title={playing ? '일시 정지 (Space)' : '재생 (Space)'} onClick={toggle}>
        {playing ? <Pause /> : <Play />}
      </button>
      <button title="다음 프레임 (→)" onClick={() => seek(frame + 1)}><ChevronRight /></button>
      <button title="끝으로 (End)" onClick={() => seek(end)}><SkipForward /></button>
      <span className="divider" />
      <span className="readout number"><b>{frame}</b> / {end} 프레임</span>
      <span className="grow" />
      <span className="number">{(frame / FPS).toFixed(2)}초 &nbsp; / &nbsp; {(end / FPS).toFixed(2)}초</span>
      <span className="divider" /><span>{FPS} fps</span>
    </div>
    <div className="tracks grow">
      <div className="track ruler">
        <strong>타임라인</strong>
        <div className="lane" {...handlers}>
          {ticks.map(t => <span key={t} style={{ left: left(t) }}>{t}</span>)}
          <b style={{ left: left(frame) }}>{frame}</b>
        </div>
      </div>
      {rows.map(row => <div className="track" key={row.id}>
        <button aria-pressed={selected === row.id} onClick={() => select(row.id)}>
          <Diamond /><span className="truncate">{row.name}</span>
        </button>
        <div className="lane" {...handlers} onPointerDown={e => {
          select(row.id)
          handlers.onPointerDown(e)
        }}>
          {ticks.map(t => <i key={t} style={{ left: left(t) }} />)}
          {row.frames.map(t => <span key={t} className="key" style={{ left: left(t) }} />)}
          <b className="cursor" style={{ left: left(frame) }} />
        </div>
      </div>)}
    </div>
  </section>
}
