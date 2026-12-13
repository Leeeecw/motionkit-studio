use crate::archive::{check_id, invalid, save_checked, Archive};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io,
    path::{Path, PathBuf},
    time::SystemTime,
};

fn entries(folder: &Path) -> io::Result<Vec<PathBuf>> {
    match fs::read_dir(folder) {
        Ok(files) => files.map(|file| file.map(|f| f.path())).collect(),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e),
    }
}

pub fn projects(root: &Path) -> io::Result<Vec<String>> {
    Ok(entries(root)?.into_iter().filter(|p| p.is_dir())
        .filter_map(|p| p.file_name()?.to_str().map(str::to_owned))
        .filter(|id| check_id(id).is_ok()).collect())
}

fn files(folder: &Path) -> io::Result<Vec<PathBuf>> {
    let mut paths = entries(folder)?;
    paths.retain(|p| p.extension().is_some_and(|ext| ext == "mks"));
    paths.sort_unstable_by(|a, b| b.cmp(a));
    Ok(paths)
}

pub fn backup(root: &Path, draft: &Archive) -> io::Result<PathBuf> {
    let folder = root.join(draft.id()?);
    let previous = files(&folder)?;
    let last = previous.first().and_then(|p| {
        p.file_stem()?.to_str()?.split('-').next()?.parse::<u64>().ok()
    }).unwrap_or(0);
    let sequence = last.checked_add(1).ok_or_else(|| invalid("복구 번호가 잘못되었습니다."))?;
    // Copies can share an ID. Keep their three-file windows independent
    // even when a corrupt ZIP's manifest no longer identifies its origin.
    let scope = match &draft.origin {
        Some(path) => URL_SAFE_NO_PAD.encode(Sha256::digest(path.as_os_str().as_encoded_bytes())),
        None => "untitled".into(),
    };
    let suffix = format!("-{scope}.mks");
    let path = folder.join(format!("{sequence:020}{suffix}"));
    save_checked(&path, &draft.encode()?)?;
    let same_origin = previous.iter().filter(|p| {
        p.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.ends_with(&suffix))
    });
    for old in same_origin.skip(2) {
        fs::remove_file(old)?;
    }
    Ok(path)
}

fn modified(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).and_then(|m| m.modified()).ok()
}

// An untitled draft has no original path. Keep its history, but mark a
// successful Save As so the next launch won't offer an obsolete copy.
pub fn mark_saved(root: &Path, id: &str) -> io::Result<()> {
    check_id(id)?;
    let folder = root.join(id);
    if folder.is_dir() {
        fs::write(folder.join("saved"), [])?;
    }
    Ok(())
}

pub fn candidates(root: &Path, id: &str) -> io::Result<Vec<Archive>> {
    check_id(id)?;
    let folder = root.join(id);
    let saved = modified(&folder.join("saved"));
    Ok(files(&folder)?.iter().filter_map(|path| {
        let time = modified(path)?;
        let mut draft = Archive::read(path).ok()?;
        let last_save = match draft.origin.as_deref() {
            Some(original) => modified(original),
            None => saved,
        };
        if draft.id().ok()? != id || last_save >= Some(time) {
            return None;
        }
        draft.modified = time.duration_since(SystemTime::UNIX_EPOCH).ok()?.as_millis() as u64;
        Some(draft)
    }).collect())
}
