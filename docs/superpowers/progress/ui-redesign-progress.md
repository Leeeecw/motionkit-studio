# MotionKit Studio · Professional Studio 진행 상황

- 기준 `60123ed` · `codex/professional-studio` · [계획](../plans/2026-12-14-professional-studio-redesign.md) · [원본](https://www.figma.com/design/04kojcrIQODOtBfX6XZBgq?node-id=1-91)
- 기존 미추적 docs 보존. 코드 커밋의 해시와 경로를 검증 기록에 기재한다. 재개 시 이 문서, 계획, git status -sb 및 git log 확인 후 미완료 항목부터 진행한다.
- [x] 기본 브랜치와 원본 변경 확인, 별도 브랜치 확보
- [x] WSL Node 18 대신 격리된 Node 22.24.0 사용. WSL에서 `export PATH="$PWD/.superpowers/sdd/2026-12-14-professional-studio-redesign/runtime/node_modules/node-linux-x64/bin:$PATH"` 후 npm 실행. Windows Node 26.13.1, Chrome 158. 사전 검사에서 Windows와 WSL의 기본 경로에 cargo와 rustc가 없었고 WSL에는 WebKit GTK 4.1도 없었다. 이후 별도 Windows 도구 모음으로 검증했다.
- [x] 기존 npm test 21개 파일 135/135 통과. 저장소의 기존 node_modules 및 잠금 파일 유지.
- [x] Figma 1:91 및 하위 92·123·174·284·443·521 분석. 예시 여우 대신 내장 루미와 실제 동적 값 사용.
- [x] Windows Chrome 기준 화면 before-{너비}x{높이}.png 4종 확보. 초기 루미, 대기 0f, 자동 맞춤. 1440×900에서 95%. 캡처 폴더 `C:\Users\makis\.codex\visualizations\2026\12\14\01a274b6-3ff4-7b30-9413-624365a47e62`.

## 현재 상태

UI-01~08과 전체 브랜치 리뷰 완료. 최종 코드 `5b11d9e`, 기본 브랜치 `main`은 `60123ed`로 유지했다. 마지막 문서·캡처 커밋과 파일 목록은 `git log -1 --name-only -- docs/superpowers/progress`로 확인한다. 검증 요약과 [완성 화면](#화면-비교와-검증-범위)은 아래에 있다.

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
- [x] UI-06 트랙·재생 · 완료
  - [x] 더보기 누락과 1f 재생 헤드 인접 눈금 겹침의 실패 확인 후 수정
  - [x] 눈금·키·이벤트·순서·재생 헤드 정렬, 34px와 28px 행 높이 실측
  - [x] 스크럽, 양끝 키, 다중 선택 3f 이동·실행 취소, 복사·붙여넣기·Esc 검증
  - [x] 좁은 메뉴와 숫자 잘림 수정, 관련 49개·전체 160개, 타입 검사와 독립 리뷰 통과
- [x] UI-07 공통 모달 · 완료
  - [x] 기존 5개와 추가 Tab 순환 회귀 실패 확인 후 공통 모달 연결
  - [x] 설정·업데이트·복구·출력·미리보기·동작·이벤트·순서·곡선 스타일과 오류 영역 정렬
  - [x] 960×620, 1440×900 키보드 순환 및 호출 위치 복귀, 적용·취소와 충돌 처리 확인
  - [x] 관련 31개, 전체 161개와 타입 검사 및 독립 리뷰 승인
- [x] UI-08 통합 검수 · 완료
  - [x] Chrome 960×620에서 선택한 뼈·파츠가 가려지고 새 프로젝트에 단일 트랙 필터가 남는 문제 재현
  - [x] 선택 위치·곡선 미리보기 보완 후 4개 창 크기 확인
  - [x] 최종 TypeScript·테스트·빌드와 Git 검증
  - [x] Rust 19개와 추가 네이티브 PNG 378장·ZIP 14개 항목 비교 통과, 30fps·Spine 4.2.43 유지
  - [x] Tauri WebView2 4개 크기 및 배율 100·125·150%의 좌표, v1/2·저장·복구·출력 검증
  - [x] UI-08 독립 리뷰의 810px 분기 수정과 재검토 승인

## 검증 및 변경 기록

사전 기준 · fixtures/lumi.motion.json의 8개 동작 378프레임에서 PNG 요청과 Canvas 합성 RGBA, Spine 4.2.43 JSON·바이너리 SHA-256 저장. 실제 Tauri 인코더와 구분한다.

### UI-01 · 60123ed → `b6e9d25`

9d716de에서 6개 신규 테스트, 전체 141개와 타입 검사 통과. 리뷰에서 실제 키가 회색인 문제를 찾아 b6e9d25에서 수정. 관련 16개와 타입 검사 통과. ui01-final-960x620에서 실제 키 #FBC56A 확인. 패널 대비 본문 15.84, 보조 8.10, 액센트 대비 앱 배경 6.08.

변경 파일 · `src/editor.css`, `src/main.tsx`, `src/ui/ToolButton.tsx`, `src/ui/tokens.css`, `tests/editor-layout.test.tsx`, `src/timeline/timeline.css`

환경 보완 · 임시 Windows 전용 폴더에 Rust 1.100.1·MSVC·SDK 구성. 동일한 src-tauri 사본에서 cargo test --locked --manifest-path src-tauri/Cargo.toml 19개 통과. 초기 msvcrt.lib 누락은 해당 개발 패키지 추가로 해결.

### 2026-12-15 재개

계획서와 Git 대조 결과 UI-01 검증 완료, UI-02 본 작업 `f0367b4` 완료 후 리뷰 수정 중이었다. 이전 세션의 임시 Windows 산출물이 대부분 사라져 원본 `60123ed`의 git archive를 별도 로컬 포트에서 다시 실행했다. WSL의 출력 해시와 Figma 하위 프레임 자료는 보존됐다. 이전 Tauri 개발 앱에서 1380×900 작업 영역 838×520, 960×620에서 548×328 확인. 이후 최종판에서 재검증했다.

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

`ee4f7a5` · 진행 문서 중간 저장. 변경 파일 `docs/superpowers/progress/ui-redesign-progress.md`.

Windows Tauri 중간 검증 · 격리된 개발 버전 1380×900에서 실제 IPC로 한글 경로의 v1을 열고 선택·검색·격자·탐색으로 수정 표시가 생기지 않음을 확인했다. v2로 저장한 순서 키는 다시 열어 12f 확인, 미저장 경고 취소 성공. 비동기 조건에서 너무 일찍 새로고침하던 검사 코드를 고쳐 네이티브 백업 목록에 실제 이름이 나타난 후(59.9초) 다시 열었다. 자동 복구본 선택 및 다른 경로로 저장까지 통과했다. 파일 선택기와 저장 확인창의 응답만 테스트용으로 대체했다.

### UI-06 · ee4f7a5 → `f7574d3`

Chrome 4개 크기 모두 트랙의 시작점과 폭이 동일했다. 1440×900에서 재생 줄 52px, 눈금 36px, 트랙 34px, 960×620에서 39·32·28px다. 양끝 마커와 12f 순서 키 정렬, 더보기와 첫 자세 접근, 긴 이름과 1800프레임 재생 줄을 확인했다. 더보기 메뉴가 46px여서 잘리던 문구는 최소 너비 156px로 해결했다. 0·8·23f 키로 10f에서 잔상이 나타나고 빈 동작에서 사라지는 것을 확인했다. 재생 헤드 주위 4%의 숫자는 생략한다. 아주 긴 클립에서 프레임 간격이 좁으면 인접 키가 겹칠 수 있다.

변경 파일 · `src/editor.css`, `src/timeline/EventLane.tsx`, `src/timeline/OrderLane.tsx`, `src/timeline/Timeline.tsx`, `src/timeline/motion.css`, `src/timeline/timeline.css`, `tests/keys-editor.test.tsx`, `tests/motion-editor.test.tsx`

추가 기준 · `60123ed`의 Git 객체와 동일한 테스트 사본에서 오른팔 선택·대기 12f·자동 맞춤 90% 화면을 다시 확인했다. 기본 화면과 별도로 두 캔버스를 898×520으로 맞추고 같은 배경에 격자와 편집 오버레이를 제외한 브라우저 렌더링도 비교했다. 12f 캐릭터 영역 PNG는 바이트까지 동일했다. 최종 코드에서도 재확인했다.

### UI-07 · f7574d3 → `ac1a6e3`

순서 편집에서 슬롯 이름과 숫자 칸이 사라지는 문제와 Tab이 대화상자 밖으로 이탈하는 문제를 수정했다. 5개 창의 Tab·Shift+Tab·Esc 및 닫은 뒤 포커스 복귀 실패 10건이 0건으로 줄었다. 순서 키 12→24f 충돌 시 창 안에 24f 오류가 표시되고 18f로 이동 후 실행 취소 한 번으로 12f 복원됨을 확인했다. 내보내기 배율 오류, 곡선 취소와 잔상 조작도 확인했다. 동작 설정 닫기 시에는 다시 열 수 있는 동작 선택 버튼으로 돌아간다.

변경 파일 · `src/editor.css`, `src/export/ExportPanel.tsx`, `src/export/export.css`, `src/project/files.css`, `src/project/useDocument.tsx`, `src/timeline/ClipPanel.tsx`, `src/timeline/CurvePanel.tsx`, `src/timeline/EventLane.tsx`, `src/timeline/OrderLane.tsx`, `src/timeline/PreviewPanel.tsx`, `src/timeline/motion.css`, `src/timeline/timeline.css`, `src/ui/useModal.ts`, `src/update/UpdatePanel.tsx`, `src/update/update.css`, `tests/export-editor.test.tsx`

출력 회귀 비교 · 8개 동작 378프레임의 PNG·Spine 요청 직렬화 결과가 완전히 일치했다. Spine 4.2.43 JSON과 바이너리를 각각 런타임에서 열어 157,248개 좌표값, 이벤트 시간과 슬롯 순서를 비교했다. 이전과 이후 결과가 같고, 에디터 표본 대비 최대 좌표 오차는 0.000109 미만이다.

UI-08 신규 실패 4건 재현 후 이전 모드의 필터 초기화, 선택 목록 스크롤, 베지어 제어점 표시를 구현했다. 48개 관련 테스트와 타입 검사 통과. Chrome에서 선택과 초기화 오류 3건이 해소됐고 1440×900, 1380×900, 1280×720, 960×620에서 편집 장면을 캡처했다. 이전 네이티브 비교 프로세스가 종료돼 최종 로그를 보존하도록 cargo test를 재실행했다.

자동 검증 · 22개 파일 165개, npm run typecheck, npm run build 통과. Chrome 4개 크기에서 12f 오른팔 -18°·베지어 및 스크럽·마커 양끝 확인. 960과 1440에서 키보드, 임시 자세, 실행 취소·다시 실행, 잔상, 순서 키 이동과 11·12·23·24f 리그 비교 픽셀, 5종 대화상자, 프로젝트 전환, 잠금과 선택 변경 확인. 확대·배경을 통일한 원본 루미와 12f 캔버스 캡처가 동일하다. 검토 중 1380×811에서 28px 행이 사용돼 34px 검사가 실패했다.

`9b16039` 이후 `f268db2`에서 `src/timeline/timeline.css`의 분기 높이를 810px로 복원했다. 관련 테스트 48개 통과. Chrome 1380×810에서 눈금 32·트랙 28px, 1380×811·1440×859·1440×860에서 눈금 36·트랙 34px 확인. 수정 후 전체 165개와 타입 검사, 프로덕션 빌드, 변경 검사 및 런타임 비교를 다시 통과했다.

최종 Windows Tauri 개발 버전 · 100%에서 1440·1380·1280·960 내부 폭 모두 목표 치수와 일치하고 버튼 가로 넘침이 없었다. 960×620에서 16px 관절 드래그와 취소, v1 파일의 수정 표시, v2 12f 순서 키 재개방, 미저장 경고 취소 및 59.8초 자동 백업 후 복구·저장이 통과했다. 내보내기 버튼에서 PNG 76,408바이트와 ZIP 535,468바이트의 파일을 생성했다. OS 대화상자 경로·응답만 자동 입력했다.

`cargo test --locked --manifest-path src-tauri/Cargo.toml` · Windows Rust 1.100.1, MSVC 환경에서 20개 원본 src-tauri 파일의 SHA-256이 일치하는 사본에서 실행했다. 기존 19개(아틀라스 2, 이미지 2, 저장 11, 업데이트 4)와 검증용 사본에만 추가한 출력 비교 1개가 통과했다. v1 재개방, 8개 동작 전체 378장의 PNG 디코딩 RGBA 및 14개 ZIP 항목이 리디자인 전후 동일했다.

### UI-08 · ac1a6e3 → `f268db2`

`9b16039`에서 선택 파츠·뼈 스크롤, 트랙 필터 초기화, 실제 베지어 제어점과 작은 화면 배치를 보완했다. `f268db2`에서 타임라인 높이 분기를 수정했다. 4개 해상도와 810·811·859·860px 경계에서 배치와 조작을 확인했다. 100·125·150%에서 가로 16 CSS px 드래그가 모두 16단위로 반영됐고 취소 시 원래 위치로 돌아왔다. 관련 스크린샷과 배율별 수치는 아래에 정리한다.

변경 파일 · `src/App.tsx`, `src/project/files.css`, `src/rig/RigPanel.tsx`, `src/rig/rig.css`, `src/timeline/CurvePanel.tsx`, `src/timeline/CurvePreview.tsx`, `src/timeline/Timeline.tsx`, `src/timeline/timeline.css`, `src/ui/BoneTree.tsx`, `src/ui/PartsPanel.tsx`, `src/ui/tokens.css`, `tests/motion-editor.test.tsx`

## 화면 비교와 검증 범위

[변경 전 기본 화면](screenshots/before.png) · [최종 기본 화면](screenshots/final-default.png) · [변경 전 오른팔 12f](screenshots/before-arm12.png) · [변경 후 오른팔 12f](screenshots/final-arm12.png)

오른팔 비교 화면은 같은 루미, 대기 동작, 12프레임, 90% 배율을 사용했다. 캔버스 높이를 520px로 맞추기 위해 이전 창은 1440×861, 현재 창은 1440×900으로 열었다. 아래의 완성 화면은 임시 사본에서 12f 회전을 −18°로 바꾸고 12~30f에 베지어를 적용한 편집 예다. 샘플 파일이나 사용자의 프로젝트에는 기록하지 않았다.

| Windows Chrome · WebView2 내부 크기 | 왼쪽 패널 | 캔버스 | 오른쪽 패널 | 재생 줄 · 눈금 · 트랙 | 캡처 |
|---|---:|---:|---:|---:|---|
| 1440×900 | 248 | 898×520 | 292 | 52 · 36 · 34 | [열기](screenshots/final-1440x900.png) |
| 1380×900 | 248 | 838×520 | 292 | 52 · 36 · 34 | [열기](screenshots/final-1380x900.png) |
| 1280×720 | 220 | 798×428 | 260 | 39 · 32 · 28 | [열기](screenshots/final-1280x720.png) |
| 960×620 | 190 | 548×328 | 220 | 39 · 32 · 28 | [열기](screenshots/final-960x620.png) |

단위는 CSS px이며 좌우 패널 너비는 각각 1px의 경계선을 제외했다. Figma의 상단 55+1+38px, 작업 행 520px, 하단 1+285px 및 패널 너비를 1440×900에서 확인했다. 도구 행은 37px 채움과 하단 1px 경계를 포함한다. 상태 표시줄은 27px다.

### Figma 대비 조정

- Figma의 캐릭터 일러스트는 사용하지 않았다. 기존 제품 마크와 루미 에셋을 유지하고 실제 슬롯, 뼈, 키, 이벤트 수와 현재 동작 정보를 표시한다.
- 기존의 저장, 반복·잔상, 재생 속도, 자동 키, 임시 자세 취소와 키 기록을 유지했다. 리그 전용 도구는 해당 모드에서 제공한다. 선택할 수 없는 시안용 아이콘을 추가하지 않았다.
- 캔버스 좌하단 확대율과 관절이 겹칠 때 관절이 포인터 입력을 우선하며, 그림을 편집할 때에는 확대율을 도구 행으로 옮긴다.
- 높이 709px 이하에서는 구간 정보와 곡선 편집 버튼을 남기고 그래프를 대화상자에서 확인한다. 보간 미리보기와 편집기는 같은 곡선 경로를 사용한다. 좁은 창에서는 보조 키 명령을 더보기 메뉴에 둔다.
- 패널 대비 본문 15.84, 보조 텍스트 8.10, 포커스 5.69, 입력 경계 3.47로 계산했다. 라벤더 버튼의 어두운 텍스트 대비는 6.08이다. 구분선과 입력 경계는 서로 다른 토큰을 사용한다.

### 단계별 화면

[UI-01 색과 버튼](screenshots/ui01.png) · [UI-02 공통 배치](screenshots/ui02.png) · [UI-03 계층 검색](screenshots/ui03.png) · [UI-04 올가미](screenshots/ui04.png) · [UI-05 곡선](screenshots/ui05.png) · [UI-06 순서 키](screenshots/ui06.png) · [UI-07 충돌 메시지](screenshots/ui07.png) · [UI-08 통합](screenshots/final-1440x900.png)

### Windows 실행 환경

격리한 앱 ID와 데이터 경로로 `npm run tauri -- dev`를 실행했다. 개발용 설정은 이미 실행 중인 로컬 Vite 서버를 사용하며 자동 재시작은 껐다. 모니터 설정은 96 DPI로 유지했다. 아래 배율은 WebView2 테스트 프로세스에만 지정했다.

| WebView2 배율 | 1380×900 물리 px에서 실측한 내부 크기 | 기본 내부 크기 1380×900에 필요한 물리 px | 최소 내부 크기 960×620에 필요한 물리 px | 확대율 100%에서 가로 16px 이동 |
|---|---:|---:|---:|---:|
| 100% | 1380×900 | 1380×900 | 960×620 | 16단위 |
| [125%](screenshots/webview-125.png) | 1104×720 | 1725×1125 | 1200×775 | 16단위 |
| [150%](screenshots/webview-150.png) | 920×600 | 2070×1350 | 1440×930 | 16단위 |

150%에서 물리 크기를 고정한 추가 실험은 계획의 최소 CSS 크기보다 작다. 기본·최소 창 검사는 각 배율에서 물리 크기를 조정해 진행했다. 한글 버튼과 입력값의 위치를 확인했고 긴 제목과 목록 이름은 말줄임으로 처리한다.

- [키 잔상](screenshots/key-ghosts.png), [리그 변경 비교](screenshots/rig-compare.png), [자동 복구](screenshots/recovery.png)를 별도로 캡처했다. 저장·내보내기·복구는 실제 Tauri IPC와 디스크 파일을 사용했다. OS 파일 선택과 저장 여부 확인 응답은 자동 입력했다.
- 설치형 릴리스와 운영체제 자체의 배율 변경, 실제 업데이트 서버에서의 설치는 검증하지 않았다. 업데이트 검사·저장·보류는 자동 테스트로 확인했다.
- Windows 검증에는 로컬 임시 도구 모음을 사용했다. Visual Studio 채널 메타데이터의 매니페스트 해시가 두 번 내려받은 파일과 달랐다. 내려받은 매니페스트에 기재된 개별 패키지 해시 및 Microsoft 컴파일러·SDK 서명을 별도로 대조했다. 전역 설치나 앱 배포는 하지 않았다.
- 긴 클립의 조밀한 인접 키는 같은 위치에 가까워질 수 있다. 재생 헤드에 가까운 눈금 숫자는 전체 폭의 4% 이내에서 숨긴다. 단위 테스트의 키보드 동작 모사는 실제 Chrome Enter·Space 조작으로 보완했다.

## 전체 브랜치 리뷰

`60123ed..f268db2`를 독립 검토하고 1440×900 Chrome에서 세 항목을 모두 재현했다.

- [x] PNG 추가로 선택한 뼈가 바뀌면 이전 뼈의 키 선택·곡선 편집과 키 삭제 대상이 해제된다. 그림을 그리거나 옮길 때 같은 파츠가 유지된다.
- [x] 닫힌 메뉴에 포커스가 남아 있어도 올가미 선택 직후 Esc와 편집 메뉴의 실행 취소 직후 Ctrl+Z가 작동한다. 메뉴가 열려 있을 때 Esc와 버튼의 기본 동작은 유지한다.
- [x] [리그 비교](screenshots/comparison-status.png)에서 대기(2.00초, 키 69개, 이벤트 1개)와 기본 공격(0.87초, 키 72개, 이벤트 3개)의 하단 통계가 각각 표시된다. 비교 취소 시 원래 동작 정보로 돌아간다.
- [x] `5b11d9e`의 수정 범위를 독립 재검토해 승인했다. 새 실패 4건을 확인한 뒤 수정했다. 관련 테스트 37개와 전체 22개 파일 169개(기존 135개, 신규 34개)가 통과했다. 타입 검사, 프로덕션 빌드, 변경 공백 검사도 통과했다.

변경 파일 · `src/App.tsx`, `src/rig/RigPanel.tsx`, `tests/editor-layout.test.tsx`

최종 수정 사항은 Chrome 960×620·1440×900과 Windows 앱 960×620에서 확인했다. Windows에서는 네이티브 출력으로 만든 PNG를 다시 추가해 이전 키 선택이 사라지는지 확인했다. 100% WebView2에서 네 가지 창 크기를 다시 측정했다. 최종 코드로 저장·복구와 두 형식의 내보내기도 다시 확인했다. 4개 크기의 편집 화면과 기본·오른팔 비교 장면의 PNG 해시가 수정 전 검증 이미지와 같았다. 마지막 수정은 애니메이션 데이터·렌더러·내보내기·네이티브 소스나 의존성에 변경을 가하지 않았다.

## 재확인 방법

1. `git status -sb`와 `git log --oneline 60123ed..HEAD`로 별도 브랜치와 커밋을 대조한다. 기존 미추적 계획서 네 파일은 사용자 작업으로 보존했다.
2. Node 22에서 `npm test`, `npm run typecheck`, `npm run build`를 실행한다. 원래 제공된 프로젝트의 패키지 잠금 파일을 유지했다.
3. Windows 개발 환경에서 `cargo test --locked --manifest-path src-tauri/Cargo.toml`, `npm run tauri -- dev`로 네이티브 테스트와 앱을 확인한다. 별도 검증용 테스트 1개는 저장소 기본 테스트에 포함되지 않는다.
4. 루미를 불러와 대기 12f에서 오른팔을 선택하고 자동 키를 끈 뒤 회전을 −18°로 변경한다. 임시 자세 취소·기록·실행 취소를 확인한다. 완성 화면은 오른팔 순서를 12f에 앞으로, 24f에 뒤로 변경하고 12f에 회전 키 −18°를 기록한 예다. 12~30f 구간에 베지어 제어점 (0.38, 0), (0.62, 1)을 적용했다.
