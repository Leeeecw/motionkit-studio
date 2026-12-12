// Manual fixture capture only. Execute only the known original editor, never user files.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createCanvas, loadImage } from '@napi-rs/canvas'

const html = readFileSync(new URL('../../outputs/MotionKit.html', import.meta.url), 'utf8')
assert.equal(createHash('sha256').update(html).digest('hex'),
  '6944b6ba96c71377d72dbb5cc2eb996568776569e5736de02d0b8f8f8fec01d8')

async function raster(url) {
  const image = await loadImage(Buffer.from(decodeURIComponent(url.split(',')[1])))
  const canvas = createCanvas(image.width, image.height)
  canvas.getContext('2d').drawImage(image, 0, 0)
  return { url: canvas.toDataURL('image/png') }
}

const rig = html.slice(html.indexOf('const presets='), html.indexOf('function options('))
const storage = html.slice(html.indexOf('function save(){'), html.indexOf('async function load('))
const capture = new Function('raster', `
  ${rig}
  ${storage}
  let file
  const saveAs = blob => file = blob, $ = () => ({})
  say = () => {}
  return (async () => {
    P = await demo()
    save()
    return { file, world, clips: P.clips }
  })()
`)
const { file, world, clips } = await capture(raster)
const saved = await file.text()
const { project, version, images } = JSON.parse(saved)
assert.equal(version, 'motionkit1')
assert.equal(project.parts.length, 10)
assert.equal(Object.keys(images).length, 10)
assert.deepEqual(clips.map(c => c.n), [60, 26, 38, 42, 18, 48, 54, 84])

const poses = []
for (const clip of clips) {
  for (let frame = 0; frame <= clip.n; frame++) {
    const bones = world(clip, frame)
    bones.delete('') // synthetic root
    assert.equal(bones.size, 10)
    poses.push({ clipId: clip.name, frame, bones: Object.fromEntries(bones) })
  }
}
assert.equal(poses.length, 378)
const fixtures = new URL('../fixtures/', import.meta.url)
mkdirSync(fixtures, { recursive: true })
writeFileSync(new URL('lumi.motion.json', fixtures), saved)
writeFileSync(new URL('poses.json', fixtures), '[\n' + poses.map(p => JSON.stringify(p)).join(',\n') + '\n]\n')
console.log(project.parts.length, 'parts,', clips.length, 'clips,', poses.length, 'frames')
