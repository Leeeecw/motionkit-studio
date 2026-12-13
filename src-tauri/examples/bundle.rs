//! Offline QA bridge for qa/export.mjs using the same native project reader and ZIP writer as the editor.
use motionkit_studio_lib::{archive::Archive, export::write_output};
use std::{env, io, path::PathBuf};

fn main() -> Result<(), String> {
    let mut args = env::args_os().skip(1).map(PathBuf::from);
    let source = args.next().ok_or("Missing input project")?;
    let archive = Archive::read(&source).map_err(|e| e.to_string())?;
    if let Some(path) = args.next() {
        let output = serde_json::from_reader(io::stdin().lock()).map_err(|e| e.to_string())?;
        write_output(&archive, &path, &output)
    } else {
        serde_json::to_writer(io::stdout().lock(), &archive.project).map_err(|e| e.to_string())
    }
}
