import { useModal } from '../ui/useModal'
import { useState } from 'react'
import { save } from '@tauri-apps/plugin-dialog'
import { ArrowRight, Check, FileArchive, Image, TriangleAlert, X } from 'lucide-react'
import { withSlots } from '../animation/slotOrder'
import { createProject, type Project, type Slot, type Snapshot } from '../project/model'
import { writeOutput } from '../project/storage'
import { checkExport, type Issue } from './check'
import { bundleRequest, pngRequest } from './request'
import './export.css'

export function MissingPreset({id,project,apply,dismiss}:{
  id:string, project:Project, apply:(next:Project,slot?:Slot)=>void, dismiss:()=>void
}) {
  const template = createProject()
  const clip = template.clips.find(c => c.id === id)
  const slot = template.slots.find(s => s.id === id)
  const title = clip ? clip.name+' 동작 추가' : slot!.name+' 슬롯 추가'
  function restore() {
    if (clip) apply({...project,clips:[...project.clips,clip]})
    if (slot) {
      const bone = template.bones.find(b => b.id === slot.boneId)!
      const bones = project.bones.some(b => b.id === bone.id) ? project.bones : [...project.bones,bone]
      apply(withSlots({...project,bones},[...project.slots,slot]),slot)
    }
  }
  return <div className="file-error">
    <span>필수 항목이 없습니다 · {id}</span>
    <button title={title} className="example" onClick={restore}>{title}</button>
    <button title="추가 안내 닫기" onClick={dismiss}><X /></button>
  </div>
}

interface Props {
  snapshot:Snapshot
  clipId:string|null
  frame:number
  updateScale:(scale:number)=>void
  navigate:(issue:Issue)=>void
  close:()=>void
}

export function ExportPanel({snapshot,clipId,frame,updateScale,navigate,close}:Props) {
  const dialog = useModal()
  const {project} = snapshot
  const [busy,start] = useState(false)
  const [path,done] = useState('')
  const [error,fail] = useState('')
  const [input,setInput] = useState(String(project.exportSettings.scale))
  const valid = Number.isFinite(+input) && +input > 0
  const issues = checkExport(project)
  const errors = issues.filter(i => i.severity === 'error')
  const warnings = issues.filter(i => i.severity === 'warning')
  const clip = project.clips.find(c => c.id === clipId)
  const source = clip ? clip.name+' · '+frame+'프레임' : '기본 자세'
  const hasArt = project.slots.some(s => s.kind === 'art' && !s.excluded)

  async function write(kind:'zip'|'png') {
    start(true)
    fail('')
    done('')
    try {
      const zip = kind === 'zip'
      const name = project.name.trim().replace(/[\\/:*?"<>|]/g,'_') || '캐릭터'
      const title = zip ? '아이언클레드 ZIP 저장' : '투명 PNG 저장'
      const path = await save({title,defaultPath:zip ? 'ironclad.zip' : name+'-'+frame+'.png',
        filters:[{name:kind.toUpperCase(),extensions:[kind]}]})
      if (!path) return
      const request = zip ? bundleRequest(project) : pngRequest(snapshot,clipId,frame)
      await writeOutput(snapshot,path,request)
      done(path)
    } catch (e) {
      fail(String(e))
    } finally {
      start(false)
    }
  }

  return <dialog ref={dialog} aria-label="내보내기" className="recovery export-dialog"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <div>
      <h2 className="grow">내보내기</h2>
      <button disabled={busy} title="내보내기 닫기" onClick={close}><X /></button>
    </div>
    <div className="dialog-body">
      <section>
        <div><h2 className="grow"><Image />투명 PNG</h2>
          <button disabled={busy || !hasArt} title="PNG 저장" onClick={() => write('png')}>PNG 저장</button>
        </div>
        <p>{source} · 그림만 원래 배율로 저장합니다.</p>
      </section>
      <section>
        <div><h2 className="grow"><FileArchive />아이언클레드 · Spine 4.2</h2>
          <button className="primary" title="ZIP 저장" disabled={busy || !!errors.length || !valid}
            onClick={() => write('zip')}>ZIP 저장</button>
        </div>
        <p>SKEL, 아틀라스, PNG와 편집용 JSON, 파츠별 그림을 묶습니다.</p>
        <label>게임용 배율<input type="number" aria-label="게임용 배율" value={input}
          step="any" disabled={busy} onChange={e => {
            const value = e.target.value
            setInput(value)
            if (Number.isFinite(+value) && +value>0 && +value!==project.exportSettings.scale) updateScale(+value)
          }} />
          {!valid && <span role="alert">양수를 입력하세요.</span>}
        </label>
        <div className="export-check">
          {!errors.length && <><Check />필수 동작과 효과 슬롯 확인 완료</>}
          {!!errors.length && <span role="alert">오류 {errors.length}개 · 항목을 눌러 수정하세요.</span>}
          {!!warnings.length && <small>주의 {warnings.length}개</small>}
        </div>
        {!!issues.length && <article>
          {[...errors,...warnings].map((issue,i) =>
            <button disabled={busy} key={i} title={issue.description} className={issue.severity}
              onClick={() => navigate(issue)}><TriangleAlert />
              <span className="grow">{issue.description}</span><ArrowRight /></button>)}
        </article>}
      </section>
      <footer>편집용 숨김은 출력에 포함됩니다. 뼈대 설정에서 ‘내보내기 제외’를 선택한 슬롯은 두 형식에서 모두 빠집니다.</footer>
    </div>
    {busy && <output>내보내는 중…</output>}
    {path && <output>저장 완료 · {path}</output>}
    {error && <output role="alert">{error}</output>}
  </dialog>
}
