# MotionKit Studio · Windows 자동 업데이트 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 기존 0.1.0을 한 번 직접 업그레이드한 뒤부터 편집 중인 작업을 잃지 않고 서명된 새 버전을 앱 안에서 설치한다.

**Architecture:** 기존 React 편집기에서 업데이트 확인·다운로드·저장 확인을 분리한다. Tauri 2 공식 updater가 HTTPS 요청, 서명 검증과 NSIS 설치 인계를 담당한다. 기존 GitHub Actions가 같은 공개 저장소의 안정 릴리스에 파일 네 개를 함께 발행한다.

**Tech Stack:** React, TypeScript, Rust, Tauri 2, NSIS, GitHub Releases, GitHub Actions, Vitest, cargo test.

**Spec:** [승인된 설계 · 2026-12-13](../specs/2026-12-13-motionkit-updater-design.md)

## Global Constraints

- Windows x64, 현재 사용자용 NSIS와 WebView2 오프라인 포함 방식을 유지한다. 제품명 MotionKit Studio, 앱 ID `studio.motionkit.editor`, 기존 복구 경로와 .mks 형식은 유지한다.
- 버전 예시는 0.1.0 → 0.2.0 직접 설치 → 0.2.1 앱 내 설치다. 첫 기능 버전은 0.2.0으로 맞춘다. 0.2.1은 시험용 버전이다.
- 자동 확인 기본값은 켜짐이며 실행당 한 번이다. 꺼져 있으면 사용자가 확인을 누르기 전 업데이트 요청은 0건이다. 다운로드와 설치에는 각각 사용자 선택이 필요하다.
- 확인 시간 제한은 10초다. 인터넷 연결 유무와 관계없이 로컬 편집·저장·복구·출력을 사용할 수 있어야 한다. 작업 경로·그림·이름·편집 내용·GitHub 토큰을 보내지 않는다.
- 공개 저장소는 `Leeeecw/motionkit-studio`로 가정한다. 실제 주소가 다르면 최초 배포 전 변경한다. 현 단계에서는 공개 전환, 원격 설정 변경, 운영 서명키 발급, 푸시·태그 생성·공개 배포와 사용자 PC 설치를 하지 않는다.
- 무인 강제 설치, 상주 서비스, 자동 롤백, 패치 분할, 베타 채널, Windows 게시자 서명 및 게임 연동은 범위 밖이다.

## Review Focus

1. 같은 버전의 URL이나 서명만 바뀌어도 기존 다운로드는 폐기한다. 작업 1.
2. 인스턴스 두 개가 동시에 설치를 요청해도 다른 창을 종료하지 않는다. 작업 2.
3. 같은 ID의 다른 사본을 열었거나 저장 중 새로 편집하면 기존 저장 응답으로 설치하지 않는다. 작업 3.
4. 복구 조회와 느린 자동 확인이 겹쳐도 초점이 바뀌지 않는다. 사용자가 껐는데 뒤늦게 도착한 알림도 무시한다. 작업 4.
5. 태그 불일치, 서명 누락, 업로드 일부 실패 시 기존 정상 릴리스가 최신으로 남는다. 작업 5.

---

## 구현 순서와 확인 환경

작업 1은 업데이트 파일, 2는 네이티브 설치 권한과 동시 실행, 3은 편집 상태를 책임진다. 4에서 세 부분을 연결하고 5에서 배포 경로를 연결한다. 6은 실제 전환 검수다. 각 작업은 아래 적은 파일만 경로를 지정해 커밋한다.

- 저장소 루트에서 명령을 실행한다. 일반 개발 환경은 Windows x64, Node 22 이상, npm, Rust stable, WebView2다. 현재 작업 PC에서는 기존 `../work/env.ps1`의 로컬 환경을 사용한다. 이 파일에 대한 의존성을 앱이나 CI에 추가하지 않는다.
- 기준 커밋 `64297ce`. 작업 전과 최종 검수에 `npm.cmd run typecheck`, `npm.cmd test`, `cargo test --locked --manifest-path src-tauri/Cargo.toml`을 각각 실행한다. 시작 기준은 기존 프런트엔드 88건, Rust 13건이다. 개별 종료 코드 0과 실제 선택된 테스트 수를 기록한다.
- 각 작업의 첫 실패가 기능 부재 때문인지 확인한다. 패키지 설치·환경 실패는 따로 기록하고 해결한다. 실패 사례 하나를 수정하면 해당 회귀 시험도 남긴다.

### Task 1 — 안정 릴리스 확인과 다운로드 검증

**Files:** 생성 `src/update/client.ts`, `tests/update-client.test.ts`. 수정 `package.json`, `package-lock.json`.

**Interfaces:** [공식 플러그인 JS API](https://v2.tauri.app/reference/javascript/updater/) 사용. `Candidate = { update: Update, version: string, url: string, signature: string, notes: string }`. `checkStable(): Promise<Candidate | null>`, `download(candidate: Candidate, progress: (received: number, total?: number) => void): Promise<void>`, `isCurrent(candidate: Candidate): Promise<boolean>`. 플랫폼은 windows-x86_64 하나다. 조회 결과 없음은 null, 확인 실패는 예외, 재조회 중 일치하지 않는 후보는 false로 구분한다.

- [ ] `rejects a replaced artifact`에서 같은 버전에 다른 URL·서명을 각각 넣고 `expect(await isCurrent(old)).toBe(false)`를 확인한다. 철회, 새 버전, 플랫폼 누락, 비정상 URL, 동일·이전 버전, 사전 공개 버전, 잘못된 응답을 포함한다. 네트워크 실패는 ‘최신’과 구분한다.
- [ ] `does not mark failed verification ready`에서 다운로드 완료 알림 후 플러그인 Promise가 거부돼도 준비 상태가 되지 않는지 확인한다. `npm.cmd test -- update-client`로 구현 전 실패를 확인한다.
- [ ] `@tauri-apps/plugin-updater` 2.x와 잠금 파일을 추가한다. 공식 `check`의 10,000ms 제한과 안정 버전 비교를 사용한다. `rawJson`의 플랫폼 URL이 해당 저장소·태그·파일명과 정확히 일치하고 서명 내용이 비어 있지 않아야 한다. 업데이트 설명은 일반 텍스트다.
- [ ] `update.download`에 확인 요청과 별도의 30분 다운로드 제한(구현 기본값)을 명시한다. 길이 미상이면 누적 바이트만 보인다. 검증 완료는 Promise 성공으로 판정한다. 설치 직전 캐시 재검증을 요청하고 새 조회 핸들만 닫는다. 소유자가 취소·교체·실패·앱 종료 시 기존 핸들과 다운로드를 정리한다.
- [ ] `npm.cmd test -- update-client`와 타입 검사 통과 후 `feat: validate stable MotionKit updates before installation`으로 커밋한다.

### Task 2 — Tauri 구성과 동시 설치 방지

**Files:** 수정 `src-tauri/{Cargo.toml,Cargo.lock,tauri.conf.json,capabilities/default.json,src/lib.rs}`, `package.json`, `package-lock.json`. 생성 `src-tauri/src/update.rs`, `src-tauri/tests/update.rs`, `tests/update-config.test.ts`.

**Interfaces:** Tauri 명령 `updates_available() -> bool`, `begin_update() -> Result<(), String>`, `cancel_update() -> Result<(), String>`. 설치 인계 시까지 Rust가 설치 권한을 보유한다.

- [ ] `blocks_install_while_another_editor_is_open`에서 두 인스턴스가 모두 열려 있으면 두 요청 모두 오류, 한 쪽을 닫으면 남은 쪽만 성공, 취소 후 일반 실행이 가능한지 검사한다. `refuses_duplicate_install`에서 같은 인스턴스의 중복 호출도 거부한다. Rust 통합 시험 `cargo test --manifest-path src-tauri/Cargo.toml --test update`의 최초 실패를 확인한다.
- [ ] `uses a single stable endpoint`에서 앱 ID, Tauri 설정·Cargo.toml·package.json의 버전 0.2.0과 두 잠금 파일의 앱 항목, 사용자별 설치, 오프라인 WebView2, 최소 권한을 검사한다. `npm.cmd test -- update-config`로 실패를 확인한다.
- [ ] `tauri-plugin-updater` 2.x를 추가한다. [공식 설정](https://v2.tauri.app/plugin/updater/)의 `passive`와 `https://github.com/Leeeecw/motionkit-studio/releases/latest/download/latest.json`을 사용한다. 메인 창에 확인·다운로드·설치 권한만 추가한다. 즉시 다운로드와 설치를 결합한 명령은 허용하지 않는다. CSP는 유지한다.
- [ ] 빌드 시 `MOTIONKIT_UPDATER_PUBLIC_KEY` 공개키를 제공한 경우에만 플러그인을 활성화하고 그 여부를 명령으로 반환한다. 일반 개발 빌드는 키 없이 편집 가능하며 업데이트 비활성을 표시한다. 정식 태그 빌드에는 공개키 누락을 허용하지 않는다. 실제 서명 파일 생성은 작업 5의 릴리스 전용 설정에서 켠다.
- [ ] 앱 로컬 데이터에 실행 중 공유 잠금을 잡고 설치 시에는 별도의 짧은 진입 잠금 아래에서 단독 잠금으로 전환한다. 다른 창이 열렸거나 단독 잠금에 실패하면 공유 상태를 복원하고 설치를 보류한다. 인계 전 오류 시 잠금을 해제하고 일반 실행을 복구한다. 충돌을 감지하지 못하면 설치를 막으며 프로세스를 강제 종료하지 않는다. 최초 직접 설치 전에는 구버전 창을 모두 닫는다.
- [ ] 위 두 시험과 기존 `npm.cmd test -- release`를 통과하고 `feat: guard Windows update handoff across running editors`로 커밋한다.

### Task 3 — 미저장 문서와 진행 중인 편집 보호

**Files:** 수정 `src/project/{useDocument.tsx,storage.ts}`, `src/App.tsx`, `src/art/ArtPanel.tsx`. 생성 `tests/update-save.test.tsx`.

**Interfaces:** `useDocument`가 `recoveryReady: boolean`, `installing: boolean`, `prepareInstall(recheck: () => Promise<boolean>, handoff: () => Promise<void>): Promise<boolean>`을 반환한다. `App`은 진행 중인 입력·드래그·가져오기·출력 차단 상태를 전달한다.

- [ ] `never installs on stale save`에서 변경 7 저장 중 8 편집, 같은 프로젝트 ID인 다른 사본 열기, 저장 취소·실패를 각각 재현한다. 모두 `expect(handoff).not.toHaveBeenCalled()`를 확인하고 저장 중 편집 사례에서 `expect(file.dirty).toBe(true)`를 검사한다. 정상 저장은 인계 1회다. `npm.cmd test -- update-save`로 최초 실패를 확인한다.
- [ ] `blocks during drafts and IO`에서 미확정 자세, 뼈대 비교, 드래그, 입력 조합, 복구 조회와 선택, 가져오기, 저장·열기, 복구 쓰기와 내보내기 각각에 대해 설치 호출 0건을 확인한다. 작업이 끝나도 자동 재개하지 않는다.
- [ ] 기존 `command`, `write`, `saved`를 재사용한다. 창 닫기의 ‘버리기’ 분기를 업데이트에 연결하지 않는다. 사용자가 설치를 요청한 문서의 세션, 스냅샷과 변경 번호를 잡고 재조회 후, 저장 후, 인계 직전에 다시 비교한다. 저장으로 경로가 처음 생기는 경우도 허용한다.
- [ ] `storage` 직렬 큐의 대기·실행 건수, 복구 조회 종료와 화면 상태를 이용한다. 최종 인계 직전부터 새 편집·파일 요청·복구 타이머·중복 설치를 차단한다. 이미 다른 동작이 시작됐다면 보류하고, 인계 실패 시 잠금과 비활성 표시를 해제한다.
- [ ] `npm.cmd test -- update-save storage release art-editor` 통과 후 `feat: save the active revision before update handoff`로 커밋한다.

### Task 4 — 한국어 알림과 사용자 승인

**Files:** 생성 `src/update/UpdatePanel.tsx`, `src/update/update.css`, `tests/update-editor.test.tsx`. 수정 `src/App.tsx`, 필요 시 `tests/release.test.ts`의 Tauri 모의 응답.

**Interfaces:** `UpdatePanel({file}: {file: ReturnType<typeof useDocument>})`은 작업 1~3의 함수와 명령을 소비한다. 상태는 대기, 확인 중, 사용 가능, 다운로드 중, 준비 완료, 설치 중, 실패로 구분한다.

- [ ] `checks once after recovery without stealing focus`에서 렌더 반복에도 자동 확인 1건, 꺼진 상태 0건, 수동 확인 1건, 늦은 응답 후 알림 없음과 초점 유지를 검증한다. `npm.cmd test -- update-editor`의 최초 실패를 확인한다.
- [ ] `requires two separate decisions`에서 알림만으로 다운로드 0회, 다운로드 후 설치 0회, 설치 선택 뒤 재조회·저장·단독 잠금·인계가 순서대로 한 번씩 실행됨을 검증한다. 오프라인 재조회와 다른 창 충돌은 설치 0회다. 중복 클릭은 `expect(install).toHaveBeenCalledTimes(1)`이며 입력 중 확인이 실패하면 `expect(install).not.toHaveBeenCalled()`를 검사한다.
- [ ] 기존 도움말에 현재 버전·자동 확인 설정·지금 확인을 배치한다. 설정은 `motionkit.updates.auto`에 저장한다. 상단 배지는 960×620에서도 도구를 가리지 않는다. 자동 오류는 조용히 처리하고 수동 오류만 이유와 재시도를 표시한다. ‘나중에’와 ‘계속 편집’은 이번 실행의 재알림을 억제한다. 복구 조회가 실패해도 초기화가 끝나도록 처리한다. 자동·수동 요청 중복은 같은 확인 작업 하나로 합치고 새 버전 설명에는 HTML을 해석하지 않는다.
- [ ] 다운로드 중 편집을 허용한다. 검증된 원본 핸들로만 `install({restartAfterInstall: true})`을 호출한다. 앱에서 별도 재실행을 요청하지 않는다. 새 확인 결과가 철회나 교체이면 기존 핸들을 폐기하고 통신 오류면 설치를 보류한다. 인계 실패 시 Rust 잠금도 해제한다.
- [ ] `npm.cmd test -- update-editor release`, `npm.cmd run build` 통과 후 `feat: offer nonblocking Korean update controls`로 커밋한다.

### Task 5 — 서명된 정식 릴리스 발행 경로

**Files:** 수정 `.github/workflows/release-windows.yml`. 생성 `tools/release.mjs`, `tests/update-release.test.ts`, `src-tauri/tauri.release.conf.json`, `qa/updater.md`.

**Interfaces:** `node tools/release.mjs preflight`는 태그·버전·저장소·main 포함 여부를 검사한다. `node tools/release.mjs manifest <dir>`는 검증된 설치 파일과 서명에서 해시와 JSON을 생성한다. `node tools/release.mjs verify <dir>`는 내려받은 네 파일을 다시 대조한다. 오류는 종료 코드 1이다.

- [ ] `does not publish a partial release`에서 태그 불일치, 사전 공개, 누락·교체된 서명, 변조된 설치 파일, 틀린 플랫폼, 기존 태그 재사용과 일부 업로드 실패를 재현해 `expect(publish).not.toHaveBeenCalled()`를 확인한다. 정상 경로에서 첨부 4개, 플랫폼 `windows-x86_64`, 서명 내용과 URL의 일치를 검사한다. `npm.cmd test -- update-release`의 최초 실패를 확인한다.
- [ ] 일반 CI를 읽기 전용으로 둔다. 타입 검사, 프런트엔드 테스트, Rust 테스트를 개별 실패 단계로 나눈다. 보호된 소유자 정식 태그, main의 검증된 커밋, 모든 버전 일치와 검사 통과를 조건으로 릴리스 전용 환경에서만 배포 권한을 부여한다. 수동 실행이나 외부 기여 빌드에는 서명 권한을 부여하지 않는다.
- [ ] 릴리스 빌드에서만 `bundle.createUpdaterArtifacts: true`를 적용한다. 공개키와 서명 입력이 없으면 발행을 중단한다. 운영 키를 로컬에 생성하거나 커밋하지 않는다. 공식 서명 검증과 호환되는 검증 도구로 최종 파일을 확인한다.
- [ ] 버전 0.2.0의 예시는 `MotionKit-Studio-0.2.0-x64-setup.exe`, `MotionKit-Studio-0.2.0-x64-setup.exe.sig`, `SHA256SUMS.txt`, `latest.json`이다. JSON에는 버전, 일반 텍스트 한국어 노트, RFC 3339 시각, 해당 태그의 HTTPS URL, 서명 파일 내용을 담는다. 최신 릴리스 주소는 조회에만 쓴다.
- [ ] 기존 덮어쓰기를 없애고 초안에 네 파일을 모두 올린 뒤 재다운로드해 대조한다. 통과한 초안만 최신 안정판으로 공개한다. 실패한 초안은 그대로 비공개로 남긴다. 공개 전 이력·Actions 로그·예제 공개 권리, 태그 보호, 키 백업, 철회와 수정 버전 발행 절차를 문서화한다.
- [ ] 모의 릴리스 시험과 전체 자동 검사를 통과한 뒤 `build: prepare verified stable GitHub releases`로 커밋한다. 실제 GitHub 발행은 하지 않는다.

### Task 6 — 전환 시험과 인수 기록

**Files:** 수정 `qa/updater.md`. 기존 `qa/export.mjs`, `fixtures/lumi.motion.json`을 읽기 전용으로 사용한다.

**Interfaces:** 입력은 0.1.0 기존 설치본, 시험 전용 0.2.0·0.2.1과 루미 예제다. 결과는 환경·버전·해시·명령·성공·실패·미실시가 구분된 표다.

- [ ] 전체 기준 검사와 `npm.cmd run build`, `npm.cmd run tauri -- build --no-bundle`의 결과를 기록한다. 일반 개발 빌드에서 운영 키 없이 편집이 가능하고 업데이트 요청이 없는지 확인한다.
- [ ] 사용 가능한 격리된 Windows x64 시험 환경에서만 시험용 서명과 비공개 시험 위치로 직접 설치 → 앱 내 전환을 재현한다. 다른 편집기 창과 설치 충돌, 실행 한 번, 새 버전 표시, 취소와 실패 후 편집 복귀를 확인한다. 시험용 주소와 키가 운영 배포물에 들어가지 않게 한다.
- [ ] 한글·공백 경로에 둔 프로젝트와 복구 후보를 전환 전후 비교한다. 그림 10개, 동작 8개, 0.4초 효과 시작, 투명 PNG 및 JSON·SKEL 좌표 오차 0.1픽셀 이내를 확인한다. 네트워크 단절과 WebView2 유무별 설치 결과는 별도 행에 적는다.
- [ ] 격리 환경·권한·시험용 서명 자료가 없으면 해당 행을 미실시로 남긴다. 모의 시험으로 실제 설치를 통과 처리하지 않는다. `docs: record Windows updater acceptance evidence`로 검수 기록만 커밋한다.

## 완료 기준

설계 1·2절은 작업 4~6, 3절은 작업 2~4, 4절은 작업 1·2·5, 5절은 작업 1·3~6, 6절은 작업 6의 기록으로 대조한다. 기능 구현 완료와 실제 공개 배포 가능 판정을 분리한다. 사용자 PC나 운영 저장소 변경 없이 확인할 수 없는 인수 조건은 표에 명시한다.
