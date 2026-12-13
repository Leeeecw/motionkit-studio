# MotionKit Studio 0.1.0 · Windows 설치 및 최종 검수 기록

- **검수 일시:** 2026-12-13 (KST)
- **대상 커밋:** `4f400b5` (`Leeeecw/motionkit-studio`, Private)
- **빌드 파이프라인:** GitHub Actions `windows-latest` ([Run #49081796413](https://github.com/Leeeecw/motionkit-studio/actions/runs/49081796413))

## 1. 설치 파일 정보

| 항목 | 값 |
|---|---|
| 파일명 | `MotionKit Studio_0.1.0_x64-setup.exe` |
| 크기 | 302,451,076 bytes (288.44 MiB, WebView2 오프라인 설치 프로그램 내장) |
| SHA-256 | `744834CD9DAC6BCE974907AEFA9CC31DD2269C1E85A65D2E943ABB733ADC2988` |
| 설치 방식 | NSIS `currentUser` (`%LOCALAPPDATA%\MotionKit Studio`), 한국어 UI |
| WebView2 모드 | `offlineInstaller` (`src-tauri/tauri.conf.json`) |

## 2. 검수 환경

| 항목 | 환경 A (실시) | 환경 B (미실시) |
|---|---|---|
| OS | Microsoft Windows 11 Pro 10.0.26300 (Build 26300) x64 | 클린 Windows x64 VM |
| WebView2 런타임 | 설치됨 (`159.0.4402.55`) | 미설치 |
| 판정 | **통과** | **미실시 (통과 판정 제외)** |

## 3. 자동화 검증 결과

로컬 Windows 환경과 GitHub Actions `windows-latest` 양쪽에서 전체 통과했다.

- `npm run typecheck` (`tsc --noEmit`): 통과 (오류 0건)
- `npm test` (`vitest run`): 15개 테스트 파일, 88개 테스트 전원 통과 (`tests/release.test.ts` 10건 포함)
- `cargo test --manifest-path src-tauri/Cargo.toml`: 통합 테스트 13건 전원 통과 (`atlas` 2건, `images` 2건, `storage` 9건)

## 4. 설치·실행·제거 실측 결과 (환경 A)

| 항목 | 결과 | 근거 |
|---|---|---|
| 사용자 권한 설치 (`/S`) | 통과 | 종료 코드 `0`, `%LOCALAPPDATA%\MotionKit Studio` 설치 완료 |
| 배포물 청결성 | 통과 | `motionkit-studio.exe` (12,083,200 bytes)와 `uninstall.exe` (81,032 bytes)만 설치, 개발 도구·소스·`node_modules` 미포함 |
| 시작 메뉴 및 제어판 등록 | 통과 | `MotionKit Studio.lnk` 및 `HKCU\...\Uninstall` (`0.1.0`) 등록 확인 |
| 실행 및 창 생성 | 통과 | `motionkit-studio.exe` 정상 기동, 메인 창 `MotionKit Studio` 생성 |
| 외부 네트워크 연결 부재 | 통과 | 실행 중 앱 PID의 외부 TCP 연결 `0`건 (`Get-NetTCPConnection`), 로컬 전용 CSP 확인 |
| 무수정 예제 정상 종료 | 통과 | `CloseMainWindow()` 시 확인 창 차단 없이 정상 종료 (`ExitCode: 0`) |
| 제거 및 사용자 파일 보존 | 통과 | `uninstall.exe /S` 종료 코드 `0`, 설치 폴더·레지스트리 제거 확인. 설치 폴더 밖 한글·공백 경로(`Documents\MotionKit 검수 테스트\루미 최종.mks`) SHA-256 동일 보존 (`6CDA00F5CA2DB0422C0A0E4D7E16A91F69B9E654A01AA113E20436618E8D579C`) |

## 5. 핵심 시나리오 및 내보내기 실측 결과 (한글·공백 경로)

작업 경로: `work\편집 테스트\최종 검수`

| 항목 | 결과 | 근거 |
|---|---|---|
| 구형 `.motion.json` 변환 및 `.mks` 저장·재열기 | 통과 | 파츠 10개, 동작 8개 보존 (`기본 루미.mks`, 188,753 bytes) |
| 60초 자동 복구 및 비정상 종료 재현 | 통과 | 60,062 ms 후 스냅샷 1 생성, 비정상 종료(exit code 77) 후 재실행 시 대기 머리 회전 베지어 곡선 및 강한 공격 12프레임(0.4초) 이벤트 2건 모두 복구·재저장(`다시 연 루미.mks`) |
| 가역적 파츠 분리 및 마스크 브러시 | 통과 | 3개 마스크(184×312) 픽셀 합 255 정확 일치, 원본 이미지 바이트 불변 |
| 뼈대 부모·중심점 변경 보존 | 통과 | 기존 동작 키 불변, 기본 자세 네 모서리 최대 오차 `5.86e-14` px (허용치 0.1 px 이내) |
| 타임라인 길이 축소·압축 충돌 차단 및 비례 연장 | 통과 | 축소 시 56건·압축 시 36건 충돌 감지 후 원본 보존, 76f 비례 연장 시 이벤트 `0.8 s` 정확 이동 |
| 곡선 격리 및 효과 활성 구간 | 통과 | 대기 `head` 29프레임만 변경, 타 채널 불변. 강한 공격 효과 11f 비활성 → 12f 활성 → 35f 비활성 |
| PNG·Spine 4.2 교차 검증 | 통과 | `qa/export.mjs`로 ZIP 생성 후 `@esotericsoftware/spine-core` 4.2로 `ironclad.json`과 `ironclad.skel` 독립 로드 및 전 프레임 31,752 좌표 대조 — 아틀라스 1장(`2934×424`, 10 regions), 최대 오차 `0` px, `heavy_slash_start` 0.4초 일치, 편집용 숨김 슬롯 출력 미영향 확인 |

## 6. 미검증 항목 (통과 판정 제외)

1. **WebView2 미설치 클린 Windows 환경의 오프라인 설치 시험:** 계획서 기준상 사용자 PC에서 WebView2 런타임을 제거하지 않으며 별도 클린 VM이 없어 미실시. (단, 288.44 MiB 설치 파일에 `offlineInstaller` 모드로 WebView2 오프라인 설치 프로그램이 포함되었음을 확인함.)
2. **네트워크 어댑터를 물리적으로 끈 상태에서의 수동 GUI 전 과정 클릭 시험:** 자동화 테스트와 실행 중 외부 TCP 연결 0건 확인으로 오프라인 동작을 검증했으며, 실제 오프라인 물리 단절 환경의 수동 UI 조작은 미실시.
3. **실제 게임 내 전투·모드 로더 호환 검증:** 승인된 설계서 기준 후속 단계(게임 적용 단계) 범위로 분리됨.
