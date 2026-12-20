import { useEffect, useEffectEvent, useImperativeHandle, useRef, type PointerEvent, type Ref } from 'react'
import { flushSync } from 'react-dom'
import type { Pose, Point } from '../animation/pose'
import type { Bone, Channel, Transform } from '../project/model'
import { dragTransform } from './edit'

export type TransformChange = (values: Partial<Transform>) => void
export type TransformResult = 'unchanged' | 'committed' | 'draft' | 'error'
export interface TransformEditor {
  apply(): TransformResult
  blur(): void
  discardInvalid(): void
}

export function TransformFields({ ref, value, disabled, change, pivot }: {
  ref: Ref<TransformEditor>, value: Transform, disabled: boolean, pivot?: boolean
  change: (values: Partial<Transform>) => TransformResult
}) {
  const fields = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  // Blur and Save can share a render. After it, the document's draft guard takes over.
  let startedDraft = false
  function focused() {
    const el = document.activeElement
    return el instanceof HTMLInputElement && fields.current?.contains(el) ? el : undefined
  }
  function displayed(channel: Channel) {
    const rounded = +value[channel].toFixed(5)
    return channel.startsWith('s') && rounded === 0 ? value[channel] : rounded
  }
  function clearError(el: HTMLInputElement) {
    el.setCustomValidity('')
    el.removeAttribute('aria-invalid')
  }
  function apply(el: HTMLInputElement, blur = false): TransformResult {
    const channel = el.dataset.channel as Channel
    const number = el.valueAsNumber
    const n = displayed(channel)
    function reject(message: string): TransformResult {
      el.setCustomValidity(message)
      el.setAttribute('aria-invalid', 'true')
      if (!blur) el.reportValidity()
      return 'error'
    }
    if (composing.current) return reject('조합을 마친 후 입력값을 확인하세요.')
    if (!el.value || !Number.isFinite(number)) return reject('유효한 숫자를 입력하세요.')
    if (channel.startsWith('s') && number <= 0) return reject('크기는 0보다 커야 합니다.')
    clearError(el)
    if (number === n) return 'unchanged'
    const result = change({ [channel]: number })
    if (result === 'error') return reject('변경을 적용할 수 없습니다.')
    if (result === 'draft') startedDraft = true
    // A dialog may blur the old input before React mounts the new value.
    el.value = String(n)
    return result
  }
  useImperativeHandle(ref, () => ({
    blur() {
      const el = focused()
      if (el) flushSync(() => el.blur())
    },
    discardInvalid() {
      // A new frame or clip can reuse an input with the same displayed value.
      fields.current?.querySelectorAll<HTMLInputElement>('input[aria-invalid="true"]').forEach(el => {
        clearError(el)
        el.value = el.defaultValue
      })
    },
    apply() {
      if (startedDraft) return 'draft'
      // Pointer focus moves to the toolbar or file menu before its click fires.
      const el = focused()
      const invalid = fields.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
      if (invalid && invalid !== el) {
        invalid.reportValidity()
        return 'error'
      }
      return el ? apply(el) : 'unchanged'
    },
  }))
  function field(channel: Channel, label: string) {
    const n = displayed(channel)
    return <label>{label}
      <input type="number" step={channel.startsWith('s') ? 0.01 : 1} disabled={disabled}
        aria-label={label} data-channel={channel} key={n + ':' + disabled} defaultValue={n}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onInput={e => clearError(e.currentTarget)} onBlur={e => apply(e.currentTarget, true)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || composing.current) return
          if (e.key === 'Enter') apply(e.currentTarget)
          if (e.key === 'Escape') {
            clearError(e.currentTarget)
            e.currentTarget.value = String(n)
          }
        }} />
    </label>
  }
  return <div ref={fields} className="rig-fields">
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
