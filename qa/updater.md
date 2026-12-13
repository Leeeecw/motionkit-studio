# MotionKit Studio · Windows 자동 업데이트 공개 및 인수 검수 기록

- **대상 저장소:** [Leeeecw/motionkit-studio](https://github.com/Leeeecw/motionkit-studio)
- **업데이트 엔드포인트:** `https://github.com/Leeeecw/motionkit-studio/releases/latest/download/latest.json`
- **배포 대상:** Windows x64 (`windows-x86_64`), 사용자별(`currentUser`) NSIS 오프라인 WebView2 설치본

---

## 1. 공개 전환 전 필수 체크리스트 (Pre-Public Checklist)

저장소를 공개(`Public`)로 전환하거나 첫 정식 업데이트 릴리스를 발행하기 전에 아래 항목을 모두 확인한다.

| 점검 항목 | 확인 내용 | 완료 기준 |
|---|---|---|
| **Git 커밋 이력 점검** | 전체 커밋 이력(`git log --all -p`)에 서명 개인키, 암호, GitHub 토큰, 로컬 사용자 절대경로, 미공개 자료가 포함되지 않았는지 확인 | 비밀값·운영 키·비공개 정보 0건 |
| **GitHub Actions 실행 로그 점검** | 공개 전환 시 기존 Actions 실행 기록과 로그도 공개되므로 과거 워크플로 로그·아티팩트에 민감 정보 노출이 없는지 확인 | 민감 로그 없음(필요 시 기존 비공개 실행 기록 정리) |
| **예제·에셋 공개 권리 확인** | 동봉 예제(`fixtures/lumi.motion.json`), 아이콘(`src-tauri/icons/*`, `public/mark.svg`), 서드파티 의존성 라이선스와 배포 권리 확인 | 공개 배포 가능 권리·라이선스 확인 완료 |
| **태그 보호 규칙셋(Ruleset)** | GitHub Repository Rulesets에서 정식 버전 태그(`v*.*.*`) 생성·이동·삭제 권한을 저장소 소유자로 제한하고 force-push/삭제 차단 | 소유자 외 태그 생성·수정·삭제 불가 |
| **`release` 배포 환경 보호** | GitHub Actions `Environment: release`를 생성하고 보호된 `v*.*.*` 태그에서만 배포를 허용하도록 제한. `MOTIONKIT_UPDATER_PUBLIC_KEY`와 `TAURI_SIGNING_PRIVATE_KEY`(및 선택 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) 등록 | PR·`main` 푸시·`workflow_dispatch`에서 비밀 접근 불가 |
| **서명 키 암호화 백업** | Tauri 개인키와 암호를 오프라인 암호화 매체에 별도 백업. 앱·저장소·로그·릴리스 첨부에는 공개키만 노출하고 개인키는 절대 커밋하지 않음 | 오프라인 암호화 백업 1부 이상 보관 |
| **철회 및 수정(Hotfix) 절차** | 이미 공개된 버전의 파일이나 태그는 절대 교체(`--clobber`)하지 않음. 문제 발생 시 해당 릴리스의 최신(`latest`) 지정을 해제하거나 본문에 철회 안내 후, 수정 사항을 반영한 더 높은 패치 버전(`vX.Y.(Z+1)`)을 새로 발행 | 기존 태그 불변 유지 + 상위 패치 버전 발행 |

---

## 2. 정식 릴리스 발행 계약 요약

1. **사전 검증 (`node tools/release.mjs preflight --require-keys`):** 안정 태그(`vX.Y.Z`, 사전 공개 제외), `package.json`·`src-tauri/tauri.conf.json`·`src-tauri/Cargo.toml` 버전 일치, 저장소 `Leeeecw/motionkit-studio` 일치, `main` 브랜치 포함 여부, 기존 동일 태그 릴리스 미존재, 서명 키 존재 여부를 확인한다.
2. **릴리스 전용 서명 빌드** `node tools/release.mjs build`는 릴리스 설정에서 `bundle.createUpdaterArtifacts`를 활성화하고 앱이 사용하는 `MOTIONKIT_UPDATER_PUBLIC_KEY`를 Tauri CLI의 `plugins.updater.pubkey`에도 전달한다. Windows 게시자 서명은 별도로 관리한다.
3. **매니페스트 생성 (`node tools/release.mjs manifest <dir>`):** 서명을 검증한 뒤 공백 없는 파일명(`MotionKit-Studio-<ver>-x64-setup.exe`, `.sig`), `SHA256SUMS.txt`, `latest.json`을 생성한다.
4. **초안 업로드 → 재다운로드 검증 → 공개:** 초안(Draft) 릴리스에 4개 파일을 업로드한 뒤 `download-draft`로 다시 내려받아 `node tools/release.mjs verify <dir>`로 SHA-256·minisign 서명·`latest.json` 플랫폼(`windows-x86_64`)·버전·URL을 대조한다. 검증을 통과한 초안만 최신(`latest`) 정식 릴리스로 공개하며, 실패한 초안은 비공개 상태로 남긴다.

---

## 3. 2026-12-14 Windows 재검수

정식 앱은 0.2.0으로 유지했다. 0.2.1은 로컬 시험에만 쓴 버전이다. 아래 결과는 이전 기록 중 같은 범위를 다시 시험한 항목에 적용한다.

| 항목 | 확인 결과 |
|---|---|
| 배포 설정 | GitHub Actions의 전체 이력 체크아웃을 유지하고 잘못된 추가 fetch를 제거했다. 로컬에서 배포용 명령으로 Tauri 서명을 생성하고 검증했다. |
| 설치 취소 | 버전 재확인 중과 파일 저장 중 각각 ‘계속 편집’을 누르면 설치 잠금과 설치 호출이 발생하지 않았다. |
| 다중 실행 | 설치 준비 중 등록한 두 번째 인스턴스를 유지한 채 첫 인스턴스가 취소하고 재시도하면 설치가 거부됐다. 다른 인스턴스가 닫히면 다시 설치할 수 있었다. |
| 검사 | 타입 검사, Vitest 20개 파일 110건, Rust 17건, 프런트엔드 및 Windows NSIS 빌드, 설치 파일 압축 검사 통과 |
| 배포용 0.2.0 | Windows x64, 307,455,216바이트. 설치 파일 SHA-256은 `05e714a15924b1d7ffa42b582930c992cc51e8117e22d73069353c6fe55b3c7e`이다. 압축 해제한 앱의 버전, 운영용 공개키 및 GitHub 주소를 확인했다. 시험용 키와 주소는 없었다. |
| 별도 앱 설치 | Windows에 전용 이름과 식별자로 0.2.0을 설치했다. 로컬 서버, 시험용 서명 키, zlib 압축, 화면 버튼을 누르는 자동화 코드를 사용했다. 재시작 후 Windows 등록 정보, 파일 버전, 앱 표시가 모두 0.2.1이었다. |
| 전환 기록 | 00시 13분 59초(KST)에 자동 확인, 307,324,977바이트 다운로드, 설치 전 재확인을 거쳤다. 00시 14분 12초에 0.2.1이 한 번 실행됐고 재확인 후 같은 버전 알림이 없었다. 이전 로컬 저장소의 시험 값이 유지됐다. |
| 시험 종료 | 시험 앱 제거 코드 0. 실행 파일, 설치 등록, 앱 데이터, 설치 폴더 및 시험 서버가 남아 있지 않음을 확인했다. |

공개 저장소나 GitHub Actions에 게시하지 않았다. 실제 GitHub를 통한 전환, 기존 0.1.0 설치본 위에 덮어쓰기, 전환 중 프로젝트 및 복구본 보존, WebView2가 없는 환경은 이 시험에 포함되지 않았다. Tauri 업데이트 서명은 검증했고 Windows Authenticode 게시자 서명은 적용하지 않았다.

## 4. 최초 인수 검수 환경 및 판정 요약 (Task 6 기록)

- **검수 일시:** 2026-12-13 (로컬 작업 PC)
- **대상 커밋:** `b8a3fda` (Tasks 1–5 구현 완료: `91fef87`, `a80f97a`, `e6a6453`, `c5fb976`, `b8a3fda`; 기준 커밋 `64297ce` / 계획 `f950eba`)
- **OS / 런타임:** `Microsoft Windows 11 Pro 10.0.26300 (64비트)` · WebView2 Runtime `159.0.4402.55` · Node `v26.13.1` · Rust `rustc 1.100.1 (20ddd0171 2026-11-25)`
- **대상 버전:** `0.2.0` (`package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `package-lock.json` 일치)

### 판정 분리

| 구분 | 판정 | 근거 및 미충족 조건 |
|---|---|---|
| **기능 구현 완료** | **완료** | Task 1~5 전체 구현 및 자동 검사 통과(`typecheck` 0, `npm test` 20파일 107건, `cargo test --locked` 17건, `npm run build`, `tauri build --no-bundle`, 무키 실행 시 TCP 연결 0건, 한글·공백 경로 루미 출력 오차 `0px`). |
| **실제 공개 배포 가능 판정** | **보류 (사전 조건 미실시)** | 1절 공개 전 체크리스트(이력·Actions 로그·권리 점검, `v*.*.*` 태그 규칙셋, `release` 환경 비밀키 등록·백업) 및 아래 `미실시` 항목(격리 Windows x64 VM에서 0.1.0 → 0.2.0 직접 설치 → 0.2.1 앱 내 전환, WebView2 미설치 VM 오프라인 설치, 물리 단절 GUI 시험, 시험용 서명·비공개 릴리스 E2E) 수행 후 확정 가능. |

---

## 5. 최초 인수 검수 증빙 표 (Task 6 기록)

> 격리된 Windows x64 시험 환경, 권한 또는 시험용 서명 자료가 없으면 추측으로 통과 처리하지 않고 해당 행을 **미실시**로 기록한다. 모의 시험 통과는 실제 설치 통과로 간주하지 않는다.

| ID | 검수 항목 (설계 6절 / 계획 Task 6) | 환경 | 버전 | SHA-256 | 실행 명령 / 절차 | 결과 (성공/실패/미실시) | 비고 / 실측 근거 |
|---|---|---|---|---|---|---|---|
| A-1 | 기준·최종 검사 (`typecheck`, `npm test`, `cargo test --locked`) | Windows 11 Pro 10.0.26300 x64, Node `v26.13.1`, Rust `1.100.1` | `0.2.0` (`b8a3fda`) | - | `npm.cmd run typecheck` (exit `0`), `npm.cmd test` (exit `0`), `cargo test --locked --manifest-path src-tauri/Cargo.toml` (exit `0`, `work/env.ps1`) | 성공 | 시작 기준(`f950eba`: FE 15파일 88건, Rust 13건) → 최종 FE 20파일 **107건** 통과, Rust **17건**(`atlas` 2, `images` 2, `storage` 9, `update` 4) 통과 |
| A-2 | 일반 개발 빌드 (`build`, `tauri build --no-bundle`) 및 키 없는 실행·요청 0건 | Windows 11 Pro 10.0.26300 x64, WebView2 `159.0.4402.55` | `0.2.0` (`b8a3fda`) | `621BAD537EAF7ED2C4C1C8E67AED6D2E853E5EC9687E4240E991C5435CF59F29` (`motionkit-studio.exe`, 44,092,416 bytes) | `MOTIONKIT_UPDATER_PUBLIC_KEY` 미설정 상태에서 `npm.cmd run build` (exit `0`), `npm.cmd run tauri -- build --no-bundle` (exit `0`), 바이너리 직접 실행 후 `Get-NetTCPConnection` 및 `CloseMainWindow()` 확인 | 성공 | `MainWindowTitle: MotionKit Studio`, 아웃바운드 TCP 연결 **0건**, 정상 종료 `ExitCode: 0`, 키 미설정 시 `updates_available() == false` 확인 |
| A-3 | 0.1.0 → 첫 업데이터 버전 직접 설치 → 다음 시험 버전 앱 내 업데이트 | 격리 Windows x64 시험 환경 미확보 | `0.1.0` → `0.2.0` → `0.2.1` | - | 격리된 Windows x64 환경, 0.1.0 기존 설치본, 시험용 서명·비공개 시험 위치 필요 | 미실시 | 0.1.0 설치본 재현 및 실제 NSIS 인계·재실행(1회), `.mks`·복구 후보 유지 실측은 격리 환경 미확보로 미실시 |
| A-4 | 자동 확인 설정(꺼짐 0건 / 켜짐 1건 / 수동·설치 직전 재확인) 및 오프라인 편집 | 단위·UI 모의 시험만 실행(실제 네트워크 E2E 미실시) | `0.2.0` (`b8a3fda`) | - | `npm.cmd test -- tests/update-editor.test.tsx tests/update-client.test.ts tests/release.test.ts` (모의 pass) | 미실시 | 모의 시험(`update-editor` 2건, `update-client` 8건, `release` 10건)은 통과했으나, 실제 앱 런타임의 요청 건수·오프라인 GUI 편집 실측은 미실시 |
| A-5 | 미저장·임시 상태 보호(다운로드 중 편집, 저장 취소·실패, 늦은 저장, 임시 자세, 뼈대 비교, 내보내기, 다중 인스턴스 충돌) | 단위·통합 모의 시험만 실행(실제 다중 프로세스 GUI 충돌 미실시) | `0.2.0` (`b8a3fda`) | - | `npm.cmd test -- tests/update-save.test.tsx tests/update-editor.test.tsx`, `cargo test --locked --manifest-path src-tauri/Cargo.toml --test update` | 미실시 | `update-save`(3건)·`update-editor`(2건)·`tests/update.rs`(4건: `InstanceLock` 충돌·취소·중복 차단) 통과. 실제 두 Windows 앱 창 간 설치 충돌 및 실패 후 GUI 편집 복귀는 미실시 |
| A-6 | 무결성 거부(잘못된 서명, 변조 파일, 누락 첨부, 동일/이전 버전, 플랫폼 누락, 철회/단절) | 단위·통합 모의 시험만 실행(실제 시험용 배포 위치 E2E 미실시) | `0.2.0` (`b8a3fda`) | - | `npm.cmd test -- tests/update-client.test.ts tests/update-editor.test.tsx` | 미실시 | `update-client`(8건)·`update-editor`(2건) 모의 거부 확인. 실제 `tauri-plugin-updater` 네이티브 `minisign` 검증 및 비공개 시험 위치 E2E는 미실시 |
| A-7 | 릴리스 파이프라인 보호(태그 불일치, 서명 누락, 권한 없는 태그/일반 빌드 차단, 기존 최신 유지) | 로컬 모의 파이프라인만 실행(원격 GitHub Actions 미실시) | `0.2.0` (`b8a3fda`) | - | `npm.cmd test -- tests/update-release.test.ts` (exit `0`, 5건) | 미실시 | `tools/release.mjs` 모의 초안·서명·해시 검증(5건) 통과. 실제 GitHub `v*.*.*` 태그 푸시·`environment: release`·Ruleset 차단은 원격 변경 금지로 미실시 |
| A-8 | 루미 프로젝트 한글·공백 경로 호환성 (그림 10개, 동작 8개, 0.4초 이벤트, PNG·JSON·SKEL 오차 ≤ 0.1px) | Windows 11 Pro 10.0.26300 x64 (`다시 연 루미.mks`, `fixtures/lumi.motion.json`) | `0.2.0` (`b8a3fda`) | `6CDA00F5CA2DB0422C0A0E4D7E16A91F69B9E654A01AA113E20436618E8D579C` (`다시 연 루미.mks`) / `6094BECE8A3D69000654134347EF458995C7E135DD5B626AFEA92EA340939156` (`lumi.motion.json`) | `node qa/export.mjs "..\work\편집 테스트\최종 검수\다시 연 루미.mks" <tmp.zip>` (exit `0`), 압축 해제 후 `node ../work/accept/delivery.mjs <tmpDir>` (exit `0`), `tests/export.test.ts`(3)·`tests/export-editor.test.tsx`(4)·`tests/atlas.rs`(2) | 성공 (0.2.0 기준; 전환 전후 비교는 A-3 참조) | 실측 `{ page: [ 2934, 424 ], regions: 10, coords: 31752, maxDelta: 0 }`, `heavy_slash_start` 0.4s 확인, 오차 `0 <= 0.1px`. PNG 10레이어 및 마스크 출력 단위·통합 검증 통과(임시 zip/폴더 삭제 완료) |
| A-9 | 네트워크 물리 단절 상태 수동 GUI 전환/편집 시험 | 미확보 | - | - | 네트워크 어댑터 비활성화 후 수동 GUI 시험 필요 | 미실시 | 물리 네트워크 단절 상태의 수동 GUI 실행 시험 미실시 |
| A-10 | WebView2 런타임 미설치 클린 Windows x64 오프라인 설치 | 클린 VM 미확보 (호스트 `159.0.4402.55` 기설치) | - | - | WebView2 미설치 클린 Windows x64 VM 필요 | 미실시 | 클린 VM 미확보로 오프라인 WebView2 동봉 설치 실증 미실시 |
| A-11 | WebView2 런타임 기설치 Windows x64 설치 | 호스트 PC 설치 금지 범위 제약 (WebView2 `159.0.4402.55`) | - | - | 실제 NSIS 설치본(`tauri build`) 호스트 설치 생략 | 미실시 | 작업 PC 직접 설치 금지 제약에 따라 실제 NSIS 설치는 미실시(무번들 실행은 A-2 성공) |
