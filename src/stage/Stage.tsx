import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import type { StageTool } from './StageToolbar'
import { autoDetectRenderer, Container, Matrix, Sprite, Texture, type Renderer } from 'pixi.js'
// Use Pixi's CSP-safe implementations instead of runtime shader JS generation.
import 'pixi.js/unsafe-eval'
import { sample, type Pose } from '../animation/pose'
import { orderAt } from '../animation/slotOrder'
import { boneKeyFrames, keyNeighbors, neighborFrame, type Preview } from '../animation/playback'
import { eventLabels, eventsAt, slotFor } from '../animation/events'
import { ArtOverlay, type Artwork } from '../art/ArtPanel'
import type { Snapshot } from '../project/model'
import { Handles, type Manipulator } from '../rig/TransformControls'
import { clipBounds } from './preview'

export interface StageView {
  locked: boolean
  tool: StageTool
  choose: (tool: StageTool) => void
  toggleGrid: () => void
  toggleBones: () => void
  grid: boolean
  rig: boolean
  onZoom: (percent: number) => void
}

export interface StageProps {
  guides?: Preview
  snapshot: Snapshot
  pose: Pose
  clipId?: string | null
  selected?: string
  art?: Artwork
  view: StageView
  select?: (id: string) => void
  controls?: Manipulator
  camera?: Snapshot
  frame?: number
}

async function loadImage(bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]))
  const img = new Image()
  try {
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function loadTexture(bytes: Uint8Array, mask?: Uint8Array) {
  if (!mask) return Texture.from(await loadImage(bytes), true)
  const [img, alpha] = await Promise.all([loadImage(bytes), loadImage(mask)])
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(alpha, 0, 0)
  const texture = Texture.from(canvas, true)
  // Interpolating two complementary masks separately creates translucent seams.
  texture.source.scaleMode = 'nearest'
  return texture
}

function useTextures({ assets, masks, project: { slots } }: Snapshot) {
  const [ready, setReady] = useState(new Map<string, Texture>())
  const cache = useRef(new Map<string, {bytes: Uint8Array, mask?: Uint8Array, texture: Texture}>())
  const retired = useRef(new Set<Texture>())
  const [error, setError] = useState('')
  useEffect(() => {
    let disposed = false
    const loaded = new Map<string, Texture>()
    setError('')
    const textures = cache.current
    const keys = new Set<string>()
    const requests = slots.map(async slot => {
      if (slot.kind !== 'art') return
      const bytes = assets.get(slot.assetId)!
      const mask = slot.maskId ? masks.get(slot.maskId) : undefined
      const id = slot.maskId ?? slot.assetId
      if (keys.has(id)) return
      keys.add(id)
      const old = textures.get(id)
      if (old && old.bytes === bytes && old.mask === mask) {
        loaded.set(id, old.texture)
        return
      }
      try {
        const texture = await loadTexture(bytes, mask)
        if (disposed) texture.destroy(true)
        else {
          textures.set(id, {bytes, mask, texture})
          loaded.set(id, texture)
          if (old) retired.current.add(old.texture)
        }
      } catch {
        if (!disposed) setError(slot.name + ' 그림을 읽을 수 없습니다.')
      }
    })
    Promise.all(requests).then(() => {
      if (disposed) return
      setReady(loaded)
      for (const [id, entry] of textures) {
        if (keys.has(id)) continue
        retired.current.add(entry.texture)
        textures.delete(id)
      }
    })
    return () => { disposed = true }
  }, [assets, masks, slots])
  // Don't destroy a texture while the previous frame still references it.
  useEffect(() => {
    const active = new Set(ready.values())
    for (const texture of retired.current) {
      if (active.has(texture)) continue
      texture.destroy(true)
      retired.current.delete(texture)
    }
  }, [ready])
  useEffect(() => {
    const textures = cache.current
    return () => {
      for (const texture of retired.current) texture.destroy(true)
      retired.current.clear()
      for (const entry of textures.values()) entry.texture.destroy(true)
      textures.clear()
    }
  }, [])
  return { textures: ready, error }
}

export function Stage({ snapshot, pose: original, clipId = null, selected, frame = 0, art, guides,
  view: { grid, rig, onZoom, tool, locked }, select, controls, camera = snapshot }: StageProps) {
  const { project } = snapshot
  const clip = project.clips.find(c => c.id === clipId)
  const [draft, preview] = useState<Snapshot>()
  const pose = draft && art?.tool === 'move' ? sample(draft.project, clipId, frame) : original
  const host = useRef<HTMLDivElement>(null)
  const [renderer, setRenderer] = useState<Renderer>()
  const [failure, setFailure] = useState('')
  const [size, setSize] = useState({ width: 1, height: 1 })
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const bounds = useMemo(() => clipBounds(camera.project, clipId), [camera.project, clipId])
  const baseOrder = useMemo(() => project.slots.map(s => s.id), [project.slots])
  const keyFrames = useMemo(() => clip ? boneKeyFrames(clip.tracks) : [], [clip?.tracks])
  const { textures, error } = useTextures(snapshot)
  const scene = useMemo(() => new Container(), [])
  const layers = useMemo(() => [-1,1,0].map(direction => ({
    direction, group:new Container(), sprites:new Map<string,Sprite>(),
  })),[])
  const { width, height } = size
  const fitScale = Math.min(width / bounds.width, height / bounds.height) * 0.88
  const scale = fitScale * zoom
  const percent = Math.round(scale * 100)
  const presets = [50, 100, 200]
  const pick = !art?.tool && tool !== 'pan' ? select : undefined
  useLayoutEffect(() => onZoom(percent), [onZoom, percent])
  const x = width / 2 - (bounds.x + bounds.width / 2) * scale + pan.x
  const y = height / 2 - (bounds.y + bounds.height / 2) * scale + pan.y
  function fit() {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }
  function magnify(factor: number) {
    // Include every absolute preset in the fit-relative wheel and button range.
    const min = Math.min(0.1, Math.min(...presets) / 100 / fitScale)
    const max = Math.max(16, Math.max(...presets) / 100 / fitScale)
    // Resizing can leave the current zoom outside the new limits.
    setZoom(z => factor > 1
      ? Math.max(z, Math.min(max, z * factor))
      : Math.min(z, Math.max(min, z * factor)))
  }

  useEffect(fit, [clipId, project.id])

  useEffect(() => {
    const el = host.current!
    let disposed = false
    let instance: Renderer | undefined
    const observer = new ResizeObserver(([{ contentRect }]) =>
      setSize({ width: Math.max(1, contentRect.width), height: Math.max(1, contentRect.height) }))
    observer.observe(el)
    autoDetectRenderer({
      preference: ['webgl', 'canvas'], backgroundAlpha: 0, autoDensity: true,
      resolution: window.devicePixelRatio, antialias: true,
    }).then(r => {
      if (disposed) return r.destroy(true)
      instance = r
      el.appendChild(r.canvas)
      setRenderer(r)
    }).catch(() => {
      if (!disposed) setFailure('미리보기를 시작하지 못했습니다. 그래픽 설정을 확인해 주세요.')
    })
    return () => {
      disposed = true
      observer.disconnect()
      instance?.destroy(true)
    }
  }, [])

  useLayoutEffect(() => {
    for (const {direction,group,sprites} of layers) {
      scene.addChild(group)
      group.tint = direction < 0 ? 0x91d7ff : direction > 0 ? 0xffaf96 : 0xffffff
      for (const slot of project.slots) {
        if (slot.kind !== 'art' || slot.hidden) continue
        const texture = textures.get(slot.maskId ?? slot.assetId)
        if (!texture) continue
        const sprite = new Sprite(texture)
        sprite.anchor.set(slot.px / slot.width, slot.py / slot.height)
        sprites.set(slot.id, sprite)
        group.addChild(sprite)
      }
    }
    return () => {
      for (const {group,sprites} of layers) {
        scene.removeChild(group)
        for (const sprite of sprites.values()) sprite.destroy()
        sprites.clear()
      }
    }
  }, [textures, scene, project.slots, layers])

  useLayoutEffect(() => {
    renderer?.resize(width, height, window.devicePixelRatio)
  }, [renderer, width, height])

  useLayoutEffect(() => {
    if (!renderer) return
    scene.position.set(x, y)
    scene.scale.set(scale)
    const within = !!guides && !!clip && frame >= guides.start && frame <= guides.end
    const rangeStart = within ? guides.start : 0
    const rangeEnd = within ? guides.end : (clip?.endFrame ?? 0)
    const [prevKey, nextKey] = guides?.ghostMode === 'keys' && clip
      ? keyNeighbors(keyFrames, frame, rangeStart, rangeEnd)
      : [null, null]
    for (const {direction,group,sprites} of layers) {
      let layerFrame = frame
      if (direction) {
        group.visible = false
        if (!guides || !clip || !(direction < 0 ? guides.previous : guides.next)) continue
        if (guides.ghostMode === 'keys') {
          const target = direction < 0 ? prevKey : nextKey
          if (target === null) continue
          layerFrame = target
        } else {
          layerFrame = neighborFrame(frame, direction * guides.gap, rangeStart, rangeEnd)
        }
        group.alpha = guides.opacity / 100
        group.visible = true
      }
      const ordered = (!clip ? baseOrder : orderAt(baseOrder, clip.drawOrder ?? [], layerFrame))
        .filter(id => sprites.has(id))
      ordered.forEach((id, i) => {
        const sprite = sprites.get(id)!
        if (group.children[i] !== sprite) group.setChildIndex(sprite, i)
      })
      const shown = direction ? sample(project, clip!.id, layerFrame) : pose
      for (const slot of project.slots) {
        const sprite = sprites.get(slot.id)
        if (!sprite || slot.kind !== 'art') continue
        const { a, b, c, d, tx, ty } = shown.bones[slot.boneId].world
        const sx = slot.width / sprite.texture.width, sy = slot.height / sprite.texture.height
        sprite.setFromMatrix(new Matrix(a * sx, b * sx, c * sy, d * sy, tx, ty))
      }
    }
    renderer.render(scene)
  }, [renderer, scene, textures, project, pose, scale, x, y, frame, clip, guides, layers, keyFrames, baseOrder])

  return <section className="stage" aria-label="미리보기">
    <div className={'viewport' + (grid ? ' grid' : '')}
      onWheel={e => { if (!locked) magnify(e.deltaY < 0 ? 1.1 : 1 / 1.1) }}
      onPointerDown={e => { if (!art?.tool) e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={e => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          setPan(p => ({ x: p.x + e.movementX, y: p.y + e.movementY }))
        }
      }} onDoubleClick={fit}>
      <div className="surface" ref={host} />
      {guides && clip && <svg className="overlay preview-guides" width={width} height={height}>
        {guides.ground && <line className="ground-line" x1={0} x2={width}
          y1={y+guides.groundY*scale} y2={y+guides.groundY*scale} strokeDasharray="6 5" />}
        {guides.feet && [guides.leftFoot,guides.rightFoot].map((id,i) => {
          const slot = project.slots.find(s => s.id === id)
          if (!slot || slot.hidden || slot.kind !== 'art') return null
          const [,,a,b] = pose.slots[id].corners
          return <circle key={i} className="foot-marker" r="5" fill={i ? '#ff956b' : '#76cfff'}
            cx={x+(a.x+b.x)/2*scale} cy={y+(a.y+b.y)/2*scale} />
        })}
        {eventsAt(clip,frame).map((name,i) => {
          const anchor = pose.slots[slotFor(name)]?.anchor
          if (!anchor) return null
          const cx = x+anchor.x*scale, cy = y+anchor.y*scale
          return <g key={name} data-effect={name} transform={'translate('+cx+' '+cy+')'} stroke="#ffcc87">
            <circle r="10" fill="#402f1b88" />
            <path d="M-14 0H14 M0 -14V14"/>
            <text x={cx>width-90 ? -16 : 16} textAnchor={cx>width-90 ? 'end' : 'start'}
              y={cy<62 ? 6+i*18 : 6-i*18} fill="#ffe5bc" stroke="#11151b" strokeWidth="3"
              paintOrder="stroke">{eventLabels[name]}</text>
          </g>
        })}
      </svg>}
      {rig && <svg className="overlay rig-overlay" width={width} height={height}>
        {project.bones.filter(b => !b.hidden).map(b => {
          const m = pose.bones[b.id].world
          const p = b.parentId && !project.bones.find(parent => parent.id === b.parentId)?.hidden && pose.bones[b.parentId].world
          const cx = x + m.tx * scale, cy = y + m.ty * scale
          return <g key={b.id}>
            {p && <line x1={x + p.tx * scale} y1={y + p.ty * scale} x2={cx} y2={cy} />}
            <circle cx={cx} cy={cy} r={selected === b.id ? 6 : 4}
              className={pick ? 'rig-pick' : undefined}
              onPointerDown={e => {
                if (e.button !== 0 || !pick) return
                e.stopPropagation()
                pick(b.id)
              }}
              fill={selected === b.id ? 'var(--accent)' : 'var(--bg-panel)'}><title>{b.name}</title></circle>
          </g>
        })}
        {controls && tool !== 'pan' && <Handles key={controls.bone.id + !!controls.pivot}
          {...{ controls, x, y, scale, pose, tool }} />}
      </svg>}
      {art && <ArtOverlay art={art} pose={pose} x={x} y={y} scale={scale} preview={preview} />}
      {(failure || error) && <p role="alert">{failure || error}</p>}
    </div>
    <div className={art?.tool ? 'stage-zoom docked' : 'stage-zoom'} role="group" aria-label="화면 확대 및 축소">
      <button title="축소" disabled={locked} onClick={() => magnify(0.8)}><Minus /></button>
      <select className="zoom number" aria-label="확대율" disabled={locked} value={percent}
        onChange={e => setZoom(Number(e.target.value) / 100 / fitScale)}>
        {!presets.includes(percent) && <option disabled value={percent}>{percent}%</option>}
        {presets.map(n => <option key={n} value={n}>{n}%</option>)}
      </select>
      <button title="확대" disabled={locked} onClick={() => magnify(1.25)}><Plus /></button>
      <button title="화면 맞춤" disabled={locked} onClick={fit}><Maximize /></button>
    </div>
  </section>
}
