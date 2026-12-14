import { presets, type Project } from '../project/model'
import { exportEnabled } from '../timeline/edit'

export interface Issue {
  severity: 'warning' | 'error'
  description: string
  clipId?: string
  slotId?: string
  missing?: string
}

export function checkExport(p:Project):Issue[] {
  const issues:Issue[] = []
  const clips = p.clips.filter(exportEnabled)
  for (const [name,label] of presets) {
    if (clips.some(c => c.gameName?.trim() === name)) continue
    const candidate = p.clips.find(c => c.gameName?.trim() === name) ?? p.clips.find(c => c.id === name)
    issues.push({severity:'error', clipId:candidate?.id, missing:candidate ? undefined : name,
      description:label + ' · 필수 동작 ' + name + '을 포함하세요.'})
  }
  for (const clip of clips) {
    const name = clip.gameName?.trim()
    const clipId = clip.id
    if (!name) {
      issues.push({severity:'error',clipId,description:clip.name + ' · 게임 이름을 지정하세요.'})
    } else if (clips.some(c => c !== clip && c.gameName?.trim() === name)) {
      issues.push({severity:'error',clipId,description:clip.name + ' · 게임 이름 중복 · ' + name})
    } else if (!Object.values(clip.tracks).some(keys => keys.length) && !clip.drawOrder?.length) {
      issues.push({severity:'warning',clipId,description:clip.name + ' · 키가 없어 기본 자세로 출력합니다.'})
    }
  }
  for (const slotId of ['eye_attach_slot','slash_mesh']) {
    if (!p.slots.some(s => s.kind === 'effect' && s.id === slotId && !s.excluded)) {
      issues.push({severity:'error',slotId, missing:p.slots.some(s => s.id === slotId) ? undefined : slotId,
        description:'필수 효과 슬롯을 포함하세요 · ' + slotId})
    }
  }
  const slots = p.slots.filter(s => !s.excluded)
  if (!slots.some(s => s.kind === 'art')) {
    issues.push({severity:'error',slotId:p.slots.find(s => s.kind === 'art')?.id,description:'내보낼 그림이 없습니다.'})
  }
  for (const slot of slots) {
    if (!p.bones.some(b => b.id === slot.boneId)) {
      issues.push({severity:'error',slotId:slot.id,description:slot.name + ' · 연결할 뼈를 지정하세요.'})
    }
    if (slots.some(s => s !== slot && s.id === slot.id)) {
      issues.push({severity:'error',slotId:slot.id,description:slot.name + ' · 슬롯 이름 중복 · ' + slot.id})
    }
  }
  return issues
}
