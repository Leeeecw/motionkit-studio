import { useEffect, useMemo, useRef, useState, type HTMLAttributes } from 'react'
import { ArrowDown, ArrowUp, Layers3, Lock, Trash2 } from 'lucide-react'
import { orderAt } from '../animation/slotOrder'
import type { Clip, Project } from '../project/model'
import { conflictMessage } from './ClipPanel'
import { editClip, type ClipEdit } from './edit'

interface Props {
  project: Project, clip: Clip, frame: number, disabled: boolean
  seek: (n: number) => void, edit: (action: ClipEdit) => Clip | undefined
  handlers: HTMLAttributes<HTMLDivElement>, left: (n: number) => string
}

function OrderEditor({ project, clip, frame, seek, edit, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const baseIds = useMemo(() => project.slots.map(s => s.id), [project.slots])
  const byId = useMemo(() => new Map(project.slots.map(s => [s.id, s])), [project.slots])
  const [draft, setDraft] = useState(() => orderAt(baseIds, clip.drawOrder ?? [], frame).reverse())
  const [target, setTarget] = useState(String(frame))
  const [error, setError] = useState('')
  const existing = clip.drawOrder?.some(k => k.frame === frame)

  function move(index: number, delta: -1 | 1) {
    const swap = index + delta
    if (swap < 0 || swap >= draft.length) return
    const next = [...draft]
    ;[next[index], next[swap]] = [next[swap], next[index]]
    setError('')
    setDraft(next)
  }

  return <dialog className="recovery clip-dialog motion-dialog" ref={dialog} onCancel={close}>
    <form onSubmit={e => {
      e.preventDefault()
      if (edit({ type: 'setOrder', frame, ids: [...draft].reverse() })) close()
    }}>
      <h2><Layers3 />순서 편집 · {frame}프레임</h2>
      {project.version === 1 && <p className="order-warning">
        순서 키를 저장하면 구버전에서 열 수 없습니다. 원본을 유지하려면 다른 이름으로 저장하세요.
      </p>}
      <div className="order-header"><small>앞 → 뒤</small></div>
      <div className="order-list">
        {draft.map((id, i) => {
          const slot = byId.get(id)
          if (!slot) return null
          return <div className="order-row" key={id}>
            <span className="truncate">{slot.name}</span>
            {slot.excluded && <small>제외</small>}
            {slot.locked && <Lock />}
            <button type="button" title={slot.name + ' 앞으로'} aria-label={slot.name + ' 앞으로'}
              disabled={slot.locked || i === 0} onClick={() => move(i, -1)}><ArrowUp />앞으로</button>
            <button type="button" title={slot.name + ' 뒤로'} aria-label={slot.name + ' 뒤로'}
              disabled={slot.locked || i === draft.length - 1} onClick={() => move(i, 1)}><ArrowDown />뒤로</button>
          </div>
        })}
      </div>
      {existing && <div className="order-existing">
        <label>이동 프레임<input type="number" aria-label="이동 프레임" min={0} max={clip.endFrame}
          value={target} onChange={e => { setError(''); setTarget(e.target.value) }} /></label>
        <button type="button" title="순서 키 이동" onClick={() => {
          const to = target === '' ? NaN : Number(target)
          const ids = [...draft].reverse()
          const check = editClip(project, clip.id, { type: 'moveOrder', from: frame, frame: to, ids })
          if (check.error) {
            setError(conflictMessage(check))
            return
          }
          setError('')
          if (check.project === project || edit({ type: 'moveOrder', from: frame, frame: to, ids })) {
            seek(to)
            close()
          }
        }}>이동</button>
        <button type="button" title="순서 키 삭제" onClick={() => {
          if (edit({ type: 'removeOrder', frame })) close()
        }}><Trash2 />삭제</button>
      </div>}
      {error && <div role="alert">{error}</div>}
      <div className="clip-actions">
        <button type="button" title="기본 순서" onClick={() => { setError(''); setDraft([...baseIds].reverse()) }}>기본 순서</button>
        <span className="grow" />
        <button type="button" title="순서 편집 취소" onClick={close}>취소</button>
        <button type="submit" title="순서 기록">기록</button>
      </div>
    </form>
  </dialog>
}

export function OrderLane(props: Props) {
  const { clip, frame, seek, disabled, left, handlers } = props
  const [openFrame, setOpenFrame] = useState<number>()
  const keys = clip.drawOrder ?? []
  return <>
    <div className="track order-track" data-track="그리기 순서">
      <button title="그리기 순서 추가와 편집" disabled={disabled} onClick={() => { seek(frame); setOpenFrame(frame) }}>
        <Layers3 />그리기 순서<small>＋ 편집</small>
      </button>
      <div className="lane" {...handlers}>
        {keys.map(key => <button key={key.frame} data-frame={key.frame}
          title={'그리기 순서 · ' + key.frame + '프레임'}
          disabled={disabled} className="order-mark"
          style={{ left: left(key.frame) }}
          onPointerDown={e => e.stopPropagation()}
          onClick={() => seek(key.frame)} />)}
        <b className="cursor" style={{ left: left(frame) }} />
      </div>
    </div>
    {openFrame !== undefined && <OrderEditor {...props} frame={openFrame} close={() => setOpenFrame(undefined)} />}
  </>
}
