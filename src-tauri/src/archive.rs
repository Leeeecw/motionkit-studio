use image::ImageFormat;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File},
    io::{self, Cursor, Read, Seek, Write},
    path::{Path, PathBuf},
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

pub type Pictures = BTreeMap<String, Vec<u8>>;

// The manifest is the versioned project with two storage-only fields.
// Only local recovery archives carry an original path.
#[derive(Default, Serialize, Deserialize)]
pub struct Archive {
    #[serde(flatten)]
    pub project: Value,
    #[serde(default)]
    pub revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<PathBuf>,
    #[serde(skip)]
    pub modified: u64,
    #[serde(skip)]
    pub assets: Pictures,
    #[serde(skip)]
    pub masks: Pictures,
}

pub(crate) fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

pub(crate) fn check_id(id: &str) -> io::Result<()> {
    if id.is_empty() || !id.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '-')) {
        return Err(invalid("식별자가 올바르지 않습니다."));
    }
    Ok(())
}

fn extension(id: &str, bytes: &[u8], mask: bool) -> io::Result<&'static str> {
    match image::guess_format(bytes) {
        Ok(ImageFormat::Png) => Ok("png"),
        Ok(ImageFormat::Jpeg) if !mask => Ok("jpg"),
        Ok(ImageFormat::WebP) if !mask => Ok("webp"),
        _ => Err(invalid(format!("{id} 그림의 형식이 잘못되었습니다."))),
    }
}

impl Archive {
    pub fn id(&self) -> io::Result<&str> {
        let id = self.project["id"].as_str().unwrap_or_default();
        check_id(id)?;
        Ok(id)
    }

    fn check(&self) -> io::Result<()> {
        self.id()?;
        let p = &self.project;
        let version = p["version"].as_u64().filter(|&v| v == 1 || v == 2)
            .ok_or_else(|| invalid("프로젝트 형식 또는 버전이 올바르지 않습니다."))?;
        if p["fps"] != 30 || !p["name"].is_string()
            || !p["bones"].is_array() || !p["clips"].is_array() {
            return Err(invalid("프로젝트 형식 또는 버전이 올바르지 않습니다."));
        }
        let slots = p["slots"].as_array().ok_or_else(|| invalid("슬롯이 없습니다."))?;
        let mut slot_ids = HashSet::with_capacity(slots.len());
        for slot in slots {
            let id = slot["id"].as_str().ok_or_else(|| invalid("슬롯 식별자가 없습니다."))?;
            if !slot_ids.insert(id) {
                return Err(invalid("슬롯 식별자가 중복되었습니다."));
            }
            if slot["kind"] != "art" {
                continue;
            }
            let name = slot["name"].as_str().unwrap_or("파츠");
            if !slot["assetId"].as_str().is_some_and(|id| self.assets.contains_key(id)) {
                return Err(invalid(format!("{name} 원본 그림이 없습니다.")));
            }
            if let Some(mask) = slot.get("maskId") {
                if !mask.as_str().is_some_and(|id| self.masks.contains_key(id)) {
                    return Err(invalid(format!("{name} 마스크가 없습니다.")));
                }
            }
        }
        for clip in p["clips"].as_array().into_iter().flatten() {
            if version == 1 {
                if clip.get("drawOrder").is_some() {
                    return Err(invalid("버전 1 프로젝트는 그리기 순서 키를 포함할 수 없습니다."));
                }
                continue;
            }
            let Some(draw_order) = clip.get("drawOrder") else { continue };
            let keys = draw_order.as_array()
                .ok_or_else(|| invalid("그리기 순서 키 목록이 올바르지 않습니다."))?;
            let end_frame = clip["endFrame"].as_u64()
                .ok_or_else(|| invalid("클립 종료 프레임이 올바르지 않습니다."))?;
            let mut previous: Option<u64> = None;
            for key in keys {
                let frame = key["frame"].as_u64()
                    .ok_or_else(|| invalid("그리기 순서 프레임이 올바르지 않습니다."))?;
                if frame > end_frame || previous.is_some_and(|prev| frame <= prev) {
                    return Err(invalid("그리기 순서 프레임이 범위를 벗어났습니다."));
                }
                previous = Some(frame);
                let ids = key["ids"].as_array()
                    .ok_or_else(|| invalid("그리기 순서 슬롯 목록이 올바르지 않습니다."))?;
                if ids.len() != slot_ids.len() {
                    return Err(invalid("그리기 순서 슬롯 개수가 맞지 않습니다."));
                }
                let mut seen = HashSet::with_capacity(ids.len());
                for id_val in ids {
                    let id = id_val.as_str()
                        .ok_or_else(|| invalid("그리기 순서 슬롯 식별자가 올바르지 않습니다."))?;
                    if !slot_ids.contains(id) || !seen.insert(id) {
                        return Err(invalid("그리기 순서 슬롯 목록이 올바르지 않습니다."));
                    }
                }
            }
        }
        Ok(())
    }

    pub fn encode(&self) -> io::Result<Vec<u8>> {
        self.check()?;
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        zip.start_file("project.json", stored.compression_method(CompressionMethod::Deflated))?;
        serde_json::to_writer(&mut zip, self)?;
        for (folder, pictures) in [("images", &self.assets), ("masks", &self.masks)] {
            for (id, bytes) in pictures {
                check_id(id)?;
                let ext = extension(id, bytes, folder == "masks")?;
                zip.start_file(format!("{folder}/{id}.{ext}"), stored)?;
                zip.write_all(bytes)?;
            }
        }
        Ok(zip.finish()?.into_inner())
    }

    pub fn read(path: &Path) -> io::Result<Self> {
        Self::decode(File::open(path)?)
    }

    fn decode(reader: impl Read + Seek) -> io::Result<Self> {
        let mut zip = ZipArchive::new(reader)?;
        let mut result = None;
        let (mut assets, mut masks) = (Pictures::new(), Pictures::new());
        let mut remaining = 512 * 1024 * 1024;
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i)?;
            let mut bytes = Vec::new();
            if entry.size() > remaining {
                return Err(invalid("프로젝트가 너무 큽니다."));
            }
            (&mut entry).take(remaining + 1).read_to_end(&mut bytes)?;
            if bytes.len() as u64 != entry.size() {
                return Err(invalid("묶음의 파일 크기가 맞지 않습니다."));
            }
            remaining -= entry.size();
            if entry.name() == "project.json" && result.is_none() {
                result = Some(serde_json::from_slice::<Self>(&bytes)?);
                continue;
            }
            let bad = || invalid(format!("손상된 그림 파일입니다. {}", entry.name()));
            let (folder, file) = entry.name().split_once('/').ok_or_else(bad)?;
            let (id, ext) = file.rsplit_once('.').ok_or_else(bad)?;
            check_id(id)?;
            let pictures = match folder {
                "images" => &mut assets,
                "masks" => &mut masks,
                _ => return Err(bad()),
            };
            if pictures.contains_key(id) || ext != extension(id, &bytes, folder == "masks")? {
                return Err(bad());
            }
            image::load_from_memory(&bytes).map_err(|_| bad())?;
            pictures.insert(id.into(), bytes);
        }
        let mut archive = result.ok_or_else(|| invalid("project.json이 없습니다."))?;
        archive.assets = assets;
        archive.masks = masks;
        archive.check()?;
        Ok(archive)
    }
}

pub fn save_checked(path: &Path, archive: &[u8]) -> io::Result<()> {
    let folder = path.parent().ok_or_else(|| invalid("저장 경로가 올바르지 않습니다."))?;
    fs::create_dir_all(folder)?;
    let mut temp = tempfile::NamedTempFile::new_in(folder)?;
    temp.write_all(archive)?;
    temp.as_file().sync_all()?;
    Archive::decode(temp.reopen()?)?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}
