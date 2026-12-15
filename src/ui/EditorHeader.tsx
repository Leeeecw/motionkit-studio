import type { ReactNode } from 'react'
import { Bone, Download, Grid2X2, Redo2, Save, Undo2 } from 'lucide-react'
import { FileControls, type useDocument } from '../project/useDocument'
import type { StageView } from '../stage/Stage'
import { UpdatePanel } from '../update/UpdatePanel'
import { ToolButton } from './ToolButton'

interface Props {
  file: ReturnType<typeof useDocument>
  setup: boolean
  rigDragging: boolean
  switchMode: () => void
  rename: (name: string) => void
  undo?: () => void
  redo?: () => void
  openExport: () => void
  view: StageView
  toggleGrid: () => void
  toggleBones: () => void
  children: ReactNode
}

export function EditorHeader({ file, setup, rigDragging, switchMode, rename, undo, redo, openExport,
  view, toggleGrid, toggleBones, children }: Props) {
  const locked = !!file.draft || file.installing || rigDragging
  function historyActions(menu: boolean) {
    return <>
      <ToolButton label="실행 취소" title={menu ? 'Ctrl+Z' : '실행 취소 (Ctrl+Z)'}
        disabled={locked || !undo} onClick={undo}><Undo2 />{menu && '실행 취소'}</ToolButton>
      <ToolButton label="다시 실행" title={menu ? 'Ctrl+Y' : '다시 실행 (Ctrl+Y)'}
        disabled={locked || !redo} onClick={redo}><Redo2 />{menu && '다시 실행'}</ToolButton>
    </>
  }
  function viewActions(menu: boolean) {
    return <>
      <ToolButton label="뼈대 표시" title={menu ? '선택한 뼈 이동과 회전' : '뼈대 표시 · 선택한 뼈 이동과 회전'}
        aria-pressed={view.rig} disabled={rigDragging} onClick={toggleBones}><Bone /><span>뼈대</span></ToolButton>
      <ToolButton label="격자 표시" title={menu ? '격자 켜기 또는 끄기' : '격자 표시'}
        aria-pressed={view.grid} onClick={toggleGrid}><Grid2X2 /><span>격자</span></ToolButton>
    </>
  }
  return <>
    <header>
      <h1><img src="/mark.svg" alt="" />MotionKit Studio</h1>
      <div className="menus" onBlur={e => {
        const menu = e.target.closest('details')
        if (menu && !menu.contains(e.relatedTarget)) menu.open = false
      }} onKeyDown={e => {
        if (e.key !== 'Escape') return
        const menu = (e.target as Element).closest('details')
        if (!menu?.open) return
        e.stopPropagation()
        menu.open = false
        menu.querySelector('summary')?.focus()
      }} onClick={e => {
        const menu = (e.target as Element).closest('button')?.closest('details.command-menu')
        if (menu instanceof HTMLDetailsElement) {
          menu.open = false
          menu.querySelector('summary')?.focus()
        }
      }}>
        <FileControls file={file} />
        <details className="command-menu">
          <summary>편집</summary>
          <nav aria-label="편집">{historyActions(true)}</nav>
        </details>
        <details className="command-menu">
          <summary>보기</summary>
          <nav aria-label="보기">{viewActions(true)}</nav>
        </details>
        <UpdatePanel file={file}>{children}</UpdatePanel>
      </div>
      <input disabled={locked} className="project-name truncate" aria-label="프로젝트 이름" placeholder="프로젝트 이름"
        title={file.path ?? '프로젝트 이름 변경'} value={file.snapshot.project.name}
        onChange={e => rename(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      <div className="history-actions">{historyActions(false)}</div>
      <div className="rig-modes" role="group" aria-label="편집 모드">
        <ToolButton label="뼈대 설정" aria-pressed={setup} disabled={locked}
          onClick={() => { if (!setup) switchMode() }}>뼈대</ToolButton>
        <ToolButton label="애니메이션" aria-pressed={!setup} disabled={locked}
          onClick={() => { if (setup) switchMode() }}>애니메이션{setup && <span className="visually-hidden">으로 돌아가기</span>}</ToolButton>
      </div>
      <ToolButton label="저장" title="저장 (Ctrl+S)" disabled={file.switching || file.installing}
        onClick={() => file.store()}><Save /></ToolButton>
      <ToolButton className="export-open" label="내보내기" title="내보내기 · PNG와 Spine ZIP"
        disabled={file.busy || file.installing} onClick={openExport}><Download />내보내기</ToolButton>
    </header>
    <div className="editor-tools" role="group" aria-label="편집 도구">{viewActions(false)}</div>
  </>
}
