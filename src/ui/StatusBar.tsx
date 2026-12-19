import type { Clip } from '../project/model'
import type { useDocument } from '../project/useDocument'

interface Props {
  file: ReturnType<typeof useDocument>
  clip: Clip
  zoom: number
}

export function StatusBar({ file, clip, zoom }: Props) {
  const { project } = file.snapshot
  const keys = Object.values(clip.tracks).reduce((count, track) => count + track.length, clip.drawOrder?.length ?? 0)
  return <footer className="status-bar number">
    <span role="status" className={'save-state' + (file.dirty ? ' dirty' : '')}>
      {file.draft === 'pose' ? '임시 자세 · 키 기록 또는 취소' : file.draft === 'rig' ? '변경 비교'
        : file.busy ? '처리 중…' : file.dirty ? '미저장' : file.path ? '저장됨' : '새 문서'}
    </span>
    <span>파츠 {project.slots.filter(s => s.kind === 'art').length}개</span>
    <span>뼈대 {project.bones.length}개</span>
    <span>키프레임 {keys}개</span>
    <span>이벤트 {clip.events.length}개</span>
    <span className="grow" />
    <span>{project.fps} FPS</span>
    <span>{(clip.endFrame / project.fps).toFixed(2)} s</span>
    <span>{zoom}%</span>
  </footer>
}
