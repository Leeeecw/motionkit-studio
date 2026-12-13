use motionkit_studio_lib::update::{updates_available, InstanceLock};
use std::fs;
use tempfile::tempdir;

#[test]
fn blocks_install_while_another_editor_is_open() {
    let dir = tempdir().unwrap();
    let first = InstanceLock::open(dir.path());
    let second = InstanceLock::open(dir.path());

    assert!(first.begin_update().is_err());
    assert!(second.begin_update().is_err());

    drop(second);

    assert!(first.begin_update().is_ok());

    let while_updating = InstanceLock::open(dir.path());
    assert!(while_updating.installation_in_progress());
    assert!(while_updating.begin_update().is_err());
    assert!(first.cancel_update().is_ok());
    assert!(!while_updating.installation_in_progress());
    assert!(first.begin_update().is_err());
    assert!(while_updating.begin_update().is_err());
    drop(while_updating);

    let reopened = InstanceLock::open(dir.path());
    assert!(first.begin_update().is_err());
    drop(reopened);

    assert!(first.begin_update().is_ok());
    assert!(first.cancel_update().is_ok());
}

#[test]
fn refuses_duplicate_install() {
    let dir = tempdir().unwrap();
    let editor = InstanceLock::open(dir.path());

    assert!(editor.begin_update().is_ok());
    assert!(editor.begin_update().is_err());
    assert!(editor.cancel_update().is_ok());

    assert!(editor.begin_update().is_ok());
    assert!(editor.begin_update().is_err());
    assert!(editor.cancel_update().is_ok());
}

#[test]
fn blocks_install_when_lock_path_is_unusable() {
    let dir = tempdir().unwrap();
    let file_path = dir.path().join("not-a-directory");
    fs::write(&file_path, b"lock-blocker").unwrap();

    let editor = InstanceLock::open(&file_path);
    assert!(editor.begin_update().is_err());
}

#[test]
fn reports_updates_disabled_without_build_key() {
    assert_eq!(
        updates_available(),
        option_env!("MOTIONKIT_UPDATER_PUBLIC_KEY")
            .map(str::trim)
            .is_some_and(|key| !key.is_empty())
    );
}
