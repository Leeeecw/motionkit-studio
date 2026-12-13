import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openAsBlob,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'

export const DEFAULT_REPO = 'Leeeecw/motionkit-studio'
export const STABLE_TAG_RE = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
export const STABLE_VER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const RFC3339_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const HTML_TAG_RE = /<[a-zA-Z!/][^>]*>/
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

export function tauriBuildArgs(key) {
  parseMinisignPublicKey(key)
  const config = { plugins: { updater: { pubkey: key.trim() } } }
  return ['build', '--bundles', 'nsis', '--config', 'src-tauri/tauri.release.conf.json',
    '--config', JSON.stringify(config)]
}

function decodeMaybeBase64CommentBlock(raw) {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) throw new Error('Empty minisign payload')
  if (trimmed.startsWith('untrusted comment:')) return trimmed
  const decoded = Buffer.from(trimmed, 'base64').toString('utf8')
  if (decoded.trimStart().startsWith('untrusted comment:')) return decoded.trim()
  return trimmed
}

export function parseMinisignPublicKey(pubkey) {
  if (typeof pubkey !== 'string' || !pubkey.trim()) {
    throw new Error('MOTIONKIT_UPDATER_PUBLIC_KEY is required')
  }
  const text = decodeMaybeBase64CommentBlock(pubkey)
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  let boxB64
  if (lines[0]?.startsWith('untrusted comment:')) {
    if (lines.length < 2) throw new Error('Invalid minisign public key: missing key line')
    boxB64 = lines[1]
  } else if (lines.length === 1) {
    boxB64 = lines[0]
  } else {
    throw new Error('Invalid minisign public key format')
  }

  const box = Buffer.from(boxB64, 'base64')
  if (box.length !== 42) {
    throw new Error(`Invalid minisign public key length: expected 42 bytes, got ${box.length}`)
  }
  const alg = box.subarray(0, 2).toString('ascii')
  if (alg !== 'Ed') {
    throw new Error(`Unsupported minisign public key algorithm: ${alg}`)
  }
  const keyId = Buffer.from(box.subarray(2, 10))
  const rawPublicKey = Buffer.from(box.subarray(10, 42))
  const keyObject = createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, rawPublicKey]),
    format: 'der',
    type: 'spki',
  })

  return {
    keyId,
    keyIdHex: Buffer.from(keyId).reverse().toString('hex').toUpperCase(),
    rawPublicKey,
    keyObject,
  }
}

export function parseMinisignSignature(sigContent) {
  if (typeof sigContent !== 'string' || !sigContent.trim()) {
    throw new Error('Empty signature content')
  }
  const text = decodeMaybeBase64CommentBlock(sigContent)
  const lines = text.split(/\r?\n/)
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  if (lines.length !== 4) {
    throw new Error(`Invalid minisign signature: expected 4 lines, got ${lines.length}`)
  }
  if (!lines[0].startsWith('untrusted comment:')) {
    throw new Error('Invalid minisign signature: missing untrusted comment line')
  }
  const sigBox = Buffer.from(lines[1].trim(), 'base64')
  if (sigBox.length !== 74) {
    throw new Error(`Invalid minisign signature box length: expected 74 bytes, got ${sigBox.length}`)
  }
  const alg = sigBox.subarray(0, 2).toString('ascii')
  if (alg !== 'ED' && alg !== 'Ed') {
    throw new Error(`Unsupported minisign signature algorithm: ${alg}`)
  }
  const keyId = Buffer.from(sigBox.subarray(2, 10))
  const signature = Buffer.from(sigBox.subarray(10, 74))

  if (!lines[2].startsWith('trusted comment:')) {
    throw new Error('Invalid minisign signature: missing trusted comment line')
  }
  const trustedComment = lines[2].startsWith('trusted comment: ')
    ? lines[2].slice('trusted comment: '.length)
    : lines[2].slice('trusted comment:'.length)

  const globalSignature = Buffer.from(lines[3].trim(), 'base64')
  if (globalSignature.length !== 64) {
    throw new Error(`Invalid minisign global signature length: expected 64 bytes, got ${globalSignature.length}`)
  }

  return {
    alg,
    keyId,
    keyIdHex: Buffer.from(keyId).reverse().toString('hex').toUpperCase(),
    signature,
    trustedComment,
    globalSignature,
  }
}

async function hashFile(filePath, algorithm) {
  const hash = createHash(algorithm)
  await new Promise((resolvePromise, rejectPromise) => {
    const stream = createReadStream(filePath)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('end', resolvePromise)
    stream.on('error', rejectPromise)
  })
  return hash
}

export async function sha256File(filePath) {
  return (await hashFile(filePath, 'sha256')).digest('hex')
}

export async function verifyMinisignSignature(filePath, sigContent, pubkey) {
  const pk = parseMinisignPublicKey(pubkey)
  const sig = parseMinisignSignature(sigContent)

  if (!pk.keyId.equals(sig.keyId)) {
    throw new Error(`Signature key ID ${sig.keyIdHex} does not match public key ${pk.keyIdHex}`)
  }

  const payload = sig.alg === 'ED'
    ? (await hashFile(filePath, 'blake2b512')).digest()
    : readFileSync(filePath)

  const fileOk = verify(null, payload, pk.keyObject, sig.signature)
  if (!fileOk) {
    throw new Error('Minisign file signature verification failed')
  }

  const globalMsg = Buffer.concat([sig.signature, Buffer.from(sig.trustedComment, 'utf8')])
  const globalOk = verify(null, globalMsg, pk.keyObject, sig.globalSignature)
  if (!globalOk) {
    throw new Error('Minisign global trusted-comment signature verification failed')
  }

  return { trustedComment: sig.trustedComment, keyIdHex: pk.keyIdHex }
}

function parseCargoPackageVersion(tomlText) {
  const lines = tomlText.split(/\r?\n/)
  let inPackage = false
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('[')) {
      inPackage = line === '[package]'
      continue
    }
    if (inPackage) {
      const match = /^version\s*=\s*"([^"]+)"/.exec(line)
      if (match) return match[1]
    }
  }
  throw new Error('Could not find [package] version in src-tauri/Cargo.toml')
}

function readRepoVersions(cwd) {
  const pkgPath = join(cwd, 'package.json')
  const tauriConfPath = join(cwd, 'src-tauri', 'tauri.conf.json')
  const cargoTomlPath = join(cwd, 'src-tauri', 'Cargo.toml')

  const pkgVersion = JSON.parse(readFileSync(pkgPath, 'utf8')).version
  const tauriVersion = JSON.parse(readFileSync(tauriConfPath, 'utf8')).version
  const cargoVersion = parseCargoPackageVersion(readFileSync(cargoTomlPath, 'utf8'))

  return { pkgVersion, tauriVersion, cargoVersion }
}

function normalizeGitHubRepoFromRemote(remoteUrl) {
  const match = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(remoteUrl.trim())
  if (!match) {
    throw new Error(`Unsupported git origin remote URL: ${remoteUrl}`)
  }
  return match[1]
}

function defaultExecGit(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function parseTagFromRef(ref) {
  if (typeof ref === 'string' && ref.startsWith('refs/tags/')) {
    return ref.slice('refs/tags/'.length)
  }
  return undefined
}

export async function checkGitHubReleaseExists(repo, tag, env = process.env, fetchImpl = globalThis.fetch) {
  const token = env.GH_TOKEN || env.GITHUB_TOKEN
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'motionkit-studio-release',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }

  const byTagUrl = `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`
  const byTagRes = await fetchImpl(byTagUrl, { headers })
  if (byTagRes.status === 200) {
    const body = await byTagRes.json()
    return { exists: true, published: !body.draft, prerelease: Boolean(body.prerelease), id: body.id }
  }
  if (byTagRes.status !== 404) {
    throw new Error(`GitHub API check failed for tag ${tag}: HTTP ${byTagRes.status}`)
  }

  if (token) {
    const listUrl = `https://api.github.com/repos/${repo}/releases?per_page=100`
    const listRes = await fetchImpl(listUrl, { headers })
    if (!listRes.ok) {
      throw new Error(`GitHub API releases list failed: HTTP ${listRes.status}`)
    }
    const releases = await listRes.json()
    const match = Array.isArray(releases) ? releases.find(r => r.tag_name === tag) : undefined
    if (match) {
      return { exists: true, published: !match.draft, prerelease: Boolean(match.prerelease), id: match.id }
    }
  }

  return { exists: false }
}

function resolveMainRef(cwd, execGit) {
  for (const candidate of ['refs/remotes/origin/main', 'refs/heads/main']) {
    try {
      execGit(cwd, ['rev-parse', '--verify', candidate])
      return candidate
    } catch {
      // try next candidate
    }
  }
  throw new Error('Could not find origin/main or main branch ref to verify commit ancestry')
}

export async function runPreflight(options = {}) {
  const cwd = resolve(options.cwd ?? process.cwd())
  const env = options.env ?? process.env
  const expectedRepo = options.expectedRepo ?? DEFAULT_REPO
  const execGit = options.execGit ?? defaultExecGit

  const eventName = options.eventName ?? env.GITHUB_EVENT_NAME
  if (eventName && eventName !== 'push') {
    throw new Error(`Release preflight only allows push tag events, got: ${eventName}`)
  }

  const ref = options.ref ?? env.GITHUB_REF
  if (ref && !ref.startsWith('refs/tags/')) {
    throw new Error(`Release ref must be a tag ref, got: ${ref}`)
  }

  const tag = options.tag ?? env.RELEASE_TAG ?? env.GITHUB_REF_NAME ?? parseTagFromRef(ref)
  if (!tag) {
    throw new Error('Release tag is required (GITHUB_REF_NAME or --tag)')
  }
  if (!STABLE_TAG_RE.test(tag)) {
    throw new Error(`Tag "${tag}" is not a stable vX.Y.Z tag (prereleases and build metadata are rejected)`)
  }
  if (ref && ref !== `refs/tags/${tag}`) {
    throw new Error(`GITHUB_REF (${ref}) does not match tag ${tag}`)
  }

  const version = tag.slice(1)

  if (env.GITHUB_REPOSITORY && env.GITHUB_REPOSITORY !== expectedRepo) {
    throw new Error(`Repository mismatch: expected ${expectedRepo}, got ${env.GITHUB_REPOSITORY}`)
  }
  if (!options.skipGitOriginCheck) {
    const originUrl = execGit(cwd, ['remote', 'get-url', 'origin'])
    const remoteRepo = normalizeGitHubRepoFromRemote(originUrl)
    if (remoteRepo !== expectedRepo) {
      throw new Error(`Git origin repository mismatch: expected ${expectedRepo}, got ${remoteRepo}`)
    }
  }

  const { pkgVersion, tauriVersion, cargoVersion } = readRepoVersions(cwd)
  if (pkgVersion !== version) {
    throw new Error(`package.json version (${pkgVersion}) does not match tag ${tag}`)
  }
  if (tauriVersion !== version) {
    throw new Error(`src-tauri/tauri.conf.json version (${tauriVersion}) does not match tag ${tag}`)
  }
  if (cargoVersion !== version) {
    throw new Error(`src-tauri/Cargo.toml version (${cargoVersion}) does not match tag ${tag}`)
  }

  let commit = options.sha ?? env.GITHUB_SHA
  let tagCommit
  try {
    tagCommit = execGit(cwd, ['rev-parse', `refs/tags/${tag}^{commit}`])
  } catch {
    tagCommit = undefined
  }
  if (tagCommit && commit && tagCommit !== commit) {
    throw new Error(`Tag ${tag} points to ${tagCommit}, not ${commit}`)
  }
  commit = commit || tagCommit || execGit(cwd, ['rev-parse', 'HEAD'])

  const mainRef = resolveMainRef(cwd, execGit)
  try {
    execGit(cwd, ['merge-base', '--is-ancestor', commit, mainRef])
  } catch {
    throw new Error(`Tagged commit ${commit} is not contained on ${mainRef}`)
  }

  const checkRelease = options.checkReleaseExists ?? (
    (repoName, releaseTag) => checkGitHubReleaseExists(repoName, releaseTag, env)
  )
  const existing = await checkRelease(expectedRepo, tag)
  if (existing?.exists) {
    throw new Error(`Release for tag ${tag} already exists; refusing to overwrite or reuse existing tag`)
  }

  if (options.requireKeys) {
    const publicKey = options.publicKey ?? env.MOTIONKIT_UPDATER_PUBLIC_KEY
    parseMinisignPublicKey(publicKey)
    const privateKey = options.privateKey ?? env.TAURI_SIGNING_PRIVATE_KEY
    if (typeof privateKey !== 'string' || !privateKey.trim()) {
      throw new Error('TAURI_SIGNING_PRIVATE_KEY is required for release builds')
    }
  }

  return { tag, version, repo: expectedRepo, commit }
}

function resolveVersionForArtifacts(cwd, options, env) {
  const rawTag = options.tag ?? env.RELEASE_TAG ?? env.GITHUB_REF_NAME
  let version = options.version
  if (!version && rawTag) {
    if (!STABLE_TAG_RE.test(rawTag)) {
      throw new Error(`Tag "${rawTag}" is not a stable vX.Y.Z tag`)
    }
    version = rawTag.slice(1)
  }
  if (!version) {
    const versions = readRepoVersions(cwd)
    if (versions.pkgVersion !== versions.tauriVersion || versions.pkgVersion !== versions.cargoVersion) {
      throw new Error('Version mismatch across package.json, tauri.conf.json, and Cargo.toml')
    }
    version = versions.pkgVersion
  }
  if (!STABLE_VER_RE.test(version)) {
    throw new Error(`Version "${version}" is not a valid stable semver X.Y.Z`)
  }
  return version
}

export function expectedAssetNames(version) {
  const installerName = `MotionKit-Studio-${version}-x64-setup.exe`
  const sigName = `${installerName}.sig`
  return {
    installerName,
    sigName,
    checksumName: 'SHA256SUMS.txt',
    manifestName: 'latest.json',
  }
}

export function expectedDownloadUrl(version, repo = DEFAULT_REPO) {
  const { installerName } = expectedAssetNames(version)
  return `https://github.com/${repo}/releases/download/v${version}/${installerName}`
}

function assertPlainTextNotes(notes) {
  if (typeof notes !== 'string' || !notes.trim()) {
    throw new Error('Release notes must be a non-empty plain-text string')
  }
  if (HTML_TAG_RE.test(notes)) {
    throw new Error('Release notes must be plain text without HTML tags')
  }
}

export async function buildManifest(dir, options = {}) {
  const targetDir = resolve(dir)
  if (!existsSync(targetDir) || !statSync(targetDir).isDirectory()) {
    throw new Error(`Bundle directory does not exist: ${targetDir}`)
  }

  const cwd = resolve(options.cwd ?? process.cwd())
  const env = options.env ?? process.env
  const repo = options.repo ?? DEFAULT_REPO
  const version = resolveVersionForArtifacts(cwd, options, env)
  const publicKey = options.publicKey ?? env.MOTIONKIT_UPDATER_PUBLIC_KEY
  parseMinisignPublicKey(publicKey)

  const { installerName, sigName, checksumName, manifestName } = expectedAssetNames(version)
  const entries = readdirSync(targetDir)
  const setupFiles = entries.filter(name => name.endsWith('-setup.exe') && statSync(join(targetDir, name)).isFile())
  if (setupFiles.length !== 1) {
    throw new Error(`Expected exactly 1 NSIS *-setup.exe in ${targetDir}, found ${setupFiles.length}`)
  }

  const foundExeName = setupFiles[0]
  const foundExePath = join(targetDir, foundExeName)
  const foundSigName = `${foundExeName}.sig`
  const foundSigPath = join(targetDir, foundSigName)
  if (!existsSync(foundSigPath) || !statSync(foundSigPath).isFile()) {
    throw new Error(`Missing installer signature file: ${foundSigPath}`)
  }

  const sigContent = readFileSync(foundSigPath, 'utf8').trim()
  const verifiedSig = await verifyMinisignSignature(foundExePath, sigContent, publicKey)
  assertTrustedCommentVersion(verifiedSig.trustedComment, version)

  const normalizedExePath = join(targetDir, installerName)
  const normalizedSigPath = join(targetDir, sigName)
  if (foundExeName !== installerName) {
    if (existsSync(normalizedExePath)) {
      throw new Error(`Refusing to overwrite existing normalized installer: ${normalizedExePath}`)
    }
    renameSync(foundExePath, normalizedExePath)
  }
  if (foundSigName !== sigName) {
    if (existsSync(normalizedSigPath)) {
      throw new Error(`Refusing to overwrite existing normalized signature: ${normalizedSigPath}`)
    }
    renameSync(foundSigPath, normalizedSigPath)
  }
  writeFileSync(normalizedSigPath, sigContent, 'utf8')

  const sha256 = await sha256File(normalizedExePath)
  writeFileSync(join(targetDir, checksumName), `${sha256}  ${installerName}\n`, 'utf8')

  const notes = options.notes ?? env.RELEASE_NOTES ?? `MotionKit Studio ${version} 안정 버전 업데이트입니다.`
  assertPlainTextNotes(notes)

  const pubDate = options.pubDate ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  if (!RFC3339_RE.test(pubDate) || Number.isNaN(Date.parse(pubDate))) {
    throw new Error(`Invalid RFC 3339 pub_date: ${pubDate}`)
  }

  const url = expectedDownloadUrl(version, repo)
  const latest = {
    version,
    notes,
    pub_date: pubDate,
    platforms: {
      'windows-x86_64': {
        signature: sigContent,
        url,
      },
    },
  }
  writeFileSync(join(targetDir, manifestName), `${JSON.stringify(latest, null, 2)}\n`, 'utf8')

  return {
    version,
    installerName,
    sigName,
    sha256,
    latest,
    files: [installerName, sigName, checksumName, manifestName],
  }
}

function assertTrustedCommentVersion(trustedComment, expectedVersion) {
  const match = /(?:^|\s)version:([^\s]+)/.exec(trustedComment)
  if (match && match[1] !== expectedVersion) {
    throw new Error(`Signed version (${match[1]}) does not match manifest version (${expectedVersion})`)
  }
}

export async function verifyReleaseDir(dir, options = {}) {
  const targetDir = resolve(dir)
  if (!existsSync(targetDir) || !statSync(targetDir).isDirectory()) {
    throw new Error(`Release verification directory does not exist: ${targetDir}`)
  }

  const env = options.env ?? process.env
  const repo = options.repo ?? DEFAULT_REPO
  const publicKey = options.publicKey ?? env.MOTIONKIT_UPDATER_PUBLIC_KEY
  parseMinisignPublicKey(publicKey)

  const manifestPath = join(targetDir, 'latest.json')
  const checksumPath = join(targetDir, 'SHA256SUMS.txt')
  if (!existsSync(manifestPath)) throw new Error('Missing latest.json in release artifacts')
  if (!existsSync(checksumPath)) throw new Error('Missing SHA256SUMS.txt in release artifacts')

  const latest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (!latest || typeof latest !== 'object') throw new Error('Invalid latest.json payload')

  if (typeof latest.version !== 'string' || !STABLE_VER_RE.test(latest.version)) {
    throw new Error(`Invalid or prerelease latest.json version: ${String(latest.version)}`)
  }

  const expectedTag = options.tag ?? env.RELEASE_TAG ?? env.GITHUB_REF_NAME
  const expectedVer = options.version ?? (expectedTag && STABLE_TAG_RE.test(expectedTag) ? expectedTag.slice(1) : undefined)
  if (expectedVer && latest.version !== expectedVer) {
    throw new Error(`latest.json version (${latest.version}) does not match expected version (${expectedVer})`)
  }

  assertPlainTextNotes(latest.notes)

  if (typeof latest.pub_date !== 'string' || !RFC3339_RE.test(latest.pub_date) || Number.isNaN(Date.parse(latest.pub_date))) {
    throw new Error(`Invalid RFC 3339 pub_date in latest.json: ${String(latest.pub_date)}`)
  }

  if (!latest.platforms || typeof latest.platforms !== 'object' || Array.isArray(latest.platforms)) {
    throw new Error('latest.json missing platforms object')
  }
  const platformKeys = Object.keys(latest.platforms)
  if (platformKeys.length !== 1 || platformKeys[0] !== 'windows-x86_64') {
    throw new Error(`latest.json must target only windows-x86_64, got: ${platformKeys.join(', ') || 'none'}`)
  }

  const platform = latest.platforms['windows-x86_64']
  if (!platform || typeof platform.url !== 'string' || typeof platform.signature !== 'string' || !platform.signature.trim()) {
    throw new Error('latest.json windows-x86_64 entry is missing url or signature')
  }

  const { installerName, sigName } = expectedAssetNames(latest.version)
  const expectedUrl = expectedDownloadUrl(latest.version, repo)
  if (platform.url !== expectedUrl) {
    throw new Error(`latest.json url (${platform.url}) does not match expected tag URL (${expectedUrl})`)
  }

  const installerPath = join(targetDir, installerName)
  const sigPath = join(targetDir, sigName)
  for (const requiredFile of [installerPath, sigPath, checksumPath, manifestPath]) {
    if (!existsSync(requiredFile) || !statSync(requiredFile).isFile() || statSync(requiredFile).size === 0) {
      throw new Error(`Missing or empty release artifact: ${requiredFile}`)
    }
  }
  if (installerName.includes(' ') || sigName.includes(' ')) {
    throw new Error('Release artifact filenames must not contain spaces')
  }

  const sigFileContent = readFileSync(sigPath, 'utf8').trim()
  if (sigFileContent !== platform.signature.trim()) {
    throw new Error('latest.json signature does not match .sig artifact content')
  }

  const checksumLines = readFileSync(checksumPath, 'utf8')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  if (checksumLines.length === 0) {
    throw new Error('SHA256SUMS.txt is empty')
  }

  let sawInstallerChecksum = false
  for (const line of checksumLines) {
    const match = /^([a-fA-F0-9]{64}) {2}(\S+)$/.exec(line)
    if (!match) {
      throw new Error(`Malformed SHA256SUMS.txt line: ${line}`)
    }
    const [, expectedHex, fileName] = match
    const targetFile = join(targetDir, fileName)
    if (!existsSync(targetFile) || !statSync(targetFile).isFile()) {
      throw new Error(`SHA256SUMS.txt references missing file: ${fileName}`)
    }
    const actualHex = await sha256File(targetFile)
    if (actualHex.toLowerCase() !== expectedHex.toLowerCase()) {
      throw new Error(`SHA-256 mismatch for ${fileName}: expected ${expectedHex}, got ${actualHex}`)
    }
    if (fileName === installerName) sawInstallerChecksum = true
  }
  if (!sawInstallerChecksum) {
    throw new Error(`SHA256SUMS.txt does not list ${installerName}`)
  }

  const verifiedSig = await verifyMinisignSignature(installerPath, sigFileContent, publicKey)
  assertTrustedCommentVersion(verifiedSig.trustedComment, latest.version)

  return {
    ok: true,
    version: latest.version,
    installer: installerName,
    url: expectedUrl,
  }
}

export async function uploadDraftAssets(releaseId, dir, options = {}) {
  const env = options.env ?? process.env
  const repo = options.repo ?? DEFAULT_REPO
  const token = options.token ?? env.GH_TOKEN ?? env.GITHUB_TOKEN
  const fetchImpl = options.fetch ?? globalThis.fetch
  if (!token) throw new Error('GH_TOKEN or GITHUB_TOKEN is required to upload draft release assets')
  if (!releaseId) throw new Error('Release ID is required')

  const sourceDir = resolve(dir)
  const manifestPath = join(sourceDir, 'latest.json')
  if (!existsSync(manifestPath)) {
    throw new Error(`Missing latest.json in ${sourceDir}`)
  }
  const latest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (typeof latest?.version !== 'string' || !STABLE_VER_RE.test(latest.version)) {
    throw new Error('Cannot upload draft assets: invalid version in latest.json')
  }
  const { installerName, sigName, checksumName, manifestName } = expectedAssetNames(latest.version)
  const files = [installerName, sigName, checksumName, manifestName]

  for (const fileName of files) {
    const filePath = join(sourceDir, fileName)
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      throw new Error(`Missing required release artifact for upload: ${filePath}`)
    }
    const blob = await openAsBlob(filePath)
    const uploadUrl = `https://uploads.github.com/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(fileName)}`
    const res = await fetchImpl(uploadUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'User-Agent': 'motionkit-studio-release',
      },
      body: blob,
    })
    if (!res.ok) {
      throw new Error(`Failed to upload draft asset ${fileName}: HTTP ${res.status}`)
    }
  }
  return files
}

export async function downloadDraftAssets(releaseId, dir, options = {}) {
  const env = options.env ?? process.env
  const repo = options.repo ?? DEFAULT_REPO
  const token = options.token ?? env.GH_TOKEN ?? env.GITHUB_TOKEN
  const fetchImpl = options.fetch ?? globalThis.fetch
  if (!token) throw new Error('GH_TOKEN or GITHUB_TOKEN is required to download draft release assets')
  if (!releaseId) throw new Error('Release ID is required')

  const outDir = resolve(dir)
  mkdirSync(outDir, { recursive: true })

  const apiHeaders = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'motionkit-studio-release',
  }
  const assetsRes = await fetchImpl(`https://api.github.com/repos/${repo}/releases/${releaseId}/assets?per_page=100`, {
    headers: apiHeaders,
  })
  if (!assetsRes.ok) {
    throw new Error(`Failed to list draft release assets for ${releaseId}: HTTP ${assetsRes.status}`)
  }
  const assets = await assetsRes.json()
  if (!Array.isArray(assets) || assets.length === 0) {
    throw new Error(`No assets found on draft release ${releaseId}`)
  }

  const downloaded = []
  for (const asset of assets) {
    const assetRes = await fetchImpl(asset.url, {
      headers: {
        Accept: 'application/octet-stream',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'motionkit-studio-release',
      },
    })
    if (!assetRes.ok || !assetRes.body) {
      throw new Error(`Failed to download draft asset ${asset.name}: HTTP ${assetRes.status}`)
    }
    const destPath = join(outDir, asset.name)
    await pipeline(Readable.fromWeb(assetRes.body), createWriteStream(destPath))
    downloaded.push(asset.name)
  }

  return downloaded
}

export async function publishDraftRelease(releaseId, options = {}) {
  const env = options.env ?? process.env
  const repo = options.repo ?? DEFAULT_REPO
  const token = options.token ?? env.GH_TOKEN ?? env.GITHUB_TOKEN
  const fetchImpl = options.fetch ?? globalThis.fetch
  if (!token) throw new Error('GH_TOKEN or GITHUB_TOKEN is required to publish draft release')
  if (!releaseId) throw new Error('Release ID is required')

  const res = await fetchImpl(`https://api.github.com/repos/${repo}/releases/${releaseId}`, {
    method: 'PATCH',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'motionkit-studio-release',
    },
    body: JSON.stringify({
      draft: false,
      prerelease: false,
      make_latest: 'true',
    }),
  })
  if (!res.ok) {
    throw new Error(`Failed to publish draft release ${releaseId}: HTTP ${res.status}`)
  }
  return await res.json()
}

export async function executeReleasePipeline(options) {
  const preflight = await runPreflight(options)
  const manifest = await buildManifest(options.bundleDir, {
    ...options,
    version: preflight.version,
    repo: preflight.repo,
  })
  options.mutateBeforeUpload?.(options.bundleDir)

  const { github } = options
  const draft = await github.createDraft({
    tag: preflight.tag,
    title: `MotionKit Studio ${preflight.tag}`,
    notes: manifest.latest.notes,
    draft: true,
    prerelease: false,
  })

  for (const fileName of manifest.files) {
    const fileBytes = readFileSync(join(options.bundleDir, fileName))
    await github.uploadAsset(draft.id, fileName, fileBytes)
  }

  const downloadDir = resolve(options.downloadDir)
  mkdirSync(downloadDir, { recursive: true })
  const listedAssets = await github.listDraftAssets(draft.id)
  for (const asset of listedAssets) {
    const bytes = await github.downloadAsset(asset.id, asset.name)
    writeFileSync(join(downloadDir, asset.name), bytes)
  }

  await verifyReleaseDir(downloadDir, {
    ...options,
    tag: preflight.tag,
    version: preflight.version,
    repo: preflight.repo,
  })

  await github.publish(draft.id, {
    draft: false,
    prerelease: false,
    make_latest: 'true',
  })

  return {
    published: true,
    releaseId: draft.id,
    assets: manifest.files,
  }
}

function parseCliFlags(args) {
  const positional = []
  const flags = {}
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '--require-keys') {
      flags.requireKeys = true
    } else if (arg.startsWith('--') && i + 1 < args.length) {
      flags[arg.slice(2)] = args[++i]
    } else {
      positional.push(arg)
    }
  }
  return { positional, flags }
}

async function runCli(argv) {
  const [command, ...rest] = argv
  const { positional, flags } = parseCliFlags(rest)

  switch (command) {
    case 'build': {
      const args = tauriBuildArgs(process.env.MOTIONKIT_UPDATER_PUBLIC_KEY)
      if (!process.env.TAURI_SIGNING_PRIVATE_KEY?.trim()) {
        throw new Error('TAURI_SIGNING_PRIVATE_KEY is required for release builds')
      }
      const { run } = await import('@tauri-apps/cli')
      await run(args, 'tauri')
      return
    }
    case 'preflight': {
      const res = await runPreflight({
        tag: flags.tag,
        requireKeys: Boolean(flags.requireKeys),
      })
      console.log(`Preflight passed: ${res.tag} (${res.repo} @ ${res.commit})`)
      return
    }
    case 'manifest': {
      const dir = positional[0]
      if (!dir) throw new Error('Usage: node tools/release.mjs manifest <dir>')
      const res = await buildManifest(dir, {
        tag: flags.tag,
        version: flags.version,
        notes: flags.notes,
        pubkey: flags.pubkey,
        publicKey: flags.pubkey,
      })
      console.log(`Generated release manifest for v${res.version}: ${res.files.join(', ')}`)
      return
    }
    case 'verify': {
      const dir = positional[0]
      if (!dir) throw new Error('Usage: node tools/release.mjs verify <dir>')
      const res = await verifyReleaseDir(dir, {
        tag: flags.tag,
        version: flags.version,
        publicKey: flags.pubkey,
      })
      console.log(`Verified release artifacts for v${res.version}: ${res.installer} (${res.url})`)
      return
    }
    case 'upload-draft': {
      const [releaseId, dir] = positional
      if (!releaseId || !dir) throw new Error('Usage: node tools/release.mjs upload-draft <releaseId> <dir>')
      const files = await uploadDraftAssets(releaseId, dir)
      console.log(`Uploaded ${files.length} draft assets: ${files.join(', ')}`)
      return
    }
    case 'download-draft': {
      const [releaseId, dir] = positional
      if (!releaseId || !dir) throw new Error('Usage: node tools/release.mjs download-draft <releaseId> <dir>')
      const files = await downloadDraftAssets(releaseId, dir)
      console.log(`Downloaded ${files.length} draft assets: ${files.join(', ')}`)
      return
    }
    case 'publish-draft': {
      const [releaseId] = positional
      if (!releaseId) throw new Error('Usage: node tools/release.mjs publish-draft <releaseId>')
      const published = await publishDraftRelease(releaseId)
      console.log(`Published release ${published.tag_name ?? releaseId} as latest`)
      return
    }
    default:
      throw new Error(`Unknown command "${command ?? ''}". Expected: preflight | manifest | verify`)
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isMain) {
  runCli(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
