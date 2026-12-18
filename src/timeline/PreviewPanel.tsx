import { useModal } from '../ui/useModal'
import { useState } from 'react'
import { Layers2, Repeat2 } from 'lucide-react'
import type { Project } from '../project/model'
import type { Preview } from '../animation/playback'

export function PreviewPanel({project,preview,endFrame,apply,close}:{
  project:Project, preview:Preview, endFrame:number, apply:(v:Preview)=>void, close:()=>void
}) {
  const dialog = useModal()
  const [error,report] = useState('')
  const [ghostMode, setGhostMode] = useState(preview.ghostMode)
  function flag(key:'previous'|'next'|'ground'|'feet',title:string) {
    return <label><input type="checkbox" name={key} aria-label={title} defaultChecked={preview[key]} />{title}</label>
  }
  function field(key:'start'|'end'|'gap'|'opacity'|'groundY',title:string,min?:number,max?:number,disabled?:boolean) {
    return <label>{title}<input name={key} aria-label={title} type="number" required min={min} max={max}
      step={key === 'groundY' ? 'any' : 1} defaultValue={preview[key]} disabled={disabled} /></label>
  }
  const parts = project.slots.filter(s => s.kind === 'art' && !s.hidden)
  function foot(key:'leftFoot'|'rightFoot',title:string) {
    return <label>{title}<select name={key} aria-label={title} defaultValue={preview[key]}>
      <option value="">선택 안 함</option>
      {parts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>
  }

  return <dialog aria-label="반복 재생과 자세 겹쳐 보기" className="recovery clip-dialog motion-dialog" ref={dialog} onCancel={close}>
    <form onSubmit={e => {
      e.preventDefault()
      const values = new FormData(e.currentTarget)
      const start = Number(values.get('start')), end = Number(values.get('end'))
      if (start >= end) return report('반복 끝은 시작보다 커야 합니다.')
      apply({...preview,start,end,ghostMode,
        previous:values.has('previous'),next:values.has('next'),ground:values.has('ground'),feet:values.has('feet'),
        // Disabled gap input is omitted from FormData; keep stored gap.
        gap:ghostMode === 'keys' ? preview.gap : Number(values.get('gap')),
        opacity:Number(values.get('opacity')),groundY:Number(values.get('groundY')),
        leftFoot:String(values.get('leftFoot')),rightFoot:String(values.get('rightFoot')),
      })
      close()
    }}>
      <h2><Repeat2 />반복 재생</h2>
      <div className="dialog-body">
        <div className="motion-pair">{field('start','반복 시작',0,endFrame-1)}{field('end','반복 끝',1,endFrame)}</div>
        <small>끝 프레임 직전에 시작으로 돌아갑니다.</small>
        <h2><Layers2 />자세 겹쳐 보기</h2>
        <div className="motion-pair">
          {flag('previous','이전 자세')}{flag('next','다음 자세')}
          <label>자세 기준<select name="ghostMode" aria-label="자세 기준" value={ghostMode}
            onChange={e => setGhostMode(e.target.value as Preview['ghostMode'])}>
            <option value="interval">고정 간격</option>
            <option value="keys">키프레임</option>
          </select></label>
          {field('gap','자세 간격',1,undefined,ghostMode === 'keys')}{field('opacity','자세 불투명도',1,100)}
          {flag('ground','바닥선')}{field('groundY','바닥 Y')}
          {flag('feet','발 위치')}<small>파츠 하단 중앙</small>
          {foot('leftFoot','왼발')}{foot('rightFoot','오른발')}
        </div>
        <small>키가 없는 방향은 표시하지 않습니다.</small>
        <small>간격은 프레임, 불투명도는 %입니다. 출력에는 영향이 없습니다.</small>
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="clip-actions"><button type="button" onClick={close}>취소</button>
        <button title="미리보기 적용" type="submit">적용</button></div>
    </form>
  </dialog>
}
