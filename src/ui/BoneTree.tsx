import { useState } from 'react'
import { Bone, ChevronDown, ChevronRight, Eye, EyeOff, Lock, Unlock, Search, X } from 'lucide-react'
import type { Bone as BoneData } from '../project/model'

// A stable ref on just the selected row leaves manual scrolling alone on re-renders.
export function revealLayer(row: HTMLButtonElement | null) {
  row?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

export function LayerStatus({ item }: { item: { hidden: boolean, locked: boolean, excluded?: boolean } }) {
  const Visibility = item.hidden ? EyeOff : Eye
  const Padlock = item.locked ? Lock : Unlock
  return <span className="layer-status">
    {item.excluded && <small aria-label="내보내기 제외">제외</small>}
    <Visibility role="img" aria-label={item.hidden ? '편집용 숨김' : '표시'} />
    <Padlock role="img" aria-label={item.locked ? '잠김' : '잠금 해제'} />
  </span>
}

export function LayerSearch({ label, query, change }: {
  label: string, query: string, change: (query: string) => void
}) {
  return <div className="search">
    <Search /><input aria-label={label} placeholder={label} type="search" value={query}
      onChange={e => change(e.target.value)} />
    {query && <button title="검색 지우기" aria-label="검색 지우기" onClick={() => change('')}><X /></button>}
  </div>
}

// Parent-first ordering also drives the rig's parent picker.
export function orderBones(bones: BoneData[]) {
  const children = new Map<string | null, BoneData[]>()
  for (const bone of bones) {
    const siblings = children.get(bone.parentId) ?? []
    siblings.push(bone)
    children.set(bone.parentId, siblings)
  }
  const ordered: BoneData[] = []
  const stack = [...children.get(null) ?? []].reverse()
  while (stack.length) {
    const bone = stack.pop()!
    ordered.push(bone)
    const branch = children.get(bone.id)
    if (branch) stack.push(...branch.reverse())
  }
  return ordered
}

export function BoneTree({ ordered, selected, select, query, disabled, visible = true }: {
  visible?: boolean
  ordered: BoneData[], selected: string, select: (id: string) => void, query: string, disabled?: boolean
}) {
  const [folded, setFolded] = useState(new Set<string>())
  if (!visible) return null
  const term = query.trim().toLowerCase()
  const matches = new Set<string>()
  const parents = new Set<string>()
  for (let i = ordered.length - 1; i >= 0; i--) {
    const bone = ordered[i]
    if (term && !matches.has(bone.id) && !bone.name.toLowerCase().includes(term)) continue
    matches.add(bone.id)
    if (bone.parentId) {
      parents.add(bone.parentId)
      matches.add(bone.parentId)
    }
  }
  const depths = new Map<string, number>()
  return <div className="list grow bone-tree">
    {ordered.map(bone => {
      const { id, name, parentId } = bone
      if (!matches.has(id) || (parentId && !depths.has(parentId))) return null
      const depth = parentId ? depths.get(parentId)! + 1 : 0
      const open = !!term || !folded.has(id)
      if (open) depths.set(id, depth)
      const label = name + (open ? ' 접기' : ' 펼치기')
      return <div className="bone-row" key={id} style={{ paddingLeft: Math.min(depth, 4) * 9 }}>
        {parents.has(id) && <button className="fold" aria-expanded={open} disabled={!!term}
          title={label} aria-label={label} onClick={() => {
            const next = new Set(folded)
            if (open) next.add(id)
            else next.delete(id)
            setFolded(next)
          }}>{open ? <ChevronDown /> : <ChevronRight />}</button>}
        <button title={'뼈 선택 · ' + name} aria-pressed={selected === id} disabled={disabled}
          ref={selected === id ? revealLayer : undefined}
          onClick={() => select(id)}>
          <Bone /><span className="grow truncate">{name}</span><LayerStatus item={bone} />
        </button>
      </div>
    })}
    {!matches.size && <p>{ordered.length ? '검색 결과가 없습니다.' : '뼈가 없습니다.'}</p>}
  </div>
}
