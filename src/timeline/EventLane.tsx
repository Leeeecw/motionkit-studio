import { useModal } from '../ui/useModal'
import { useState, type HTMLAttributes } from 'react'
import { Crosshair, Flag, Sparkles, Trash2 } from 'lucide-react'
import { effectSpans, eventLabels, orderedEvents } from '../animation/events'
import { frames } from '../animation/playback'
import { FPS, type Clip, type ClipEvent, type EventName, type Project } from '../project/model'
import type { ClipEdit } from './edit'

interface Props {
  grid: React.ReactNode
  project:Project, clip:Clip, frame:number, disabled:boolean
  seek:(n:number)=>void, select:(id:string)=>void, edit:(action:ClipEdit)=>Clip|undefined
  handlers:HTMLAttributes<HTMLDivElement>, left:(n:number)=>string
}

function label(event:ClipEvent) {
  return eventLabels[event.name]+' · '+ +(event.time*FPS).toFixed(6)+'프레임 · '+ +event.time.toFixed(6)+'초'
}

function EventEditor({clip,project,frame,select,edit,seek,initial,close}:Props & {initial:string,close:()=>void}) {
  const dialog = useModal()
  const [id,choose] = useState(initial)
  const event = clip.events.find(e => e.id === id)
  function anchor(slotId:string, title:string) {
    const slot = project.slots.find(s => s.kind === 'effect' && s.id === slotId)
    return <button type="button" title={title+' · '+slotId} disabled={!slot || !project.bones.some(b => b.id === slot.boneId)}
      onClick={() => { select(slot!.boneId); close() }}><Crosshair />{title}</button>
  }
  return <dialog aria-label="효과 이벤트" className="recovery clip-dialog motion-dialog" ref={dialog} onCancel={close}>
    <form onSubmit={e => {
      e.preventDefault()
      const values = new FormData(e.currentTarget)
      const name = String(values.get('name')) as EventName
      const at = Number(values.get('frame'))
      if (edit({type:'event',id:event?.id,name,frame:at})) {
        seek(Math.ceil(frames(at/FPS)))
        close()
      }
    }}>
      <h2><Sparkles />효과 이벤트</h2>
      <div className="dialog-body">
        <label>편집 대상<select aria-label="편집 대상" value={id} onChange={e => choose(e.target.value)}>
          <option value="">새 이벤트</option>
          {orderedEvents(clip.events).map(e => <option key={e.id} value={e.id}>{label(e)}</option>)}
        </select></label>
        <label>종류<select name="name" aria-label="이벤트 종류" key={'name'+id} defaultValue={event?.name ?? 'attack_slash_start'}>
          {Object.entries(eventLabels).map(([key,text]) => <option key={key} value={key}>{text} · {key}</option>)}
        </select></label>
        <label>프레임<input type="number" required step="any" min={0} max={clip.endFrame} name="frame" key={'frame'+id}
          aria-label="이벤트 프레임" defaultValue={event ? frames(event.time) : frame} /></label>
        <small>같은 시각에는 초기화를 먼저 실행합니다.</small>
        <div className="anchor-tools">
          <small>효과 위치를 편집할 뼈 선택</small>
          <div>{anchor('slash_mesh','공격 효과 위치')}{anchor('eye_attach_slot','눈 효과 위치')}</div>
        </div>
      </div>
      <div className="clip-actions">
        {event && <button type="button" title="이벤트 삭제" onClick={() => {
          if (edit({type:'removeEvent',id:event.id})) close()
        }}><Trash2 />삭제</button>}
        <button type="button" onClick={close}>취소</button>
        <button title="이벤트 적용" type="submit">{event ? '적용' : '추가'}</button>
      </div>
    </form>
  </dialog>
}

export function EventLane(props:Props) {
  const {clip,frame,seek,disabled,left,handlers} = props
  const [target,open] = useState<string>()
  const ordered = orderedEvents(clip.events)
  function show(event?:ClipEvent) {
    seek(event ? Math.ceil(frames(event.time)) : frame)
    open(event?.id ?? '')
  }
  return <>
    <div className="track event-track">
      <button title="효과 이벤트 추가와 편집" disabled={disabled} onClick={() => show()}>
        <Flag />효과 이벤트<small>＋ 추가</small></button>
      <div className="lane" {...handlers}>
        {props.grid}
        {effectSpans(clip).map(({name,start,end},i) => <span key={i} className={'effect-span '+name}
          aria-label={eventLabels[name]+' 활성 구간'} style={{left:left(start*FPS),width:left((end-start)*FPS)}} />)}
        {ordered.map((event,i) => {
          const stacked = ordered[i-1]?.time === event.time || ordered[i+1]?.time === event.time
          return <button key={event.id} title={label(event)+' · '+event.name}
            className={'event-mark '+event.name} disabled={disabled}
            style={{left:left(event.time*FPS),top:stacked ? (i%2 ? '73%' : '27%') : '50%'}}
            onPointerDown={e => e.stopPropagation()} onClick={() => show(event)}><Flag /></button>
        })}
        <b className="cursor" style={{left:left(frame)}}/>
      </div>
    </div>
    {target !== undefined && <EventEditor {...props} initial={target} close={() => open(undefined)} />}
  </>
}
