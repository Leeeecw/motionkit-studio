import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import tauriConfig from '../src-tauri/tauri.conf.json'
import capabilities from '../src-tauri/capabilities/default.json'
import pkg from '../package.json'
import pkgLock from '../package-lock.json'

it('uses a single stable endpoint', () => {
  expect(tauriConfig.productName).toBe('MotionKit Studio')
  expect(tauriConfig.identifier).toBe('studio.motionkit.editor')
  expect(tauriConfig.version).toBe('0.2.0')
  expect(tauriConfig.app.security.csp).toBe(
    "default-src 'self'; connect-src 'self' ipc: http://ipc.localhost; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:",
  )

  expect(tauriConfig.bundle.windows.nsis.installMode).toBe('currentUser')
  expect(tauriConfig.bundle.windows.webviewInstallMode.type).toBe('offlineInstaller')
  expect((tauriConfig.bundle as { createUpdaterArtifacts?: unknown }).createUpdaterArtifacts).not.toBe(true)

  const updater = (tauriConfig as {
    plugins?: {
      updater?: {
        pubkey?: string
        endpoints?: string[]
        windows?: { installMode?: string }
      }
    }
  }).plugins?.updater
  expect(updater?.endpoints).toEqual([
    'https://github.com/Leeeecw/motionkit-studio/releases/latest/download/latest.json',
  ])
  expect(updater?.windows?.installMode).toBe('passive')
  expect(updater?.pubkey).toBe('')

  expect(capabilities.windows).toEqual(['main'])
  expect(capabilities.permissions).toContain('updater:allow-check')
  expect(capabilities.permissions).toContain('updater:allow-download')
  expect(capabilities.permissions).toContain('updater:allow-install')
  expect(capabilities.permissions).not.toContain('updater:allow-download-and-install')
  expect(capabilities.permissions).not.toContain('updater:default')

  const cargoToml = readFileSync('src-tauri/Cargo.toml', 'utf8')
  expect(cargoToml).toMatch(/^\s*name\s*=\s*"motionkit-studio"/m)
  expect(cargoToml).toMatch(/^\s*version\s*=\s*"0\.2\.0"/m)
  expect(cargoToml).toMatch(/^\s*tauri-plugin-updater\s*=/m)

  const cargoLock = readFileSync('src-tauri/Cargo.lock', 'utf8')
  expect(cargoLock).toMatch(/\[\[package\]\]\r?\nname = "motionkit-studio"\r?\nversion = "0\.2\.0"/)
  expect(cargoLock).toMatch(/\[\[package\]\]\r?\nname = "tauri-plugin-updater"\r?\nversion = "2\./)

  expect(pkg.version).toBe('0.2.0')
  expect(pkgLock.version).toBe('0.2.0')
  expect(pkgLock.packages[''].version).toBe('0.2.0')
})
