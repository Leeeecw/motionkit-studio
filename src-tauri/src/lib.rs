pub mod archive;
pub mod atlas;
pub mod export;
pub mod images;
pub mod recovery;
pub mod update;

use archive::{invalid, Archive, Pictures};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::BTreeMap, fs, io, path::Path, path::PathBuf, sync::Mutex};
use tauri::{Manager, State};

type Encoded = BTreeMap<String, String>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteRequest {
    output: Option<export::Output>,
    project: Value,
    revision: u64,
    path: Option<PathBuf>,
    backup: bool,
    #[serde(default)]
    first_save: bool,
    asset_ids: Vec<String>,
    mask_ids: Vec<String>,
    assets: Encoded,
    masks: Encoded,
}

fn update(mut old: Pictures, ids: Vec<String>, mut changes: Encoded) -> io::Result<Pictures> {
    ids.into_iter().map(|id| {
        let bytes = match changes.remove(&id) {
            Some(text) => STANDARD.decode(text).map_err(|_| invalid(format!("{id} 그림 전송 오류")))?,
            None => old.remove(&id).ok_or_else(|| invalid(format!("{id} 그림이 없습니다.")))?,
        };
        Ok((id, bytes))
    }).collect()
}

impl WriteRequest {
    pub fn write(self, root: &Path, cache: &mut Archive) -> io::Result<u64> {
        // On failure the client clears its delta baseline and retries all bytes.
        let mut old = std::mem::take(cache);
        if old.project["id"] != self.project["id"] {
            old = Archive::default();
        }
        let mut next = Archive {
            project: self.project,
            revision: self.revision,
            origin: None,
            modified: 0,
            assets: update(old.assets, self.asset_ids, self.assets)?,
            masks: update(old.masks, self.mask_ids, self.masks)?,
        };
        if let Some(output) = self.output {
            let path = self.path.ok_or_else(|| invalid("내보낼 파일을 지정하세요."))?;
            export::write_output(&next, &path, &output).map_err(invalid)?;
        } else if self.backup {
            next.origin = self.path;
            recovery::backup(root, &next)?;
        } else {
            let path = self.path.filter(|p| extension(p, "mks"))
                .ok_or_else(|| invalid("새 .mks 파일을 지정하세요."))?;
            archive::save_checked(&path, &next.encode()?)?;
            if self.first_save {
                // Named files use their own timestamps. Only retire untitled
                // drafts on the first explicit save of an untitled document.
                let _ = recovery::mark_saved(root, next.id()?);
            }
        }
        *cache = next;
        Ok(self.revision)
    }
}

fn extension(path: &Path, ext: &str) -> bool {
    path.extension().is_some_and(|s| s.eq_ignore_ascii_case(ext))
}

#[derive(Serialize)]
struct Snapshot {
    project: Value,
    modified: u64,
    assets: Encoded,
    masks: Encoded,
}

impl From<&Archive> for Snapshot {
    fn from(a: &Archive) -> Self {
        let encode = |map: &Pictures| map.iter().map(|(id, bytes)| (id.clone(), STANDARD.encode(bytes))).collect();
        Self {
            project: a.project.clone(),
            modified: a.modified,
            assets: encode(&a.assets),
            masks: encode(&a.masks),
        }
    }
}

fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map(|p| p.join("recovery")).map_err(|e| e.to_string())
}

#[tauri::command]
async fn write_project(app: tauri::AppHandle, state: State<'_, Mutex<Archive>>, request: WriteRequest) -> Result<u64, String> {
    let mut cache = state.lock().map_err(|e| e.to_string())?;
    request.write(&root(&app)?, &mut cache).map_err(|e| e.to_string())
}

#[tauri::command]
async fn read_project(path: PathBuf, state: State<'_, Mutex<Archive>>) -> Result<Snapshot, String> {
    if !extension(&path, "mks") {
        return Err("지원하지 않는 파일입니다.".into());
    }
    let archive = Archive::read(&path).map_err(|e| e.to_string())?;
    let snapshot = Snapshot::from(&archive);
    *state.lock().map_err(|e| e.to_string())? = archive;
    Ok(snapshot)
}

#[tauri::command]
async fn read_legacy(path: PathBuf) -> Result<String, String> {
    if !extension(&path, "json") {
        return Err("구형 프로젝트는 JSON 파일을 선택하세요.".into());
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn recovery_ids(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    recovery::projects(&root(&app)?).map_err(|e| e.to_string())
}

#[tauri::command]
async fn recover_project(app: tauri::AppHandle, project_id: String) -> Result<Vec<Snapshot>, String> {
    let drafts = recovery::candidates(&root(&app)?, &project_id).map_err(|e| e.to_string())?;
    Ok(drafts.iter().map(Snapshot::from).collect())
}

pub fn run() {
    let mut builder = tauri::Builder::default()
        .manage(Mutex::new(Archive::default()))
        .setup(|app| {
            let lock = match app.path().app_local_data_dir() {
                Ok(dir) => update::InstanceLock::open(&dir),
                Err(e) => update::InstanceLock::unavailable(format!(
                    "앱 데이터 경로를 확인할 수 없습니다: {e}"
                )),
            };
            if lock.installation_in_progress() {
                app.handle().exit(0);
            }
            app.manage(lock);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_project,
            read_legacy,
            write_project,
            recovery_ids,
            recover_project,
            images::image_dimensions,
            update::updates_available,
            update::begin_update,
            update::cancel_update,
        ])
        .plugin(tauri_plugin_dialog::init());

    if let Some(pubkey) = update::public_key() {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(pubkey).build());
    }

    builder
        .run(tauri::generate_context!())
        .expect("MotionKit Studio를 시작할 수 없습니다.");
}
