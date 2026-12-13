# MotionKit Studio

Windows에서 PNG 파츠를 뼈대에 연결하고 타임라인에서 동작을 편집하는 2D 애니메이션 도구입니다. 처음에는 내장 예제 루미를 열어 키프레임과 이벤트를 편집해 보세요.

## Windows x64 설치

[정식 릴리스](https://github.com/Leeeecw/motionkit-studio/releases/latest)에서 이름이 `-x64-setup.exe`로 끝나는 설치 파일을 받으세요. 설치 파일에는 WebView2 오프라인 설치 프로그램이 들어 있습니다.

- **0.1.0 사용자**는 프로젝트를 저장하고 모든 창을 닫은 뒤 0.2.0 이상을 한 번 직접 설치하세요.
- **0.2.0부터** 시작할 때 새 버전을 확인합니다. 조작 방법 메뉴에서 자동 확인을 끄거나 **지금 확인**을 누를 수 있습니다. 다운로드와 설치는 각각 사용자가 선택합니다.
- 업데이트를 설치하기 전에 다른 편집기 창을 저장하고 닫으세요. **계속 편집**을 누르면 설치를 보류합니다.

앱은 업데이트 서명을 확인합니다. Windows 게시자 서명은 별개이며 0.2.0 설치본에는 적용되지 않았습니다. [검수 기록](qa/updater.md)에서 확인 범위를 볼 수 있습니다.

## 개발과 테스트

Node.js 22, Rust stable, Windows 빌드 도구와 WebView2가 있는 환경에서 실행합니다.

```powershell
npm ci
npm run tauri -- dev
npm run build
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

일반 개발 빌드는 서명 키 없이 편집할 수 있으며 업데이트 확인은 비활성화됩니다. 배포 절차와 필요한 GitHub 환경 변수는 [업데이트 문서](qa/updater.md)에 정리했습니다.

앱은 React, PixiJS, Tauri 등을 사용합니다. 의존성과 버전은 [package-lock.json](package-lock.json)과 [Cargo.lock](src-tauri/Cargo.lock)에 기록되어 있습니다. Spine 4.2 내보내기 호환성 테스트에는 개발 의존성인 `@esotericsoftware/spine-core`를 사용합니다.
