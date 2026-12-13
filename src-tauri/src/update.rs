use std::{
    fs::{self, File, TryLockError},
    path::Path,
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

/// Keep the presence lock shared for the whole session, including while another
/// process holds the installation gate. Only the brief count check needs an
/// exclusive presence lock. Never leave an editor unregistered after cancellation.
pub struct InstanceLock {
    files: Result<(File, File), String>,
    installing: Mutex<bool>,
}

fn open_lock_file(path: &Path) -> Result<File, String> {
    File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(|e| format!("업데이트 잠금 파일을 열 수 없습니다: {e}"))
}

impl InstanceLock {
    pub fn open(dir: &Path) -> Self {
        let files = (|| {
            fs::create_dir_all(dir)
                .map_err(|e| format!("업데이트 잠금 폴더를 준비할 수 없습니다: {e}"))?;
            let presence = open_lock_file(&dir.join(INSTANCE_LOCK_FILE))?;
            presence.lock_shared().map_err(|e| format!("실행 잠금 오류: {e}"))?;
            let gate = open_lock_file(&dir.join(GATE_LOCK_FILE))?;
            Ok((presence, gate))
        })();
        Self { files, installing: Mutex::new(false) }
    }

    pub fn unavailable(reason: String) -> Self {
        Self { files: Err(reason), installing: Mutex::new(false) }
    }

    /// After registering presence, check that a previous update has not already
    /// committed to launching the installer before showing an editable window.
    pub fn installation_in_progress(&self) -> bool {
        let Ok((_, gate)) = &self.files else { return false };
        match gate.try_lock_shared() {
            Ok(()) => {
                let _ = gate.unlock();
                false
            }
            Err(TryLockError::WouldBlock) => true,
            Err(TryLockError::Error(_)) => false,
        }
    }

    pub fn begin_update(&self) -> Result<(), String> {
        let mut installing = self.installing.lock()
            .map_err(|_| "업데이트 잠금 상태가 손상되었습니다.".to_string())?;
        if *installing {
            return Err("이미 업데이트 설치가 진행 중입니다.".into());
        }
        let (presence, gate) = self.files.as_ref().map_err(Clone::clone)?;
        gate.try_lock().map_err(|e| match e {
            TryLockError::WouldBlock => "다른 MotionKit Studio 창이 업데이트를 진행하고 있습니다.".into(),
            TryLockError::Error(e) => format!("업데이트 진입 잠금 오류: {e}"),
        })?;

        let check = (|| {
            presence.unlock()?;
            let exclusive = presence.try_lock();
            if exclusive.is_ok() {
                presence.unlock()?;
            }
            presence.lock_shared()?;
            Ok::<_, std::io::Error>(exclusive)
        })();
        let error = match check {
            Ok(Ok(())) => {
                *installing = true;
                return Ok(());
            }
            Ok(Err(TryLockError::WouldBlock)) =>
                "다른 MotionKit Studio 창이 열려 있습니다. 다른 창을 저장하고 닫은 뒤 다시 시도하세요.".into(),
            Ok(Err(TryLockError::Error(e))) | Err(e) => format!("실행 잠금 확인 오류: {e}"),
        };
        gate.unlock().map_err(|e| format!("진입 잠금 해제 오류: {e}"))?;
        Err(error)
    }

    pub fn cancel_update(&self) -> Result<(), String> {
        let mut installing = self.installing.lock()
            .map_err(|_| "업데이트 잠금 상태가 손상되었습니다.".to_string())?;
        if *installing {
            let (_, gate) = self.files.as_ref().map_err(Clone::clone)?;
            gate.unlock().map_err(|e| format!("업데이트 잠금 해제 오류: {e}"))?;
            *installing = false;
        }
        Ok(())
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
