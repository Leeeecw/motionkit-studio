// From the repository root: node qa/export.mjs "input.mks" "output.zip"
import { execFileSync } from 'node:child_process'
import { runnerImport } from 'vite'

const [, , source, destination] = process.argv
if (!source || !destination) throw new Error('Usage: node qa/export.mjs input.mks output.zip')
const args = ['run','--offline','--quiet','--manifest-path','src-tauri/Cargo.toml','--example','bundle','--',source]
const project = JSON.parse(execFileSync('cargo',args,{maxBuffer:128*1024*1024}))
const {module:{bundleRequest}} = await runnerImport('./src/export/request.ts',{configFile:false})
const output = bundleRequest(project)
execFileSync('cargo',[...args,destination],{input:JSON.stringify(output)})
console.log(destination, output.regions.length, 'regions,', Object.keys(JSON.parse(output.json).animations).length, 'animations')
