use crate::archive::{check_id, invalid, save_checked, Archive};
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
    let last = previous.first().and_then(|p| p.file_stem()?.to_str()?.parse::<u64>().ok()).unwrap_or(0);
    let sequence = last.checked_add(1).ok_or_else(|| invalid("복구 번호가 잘못되었습니다."))?;
    let path = folder.join(format!("{sequence:020}.mks"));
    save_checked(&path, &draft.encode()?)?;
    for old in previous.iter().skip(2) {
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
        if Some(time) <= saved {
            return None;
        }
        let mut draft = Archive::read(path).ok()?;
        if draft.id().ok()? != id || draft.origin.as_deref().and_then(modified) >= Some(time) {
            return None;
        }
        draft.modified = time.duration_since(SystemTime::UNIX_EPOCH).ok()?.as_millis() as u64;
        Some(draft)
    }).collect())
}
