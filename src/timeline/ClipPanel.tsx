import { useModal } from '../ui/useModal'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, CopyPlus, Film, Plus, Settings2, Sparkles, Trash2 } from 'lucide-react'
import { FPS, type Clip, type Project } from '../project/model'
import { editClip, exportEnabled, type ClipEdit, type EditResult } from './edit'

interface Props {
  project: Project
  clip: Clip
  disabled: boolean
  choose: (id:string) => void
  edit: (action:ClipEdit) => Clip | undefined
  apply: (project:Project) => void
}

export function conflictMessage(result:EditResult) {
  const items = result.conflicts.map(k => k.track + ' · ' + +k.frame.toFixed(3) + '프레임')
  return [result.error,...items].join('  ')
}

function Settings({project,clip,remove,close,apply}: Pick<Props,'project'|'clip'|'apply'> & {
  remove:boolean, close:()=>void
}) {
  const dialog = useModal()
  const [error,show] = useState('')
  return <dialog aria-label={remove ? '동작 삭제' : '동작 설정'} className="recovery clip-dialog" ref={dialog} onCancel={close}>
    <form onSubmit={e => {
      e.preventDefault()
      const fields = new FormData(e.currentTarget)
      const result = editClip(project,clip.id,remove ? {type:'remove'} : {
        type:'settings', name:String(fields.get('name')), gameName:String(fields.get('gameName')),
        exportEnabled:fields.has('exportEnabled'),
      })
      if (result.error) return show(conflictMessage(result))
      const endFrame = Number(fields.get('endFrame'))
      const next = remove || endFrame === clip.endFrame ? result : editClip(result.project,clip.id,{
        type:'length',endFrame,mode:fields.get('mode') === 'stretch' ? 'stretch' : 'trim',
      })
      if (next.error) return show(conflictMessage(next))
      apply(next.project)
      close()
    }}>
      {remove ? <h2><Trash2 />동작 삭제</h2> : <h2><Settings2 />동작 설정</h2>}
      <div className="dialog-body">
        {remove ? <>
          <p>‘{clip.name}’ 동작과 이 동작의 키, 효과 이벤트를 삭제할까요?</p>
        </> : <>
          <label>표시 이름<input aria-label="표시 이름" name="name" defaultValue={clip.name} /></label>
          <label>게임 이름<input aria-label="게임 이름" name="gameName" defaultValue={clip.gameName} placeholder="선택 사항" /></label>
          <label><input type="checkbox" name="exportEnabled" defaultChecked={exportEnabled(clip)} />게임 내보내기에 포함</label>
          <label>종료 프레임<input aria-label="종료 프레임" name="endFrame" type="number" min={1} required defaultValue={clip.endFrame} /></label>
          <label>길이 변경<select name="mode" aria-label="길이 변경">
            <option value="trim">끝 여백만 조절</option><option value="stretch">키와 이벤트 비례 조절</option>
          </select></label>
        </>}
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="clip-actions">
        <button title="동작 변경 취소" type="button" onClick={close}>취소</button>
        <button title="동작 변경 적용" type="submit">{remove ? '삭제' : '적용'}</button>
      </div>
    </form>
  </dialog>
}

export function ClipPanel({project,clip,disabled,choose,edit,apply}:Props) {
  const [dialog,open] = useState<'settings'|'remove'>()
  const [expanded,show] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!expanded) return
    active.current?.scrollIntoView({block:'nearest'})
    function outside(e:Event) {
      if (!picker.current?.contains(e.target as Node)) show(false)
    }
    document.addEventListener('pointerdown',outside)
    document.addEventListener('focusin',outside)
    return () => {
      document.removeEventListener('pointerdown',outside)
      document.removeEventListener('focusin',outside)
    }
  },[expanded,clip.id])
  function dismiss() {
    show(false)
    trigger.current?.focus()
  }
  return <div className="clip-picker" ref={picker} onKeyDown={e => {
    if (expanded && e.key === 'Escape') {
      e.preventDefault()
      dismiss()
    }
  }}>
    <button className="clip-trigger" ref={trigger} title={'동작 선택 · '+clip.name} disabled={disabled}
      aria-label={'동작 선택 · '+clip.name} aria-expanded={expanded} onClick={() => show(!expanded)}>
      <span className="truncate">{clip.name}</span><ChevronDown />
    </button>
    <div className="clip-menu" hidden={!expanded} onClick={e => {
      if ((e.target as Element).closest('button')) dismiss()
    }}>
      <div className="bar clip-tools">
        <strong>동작</strong><span className="count">{project.clips.length}</span>
        <span className="grow" />
        <button disabled={disabled} title="동작 추가" onClick={() => edit({type:'add'})}><Plus /></button>
        <button disabled={disabled} title="동작 복제" onClick={() => edit({type:'duplicate'})}><CopyPlus /></button>
        <button disabled={disabled} title="동작 설정 · 표시 이름, 게임 이름, 길이" onClick={() => open('settings')}><Settings2 /></button>
        <button disabled={disabled || project.clips.length === 1} title="동작 삭제" onClick={() => open('remove')}><Trash2 /></button>
      </div>
      <div className="list clips grow">
        {project.clips.map(c => <button key={c.id} aria-pressed={c === clip} onClick={() => { if (c !== clip) choose(c.id) }}
          ref={c === clip ? active : undefined} disabled={disabled}
          title={c.name + ' · ' + (exportEnabled(c) ? c.gameName ?? '게임 이름 없음' : '내보내기 제외')}>
          {c === clip ? <Sparkles /> : <Film />}
          <span className="truncate">{c.name}</span>
          <small>{(c.endFrame / FPS).toFixed(2)}초</small>
        </button>)}
      </div>
    </div>
    {dialog && <Settings {...{project,clip,apply}} remove={dialog === 'remove'} close={() => open(undefined)} />}
  </div>
}
