import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bone, Grid2X2, Maximize, Minus, Monitor, Plus } from 'lucide-react'
import { autoDetectRenderer, Container, Matrix, Sprite, Texture, type Renderer } from 'pixi.js'
// Use Pixi's CSP-safe implementations instead of runtime shader JS generation.
import 'pixi.js/unsafe-eval'
import type { Pose } from '../animation/pose'
import type { Snapshot } from '../project/model'
import { clipBounds } from './preview'

interface StageProps {
  snapshot: Snapshot
  pose: Pose
  clipId?: string | null
  selected?: string
}

async function loadTexture(bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
  const img = new Image()
  try {
    img.src = url
    await img.decode()
    return Texture.from(img, true)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function useTextures(assets: Snapshot['assets']) {
  const [ready, setReady] = useState<{ assets: Snapshot['assets'], loaded: Map<string, Texture> }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let disposed = false
    const loaded = new Map<string, Texture>()
    setError('')
    Promise.all(Array.from(assets, async ([id, bytes]) => {
      try {
        const texture = await loadTexture(bytes)
        if (disposed) texture.destroy(true)
        else loaded.set(id, texture)
      } catch {
        if (!disposed) setError(id + ' 그림을 읽을 수 없습니다.')
      }
    })).then(() => { if (!disposed) setReady({ assets, loaded }) })
    return () => {
      disposed = true
      for (const texture of loaded.values()) texture.destroy(true)
      loaded.clear()
    }
  }, [assets])
  return { textures: ready?.assets === assets ? ready.loaded : undefined, error }
}

export function Stage({ snapshot, pose, clipId = null, selected }: StageProps) {
  const { project } = snapshot
  const host = useRef<HTMLDivElement>(null)
  const [renderer, setRenderer] = useState<Renderer>()
  const [failure, setFailure] = useState('')
  const [size, setSize] = useState({ width: 1, height: 1 })
  const [grid, setGrid] = useState(true)
  const [rig, setRig] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const bounds = useMemo(() => clipBounds(project, clipId), [project, clipId])
  const { textures, error } = useTextures(snapshot.assets)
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
      const texture = textures?.get(slot.assetId)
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
      <h2><Monitor />미리보기</h2>
      <span className="grow" />
      <button title="격자 표시" aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid2X2 /></button>
      <button title="뼈대 표시" aria-pressed={rig} onClick={() => setRig(!rig)}><Bone /></button>
      <span className="divider" />
      <button title="축소" onClick={() => magnify(0.8)}><Minus /></button>
      <span className="zoom number">{Math.round(scale * 100)}%</span>
      <button title="확대" onClick={() => magnify(1.25)}><Plus /></button>
      <button title="화면 맞춤" onClick={fit}><Maximize /></button>
    </div>
    <div className={'viewport' + (grid ? ' grid' : '')}
      onWheel={e => magnify(e.deltaY < 0 ? 1.1 : 1 / 1.1)}
      onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          setPan(p => ({ x: p.x + e.movementX, y: p.y + e.movementY }))
        }
      }} onDoubleClick={fit}>
      <div className="surface" ref={host} />
      {rig && <svg className="overlay" width={width} height={height}>
        {project.bones.filter(b => !b.hidden).map(b => {
          const m = pose.bones[b.id].world, p = b.parentId && pose.bones[b.parentId].world
          const cx = x + m.tx * scale, cy = y + m.ty * scale
          return <g key={b.id}>
            {p && <line x1={x + p.tx * scale} y1={y + p.ty * scale} x2={cx} y2={cy} />}
            <circle cx={cx} cy={cy} r={selected === b.id ? 6 : 4}
              fill={selected === b.id ? 'var(--mint)' : '#20323b'} />
          </g>
        })}
      </svg>}
      {(failure || error) && <p role="alert">{failure || error}</p>}
    </div>
  </section>
}
