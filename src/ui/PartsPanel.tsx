import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Folder, Settings2 } from 'lucide-react'
import { ArtPanel, type Artwork } from '../art/ArtPanel'
import { BoneTree, LayerSearch, LayerStatus, orderBones, revealLayer } from './BoneTree'

interface Props {
  art: Artwork
  selected: string
  select: (bone: string, slot?: string) => void
  manual: boolean
  switchMode: () => void
}

export function PartsPanel({ art, selected, select, manual, switchMode }: Props) {
  const { snapshot, slot } = art
  const { project } = snapshot
  const [bones, setBones] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [query, setQuery] = useState('')
  const [urls, setUrls] = useState(new Map<string, string>())
  const parts = snapshot.project.slots.filter(s => s.kind === 'art').reverse()
  useEffect(() => {
    const next = new Map<string, string>()
    for (const [id, bytes] of [...snapshot.assets, ...snapshot.masks]) {
      next.set(id, URL.createObjectURL(new Blob([new Uint8Array(bytes)])))
    }
    setUrls(next)
    return () => { for (const url of next.values()) URL.revokeObjectURL(url) }
  }, [snapshot.assets, snapshot.masks])
  const term = query.trim().toLowerCase()
  const filtered = parts.filter(s => s.name.toLowerCase().includes(term))
  const expanded = !!term || !collapsed
  const disabled = manual || art.disabled
  return <aside className="parts layer-panel" aria-label="파츠와 뼈대">
    <div className="layer-tabs">
      {['파츠', '뼈대'].map((label, index) => <button key={label} title={label + ' 목록'}
        aria-pressed={bones === !!index} onClick={() => {
          setBones(!!index)
          setQuery('')
        }}>{label}</button>)}
      <button aria-label="선택 항목 설정" title="선택 항목 설정 · 표시, 잠금, 내보내기 제외"
        disabled={disabled} onClick={switchMode}><Settings2 /></button>
    </div>
    <LayerSearch label={bones ? '뼈대 검색' : '파츠 검색'} query={query} change={setQuery} />
    <BoneTree visible={bones} ordered={bones ? orderBones(project.bones) : []} {...{ selected, select, disabled, query }} />
    {!bones && <>
      <button className="layer-root" aria-expanded={expanded} disabled={!!term || !parts.length}
        onClick={() => setCollapsed(!collapsed)} title={project.name}>
        {expanded ? <ChevronDown /> : <ChevronRight />}<Folder />
        <span className="truncate">{project.name || '새 프로젝트'}</span><small>{parts.length}</small>
      </button>
      <div className="list grow">
        {expanded && filtered.map(part => <button key={part.id} aria-pressed={slot?.id === part.id}
          ref={slot?.id === part.id ? revealLayer : undefined}
          title={'파츠 선택 · ' + part.name} disabled={disabled} onClick={() => select(part.boneId, part.id)}>
          <span className="thumbnail"><img alt="" src={urls.get(part.assetId)} style={part.maskId ? {
            mask: 'url(' + urls.get(part.maskId) + ') center / contain no-repeat',
          } : undefined} /></span>
          <span className="grow truncate">{part.name}</span>
          <LayerStatus item={part} />
        </button>)}
        {!filtered.length && <p>{parts.length ? '검색 결과가 없습니다.' : '그림이 없습니다.'}</p>}
      </div>
    </>}
    {manual ? <p className="pose-tip">임시 자세를 키로 기록하거나 취소하세요.</p> :
      <ArtPanel art={art} />}
  </aside>
}
