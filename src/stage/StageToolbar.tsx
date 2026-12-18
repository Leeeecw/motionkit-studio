import { Bone, CircleDot, Grid2X2, Hand, Link2, MousePointer2, Move, Plus, RotateCw, Scaling } from 'lucide-react'
import { ToolButton } from '../ui/ToolButton'
import type { StageView } from './Stage'

export type StageTool = 'select' | 'pan' | 'move' | 'rotate'

interface Props {
  view: StageView
  canSelect: boolean
  canTransform: boolean
  canScale: boolean
  painting?: boolean
  setup?: {
    add: () => void
    bind?: () => void
    pivot: boolean
    setPivot: (on: boolean) => void
  }
}

export function StageToolbar({ view, canSelect, canTransform, canScale, painting, setup }: Props) {
  const { tool, locked, rig, grid, toggleBones, toggleGrid, choose } = view
  const active = painting ? undefined : tool
  function activate(next: StageTool) {
    if (next !== 'pan') setup?.setPivot(false)
    choose(next)
  }
  return <div className="editor-tools" role="group" aria-label="편집 도구">
    <ToolButton label="선택 도구" disabled={locked || !canSelect} aria-pressed={active === 'select' && !setup?.pivot}
      onClick={() => activate('select')}><MousePointer2 /><span>선택</span></ToolButton>
    <ToolButton label="화면 이동" disabled={locked || painting} aria-pressed={active === 'pan'}
      onClick={() => activate('pan')}><Hand /><span>이동</span></ToolButton>
    <ToolButton label="위치 도구" disabled={locked || !canTransform} aria-pressed={active === 'move' && !setup?.pivot}
      onClick={() => activate('move')}><Move /><span>위치</span></ToolButton>
    <ToolButton label="회전 도구" disabled={locked || !canTransform} aria-pressed={active === 'rotate' && !setup?.pivot}
      onClick={() => activate('rotate')}><RotateCw /><span>회전</span></ToolButton>
    <ToolButton label="크기 입력" disabled={locked || !canScale || setup?.pivot}
      onClick={() => document.querySelector<HTMLInputElement>('.rig-fields input[data-channel="sx"]')?.focus()}>
      <Scaling /><span>크기</span>
    </ToolButton>
    <ToolButton label="뼈대 표시" title="뼈대 표시 · 선택한 뼈 이동과 회전" disabled={locked}
      aria-pressed={rig} onClick={toggleBones}><Bone /><span>뼈대</span></ToolButton>
    {setup && <>
      <ToolButton label="새 뼈 이름 입력" disabled={locked} onClick={setup.add}><Plus /><span>뼈 추가</span></ToolButton>
      <ToolButton label="연결 뼈 선택" disabled={locked || !setup.bind} onClick={setup.bind}><Link2 /><span>연결</span></ToolButton>
      <ToolButton label="중심점 도구" disabled={locked || !canTransform} aria-pressed={setup.pivot && active !== 'pan'}
        onClick={() => { choose('select'); setup.setPivot(active === 'pan' || !setup.pivot) }}><CircleDot /><span>중심점</span></ToolButton>
    </>}
    <ToolButton label="격자 표시" disabled={locked} aria-pressed={grid} onClick={toggleGrid}><Grid2X2 /><span>격자</span></ToolButton>
  </div>
}
