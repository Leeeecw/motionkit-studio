import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

interface ReleaseModule {
  parseMinisignPublicKey: (pubkey: string) => { keyIdHex: string; rawPublicKey: Buffer }
  verifyMinisignSignature: (filePath: string, sigContent: string, pubkey: string) => Promise<{
    trustedComment: string
    keyIdHex: string
  }>
  runPreflight: (options: Record<string, unknown>) => Promise<{
    tag: string
    version: string
    repo: string
    commit: string
  }>
  buildManifest: (dir: string, options: Record<string, unknown>) => Promise<{
    version: string
    installerName: string
    sigName: string
    sha256: string
    files: string[]
    latest: {
      version: string
      notes: string
      pub_date: string
      platforms: Record<string, { signature: string; url: string }>
    }
  }>
  verifyReleaseDir: (dir: string, options: Record<string, unknown>) => Promise<{
    ok: boolean
    version: string
    installer: string
    url: string
  }>
  executeReleasePipeline: (options: Record<string, unknown>) => Promise<{
    published: boolean
    releaseId: string | number
    assets: string[]
  }>
}

const repoRoot = resolve('.')
const releaseScriptPath = join(repoRoot, 'tools', 'release.mjs')

// These tests create a separate repository whose tag and SHA are independent of the CI checkout.
function tagEvent(tag: string) {
  return {
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REPOSITORY: 'Leeeecw/motionkit-studio',
    GITHUB_REF: `refs/tags/${tag}`,
    GITHUB_REF_NAME: tag,
  }
}

async function loadReleaseModule(): Promise<ReleaseModule> {
  return await import(pathToFileURL(releaseScriptPath).href) as ReleaseModule
}

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function createEphemeralMinisignKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const spki = publicKey.export({ format: 'der', type: 'spki' })
  const rawPub = spki.subarray(spki.length - 32)
  const keyId = randomBytes(8)
  const keyIdHex = Buffer.from(keyId).reverse().toString('hex').toUpperCase()
  const pubBox = Buffer.concat([Buffer.from('Ed'), keyId, rawPub]).toString('base64')
  const pubText = `untrusted comment: minisign public key: ${keyIdHex}\n${pubBox}\n`
  const tauriPubKey = Buffer.from(pubText, 'utf8').toString('base64')

  function signBytes(data: Buffer, fileName = 'MotionKit Studio_0.2.0_x64-setup.exe', version = '0.2.0'): string {
    const digest = createHash('blake2b512').update(data).digest()
    const fileSig = sign(null, digest, privateKey)
    const sigLine = Buffer.concat([Buffer.from('ED'), keyId, fileSig]).toString('base64')
    const trustedComment = `timestamp:1765627200\tfile:${fileName}\tversion:${version}`
    const globalSig = sign(null, Buffer.concat([fileSig, Buffer.from(trustedComment, 'utf8')]), privateKey).toString('base64')
    const rawSig = [
      'untrusted comment: signature from tauri secret key',
      sigLine,
      `trusted comment: ${trustedComment}`,
      globalSig,
      '',
    ].join('\n')
    return Buffer.from(rawSig, 'utf8').toString('base64')
  }

  return { tauriPubKey, signBytes }
}

function createFixtureRepo(version = '0.2.0', tag = `v${version}`) {
  const root = makeTempDir('mk-release-repo-')
  mkdirSync(join(root, 'src-tauri'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'motionkit-studio', version }, null, 2))
  writeFileSync(join(root, 'src-tauri', 'tauri.conf.json'), JSON.stringify({
    productName: 'MotionKit Studio',
    version,
    identifier: 'studio.motionkit.editor',
  }, null, 2))
  writeFileSync(join(root, 'src-tauri', 'Cargo.toml'), [
    '[package]',
    'name = "motionkit-studio"',
    `version = "${version}"`,
    'edition = "2021"',
    '',
    '[dependencies]',
    'tauri = "2"',
  ].join('\n'))

  const gitQuiet = (args: string[]) => execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  gitQuiet(['init', '-b', 'main'])
  gitQuiet(['remote', 'add', 'origin', 'https://github.com/Leeeecw/motionkit-studio.git'])
  gitQuiet(['add', '.'])
  gitQuiet(['-c', 'core.autocrlf=false', '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'chore: release fixture'])
  const headSha = gitQuiet(['rev-parse', 'HEAD']).trim()
  if (tag) gitQuiet(['tag', tag])
  return { root, headSha }
}

function createFastRepoFiles(version = '0.2.0') {
  const root = makeTempDir('mk-release-fast-')
  mkdirSync(join(root, 'src-tauri'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'motionkit-studio', version }, null, 2))
  writeFileSync(join(root, 'src-tauri', 'tauri.conf.json'), JSON.stringify({
    productName: 'MotionKit Studio',
    version,
    identifier: 'studio.motionkit.editor',
  }, null, 2))
  writeFileSync(join(root, 'src-tauri', 'Cargo.toml'), [
    '[package]',
    'name = "motionkit-studio"',
    `version = "${version}"`,
    'edition = "2021"',
  ].join('\n'))
  const headSha = '0123456789abcdef0123456789abcdef01234567'
  const execGit = (_cwd: string, args: string[]) => {
    if (args[0] === 'remote') return 'https://github.com/Leeeecw/motionkit-studio.git'
    if (args[0] === 'rev-parse') return headSha
    if (args[0] === 'merge-base') return ''
    return ''
  }
  return { root, headSha, execGit }
}

function createNsisBundle(version: string, signer: ReturnType<typeof createEphemeralMinisignKeys>) {
  const bundleDir = makeTempDir('mk-release-bundle-')
  const exeName = `MotionKit Studio_${version}_x64-setup.exe`
  const installerBytes = Buffer.from(`MZ-FAKE-NSIS-INSTALLER-${version}-${'A'.repeat(256)}`, 'utf8')
  const exePath = join(bundleDir, exeName)
  writeFileSync(exePath, installerBytes)
  const sigContent = signer.signBytes(installerBytes, exeName, version)
  writeFileSync(`${exePath}.sig`, sigContent, 'utf8')
  return { bundleDir, exePath, installerBytes, sigContent }
}

describe('Windows release updater pipeline', () => {
  it('publishes verified stable release with 4 assets and exact metadata', async () => {
    const mod = await loadReleaseModule()
    const keys = createEphemeralMinisignKeys()
    const { root, headSha } = createFixtureRepo('0.2.0', 'v0.2.0')
    const { bundleDir, sigContent } = createNsisBundle('0.2.0', keys)
    const downloadDir = makeTempDir('mk-release-dl-')

    const uploaded = new Map<string, Buffer>()
    const createDraft = vi.fn(async () => ({ id: 42 }))
    const uploadAsset = vi.fn(async (_releaseId: number, name: string, data: Buffer) => {
      uploaded.set(name, Buffer.from(data))
    })
    const listDraftAssets = vi.fn(async () =>
      Array.from(uploaded.keys()).map((name, idx) => ({ id: idx + 1, name })),
    )
    const downloadAsset = vi.fn(async (assetId: number) => {
      const names = Array.from(uploaded.keys())
      return uploaded.get(names[assetId - 1])!
    })
    const publish = vi.fn(async () => {})

    const result = await mod.executeReleasePipeline({
      env: tagEvent('v0.2.0'),
      cwd: root,
      bundleDir,
      downloadDir,
      tag: 'v0.2.0',
      sha: headSha,
      publicKey: keys.tauriPubKey,
      notes: '모션키트 스튜디오 0.2.0 안정 업데이트입니다.',
      checkReleaseExists: async () => ({ exists: false }),
      github: { createDraft, uploadAsset, listDraftAssets, downloadAsset, publish },
    })

    expect(result.published).toBe(true)
    expect(createDraft).toHaveBeenCalledTimes(1)
    expect(createDraft).toHaveBeenCalledWith(expect.objectContaining({
      tag: 'v0.2.0',
      draft: true,
      prerelease: false,
    }))
    expect(uploadAsset).toHaveBeenCalledTimes(4)
    expect(Array.from(uploaded.keys()).sort()).toEqual([
      'MotionKit-Studio-0.2.0-x64-setup.exe',
      'MotionKit-Studio-0.2.0-x64-setup.exe.sig',
      'SHA256SUMS.txt',
      'latest.json',
    ])

    const latest = JSON.parse(uploaded.get('latest.json')!.toString('utf8'))
    expect(latest.version).toBe('0.2.0')
    expect(latest.notes).toBe('모션키트 스튜디오 0.2.0 안정 업데이트입니다.')
    expect(Date.parse(latest.pub_date)).not.toBeNaN()
    expect(Object.keys(latest.platforms)).toEqual(['windows-x86_64'])
    expect(latest.platforms['windows-x86_64']).toEqual({
      signature: sigContent,
      url: 'https://github.com/Leeeecw/motionkit-studio/releases/download/v0.2.0/MotionKit-Studio-0.2.0-x64-setup.exe',
    })
    expect(publish).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledWith(42, expect.objectContaining({ draft: false, make_latest: 'true' }))
  })

  it('does not publish a partial release on tag mismatch, prerelease, signature, tamper, platform, reuse, or upload failures', async () => {
    const mod = await loadReleaseModule()

    const runFailureCase = async (setup: () => Promise<{
      root: string
      headSha: string
      bundleDir: string
      tag: string
      publicKey: string
      execGit?: (cwd: string, args: string[]) => string
      checkReleaseExists?: () => Promise<{ exists: boolean }>
      mutateManifest?: (dir: string) => void
      mutateDownload?: (uploaded: Map<string, Buffer>) => void
      failUploadAt?: number
    }>) => {
      const cfg = await setup()
      const downloadDir = makeTempDir('mk-release-fail-dl-')
      const uploaded = new Map<string, Buffer>()
      let uploadCount = 0
      const publish = vi.fn(async () => {})

      const github = {
        createDraft: vi.fn(async () => ({ id: 99 })),
        uploadAsset: vi.fn(async (_id: number, name: string, data: Buffer) => {
          uploadCount += 1
          if (cfg.failUploadAt && uploadCount === cfg.failUploadAt) {
            throw new Error('simulated upload network error')
          }
          uploaded.set(name, Buffer.from(data))
        }),
        listDraftAssets: vi.fn(async () => {
          cfg.mutateDownload?.(uploaded)
          return Array.from(uploaded.keys()).map((name, idx) => ({ id: idx + 1, name }))
        }),
        downloadAsset: vi.fn(async (assetId: number) => {
          const names = Array.from(uploaded.keys())
          return uploaded.get(names[assetId - 1])!
        }),
        publish,
      }

      await expect(mod.executeReleasePipeline({
        env: tagEvent(cfg.tag),
        cwd: cfg.root,
        bundleDir: cfg.bundleDir,
        downloadDir,
        tag: cfg.tag,
        sha: cfg.headSha,
        publicKey: cfg.publicKey,
        execGit: cfg.execGit,
        mutateBeforeUpload: cfg.mutateManifest,
        checkReleaseExists: cfg.checkReleaseExists ?? (async () => ({ exists: false })),
        github,
      })).rejects.toThrow()

      expect(publish).not.toHaveBeenCalled()
    }

    // 1. Tag mismatch
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.1')
      const { bundleDir } = createNsisBundle('0.2.1', keys)
      return { root, headSha, execGit, bundleDir, tag: 'v0.2.0', publicKey: keys.tauriPubKey }
    })

    // 2. Prerelease tag
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.0')
      const { bundleDir } = createNsisBundle('0.2.0', keys)
      return { root, headSha, execGit, bundleDir, tag: 'v0.2.0-rc.1', publicKey: keys.tauriPubKey }
    })

    // 3. Reused existing tag / already published release
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.0')
      const { bundleDir } = createNsisBundle('0.2.0', keys)
      return {
        root,
        headSha,
        execGit,
        bundleDir,
        tag: 'v0.2.0',
        publicKey: keys.tauriPubKey,
        checkReleaseExists: async () => ({ exists: true }),
      }
    })

    // 4a. Missing .sig before manifest generation
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.0')
      const { bundleDir, exePath } = createNsisBundle('0.2.0', keys)
      rmSync(`${exePath}.sig`)
      return { root, headSha, execGit, bundleDir, tag: 'v0.2.0', publicKey: keys.tauriPubKey }
    })

    // 4b. Missing signature in downloaded draft
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.0')
      const { bundleDir } = createNsisBundle('0.2.0', keys)
      return {
        root,
        headSha,
        execGit,
        bundleDir,
        tag: 'v0.2.0',
        publicKey: keys.tauriPubKey,
        mutateDownload: uploaded => {
          uploaded.delete('MotionKit-Studio-0.2.0-x64-setup.exe.sig')
        },
      }
    })

    // 5. Replaced signature (signed by another key)
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const otherKeys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.0')
      const { bundleDir, installerBytes } = createNsisBundle('0.2.0', keys)
      const rogueSig = otherKeys.signBytes(installerBytes, 'MotionKit-Studio-0.2.0-x64-setup.exe', '0.2.0')
      return {
        root,
        headSha,
        execGit,
        bundleDir,
        tag: 'v0.2.0',
        publicKey: keys.tauriPubKey,
        mutateDownload: uploaded => {
          uploaded.set('MotionKit-Studio-0.2.0-x64-setup.exe.sig', Buffer.from(rogueSig, 'utf8'))
          const latest = JSON.parse(uploaded.get('latest.json')!.toString('utf8'))
          latest.platforms['windows-x86_64'].signature = rogueSig
          uploaded.set('latest.json', Buffer.from(JSON.stringify(latest), 'utf8'))
        },
      }
    })

    // 6. Tampered installer
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.0')
      const { bundleDir } = createNsisBundle('0.2.0', keys)
      return {
        root,
        headSha,
        execGit,
        bundleDir,
        tag: 'v0.2.0',
        publicKey: keys.tauriPubKey,
        mutateDownload: uploaded => {
          const buf = Buffer.from(uploaded.get('MotionKit-Studio-0.2.0-x64-setup.exe')!)
          buf[buf.length - 1] ^= 0xff
          uploaded.set('MotionKit-Studio-0.2.0-x64-setup.exe', buf)
        },
      }
    })

    // 7. Wrong platform in latest.json
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.0')
      const { bundleDir } = createNsisBundle('0.2.0', keys)
      return {
        root,
        headSha,
        execGit,
        bundleDir,
        tag: 'v0.2.0',
        publicKey: keys.tauriPubKey,
        mutateDownload: uploaded => {
          const latest = JSON.parse(uploaded.get('latest.json')!.toString('utf8'))
          latest.platforms = { 'linux-x86_64': latest.platforms['windows-x86_64'] }
          uploaded.set('latest.json', Buffer.from(JSON.stringify(latest), 'utf8'))
        },
      }
    })

    // 8. Partial upload failure (3rd asset upload rejects)
    await runFailureCase(async () => {
      const keys = createEphemeralMinisignKeys()
      const { root, headSha, execGit } = createFastRepoFiles('0.2.0')
      const { bundleDir } = createNsisBundle('0.2.0', keys)
      return {
        root,
        headSha,
        execGit,
        bundleDir,
        tag: 'v0.2.0',
        publicKey: keys.tauriPubKey,
        failUploadAt: 3,
      }
    })
  })

  it('rejects branch pushes and pull requests before looking for a release', async () => {
    const mod = await loadReleaseModule()
    const event = tagEvent('v0.2.0')
    await expect(mod.runPreflight({ env: { ...event, GITHUB_REF: 'refs/heads/main' } }))
      .rejects.toThrow(/tag ref/)
    await expect(mod.runPreflight({ env: { ...event, GITHUB_EVENT_NAME: 'pull_request' } }))
      .rejects.toThrow(/push tag events/)
  })

  it('rejects commit not on main branch in preflight', async () => {
    const mod = await loadReleaseModule()
    const { root } = createFixtureRepo('0.2.0', '')
    const gitQuiet = (args: string[]) => execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    gitQuiet(['checkout', '-b', 'feature/unmerged'])
    writeFileSync(join(root, 'feature.txt'), 'unmerged', 'utf8')
    gitQuiet(['add', 'feature.txt'])
    gitQuiet(['-c', 'core.autocrlf=false', '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'feat: unmerged work'])
    gitQuiet(['tag', 'v0.2.0'])
    const featureSha = gitQuiet(['rev-parse', 'HEAD']).trim()

    await expect(mod.runPreflight({
      env: tagEvent('v0.2.0'),
      cwd: root,
      tag: 'v0.2.0',
      sha: featureSha,
      checkReleaseExists: async () => ({ exists: false }),
    })).rejects.toThrow(/not contained on .*main/i)
  })

  it('supports CLI manifest and verify with exit code 0 on valid artifacts and exit code 1 on errors', () => {
    const keys = createEphemeralMinisignKeys()
    const { root } = createFixtureRepo('0.2.0', 'v0.2.0')
    const { bundleDir } = createNsisBundle('0.2.0', keys)

    const env = {
      ...process.env,
      ...tagEvent('v0.2.0'),
      GITHUB_SHA: undefined,
      RELEASE_TAG: undefined,
      MOTIONKIT_UPDATER_PUBLIC_KEY: keys.tauriPubKey,
    }

    const manifestRun = spawnSync(process.execPath, [releaseScriptPath, 'manifest', bundleDir], {
      cwd: root,
      env,
      encoding: 'utf8',
    })
    expect(manifestRun.status).toBe(0)

    const verifyRun = spawnSync(process.execPath, [releaseScriptPath, 'verify', bundleDir], {
      cwd: root,
      env,
      encoding: 'utf8',
    })
    expect(verifyRun.status).toBe(0)

    // Tamper installer and verify CLI returns exit code 1
    const copyDir = makeTempDir('mk-release-cli-bad-')
    cpSync(bundleDir, copyDir, { recursive: true })
    writeFileSync(join(copyDir, 'MotionKit-Studio-0.2.0-x64-setup.exe'), 'tampered', 'utf8')
    const badVerify = spawnSync(process.execPath, [releaseScriptPath, 'verify', copyDir], {
      cwd: root,
      env,
      encoding: 'utf8',
    })
    expect(badVerify.status).toBe(1)

    // Preflight CLI on mismatched tag returns exit code 1
    const badPreflight = spawnSync(process.execPath, [releaseScriptPath, 'preflight'], {
      cwd: root,
      env: { ...env, ...tagEvent('v9.9.9') },
      encoding: 'utf8',
    })
    expect(badPreflight.status).toBe(1)
    expect(badPreflight.stderr).toContain('does not match tag v9.9.9')
  })

  it('enforces release-only updater artifacts, read-only CI, separated test steps, draft-then-verify workflow, and checklist docs', () => {
    const baseCfg = JSON.parse(readFileSync(join(repoRoot, 'src-tauri', 'tauri.conf.json'), 'utf8'))
    const releaseCfg = JSON.parse(readFileSync(join(repoRoot, 'src-tauri', 'tauri.release.conf.json'), 'utf8'))
    expect(baseCfg.bundle?.createUpdaterArtifacts).not.toBe(true)
    expect(releaseCfg.bundle?.createUpdaterArtifacts).toBe(true)

    const workflow = readFileSync(join(repoRoot, '.github', 'workflows', 'release-windows.yml'), 'utf8')
    expect(workflow).toContain('contents: read')
    expect(workflow).toContain('npm run typecheck')
    expect(workflow).toContain('npm test')
    expect(workflow).toContain('cargo test --locked --manifest-path src-tauri/Cargo.toml')
    expect(workflow).toContain('environment: release')
    expect(workflow).toContain('contents: write')
    expect(workflow).toContain('fetch-depth: 0')
    expect(workflow).not.toMatch(/git fetch.*--depth[= ]0/)
    expect(workflow).toContain('node tools/release.mjs build')
    expect(workflow).toContain('MOTIONKIT_UPDATER_PUBLIC_KEY')
    expect(workflow).toContain('TAURI_SIGNING_PRIVATE_KEY')
    expect(workflow).toContain("github.event_name == 'push'")
    expect(workflow).toContain("!contains(github.ref_name, '-')")
    expect(workflow).toContain('node tools/release.mjs preflight')
    expect(workflow).toContain('node tools/release.mjs manifest')
    expect(workflow).toContain('node tools/release.mjs verify')
    expect(workflow).not.toContain('--clobber')

    const ciSection = workflow.slice(workflow.indexOf('  ci:'), workflow.indexOf('  release:'))
    expect(ciSection).toContain('contents: read')
    expect(ciSection).not.toContain('TAURI_SIGNING_PRIVATE_KEY')
    expect(ciSection).not.toContain('gh release')

    const qaDoc = readFileSync(join(repoRoot, 'qa', 'updater.md'), 'utf8')
    expect(qaDoc).toContain('Leeeecw/motionkit-studio')
    expect(qaDoc).toContain('Ruleset')
    expect(qaDoc).toContain('Environment: release')
    expect(qaDoc).toContain('백업')
    expect(qaDoc).toContain('철회')
    expect(qaDoc).toContain('미실시')
    expect(qaDoc).toContain('SHA-256')
  })

  it('passes the same public key to the release bundle and runtime', async () => {
    const { tauriBuildArgs } = await loadReleaseModule() as ReleaseModule & {
      tauriBuildArgs: (key: string) => string[]
    }
    const { tauriPubKey } = createEphemeralMinisignKeys()
    const args = tauriBuildArgs(tauriPubKey)
    expect(args).toContain('src-tauri/tauri.release.conf.json')
    expect(JSON.parse(args[args.lastIndexOf('--config') + 1]).plugins.updater.pubkey).toBe(tauriPubKey)
    expect(() => tauriBuildArgs('')).toThrow()
  })
})
