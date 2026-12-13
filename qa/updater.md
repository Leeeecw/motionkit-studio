# MotionKit Studio · Windows 자동 업데이트 공개 및 인수 검수 기록

- **대상 저장소:** `Leeeecw/motionkit-studio` (공개 전환 예정)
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
2. **릴리스 전용 서명 빌드:** `npx tauri build --bundles nsis --config src-tauri/tauri.release.conf.json`으로 릴리스 빌드에서만 `bundle.createUpdaterArtifacts: true`를 활성화한다.
3. **매니페스트 생성 (`node tools/release.mjs manifest <dir>`):** 서명을 검증한 뒤 공백 없는 파일명(`MotionKit-Studio-<ver>-x64-setup.exe`, `.sig`), `SHA256SUMS.txt`, `latest.json`을 생성한다.
4. **초안 업로드 → 재다운로드 검증 → 공개:** 초안(Draft) 릴리스에 4개 파일을 업로드한 뒤 `download-draft`로 다시 내려받아 `node tools/release.mjs verify <dir>`로 SHA-256·minisign 서명·`latest.json` 플랫폼(`windows-x86_64`)·버전·URL을 대조한다. 검증을 통과한 초안만 최신(`latest`) 정식 릴리스로 공개하며, 실패한 초안은 비공개 상태로 남긴다.

---

## 3. 인수 검수 증빙 표 (Task 6 기록용)

> 격리된 Windows x64 시험 환경, 권한 또는 시험용 서명 자료가 없으면 추측으로 통과 처리하지 않고 해당 행을 **미실시**로 기록한다.

| ID | 검수 항목 (설계 6절 / 계획 Task 6) | 환경 | 버전 | SHA-256 | 실행 명령 / 절차 | 결과 (성공/실패/미실시) | 비고 / 실측 근거 |
|---|---|---|---|---|---|---|---|
| A-1 | 기준 검사 (`typecheck`, `npm test`, `cargo test --locked`) | _기록 예정_ | _기록 예정_ | - | `npm.cmd run typecheck`, `npm.cmd test`, `cargo test --locked --manifest-path src-tauri/Cargo.toml` | 미실시 | Task 6에서 실행 후 테스트 수·종료 코드 기록 |
| A-2 | 일반 개발 빌드 (`build`, `tauri build --no-bundle`) 및 키 없는 편집·요청 0건 | _기록 예정_ | _기록 예정_ | - | `npm.cmd run build`, `npm.cmd run tauri -- build --no-bundle` | 미실시 | 운영 키 없이 로컬 편집 가능, 업데이트 요청 0건 확인 |
| A-3 | 0.1.0 → 첫 업데이터 버전 직접 설치 → 다음 시험 버전 앱 내 업데이트 | _기록 예정_ | `0.1.0` → `0.2.0` → `0.2.1` | _기록 예정_ | 격리된 Windows x64 환경, 시험용 서명·비공개 시험 위치 | 미실시 | 1회 재실행, 새 버전 표시, `.mks`·복구 후보 유지 확인 |
| A-4 | 자동 확인 설정(꺼짐 0건 / 켜짐 1건 / 수동·설치 직전 재확인) | _기록 예정_ | _기록 예정_ | - | 설정 토글 및 네트워크 기록 확인 | 미실시 | 오프라인 상태 새 작업·열기·저장·PNG/ZIP 출력 포함 |
| A-5 | 미저장·임시 상태 보호(다운로드 중 편집, 저장 취소·실패, 늦은 저장, 임시 자세, 뼈대 비교, 내보내기, 다중 인스턴스 충돌) | _기록 예정_ | _기록 예정_ | - | 각 차단 상태에서 설치 요청 시 설치 호출 0건 및 편집 복귀 확인 | 미실시 | 다른 인스턴스 강제 종료 없음 확인 |
| A-6 | 무결성 거부(잘못된 서명, 변조 파일, 누락 첨부, 동일/이전 버전, 플랫폼 누락, 철회/단절) | _기록 예정_ | _기록 예정_ | - | 모의/시험용 배포 위치 재현 | 미실시 | 불완전·변조 배포 시 설치 호출 0건 |
| A-7 | 릴리스 파이프라인 보호(태그 불일치, 서명 누락, 권한 없는 태그/일반 빌드 차단, 기존 최신 유지) | _기록 예정_ | _기록 예정_ | - | `npm.cmd test -- update-release` 및 시험용 배포 위치 | 미실시 | 실패 초안 미노출 및 기존 정상 릴리스 유지 |
| A-8 | 루미 프로젝트 전환 전후 호환성 (한글·공백 경로) | _기록 예정_ | _기록 예정_ | _기록 예정_ | `qa/export.mjs`, `fixtures/lumi.motion.json` | 미실시 | 그림 10개, 동작 8개, 0.4초 이벤트, 투명 PNG·JSON·SKEL 오차 ≤ 0.1px |
| A-9 | 네트워크 물리 단절 상태 수동 GUI 전환/편집 시험 | _기록 예정_ | _기록 예정_ | - | 네트워크 어댑터 비활성화 후 실행 | 미실시 | 사용자 PC/격리 환경 조건 명시 |
| A-10 | WebView2 런타임 미설치 클린 Windows x64 오프라인 설치 | _기록 예정_ | _기록 예정_ | - | WebView2 미설치 클린 Windows x64 VM | 미실시 | 클린 VM 확보 여부 명시 |
| A-11 | WebView2 런타임 기설치 Windows x64 설치 | _기록 예정_ | _기록 예정_ | - | WebView2 기설치 Windows x64 | 미실시 | Task 6에서 환경 정보 및 해시 기록 |
