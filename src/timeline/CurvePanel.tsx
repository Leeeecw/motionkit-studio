import { useModal } from '../ui/useModal'
import { useState, type PointerEvent } from 'react'
import { Spline } from 'lucide-react'
import { validCurve } from '../animation/curve'
import type { Curve } from '../project/model'

export const modes = {linear:'선형',hold:'유지',ease:'부드러움',bezier:'베지어'}
type Mode = keyof typeof modes
const fields = ['x1','y1','x2','y2'] as const
const left = 18, width = 284, bottom = 150, height = 126
const X = (t:number) => left+t*width
const Y = (t:number) => bottom-t*height

export function CurvePath({curve,showControls = false}:{curve:Curve,showControls?:boolean}) {
  const path = curve === 'linear' ? 'L302 24' : curve === 'hold' ? 'H302 V24'
    : curve === 'ease' ? 'C112.667 150 207.333 24 302 24'
    : ['C',X(curve.x1),Y(curve.y1),X(curve.x2),Y(curve.y2),302,24].join(' ')
  return <>
    {showControls && typeof curve !== 'string' &&
      <g stroke="var(--accent-hover)" strokeWidth="2" fill="var(--bg-input)">
        <line x1={X(0)} y1={Y(0)} x2={X(curve.x1)} y2={Y(curve.y1)} />
        <line x1={X(1)} y1={Y(1)} x2={X(curve.x2)} y2={Y(curve.y2)} />
        <circle r="5" cx={X(curve.x1)} cy={Y(curve.y1)} />
        <circle r="5" cx={X(curve.x2)} cy={Y(curve.y2)} />
      </g>}
    <path d={'M18 150 '+path} stroke="var(--accent)" strokeWidth="3" fill="none"/>
  </>
}

export function CurvePanel({initial,title,scale,apply,close}:{
  initial:Curve, title:string, scale:boolean, apply:(curve:Curve)=>void, close:()=>void
}) {
  const dialog = useModal()
  const [mode,choose] = useState<Mode>(typeof initial === 'string' ? initial : 'bezier')
  const start = typeof initial === 'string' ? {x1:0.25,y1:0,x2:0.75,y2:1} : initial
  const [points,change] = useState({x1:String(start.x1),x2:String(start.x2),y1:String(start.y1),y2:String(start.y2)})
  const bezier = {type:'bezier',x1:+points.x1,x2:+points.x2,y1:+points.y1,y2:+points.y2} as const
  const curve = mode === 'bezier' ? bezier : mode
  const valid = validCurve(curve,scale) && (mode !== 'bezier' || fields.every(k => points[k]))
  const {x1,x2,y1,y2} = bezier

  function handle(id:1|2,px:number,py:number) {
    function drag(e:PointerEvent<SVGCircleElement>) {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
      const svg = e.currentTarget.ownerSVGElement!
      const p = new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
      const x = Math.min(id === 1 ? x2 : 1, Math.max(id === 1 ? 0 : x1,(p.x-left)/width))
      const y = Math.min(1, Math.max(0,(bottom-p.y)/height))
      change({...points,['x'+id]:String(+x.toFixed(3)),['y'+id]:String(+y.toFixed(3))})
    }
    return <>
      <line x1={X(id-1)} y1={Y(id-1)} x2={X(px)} y2={Y(py)} stroke="#ffbe80"/>
      <circle r="7" cx={X(px)} cy={Y(py)} fill="#ffbe80"
        onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={drag} />
    </>
  }

  return <dialog aria-label="구간 곡선" className="recovery clip-dialog motion-dialog" ref={dialog} onCancel={close}>
    <h2><Spline />구간 곡선</h2>
    <div className="dialog-body">
      <p>{title}</p>
      <div className="curve-options">
        {(Object.keys(modes) as Mode[]).map(key => <button key={key} title={modes[key]} aria-pressed={mode === key}
          onClick={() => choose(key)}>{modes[key]}</button>)}
      </div>
      <svg viewBox="0 0 320 174" className="curve-graph" aria-label="시간에 따른 변화량">
        <path d="M18 24H302V150H18Z M160 24V150 M18 87H302" stroke="#303e4d" fill="none"/>
        <path d="M18 150L302 24" stroke="#647788" strokeDasharray="4 5"/>
        {valid && <CurvePath curve={curve}/>}
        {mode === 'bezier' && valid && <>{handle(1,x1,y1)}{handle(2,x2,y2)}</>}
      </svg>
      {mode === 'bezier' && <>
        <div className="motion-pair">{fields.map(key => <label key={key}>{key.toUpperCase()}
          <input type="number" step="0.01" aria-label={key.toUpperCase()} value={points[key]}
            onChange={e => change({...points,[key]:e.target.value})} /></label>)}</div>
        <p role={valid ? undefined : 'alert'}>0 ≤ X1 ≤ X2 ≤ 1 {scale ? ' · 크기의 Y값은 0~1' : ' · 점을 끌거나 숫자를 입력하세요.'}</p>
      </>}
    </div>
    <div className="clip-actions"><button title="곡선 취소" onClick={close}>취소</button>
      <button title="곡선 적용" disabled={!valid} onClick={() => apply(curve)}>적용</button></div>
  </dialog>
}
