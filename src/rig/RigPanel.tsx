import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Bone, Check, Crosshair, Eye, EyeOff, Image, Layers3, Lock,
  Move, Plus, Redo2, Search, Sparkles, Unlock, Undo2 } from 'lucide-react'
import { sample } from '../animation/pose'
import type { Snapshot, Transform } from '../project/model'
import { Stage } from '../stage/Stage'
import { draftRig, type RigEdit, type RigPreview } from './edit'
import { TransformFields } from './TransformControls'
import './rig.css'

interface Props {
  snapshot: Snapshot
  selected: string
  slotId?: string
  select: (id: string, slotId?: string) => void
  switchMode: () => void
  edit: (edit: RigEdit) => void
  pending?: RigPreview
  cancel: () => void
  apply: () => void
  undo?: () => void
  redo?: () => void
  report: (message: string) => void
}

interface Comparison { pending?: RigPreview, clipId: string | null, frame: number, after: boolean }

export function RigPanel({ snapshot, selected, slotId, select, switchMode, edit, pending,
  cancel, apply, undo, redo, report }: Props) {
  const [query, setQuery] = useState('')
  const [name, setName] = useState('')
  const [pivot, setPivot] = useState(false)
  const [comparison, compare] = useState<Comparison>()
  const [draft, preview] = useState<{ base: Snapshot, next: Snapshot }>()
  const first = pending?.affected[0]
  const view = comparison && comparison.pending === pending ? comparison : {
    pending, clipId: first ?? null, frame: pending?.frames.get(first!) ?? 0, after: true,
  }
  function choose(clipId: string | null) {
    compare({ ...view, clipId, frame: pending?.frames.get(clipId!) ?? 0 })
  }
  const setup = useMemo(() => sample(snapshot.project,null,0), [snapshot])
  const current = pending ? (view.after ? pending.next : snapshot)
    : draft?.base === snapshot ? draft.next : snapshot
  const { bones, slots, clips } = current.project
  const pose = useMemo(() => current === snapshot && !view.clipId ? setup
    : sample(current.project, view.clipId, view.frame), [current, snapshot, setup, view.clipId, view.frame])
  const clip = clips.find(c => c.id === view.clipId)
  const slot = slots.find(s => s.id === slotId) ?? slots.find(s => s.boneId === selected)
  const bone = bones.find(b => b.id === selected)
  const byId = new Map(bones.map(b => [b.id,b]))
  const ordered = bones.filter(b => b.parentId === null)
  for (let i = 0; i < ordered.length; i++) {
    ordered.splice(i+1,0,...bones.filter(b => b.parentId === ordered[i].id))
  }
  function matches(item: { name: string }) {
    return item.name.toLowerCase().includes(query.trim().toLowerCase())
  }
  function change(values: Partial<Transform>): RigEdit {
    const { x, y } = setup.bones[selected].local
    return pivot ? { type: 'pivot', id: selected, x: values.x ?? x, y: values.y ?? y }
      : { type: 'transform', id: selected, values }
  }
  const controls = !pending && bone ? {
    bone, pose: setup, pivot, report,
    change: (values: Partial<Transform>) => edit(change(values)),
    preview: (values?: Partial<Transform>) => preview(values
      ? { base: snapshot, next: draftRig(snapshot, change(values), setup) } : undefined),
  } : undefined
  const blocked = !!pending || !!draft && draft.base === snapshot
  const filtered = ordered.filter(matches)
  const visibleSlots = slots.filter(matches).reverse()

  return <>
    <aside className="parts rig-list" inert={blocked}>
      <div className="bar"><h2><Bone />뼈</h2><span className="count">{bones.length}</span>
        <span className="grow" />
        <button title="실행 취소 (Ctrl+Z)" disabled={!undo} onClick={undo}><Undo2 /></button>
        <button title="다시 실행 (Ctrl+Y)" disabled={!redo} onClick={redo}><Redo2 /></button>
      </div>
      <label className="search"><Search /><input type="search" value={query} placeholder="뼈 · 슬롯 검색"
        onChange={e => setQuery(e.target.value)} /></label>
      <form className="rig-create" onSubmit={e => {
        e.preventDefault()
        const origin = setup.bones[selected]?.world
        edit({ type: 'create', name: name.trim() || '새 뼈 ' + (bones.length + 1),
          x: origin?.tx ?? 0, y: origin?.ty ?? -200 })
        setName('')
        setQuery('')
      }}>
        <input placeholder="새 뼈 이름" aria-label="새 뼈 이름" value={name} onChange={e => setName(e.target.value)} />
        <button title="뼈 추가"><Plus />추가</button>
      </form>
      <div className="list grow">
        {filtered.map(b => {
          let depth = 0
          for (let parent = b.parentId; parent; parent = byId.get(parent)!.parentId) depth++
          return <button key={b.id} title={'뼈 선택 · ' + b.name} aria-pressed={selected === b.id}
            style={{ paddingLeft: 8 + Math.min(depth,5)*10 }} onClick={() => select(b.id)}>
            <Bone /><span className="grow truncate">{b.name}</span>{b.locked && <Lock />}{b.hidden && <EyeOff />}
          </button>
        })}
        {!filtered.length && <p>뼈가 없습니다.</p>}
      </div>
      <div className="bar"><h2><Layers3 />슬롯</h2><span className="count">{slots.length}</span><small>앞 → 뒤</small></div>
      <div className="list grow">
        {visibleSlots.map(s => <button key={s.id} aria-pressed={slot?.id === s.id}
          title={'슬롯 선택 · ' + s.name} onClick={() => select(s.boneId,s.id)}>
          {s.kind === 'art' ? <Image /> : <Sparkles />}<span className="grow truncate">{s.name}</span>
          {s.excluded && <small>제외</small>}{s.locked && <Lock />}{s.hidden && <EyeOff />}
        </button>)}
        {!visibleSlots.length && <p>슬롯이 없습니다.</p>}
      </div>
    </aside>

    <Stage snapshot={current} camera={snapshot} pose={pose} selected={selected} setup controls={controls}
      clipId={view.clipId} frame={view.frame} select={blocked ? undefined : select}
      switchMode={blocked ? undefined : switchMode} />

    <aside className="right rig-settings" inert={blocked}>
      {bone && <>
        <div className="bar"><h2 className="grow"><Bone /><span className="truncate">{bone.name}</span></h2>
          <button title={bone.locked ? '뼈 잠금 해제' : '뼈 잠금'} aria-pressed={bone.locked}
            onClick={() => edit({type:'lock',target:'bone',id:selected})}>{bone.locked ? <Lock /> : <Unlock />}</button>
          <button title="뼈 편집용 숨김" aria-pressed={bone.hidden}
            onClick={() => edit({type:'hide',target:'bone',id:selected})}>{bone.hidden ? <EyeOff /> : <Eye />}</button>
        </div>
        <section>
          <label>부모 뼈<select disabled={bone.locked} aria-label="부모 뼈" value={bone.parentId ?? ''}
            onChange={e => edit({type:'parent',id:selected,parentId:e.target.value || null})}>
            <option value="">없음</option>
            {ordered.filter(b => b.id !== selected).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
          <div className="rig-modes">
            <button aria-pressed={!pivot} onClick={() => setPivot(false)}><Move />변형</button>
            <button aria-pressed={pivot} onClick={() => setPivot(true)}><Crosshair />중심점</button>
          </div>
          <TransformFields key={selected + pivot} value={bone} pivot={pivot} disabled={bone.locked || blocked}
            change={values => edit(change(values))} />
        </section>
      </>}
      {slot && <>
        <div className="bar"><h2 className="grow"><Layers3 /><span className="truncate">{slot.name}</span></h2>
          <button title={slot.locked ? '슬롯 잠금 해제' : '슬롯 잠금'} aria-pressed={slot.locked}
            onClick={() => edit({type:'lock',target:'slot',id:slot.id})}>{slot.locked ? <Lock /> : <Unlock />}</button>
          <button title="슬롯 편집용 숨김" aria-pressed={slot.hidden}
            onClick={() => edit({type:'hide',target:'slot',id:slot.id})}>{slot.hidden ? <EyeOff /> : <Eye />}</button>
        </div>
        <section>
          <label>연결 뼈<select aria-label="연결 뼈" value={slot.boneId} disabled={slot.locked}
            onChange={e => edit({type:'bind',id:slot.id,boneId:e.target.value})}>
            {!byId.has(slot.boneId) && <option value={slot.boneId} disabled>연결할 뼈 선택</option>}
            {bones.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
          <div className="rig-modes">
            <button title="한 칸 앞으로" disabled={slot.locked || slot === slots.at(-1)}
              onClick={() => edit({type:'order',id:slot.id,direction:1})}><ArrowUp />앞으로</button>
            <button title="한 칸 뒤로" disabled={slot.locked || slot === slots[0]}
              onClick={() => edit({type:'order',id:slot.id,direction:-1})}><ArrowDown />뒤로</button>
          </div>
          <label><input type="checkbox" disabled={slot.locked} checked={slot.excluded}
            onChange={() => edit({type:'exclude',id:slot.id})} />내보내기 제외</label>
        </section>
      </>}
    </aside>

    <section className="timeline rig-summary">
      {pending ? <>
        <div className="transport">
          <h2><Bone />변경 비교</h2>
          <button title="변경 전" aria-pressed={!view.after} onClick={() => compare({...view,after:false})}>변경 전</button>
          <button title="변경 후" aria-pressed={view.after} onClick={() => compare({...view,after:true})}>변경 후</button>
          <span className="divider" />
          {clip && <>
            <input type="range" aria-label="비교 프레임" min={0} max={clip.endFrame} value={view.frame}
              onChange={e => compare({ ...view, frame: +e.target.value })} />
            <span>{view.frame} / {clip.endFrame} 프레임</span>
          </>}
          <span className="grow" />
          <button title="변경 취소" onClick={cancel}>취소</button>
          <button title="변경 적용" className="example" onClick={apply}><Check />적용</button>
        </div>
        <div className="rig-clips" aria-label="영향받는 동작">
          <strong>영향받는 동작 {pending.affected.length}</strong>
          <button aria-pressed={!view.clipId} onClick={() => choose(null)}>기본 자세</button>
          {clips.filter(c => pending.frames.has(c.id)).map(c => <button key={c.id} className="truncate"
            title={c.name} aria-pressed={c === clip} onClick={() => choose(c.id)}>{c.name}</button>)}
        </div>
        <p>기본 자세만 변경합니다. 기존 동작 키는 그대로 유지됩니다.</p>
      </> : <div className="transport">
        <h2><Bone />기본 자세</h2>
        <span>{pivot ? '중심점을 옮겨도 그림 위치는 유지됩니다.' : '가운데 점을 끌어 이동하고 바깥 점을 끌어 회전하세요.'} · 수치는 부모 기준</span>
        <span className="grow" />
        <button className="example" onClick={switchMode}>애니메이션으로 돌아가기</button>
      </div>}
    </section>
  </>
}
