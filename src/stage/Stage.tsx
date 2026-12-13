import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bone, Clapperboard, Grid2X2, Maximize, Minus, Monitor, Plus } from 'lucide-react'
import { autoDetectRenderer, Container, Matrix, Sprite, Texture, type Renderer } from 'pixi.js'
// Use Pixi's CSP-safe implementations instead of runtime shader JS generation.
import 'pixi.js/unsafe-eval'
import { sample, type Pose } from '../animation/pose'
import { ArtOverlay, type Artwork } from '../art/ArtPanel'
import type { Snapshot } from '../project/model'
import { Handles, type Manipulator } from '../rig/TransformControls'
import { clipBounds } from './preview'

export interface StageProps {
  snapshot: Snapshot
  pose: Pose
  clipId?: string | null
  selected?: string
  art?: Artwork
  setup?: boolean
  switchMode?: () => void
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

export function Stage({ snapshot, pose: original, clipId = null, selected, frame = 0, art,
  setup, switchMode, select, controls, camera = snapshot }: StageProps) {
  const { project } = snapshot
  const [draft, preview] = useState<Snapshot>()
  const pose = draft && art?.tool === 'move' ? sample(draft.project, clipId, frame) : original
  const host = useRef<HTMLDivElement>(null)
  const [renderer, setRenderer] = useState<Renderer>()
  const [failure, setFailure] = useState('')
  const [size, setSize] = useState({ width: 1, height: 1 })
  const [grid, setGrid] = useState(true)
  const [rig, setRig] = useState(!!setup)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const bounds = useMemo(() => clipBounds(camera.project, clipId), [camera.project, clipId])
  const { textures, error } = useTextures(snapshot)
  const scene = useMemo(() => new Container(), [])
  const sprites = useRef(new Map<string, Sprite>())
  const { width, height } = size
  const scale = Math.min(width / bounds.width, height / bounds.height) * 0.88 * zoom
  const x = width / 2 - (bounds.x + bounds.width / 2) * scale + pan.x
  const y = height / 2 - (bounds.y + bounds.height / 2) * scale + pan.y
  function fit() {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }
  function magnify(factor: number) {
    setZoom(z => Math.min(16, Math.max(0.1, z * factor)))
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
    const map = sprites.current
    for (const slot of project.slots) {
      if (slot.kind !== 'art' || slot.hidden) continue
      const texture = textures.get(slot.maskId ?? slot.assetId)
      if (!texture) continue
      const sprite = new Sprite(texture)
      sprite.anchor.set(slot.px / slot.width, slot.py / slot.height)
      map.set(slot.id, sprite)
      scene.addChild(sprite)
    }
    return () => {
      for (const sprite of map.values()) sprite.destroy()
      map.clear()
    }
  }, [textures, scene, project.slots])

  useLayoutEffect(() => {
    renderer?.resize(width, height, window.devicePixelRatio)
  }, [renderer, width, height])

  useLayoutEffect(() => {
    if (!renderer) return
    scene.position.set(x, y)
    scene.scale.set(scale)
    for (const slot of project.slots) {
      const sprite = sprites.current.get(slot.id)
      if (!sprite || slot.kind !== 'art') continue
      const { a, b, c, d, tx, ty } = pose.bones[slot.boneId].world
      const sx = slot.width / sprite.texture.width, sy = slot.height / sprite.texture.height
      sprite.setFromMatrix(new Matrix(a * sx, b * sx, c * sy, d * sy, tx, ty))
    }
    renderer.render(scene)
  }, [renderer, scene, textures, project.slots, pose, scale, x, y])

  return <section className="stage" aria-label="미리보기">
    <div className="bar">
      {switchMode || setup || art ? <div className="rig-modes">
        <button aria-pressed={!!setup} disabled={!switchMode} title="뼈대 설정"
          onClick={setup ? undefined : switchMode}><Bone />뼈대 설정</button>
        <button aria-pressed={!setup} disabled={!switchMode} title="애니메이션"
          onClick={setup ? switchMode : undefined}><Clapperboard />애니메이션</button>
      </div> : <h2><Monitor />미리보기</h2>}
      <span className="grow" />
      <button title="격자 표시" aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid2X2 /></button>
      <button title="뼈대 표시 · 선택한 뼈 이동과 회전" aria-pressed={rig} onClick={() => setRig(!rig)}><Bone /></button>
      <span className="divider" />
      <button title="축소" onClick={() => magnify(0.8)}><Minus /></button>
      <span className="zoom number">{Math.round(scale * 100)}%</span>
      <button title="확대" onClick={() => magnify(1.25)}><Plus /></button>
      <button title="화면 맞춤" onClick={fit}><Maximize /></button>
    </div>
    <div className={'viewport' + (grid ? ' grid' : '')}
      onWheel={e => magnify(e.deltaY < 0 ? 1.1 : 1 / 1.1)}
      onPointerDown={e => { if (!art?.tool) e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={e => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          setPan(p => ({ x: p.x + e.movementX, y: p.y + e.movementY }))
        }
      }} onDoubleClick={fit}>
      <div className="surface" ref={host} />
      {rig && <svg className="overlay" width={width} height={height}>
        {project.bones.filter(b => !b.hidden).map(b => {
          const m = pose.bones[b.id].world
          const p = b.parentId && !project.bones.find(parent => parent.id === b.parentId)?.hidden && pose.bones[b.parentId].world
          const cx = x + m.tx * scale, cy = y + m.ty * scale
          return <g key={b.id}>
            {p && <line x1={x + p.tx * scale} y1={y + p.ty * scale} x2={cx} y2={cy} />}
            <circle cx={cx} cy={cy} r={selected === b.id ? 6 : 4}
              className={select && !art?.tool ? 'rig-pick' : undefined}
              onPointerDown={e => {
                if (e.button !== 0 || !select || art?.tool) return
                e.stopPropagation()
                select(b.id)
              }}
              fill={selected === b.id ? 'var(--mint)' : '#20323b'}><title>{b.name}</title></circle>
          </g>
        })}
        {controls && <Handles key={controls.bone.id + !!controls.pivot}
          {...{ controls, x, y, scale, pose }} />}
      </svg>}
      {art && <ArtOverlay art={art} pose={pose} x={x} y={y} scale={scale} preview={preview} />}
      {(failure || error) && <p role="alert">{failure || error}</p>}
    </div>
  </section>
}
