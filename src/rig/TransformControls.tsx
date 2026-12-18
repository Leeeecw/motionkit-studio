import { useEffect, useEffectEvent, useRef, type PointerEvent } from 'react'
import type { Pose, Point } from '../animation/pose'
import type { Bone, Channel, Transform } from '../project/model'
import { dragTransform } from './edit'

export type TransformChange = (values: Partial<Transform>) => void

export function TransformFields({ value, disabled, change, pivot }: {
  value: Transform, disabled: boolean, change: TransformChange, pivot?: boolean
}) {
  function field(channel: Channel, label: string) {
    const n = +value[channel].toFixed(5)
    function apply(el: HTMLInputElement) {
      const number = el.valueAsNumber
      el.value = String(n)
      if (number !== n) change({ [channel]: number })
    }
    return <label>{label}
      <input type="number" step={channel.startsWith('s') ? 0.01 : 1} disabled={disabled}
        aria-label={label} data-channel={channel} key={n} defaultValue={n} onBlur={e => apply(e.currentTarget)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') apply(e.currentTarget)
          if (e.key === 'Escape') e.currentTarget.value = String(n)
        }} />
    </label>
  }
  return <div className="rig-fields">
    {field('x', pivot ? '중심 X' : '위치 X')}{field('y', pivot ? '중심 Y' : '위치 Y')}
    {!pivot && <>{field('sx', '크기 X')}{field('sy', '크기 Y')}{field('r', '회전 °')}</>}
  </div>
}

export interface Manipulator {
  bone: Bone
  pose: Pose // fixed gesture origin, independent of the live preview
  pivot?: boolean
  preview: (values?: Partial<Transform>) => void
  change: TransformChange
  report: (message: string) => void
}

export function Handles({ controls, x, y, scale, pose, tool }: {
  tool: 'select' | 'move' | 'rotate'
  controls: Manipulator, pose: Pose, x: number, y: number, scale: number
}) {
  const { bone, preview, change, pivot } = controls
  const drag = useRef<{ pointer: number, start: Point, mode: 'move' | 'rotate', pose: Pose } | null>(null)
  const world = pose.bones[bone.id].world
  const cx = x + world.tx * scale, cy = y + world.ty * scale
  const angle = Math.atan2(world.b, world.a)
  const rx = cx + Math.cos(angle)*48, ry = cy + Math.sin(angle)*48
  function point(e: PointerEvent<SVGCircleElement>) {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    return { x: (e.clientX - box.left - x)/scale, y: (e.clientY - box.top - y)/scale }
  }
  function start(e: PointerEvent<SVGCircleElement>, mode: 'move' | 'rotate') {
    e.stopPropagation()
    if (e.button !== 0 || drag.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointer: e.pointerId, start: point(e), mode, pose: controls.pose }
  }
  function cancel() {
    if (!drag.current) return
    drag.current = null
    preview()
  }
  const onBlur = useEffectEvent(cancel)
  useEffect(() => {
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])
  function trace(e: PointerEvent<SVGCircleElement>, finish = false) {
    const current = drag.current
    if (!current || current.pointer !== e.pointerId) return
    if (current.pose !== controls.pose) return cancel()
    if (finish) cancel()
    const end = point(e)
    if (end.x === current.start.x && end.y === current.start.y) return preview()
    try {
      const values = dragTransform(bone, current.pose, current.mode, current.start, end)
      if (finish) change(values)
      else preview(values)
    } catch (error) {
      cancel()
      controls.report(String(error))
    }
  }
  const events = {
    onPointerMove: (e: PointerEvent<SVGCircleElement>) => trace(e),
    onPointerUp: (e: PointerEvent<SVGCircleElement>) => trace(e,true),
    onPointerCancel: cancel, onLostPointerCapture: cancel,
  }
  if (bone.hidden || bone.locked) return null
  return <g className="rig-handles">
    {!pivot && tool !== 'move' && <>
      <line x1={cx} y1={cy} x2={rx} y2={ry} />
      <circle className="rotate" cx={rx} cy={ry} r={8} {...events} onPointerDown={e => start(e,'rotate')}>
        <title>회전</title>
      </circle>
    </>}
    {tool !== 'rotate' && <circle cx={cx} cy={cy} r={9} {...events} onPointerDown={e => start(e,'move')}>
      <title>{pivot ? '중심점 이동' : '뼈 이동'}</title>
    </circle>}
  </g>
}
