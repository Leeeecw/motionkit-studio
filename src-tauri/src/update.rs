use std::{
    fs::{self, File, TryLockError},
    path::{Path, PathBuf},
    sync::Mutex,
};

const INSTANCE_LOCK_FILE: &str = "updater-instance.lock";
const GATE_LOCK_FILE: &str = "updater-gate.lock";

/// Returns the compile-time updater public key when configured for release builds.
pub fn public_key() -> Option<&'static str> {
    option_env!("MOTIONKIT_UPDATER_PUBLIC_KEY")
        .map(str::trim)
        .filter(|key| !key.is_empty())
}

enum Mode {
    Shared(File),
    Exclusive(File),
    Deferred,
    Unavailable(String),
}

/// Coordinates single-editor exclusivity during Windows update handoff without
/// terminating or disrupting other open MotionKit Studio windows.
pub struct InstanceLock {
    dir: Option<PathBuf>,
    mode: Mutex<Mode>,
}

fn open_lock_file(path: &Path) -> Result<File, String> {
    File::options()
        .read(true)
        .write(true)
        .create(true)
        .open(path)
        .map_err(|e| format!("업데이트 잠금 파일을 열 수 없습니다: {e}"))
}

fn try_acquire_shared(dir: &Path) -> Mode {
    if let Err(e) = fs::create_dir_all(dir) {
        return Mode::Unavailable(format!("업데이트 잠금 폴더를 준비할 수 없습니다: {e}"));
    }
    let file = match open_lock_file(&dir.join(INSTANCE_LOCK_FILE)) {
        Ok(file) => file,
        Err(err) => return Mode::Unavailable(err),
    };
    match file.try_lock_shared() {
        Ok(()) => Mode::Shared(file),
        Err(TryLockError::WouldBlock) => Mode::Deferred,
        Err(TryLockError::Error(e)) => {
            Mode::Unavailable(format!("실행 잠금을 확인할 수 없습니다: {e}"))
        }
    }
}

impl InstanceLock {
    /// Opens the shared instance lock inside `dir`, recording any failure safely
    /// so local editing stays available while blocking unsafe update handoffs.
    pub fn open(dir: &Path) -> Self {
        let mode = try_acquire_shared(dir);
        let dir = match &mode {
            Mode::Unavailable(_) => None,
            _ => Some(dir.to_path_buf()),
        };
        Self {
            dir,
            mode: Mutex::new(mode),
        }
    }

    /// Creates a fallback lock state when the app local data directory cannot be resolved.
    pub fn unavailable(reason: String) -> Self {
        Self {
            dir: None,
            mode: Mutex::new(Mode::Unavailable(reason)),
        }
    }

    /// Attempts to upgrade this instance's shared lock to an exclusive update lock
    /// under a short gate lock. Restores the shared lock if another editor is open.
    pub fn begin_update(&self) -> Result<(), String> {
        let mut mode = self
            .mode
            .lock()
            .map_err(|_| "업데이트 잠금 상태가 손상되었습니다.".to_string())?;

        let dir = match &self.dir {
            Some(dir) => dir,
            None => {
                return Err(match &*mode {
                    Mode::Unavailable(reason) => reason.clone(),
                    _ => "앱 데이터 경로를 확인할 수 없어 업데이트를 시작할 수 없습니다.".into(),
                });
            }
        };

        if matches!(&*mode, Mode::Exclusive(_)) {
            return Err("이미 업데이트 설치가 진행 중입니다.".into());
        }

        if let Mode::Unavailable(reason) = &*mode {
            return Err(reason.clone());
        }

        if matches!(&*mode, Mode::Deferred) {
            match try_acquire_shared(dir) {
                Mode::Shared(file) => *mode = Mode::Shared(file),
                Mode::Deferred => {
                    return Err(
                        "다른 MotionKit Studio 창이 업데이트를 진행하고 있습니다. 완료 후 다시 시도하세요."
                            .into(),
                    );
                }
                Mode::Unavailable(reason) => {
                    *mode = Mode::Unavailable(reason.clone());
                    return Err(reason);
                }
                Mode::Exclusive(_) => unreachable!(),
            }
        }

        let gate = open_lock_file(&dir.join(GATE_LOCK_FILE))?;
        match gate.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => {
                return Err(
                    "다른 MotionKit Studio 창이 업데이트를 준비하고 있습니다. 잠시 후 다시 시도하세요."
                        .into(),
                );
            }
            Err(TryLockError::Error(e)) => {
                return Err(format!("업데이트 진입 잠금을 얻을 수 없습니다: {e}"));
            }
        }

        let current = std::mem::replace(&mut *mode, Mode::Deferred);
        let file = match current {
            Mode::Shared(file) => file,
            other => {
                *mode = other;
                return Err("업데이트 잠금 상태가 올바르지 않습니다.".into());
            }
        };

        if let Err(e) = file.unlock() {
            *mode = Mode::Shared(file);
            return Err(format!("실행 잠금을 전환할 수 없습니다: {e}"));
        }

        match file.try_lock() {
            Ok(()) => {
                *mode = Mode::Exclusive(file);
                Ok(())
            }
            Err(err) => {
                *mode = match file.try_lock_shared() {
                    Ok(()) => Mode::Shared(file),
                    Err(TryLockError::WouldBlock) => Mode::Deferred,
                    Err(TryLockError::Error(restore_err)) => Mode::Unavailable(format!(
                        "실행 잠금을 복구할 수 없습니다: {restore_err}"
                    )),
                };
                match err {
                    TryLockError::WouldBlock => Err(
                        "다른 MotionKit Studio 창이 열려 있습니다. 모든 다른 창을 저장하고 닫은 뒤 다시 시도하세요."
                            .into(),
                    ),
                    TryLockError::Error(e) => Err(format!("단독 설치 잠금을 얻을 수 없습니다: {e}")),
                }
            }
        }
    }

    /// Releases an exclusive update lock and restores the shared running lock.
    pub fn cancel_update(&self) -> Result<(), String> {
        let mut mode = self
            .mode
            .lock()
            .map_err(|_| "업데이트 잠금 상태가 손상되었습니다.".to_string())?;

        let Some(dir) = &self.dir else {
            return Ok(());
        };

        if !matches!(&*mode, Mode::Exclusive(_)) {
            return Ok(());
        }

        let gate = open_lock_file(&dir.join(GATE_LOCK_FILE))?;
        if let Err(e) = gate.lock() {
            return Err(format!("업데이트 취소 중 진입 잠금 오류: {e}"));
        }

        let current = std::mem::replace(&mut *mode, Mode::Deferred);
        let file = match current {
            Mode::Exclusive(file) => file,
            other => {
                *mode = other;
                return Ok(());
            }
        };

        if let Err(e) = file.unlock() {
            *mode = Mode::Exclusive(file);
            return Err(format!("단독 잠금을 해제할 수 없습니다: {e}"));
        }

        match file.try_lock_shared() {
            Ok(()) => {
                *mode = Mode::Shared(file);
                Ok(())
            }
            Err(TryLockError::WouldBlock) => {
                *mode = Mode::Deferred;
                Err("공유 실행 잠금을 복구하지 못했습니다.".into())
            }
            Err(TryLockError::Error(e)) => {
                *mode = Mode::Unavailable(format!("공유 실행 잠금 복구 오류: {e}"));
                Err(format!("공유 실행 잠금 복구 오류: {e}"))
            }
        }
    }
}

/// Reports whether the updater plugin was enabled with a build-time public key.
#[tauri::command]
pub fn updates_available() -> bool {
    public_key().is_some()
}

/// Acquires exclusive update permission across all running MotionKit Studio instances.
#[tauri::command]
pub fn begin_update(lock: tauri::State<'_, InstanceLock>) -> Result<(), String> {
    lock.begin_update()
}

/// Restores normal shared running state after an update attempt is cancelled or fails before handoff.
#[tauri::command]
pub fn cancel_update(lock: tauri::State<'_, InstanceLock>) -> Result<(), String> {
    lock.cancel_update()
}
