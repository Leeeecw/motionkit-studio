import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  ClipboardPaste, Copy, Bone, Ellipsis, Lock, Pause, Play, Repeat1, SkipBack, SkipForward, Trash2, Spline, Repeat2 } from 'lucide-react'
import { FPS, type Clip, type Project } from '../project/model'
import { channels, copyKeys, trackBone, type ClipEdit, type CopiedKey, type KeyRef } from './edit'
import './timeline.css'
import './motion.css'
import type { Preview } from '../animation/playback'
import { PreviewPanel } from './PreviewPanel'
import { CurvePanel } from './CurvePanel'
import { EventLane } from './EventLane'
import { OrderLane } from './OrderLane'

interface Props {
  children: ReactNode
  keys: ReturnType<typeof useKeySelection>
  preview:Preview
  configure:(options:Preview)=>void
  project: Project
  clip: Clip
  selected: string
  select: (id: string) => void
  frame: number
  seek: (frame: number) => void
  playing: boolean
  toggle: () => void
  disabled: boolean
  edit: (action: ClipEdit, onError?: (message: string) => void) => Clip | undefined
}

const labels = {x:'위치 X',y:'위치 Y',r:'회전',sx:'크기 X',sy:'크기 Y'}
const same = (a:KeyRef,b:KeyRef) => a.track === b.track && a.frame === b.frame

export function useKeySelection(project:Project, clip:Clip, selected:string, setup:boolean) {
  const [picked,pick] = useState<{clip:Clip, keys:KeyRef[]}>()
  const [panel,open] = useState<'curve'|'preview'>()
  const [single,filter] = useState(false)
  if (setup && single) filter(false)
  if (picked && (setup || picked.clip !== clip || (single && picked.keys.some(k => trackBone(k.track) !== selected)))) {
    pick(undefined)
    open(undefined)
  }
  const selection = picked?.keys ?? []
  const rows = useMemo(() => project.bones.flatMap(bone => channels.flatMap(channel => {
    const track = bone.id + '.' + channel
    const keys = clip.tracks[track] ?? []
    if (bone.id !== selected && (single || !keys.length)) return []
    return [{bone,track,channel,keys}]
  })), [project.bones,clip,selected,single])
  const key = selection.length === 1 ? selection[0] : undefined
  const row = rows.find(r => r.track === key?.track)
  const start = row?.keys.find(k => k.frame === key?.frame)
  const finish = start && row?.keys.find(k => k.frame > start.frame)
  const reason = selection.length > 1 ? '키를 하나만 선택하세요.'
    : !row || !start ? '시작 키를 선택하세요.'
    : row.bone.locked ? '잠긴 뼈의 키입니다.'
    : !finish ? '마지막 키에는 다음 구간이 없습니다.' : ''
  const interval = row && start && finish && !reason ? {
    initial:start.curve, scale:row.channel.startsWith('s'),
    title:row.bone.name+' · '+labels[row.channel]+' · '+start.frame+' → '+finish.frame+'프레임',
  } : undefined
  return {selection,pick,single,filter,rows,key,interval,reason,panel,open}
}

function KeyCommands({children,disabled}:{children:ReactNode,disabled:boolean}) {
  const [expanded,setExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  function dismiss() {
    if (!expanded) return
    setExpanded(false)
    trigger.current?.focus()
  }
  return <div className="key-commands"
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false) }}
    onKeyDown={e => { if (e.key === 'Escape') dismiss() }}>
    <button ref={trigger} className="key-more" title="키 편집 더보기" aria-label="키 편집 더보기"
      disabled={disabled} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><Ellipsis /></button>
    <div className="key-actions" onClick={dismiss}>{children}</div>
  </div>
}

export function Timeline({project,clip,selected,select,frame,seek,playing,toggle,disabled,edit,preview:options,configure,keys,children}: Props) {
  const {selection,pick,single,filter,rows,key,interval,panel,open} = keys
  const [clipboard,copy] = useState<CopiedKey[]>([])
  const [offset,preview] = useState(0)
  const drag = useRef<{start:number, width:number, keys:KeyRef[], clip:Clip} | undefined>(undefined)
  const dragged = useRef(false)
  const tracks = useRef<HTMLDivElement>(null)
  const lastBone = useRef(selected)
  useLayoutEffect(() => {
    if (lastBone.current === selected) return
    lastBone.current = selected
    tracks.current?.querySelector('.track[data-track] > button[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  }, [selected])
  function selectInTrack(id:string) {
    // Keep the pointer over the clicked channel during key drags and range selection.
    lastBone.current = id
    select(id)
  }
  const end = clip.endFrame
  const left = (t:number) => (100 * t / end) + '%'
  const step = [1,2,5,10,20,30,60].find(s => end <= s * 12) ?? Math.ceil(end/12)
  const ticks = [0]
  while (ticks[ticks.length - 1] + step * 1.5 <= end) ticks.push(ticks[ticks.length - 1] + step)
  ticks.push(end)
  const grid = ticks.map(t => <i key={t} style={{left:left(t)}} />)
  // Reserve at least 28px around the playhead even on the narrowest lane.
  const visibleLabels = ticks.filter(t => Math.abs(t-frame) > end * 0.04)
  const times = useMemo(() => [...new Set([
    ...rows.flatMap(row => row.keys.map(k => k.frame)),
    ...(clip.drawOrder ?? []).map(k => k.frame),
  ])].sort((a,b) => a-b), [rows, clip.drawOrder])
  const prev = times.findLast(t => t < frame)
  const next = times.find(t => t > frame)

  function seekOutsideTransform(frame: number): void {
    pick(undefined)
    seek(frame)
  }

  function scrub(e:PointerEvent<HTMLDivElement>) {
    const {left,width} = e.currentTarget.getBoundingClientRect()
    if (width) seek(Math.round((e.clientX-left) / width * end))
  }
  const handlers = {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (disabled || e.button !== 0) return
      pick(undefined)
      e.currentTarget.setPointerCapture(e.pointerId)
      scrub(e)
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e)
    },
  }

  function choose(e:MouseEvent, key:KeyRef) {
    if (dragged.current && e.detail) return
    let keys = [key]
    const anchor = selection[0]
    if (e.shiftKey && anchor) {
      const a = rows.findIndex(r => r.track === anchor.track)
      const b = rows.findIndex(r => r.track === key.track)
      const range = rows.slice(Math.min(a,b), Math.max(a,b)+1)
      keys = [anchor]
      for (const row of range) for (const {frame} of row.keys) {
        const ref = {track:row.track,frame}
        if (frame >= Math.min(anchor.frame,key.frame) && frame <= Math.max(anchor.frame,key.frame) &&
            !same(ref,anchor)) keys.push(ref)
      }
    } else if (e.ctrlKey) {
      keys = selection.some(k => same(k,key)) ? selection.filter(k => !same(k,key)) : [...selection,key]
    }
    selectInTrack(trackBone(keys.length === 1 ? keys[0].track : key.track))
    pick({clip,keys})
    seek(key.frame)
  }

  function move(delta:number, keys = selection) {
    if (!delta) return
    const updated = edit({type:'move', selection:keys, delta})
    if (updated) {
      pick({clip:updated,keys:keys.map(k => ({track:k.track,frame:k.frame+delta}))})
      seek(frame+delta)
    }
  }
  function paste() {
    const updated = edit({type:'paste',keys:clipboard,frame})
    if (updated) {
      if (clipboard.some(k => trackBone(k.track) !== selected)) filter(false)
      if (clipboard.length === 1) select(trackBone(clipboard[0].track))
      const first = Math.min(...clipboard.map(k => k.frame))
      pick({clip:updated, keys:clipboard.map(k => ({track:k.track, frame:k.frame-first+frame}))})
    }
  }
  function cancel() {
    drag.current = undefined
    preview(0)
  }
  function trace(e:PointerEvent, finish:boolean) {
    const current = drag.current
    if (!current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    if (current.clip !== clip || disabled) return cancel()
    const delta = Math.round((e.clientX-current.start)/current.width * end)
    if (!finish) return preview(delta)
    cancel()
    dragged.current = !!delta
    move(delta,current.keys)
  }

  return <section className="timeline" aria-label="타임라인">
    <div className="transport key-tools">
      {children}
      <button title="처음으로 (Home)" disabled={disabled} onClick={() => seek(0)}><SkipBack /></button>
      <button title="이전 키" disabled={disabled || prev === undefined} onClick={() => seek(prev!)}><ChevronsLeft /></button>
      <button title="이전 프레임 (←)" disabled={disabled} onClick={() => seek(frame-1)}><ChevronLeft /></button>
      <button className="play" title={playing ? '일시 정지 (Space)' : '재생 (Space)'} disabled={disabled} onClick={toggle}>
        {playing ? <Pause /> : <Play />}
      </button>
      <button title="다음 프레임 (→)" disabled={disabled} onClick={() => seek(frame+1)}><ChevronRight /></button>
      <button title="다음 키" disabled={disabled || next === undefined} onClick={() => seek(next!)}><ChevronsRight /></button>
      <button title="끝으로 (End)" disabled={disabled} onClick={() => seek(end)}><SkipForward /></button>
      <span className="readout number"><b>{frame}</b> / {end}</span>
      <span>{FPS} FPS</span>
      <span className="number key-time">{(frame/FPS).toFixed(2)} / {(end/FPS).toFixed(2)}초</span>
      <select className="speed" aria-label="재생 속도" title="재생 속도" disabled={disabled} value={options.speed}
        onChange={e => configure({...options,speed:+e.target.value})}>
        {[0.25,0.5,1,2].map(n => <option value={n} key={n}>{n}×</option>)}
      </select>
      <button title="반복과 표시 · 자세 겹치기, 바닥선, 발 위치" disabled={disabled}
        aria-pressed={options.start > 0 || options.end < end || options.previous || options.next || options.ground || options.feet}
        onClick={() => { seek(frame); open('preview') }}><Repeat2 />반복·표시</button>
      <span className="grow" />
      <span className="key-count">{offset ? (offset>0 ? '+' : '') + offset + ' f' : selection.length + '개'}</span>
      <button title="선택 키 왼쪽으로 한 프레임" disabled={disabled || !selection.length} onClick={() => move(-1)}><ArrowLeft /></button>
      <button title="선택 키 오른쪽으로 한 프레임" disabled={disabled || !selection.length} onClick={() => move(1)}><ArrowRight /></button>
      <button title="선택 키 삭제" disabled={disabled || !selection.length} onClick={() => edit({type:'delete',selection})}><Trash2 />키 삭제</button>
      <button title="곡선 편집 · 다음 키가 있는 시작 키 하나 선택" disabled={disabled || !interval}
        onClick={() => { seek(frame); open('curve') }}><Spline />곡선 편집</button>
      <KeyCommands disabled={disabled}>
        <button title="키 복사" disabled={disabled || !selection.length} onClick={() => copy(copyKeys(clip,selection))}><Copy /><span>키 복사</span></button>
        <button title="키 붙여넣기 · 현재 프레임" disabled={disabled || !clipboard.length} onClick={paste}><ClipboardPaste /><span>키 붙여넣기</span></button>
        <button title="첫 자세를 마지막에 복사" disabled={disabled || (!Object.keys(clip.tracks).length && !clip.drawOrder?.length)}
          onClick={() => edit({type:'loop'})}><Repeat1 />첫 자세</button>
      </KeyCommands>
    </div>
    {panel === 'preview' && <PreviewPanel project={project} preview={options} endFrame={end}
      apply={configure} close={() => open(undefined)} />}
    {panel === 'curve' && key && interval && <CurvePanel {...interval} close={() => open(undefined)} apply={curve => {
        const updated = edit({type:'curve',...key,curve})
        if (updated) pick({clip:updated,keys:[key]})
        open(undefined)
      }} />}
    <div className="tracks grow" ref={tracks} key={clip.id}>
      <div className="track ruler">
        <button title="선택한 뼈의 트랙만 보기" aria-pressed={single} disabled={disabled}
          onClick={() => { filter(!single); pick(undefined) }}>
          {single ? '선택한 뼈' : '전체 트랙'}<small>Shift 범위 선택</small>
        </button>
        <div className="lane" {...handlers}>
          {(options.start > 0 || options.end < end) && <i className="loop-region"
            style={{left:left(options.start),width:left(options.end-options.start)}} />}
          {visibleLabels.map(t => <span key={t} style={{left:left(t)}}>{t}</span>)}
          <b style={{left:left(frame)}}>{frame}</b>
        </div>
      </div>
      <EventLane {...{project,clip,frame,select,edit,disabled,left,handlers,grid}} seek={seekOutsideTransform} />
      <OrderLane {...{project,clip,frame,edit,disabled,left,handlers,grid}} seek={seekOutsideTransform} />
      {rows.map(({track,bone,channel,keys}) => <div className="track" key={track} data-track={track}>
        <button aria-pressed={selected === bone.id} disabled={disabled} onClick={() => {pick(undefined);selectInTrack(bone.id)}}>
          {bone.locked ? <Lock /> : <Bone />}<span className="truncate">{bone.name}</span><small>{labels[channel]}</small>
        </button>
        <div className="lane" {...handlers}>
          {grid}
          {keys.map(({frame:t}) => {
            const key = {track,frame:t}
            const active = selection.some(k => same(k,key))
            return <button key={t} data-frame={t} title={bone.name + ' · ' + labels[channel] + ' · ' + t + '프레임'}
              disabled={disabled} className="key-dot" aria-pressed={active}
              style={{left:left(t + (active ? offset : 0))}}
              onClick={e => choose(e,key)}
              onPointerDown={e => {
                e.stopPropagation()
                dragged.current = false
                if (e.button !== 0 || e.ctrlKey || e.shiftKey || disabled) return
                const width = e.currentTarget.parentElement!.getBoundingClientRect().width
                if (!width) return
                if (!active) choose(e,key)
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = {start:e.clientX,width,keys:active ? selection : [key],clip}
              }}
              onPointerMove={e => trace(e,false)} onPointerUp={e => trace(e,true)}
              onPointerCancel={cancel} onLostPointerCapture={cancel} />
          })}
          <b className="cursor" style={{left:left(frame)}} />
        </div>
      </div>)}
    </div>
  </section>
}
