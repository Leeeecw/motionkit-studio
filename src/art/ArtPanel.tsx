import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from 'react'
import { Brush, Eraser, Ellipsis, Plus, ImageUp, Lasso, Move, X } from 'lucide-react'
import type { Point, Pose } from '../animation/pose'
import type { ArtSlot, Snapshot } from '../project/model'
import { addImage, replaceImage } from './import'
import { brush, lasso, movePart, paintMask, partner, readMask, sourceSize, split } from './mask'
import './art.css'

type Tool = 'lasso' | 'brush' | 'erase' | 'move'
export interface Artwork {
  snapshot: Snapshot
  slot?: ArtSlot
  tool: Tool | null
  radius: number
  setRadius: (radius: number) => void
  choose: (tool: Tool | null) => void
  apply: (next: Snapshot, selected: string) => void
  move: (boneId: string, point: Point) => void
  report: (message: string) => void
  setBusy?: (busy: boolean) => void
  setDragging?: (dragging: boolean) => void
  disabled?: boolean
}

export function ArtPanel({ art }: { art: Artwork }) {
  const { snapshot, slot, tool, radius, choose, apply, report } = art
  const file = useRef<HTMLInputElement>(null)
  const replace = useRef(false)
  const [busy, setBusy] = useState(false)
  const locked = !!art.disabled
  const other = slot && partner(snapshot, slot)
  const editable = slot && !slot.locked && !snapshot.project.bones.find(b => b.id === slot.boneId)?.locked
  useEffect(() => () => art.setBusy?.(false), [])
  async function load(image: File, replacing: boolean) {
    if (art.disabled) return
    setBusy(true)
    art.setBusy?.(true)
    try {
      const next = replacing && slot ? await replaceImage(snapshot, slot.id, image) : await addImage(snapshot, image)
      if (!file.current) return
      choose(null)
      apply(next, replacing && slot ? slot.boneId : next.project.bones.at(-1)!.id)
    } catch (e) {
      report(image.name + ' · ' + String(e))
    } finally {
      setBusy(false)
      art.setBusy?.(false)
    }
  }
  function browse(replacing: boolean) {
    if (art.disabled) return
    replace.current = replacing
    file.current!.click()
  }
  const paste = useEffectEvent((e: ClipboardEvent) => {
    if (busy || art.disabled || document.querySelector('dialog[open]') ||
      (e.target instanceof Element && e.target.closest('input,textarea,[contenteditable]'))) return
    const image = Array.from(e.clipboardData?.files ?? []).find(f => f.type.startsWith('image/'))
    if (!image) return
    e.preventDefault()
    void load(image, false)
  })
  useEffect(() => {
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  },[])
  return <div className="art-tools">
    <input hidden ref={file} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => {
      const image = e.target.files?.[0]
      if (image) void load(image, replace.current)
      e.target.value = ''
    }} />
    <div>
      <button className="art-add" disabled={busy || locked} title="그림 가져오기 · 붙여넣기 (Ctrl+V)" onClick={() => browse(false)}>
        <Plus />{busy ? '읽는 중…' : '파츠 추가'}
      </button>
      <details className="part-actions" onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
      }} onKeyDown={e => {
        if (e.key === 'Escape' && e.currentTarget.open) {
          e.stopPropagation()
          e.currentTarget.open = false
          e.currentTarget.querySelector('summary')?.focus()
        }
      }}>
        <summary aria-label="선택 파츠 작업" title="선택 파츠 작업"><Ellipsis /></summary>
        <div onClick={e => {
          if (e.target instanceof Element && e.target.closest('button')) {
            const menu = e.currentTarget.closest('details')!
            menu.open = false
            menu.querySelector('summary')?.focus()
          }
        }}>
          <strong className="truncate">{slot?.name ?? '파츠를 선택하세요'}</strong>
          <button title="올가미로 파츠 분리" disabled={!editable || locked} aria-pressed={tool === 'lasso'} onClick={() => choose('lasso')}><Lasso />올가미 분리</button>
          <button title="브러시로 영역 추가" disabled={!editable || !other || locked} aria-pressed={tool === 'brush'} onClick={() => choose('brush')}><Brush />브러시 추가</button>
          <button title="지우개로 영역 반환" disabled={!editable || !other || locked} aria-pressed={tool === 'erase'} onClick={() => choose('erase')}><Eraser />지우개 반환</button>
          <button title="파츠 이동" disabled={!editable || locked} aria-pressed={tool === 'move'} onClick={() => choose('move')}><Move />파츠 이동</button>
          <button title="파츠 그림 교체" disabled={busy || !editable || locked} onClick={() => browse(true)}><ImageUp />그림 교체</button>
        </div>
      </details>
    </div>
    {(tool === 'brush' || tool === 'erase') && <label>
      <input type="range" aria-label="브러시 반경" min={1} max={100} value={radius}
        onChange={e => art.setRadius(+e.target.value)} />{radius} px
    </label>}
  </div>
}

const tips = {
  lasso: '분리할 영역을 드래그로 감싸세요',
  brush: '선택 파츠에 추가',
  erase: '상대 파츠에 반환',
  move: '기본 자세 · 선택 파츠를 드래그해 이동하세요',
}

interface OverlayProps {
  art: Artwork
  pose: Pose
  x: number
  y: number
  scale: number
  preview?: (next?: Snapshot) => void
}

export function ArtOverlay({ art, pose, x, y, scale, preview }: OverlayProps) {
  const { tool, slot, radius, snapshot, apply, report } = art
  const [path, setPath] = useState<Point[]>([])
  const [cursor, setCursor] = useState<Point>()
  const drag = useRef<{ pointer: number, points: Point[], start: Point, snapshot: Snapshot } | null>(null)
  const [mask, setMask] = useState<string>()
  const bytes = tool && tool !== 'move' && slot?.maskId && snapshot.masks.get(slot.maskId)
  useEffect(() => {
    if (!bytes) return setMask(undefined)
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
    setMask(url)
    return () => URL.revokeObjectURL(url)
  }, [bytes])
  useEffect(() => {
    drag.current = null
    art.setDragging?.(false)
    setPath([])
    setCursor(undefined)
    preview?.()
  }, [snapshot, slot, tool])
  useEffect(() => () => art.setDragging?.(false), [])
  if (!tool || !slot) return null
  const { width, height } = sourceSize(snapshot, slot)
  const m = pose.bones[slot.boneId].world
  const sx = slot.width / width, sy = slot.height / height
  const tx = x + scale * (m.tx - m.a * slot.px - m.c * slot.py)
  const ty = y + scale * (m.ty - m.b * slot.px - m.d * slot.py)
  const a = scale*m.a*sx, b = scale*m.b*sx, c = scale*m.c*sy, d = scale*m.d*sy
  const paint = tool === 'brush' || tool === 'erase'
  const other = paint && partner(snapshot, slot)
  const color = tool === 'erase' ? '#ff927d' : '#58e4be'

  function cancel() {
    drag.current = null
    art.setDragging?.(false)
    setPath([])
    preview?.()
  }

  function trace(e: PointerEvent<SVGSVGElement>, finish: boolean) {
    const rect = e.currentTarget.getBoundingClientRect()
    const u = e.clientX - rect.left - tx, v = e.clientY - rect.top - ty
    const point = { x: (u*d - v*c)/(a*d - b*c), y: (v*a - u*b)/(a*d - b*c) }
    if (paint) setCursor(point)
    const current = drag.current
    if (!current || current.pointer !== e.pointerId || current.snapshot !== snapshot) return
    if (finish) {
      drag.current = null
      art.setDragging?.(false)
      preview?.()
      setPath([])
    }
    try {
      if (tool === 'move') {
        const moved = movePart(snapshot, slot!.id, pose, {
          x: (e.clientX - current.start.x) / scale, y: (e.clientY - current.start.y) / scale,
        })
        if (!finish) preview?.(moved)
        else if (moved !== snapshot) {
          const { id, x, y } = moved.project.bones.find(b => b.id === slot!.boneId)!
          art.move(id, { x, y })
        }
        return
      }
      const points = current.points
      points.push(point)
      if (!finish) return setPath([...points])
      if (tool === 'lasso') {
        const next = split(snapshot, slot!.id, lasso(width, height, points))
        apply(next, next.project.bones.at(-1)!.id)
        art.choose('move')
      } else {
        const edit = brush(width, height, readMask(snapshot, slot!), points, radius, tool === 'brush')
        apply(paintMask(snapshot, slot!.id, edit), slot!.boneId)
      }
    } catch (e) {
      report(String(e))
    }
  }
  return <>
    <svg className={'art-overlay ' + tool} width="100%" height="100%"
      onPointerDown={e => {
        if (art.disabled || e.button !== 0 || drag.current) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { pointer: e.pointerId, points: [], start: { x: e.clientX, y: e.clientY }, snapshot }
        art.setDragging?.(true)
        trace(e, false)
      }}
      onPointerMove={e => trace(e, false)} onPointerUp={e => trace(e, true)}
      onPointerLeave={() => setCursor(undefined)}
      onPointerCancel={cancel} onLostPointerCapture={cancel}>
      <g transform={`matrix(${a} ${b} ${c} ${d} ${tx} ${ty})`}>
        {mask && tool !== 'move' && <image href={mask} width={width} height={height} opacity={paint ? 0.22 : 0.12} />}
        {tool !== 'move' && <rect width={width} height={height} fill="none" stroke="#b3ffeb88"
          strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        {path.length > 0 && <polyline points={path.map(p => p.x + ',' + p.y).join(' ')}
          fill={paint ? 'none' : color} fillOpacity=".2" stroke={color} strokeOpacity={paint ? .5 : 1}
          strokeLinecap="round" strokeLinejoin="round" strokeWidth={paint ? radius*2 : 2}
          vectorEffect={paint ? undefined : 'non-scaling-stroke'} />}
        {paint && cursor && <circle cx={cursor.x} cy={cursor.y} r={radius} fill="none" stroke={color}
          strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
      </g>
    </svg>
    <div className="art-tip"><span className="truncate">{tips[tool]}{other && ' · ' + other.name}</span>
      <button title="도구 닫기 (Esc)" onClick={() => art.choose(null)}><X /></button>
    </div>
  </>
}
