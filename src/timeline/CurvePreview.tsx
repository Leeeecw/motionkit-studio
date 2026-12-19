import { Spline } from 'lucide-react'
import type { Curve } from '../project/model'
import { CurvePath, modes } from './CurvePanel'

export function CurvePreview({interval,reason,disabled,edit}:{
  interval?: {initial:Curve, title:string}
  reason:string
  disabled:boolean
  edit:()=>void
}) {
  const curve = interval?.initial
  const mode = curve && modes[typeof curve === 'string' ? curve : 'bezier']
  return <section className="curve-preview" aria-label="보간 곡선">
    <h2>보간 곡선<small>{mode}</small></h2>
    <span title={interval?.title}>{interval?.title ?? reason}</span>
    {curve && <svg role="img" aria-label={mode + ' 보간'} viewBox="0 0 320 174">
      <CurvePath curve={curve} showControls />
      <circle cx="18" cy="150" r="5" />
      <circle cx="302" cy="24" r="5" />
    </svg>}
    <button title="곡선 편집" disabled={disabled || !curve} onClick={edit}><Spline />곡선 편집</button>
  </section>
}
