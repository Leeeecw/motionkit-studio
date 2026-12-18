# MotionKit Studio · Professional Studio 진행 상황

- 기준 `60123ed` · `codex/professional-studio` · [계획](../plans/2026-12-14-professional-studio-redesign.md) · [원본](https://www.figma.com/design/04kojcrIQODOtBfX6XZBgq?node-id=1-91)
- 기존 미추적 docs 보존. 코드 커밋의 해시와 경로를 검증 기록에 기재한다. 재개 시 이 문서, 계획, git status -sb 및 git log 확인 후 미완료 항목부터 진행한다.
- [x] 기본 브랜치와 원본 변경 확인, 별도 브랜치 확보
- [x] WSL Node 18 대신 격리된 Node 22.24.0 사용. WSL에서 `export PATH="$PWD/.superpowers/sdd/2026-12-14-professional-studio-redesign/runtime/node_modules/node-linux-x64/bin:$PATH"` 후 npm 실행. Windows Node 26.13.1, Chrome 158. Windows와 WSL 모두 cargo 및 rustc 미발견, WSL WebKit GTK 4.1 없음.
- [x] 기존 npm test 21개 파일 135/135 통과. 저장소의 기존 node_modules 및 잠금 파일 유지.
- [x] Figma 1:91 및 하위 92·123·174·284·443·521 분석. 예시 여우 대신 내장 루미와 실제 동적 값 사용.
- [x] Windows Chrome 기준 화면 before-{너비}x{높이}.png 4종 확보. 초기 루미, 대기 0f, 자동 맞춤. 1440×900에서 95%. 캡처 폴더 `C:\Users\makis\.codex\visualizations\2026\12\14\01a274b6-3ff4-7b30-9413-624365a47e62`.

## 현재 상태

UI-06 진행 중. 마지막 검증 코드 커밋 `120e836`.

- [x] UI-01 토큰·ToolButton · 완료
  - [x] 실패 6개 확인 → 공통 버튼·토큰·임시 별칭 적용
  - [x] 실제 Chrome Tab·Enter·Space, 선택과 비활성 검증
  - [x] 리뷰 지적 수정 및 재검토 통과
- [x] UI-02 셸·상태 · 완료
  - [x] 헤더·메뉴·툴바 행·상태 표시줄과 3개 모드 배치
  - [x] 저장·실행 취소·모드 전환·동적 키·이벤트 수와 FPS 연결
  - [x] 브라우저 4개 크기 및 최소 창의 모드 전환·변경 비교·취소 확인
  - [x] 두 차례의 독립 리뷰 수정, 재검토 승인 및 전체 148개 통과
- [x] UI-03 파츠·트리 · 완료
  - [x] 파츠·뼈대 탭, 앞뒤 순서와 실제 계층, 마스크 URL 수명주기 보존
  - [x] 검색과 조상 표시·접힘 복구, 같은 뼈의 파츠별 선택과 상태 표시
  - [x] 관련 18개와 전체 150개, 타입 검사, Chrome 2개 크기 및 독립 리뷰 승인
- [x] UI-04 캔버스·툴바 · 완료
  - [x] 위치 도구 부재로 실패 확인 후 실제 이동·위치·회전·크기 입력과 격자 연결
  - [x] 확대율·맞춤, 자동 배치, 캔버스 유지 및 작품 좌표 검증
  - [x] 관련 26개와 전체 154개, 타입 검사 통과. 리뷰 2건 수정 후 재검토 및 실측 통과
- [x] UI-05 속성·클립 · 완료
  - [x] 인스펙터·동작 선택 실패, 다른 뼈 잔여 곡선과 Ctrl 선택 해제 실패 재현
  - [x] 동작 관리와 설정을 재생 줄에 연결, 선택 원본과 곡선 경로 공유
  - [x] 자동 키·임시 자세·동작 전환과 4개 곡선 및 비활성 사유 검증
  - [x] 관련 27개·전체 158개와 타입 검사 통과, 독립 리뷰 승인
- [ ] UI-06 트랙·재생 · 진행 중
- [ ] UI-07 공통 모달 · 미착수
- [ ] UI-08 통합 검수 · 미착수

## 검증 및 변경 기록

사전 기준 · fixtures/lumi.motion.json의 8개 동작 378프레임에서 PNG 요청과 Canvas 합성 RGBA, Spine 4.2.43 JSON·바이너리 SHA-256 저장. 실제 Tauri 인코더와 구분한다.

### UI-01 · 60123ed → `b6e9d25`

9d716de에서 6개 신규 테스트, 전체 141개와 타입 검사 통과. 리뷰에서 실제 키가 회색인 문제를 찾아 b6e9d25에서 수정. 관련 16개와 타입 검사 통과. ui01-final-960x620에서 실제 키 #FBC56A 확인. 패널 대비 본문 15.84, 보조 8.10, 액센트 대비 앱 배경 6.08.

변경 파일 · `src/editor.css`, `src/main.tsx`, `src/ui/ToolButton.tsx`, `src/ui/tokens.css`, `tests/editor-layout.test.tsx`, `src/timeline/timeline.css`

환경 보완 · 임시 Windows 전용 폴더에 Rust 1.100.1·MSVC·SDK 구성. 동일한 src-tauri 사본에서 cargo test --locked --manifest-path src-tauri/Cargo.toml 19개 통과. 초기 msvcrt.lib 누락은 해당 개발 패키지 추가로 해결.

### 2026-12-15 재개

계획서와 Git 대조 결과 UI-01 검증 완료, UI-02 본 작업 `f0367b4` 완료 후 리뷰 수정 중이었다. 이전 세션의 임시 Windows 산출물이 대부분 사라져 원본 `60123ed`의 git archive를 별도 로컬 포트에서 재실행한다. WSL의 출력 해시와 Figma 하위 프레임 자료는 보존됐다. 이전 Tauri 개발 앱에서 1380×900 작업 영역 838×520, 960×620에서 548×328 확인. 최종판 재검증 예정.

### 2026-12-18 재개

HEAD `7b632d4`. 이전 미커밋 5개 파일은 동일한 브랜치에 1차 리뷰 수정으로 반영됐다. 기존 미추적 계획서 4개는 그대로 유지했다. 기준 4개 크기와 90%·대기 12f 비교 캡처는 WSL 검증 폴더에도 보관했다.

### UI-02 · b6e9d25 → `16571f9`

`f0367b4`에서 기존 제품 마크를 유지해 릴리스 테스트 실패를 해결했다. `7b632d4`에서 파일 메뉴 저장·도움말 Esc·뼈대 드래그 잠금을 수정했다. `16571f9`에서 포커스 이탈 시 남은 미리보기를 취소했다. 관련 24개, 전체 148개와 타입 검사 통과. Chrome 960×620 및 1440×900에서 포인터 이동 후 blur와 뒤늦은 release까지 확인했다. 화면 상단 추가 조작과 캔버스 하단 확대율은 UI-04, 재생 줄은 UI-06에 남아 있다.

변경 파일 · `src/App.tsx`, `src/art/ArtPanel.tsx`, `src/editor.css`, `src/export/export.css`, `src/project/files.css`, `src/project/useDocument.tsx`, `src/rig/RigPanel.tsx`, `src/rig/TransformControls.tsx`, `src/rig/rig.css`, `src/stage/Stage.tsx`, `src/ui/EditorHeader.tsx`, `src/ui/StatusBar.tsx`, `src/update/UpdatePanel.tsx`, `src/update/update.css`, `tests/editor-layout.test.tsx`, `tests/update-save.test.tsx`

### UI-03 · 16571f9 → `ccf2d9b`

탐색·선택·긴 이름 테스트에서 실패 확인 후 구현했다. 숨은 탭이 선택 개수에 포함되는 문제를 수정했다. Chrome 1440×900, 960×620에서 오른팔 선택, 왼쪽 귀 검색과 조상 표시, 검색 해제와 접힘 복원, 탭 이동·빈 문서를 확인했다. 우측 뼈 선택과 동기화되고 수정 표시는 생기지 않았다. 리그에서는 효과 슬롯과 뼈를 함께 표시한다.

변경 파일 · `src/App.tsx`, `src/art/ArtPanel.tsx`, `src/art/art.css`, `src/rig/RigPanel.tsx`, `src/rig/rig.css`, `src/ui/BoneTree.tsx`, `src/ui/PartsPanel.tsx`, `tests/art-editor.test.tsx`, `tests/editor-layout.test.tsx`

Windows 환경 복구 후 원본과 대조한 사본에서 Rust 테스트 19개가 다시 통과했다. `60123ed` 아카이브에서 재생성한 출력 요청과 8개 동작 해시 모두 12월 14일 기준값과 일치한다.

### UI-04 · ccf2d9b → `c189038`

`e3af6e7`에서 도구와 확대율을 연결했다. 리뷰에서 프리셋 후 확대 방향이 역전되고 하단 확대 버튼에 가린 관절을 집을 수 없음을 확인했다. `c189038`에서 배율 범위와 포인터 우선순위를 수정하고 마스크 편집 중에는 확대율을 툴바로 옮겼다. Windows Chrome 1440×900, 960×620에서 원래 버튼 위치의 관절·마스크 접근과 50·100·200%에서 관절 이동량 12, 올가미 좌표 오차 1px 미만, 동일 canvas 유지 확인. 관절과 버튼이 겹치면 관절을 우선한다.

변경 파일 · `src/App.tsx`, `src/editor.css`, `src/rig/RigPanel.tsx`, `src/rig/TransformControls.tsx`, `src/rig/rig.css`, `src/stage/Stage.tsx`, `src/stage/StageToolbar.tsx`, `src/ui/EditorHeader.tsx`, `tests/keys-editor.test.tsx`, `tests/rig-editor.test.tsx`

중간 통합 검증 · 12f에서 오른팔 앞으로, 24f에서 뒤로 설정했다. 리그의 변경 전과 애니메이션에서 같은 캔버스 크기를 확보하도록 창 높이를 조정하고 편집용 오버레이를 제외하여 11·12·23·24f를 비교했다. 두 크기 모두 캐릭터 픽셀이 일치했다. UI-06 사전 검사에서는 960×620에서 순서·이벤트·변환 행 높이가 29·29·27px로 불일치했다.

### UI-05 · c189038 → `120e836`

1440×900, 960×620에서 대기 동작 12f 오른팔 -18° 취소·기록·실행 취소, 동작 메뉴 열고 닫은 뒤 프레임 유지, 선형·유지·이징·베지어 적용 및 취소를 확인했다. 다중 선택·마지막 키·잠금·미선택의 안내와 뼈·모드·클립·문서 변경 시 곡선 초기화를 확인했다. 작은 화면에서는 그래프를 편집 버튼 아래로 내리고 속성 영역 안에서 스크롤한다. 리뷰에서 선택한 뼈의 트랙만 표시하는 필터는 모드 전환 후에도 유지됨을 확인했다.

변경 파일 · `src/App.tsx`, `src/timeline/ClipPanel.tsx`, `src/timeline/CurvePanel.tsx`, `src/timeline/CurvePreview.tsx`, `src/timeline/Timeline.tsx`, `src/timeline/motion.css`, `src/timeline/timeline.css`, `src/ui/Inspector.tsx`, `tests/motion-editor.test.tsx`
