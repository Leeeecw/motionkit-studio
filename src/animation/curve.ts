import type { Curve } from '../project/model'

export function validCurve(curve:Curve, scale = false) {
  if (typeof curve === 'string') return ['linear','hold','ease'].includes(curve)
  if (curve?.type !== 'bezier') return false
  const {x1,x2,y1,y2} = curve
  // Keeping scale controls in the unit interval protects even after keys are moved.
  return [x1,x2,y1,y2].every(Number.isFinite) && 0 <= x1 && x1 <= x2 && x2 <= 1 &&
    (!scale || (0 <= y1 && y1 <= 1 && 0 <= y2 && y2 <= 1))
}

function cubic(a:number,b:number,t:number) {
  const u = 1-t
  return 3*u*u*t*a + 3*u*t*t*b + t*t*t
}

export function ease(curve:Curve,t:number):number {
  if (curve === 'hold') return t < 1 ? 0 : 1
  if (curve === 'ease') return t*t*(3-2*t)
  if (curve === 'linear') return t
  if (!validCurve(curve)) throw new Error('베지어 제어점과 시간 순서를 확인하세요.')
  if (t <= 0 || t >= 1) return t <= 0 ? 0 : 1
  // Bisection stays stable even when the time tangent is zero.
  let low = 0, high = 1
  for (let i = 0; i < 40; i++) {
    const mid = (low+high)/2
    if (cubic(curve.x1,curve.x2,mid) < t) low = mid
    else high = mid
  }
  return cubic(curve.y1,curve.y2,(low+high)/2)
}
