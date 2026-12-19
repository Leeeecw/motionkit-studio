import { Bone, DiamondPlus, SlidersHorizontal, X } from 'lucide-react'
import type { ReactNode, Ref } from 'react'
import type { Project, Transform } from '../project/model'
import { TransformFields, type TransformEditor, type TransformResult } from '../rig/TransformControls'

interface Props {
  project:Project
  selected:string
  select:(id:string)=>void
  manual:boolean
  installing:boolean
  auto:boolean
  setAuto:(auto:boolean)=>void
  canPose:boolean
  value:Transform
  fieldRef:Ref<TransformEditor>
  transform:(values:Partial<Transform>)=>TransformResult
  cancel:()=>void
  record:()=>void
  children:ReactNode
}

export function Inspector({project,selected,select,manual,installing,auto,setAuto,canPose,
  value,fieldRef,transform,cancel,record,children}:Props) {
  return <aside className="right" aria-label="속성">
    <h2 className="bar">속성<span className="grow"/><SlidersHorizontal /></h2>
    <section className="inspector pose-fields">
      <h2><Bone /><select aria-label="애니메이션 뼈" value={selected} disabled={manual || installing} onChange={e => select(e.target.value)}>
        {project.bones.map(b => <option key={b.id} value={b.id}>{b.name}{b.locked ? ' · 잠김' : ''}</option>)}
      </select></h2>
      <TransformFields key={selected} ref={fieldRef} value={value} disabled={!canPose} change={transform} />
      <div className="pose-buttons">
        {manual ? <button title="임시 자세 취소 (Esc)" onClick={cancel}><X />취소</button>
          : <button title="자동 키" disabled={installing} aria-pressed={auto} onClick={() => setAuto(!auto)}>자동 키 {auto ? '켬' : '끔'}</button>}
        <button title="키 기록" disabled={!canPose} onClick={record}><DiamondPlus />키 기록</button>
      </div>
    </section>
    {children}
  </aside>
}
