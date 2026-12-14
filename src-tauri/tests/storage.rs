use image::{DynamicImage, ImageFormat};
use motionkit_studio_lib::{archive::{save_checked, Archive}, recovery};
use serde_json::json;
use std::{fs, io::Cursor};
use tempfile::tempdir;

fn sample(revision: u64) -> Archive {
    Archive {
        project: json!({
            "id": "lumi", "name": format!("새 작업 {revision}"), "version": 1, "fps": 30,
            "bones": [], "slots": [], "clips": [{"id":"idle","name":"대기","endFrame":60,"events":[],"tracks":{}}],
            "exportSettings": { "scale": 1 },
        }),
        revision, ..Default::default()
    }
}

#[test]
fn failed_write_preserves_original() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("원본.mks");
    let before = sample(7).encode().unwrap();
    save_checked(&path, &before).unwrap();
    assert!(save_checked(&path, &before[..before.len()/2]).is_err());
    let after = fs::read(&path).unwrap();
    assert_eq!(before, after);
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn damaged_newest_falls_back() {
    let dir = tempdir().unwrap();
    let mut newest = None;
    for revision in 1..=4 {
        newest = Some(recovery::backup(dir.path(), &sample(revision)).unwrap());
    }
    let path = newest.unwrap();
    assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 3);
    fs::write(path, "손상").unwrap();
    let valid_revisions: Vec<_> = recovery::candidates(dir.path(), "lumi").unwrap()
        .into_iter().map(|a| a.revision).collect();
    assert_eq!(valid_revisions, vec![3,2]);
}

#[test]
fn newer_original_suppresses_recovery_but_older_original_is_untouched() {
    let dir = tempdir().unwrap();
    let original = dir.path().join("루미.mks");
    let mut draft = sample(3);
    draft.origin = Some(original.clone());
    save_checked(&original, &sample(2).encode().unwrap()).unwrap();
    let file = fs::File::options().write(true).open(&original).unwrap();
    file.set_modified(std::time::UNIX_EPOCH).unwrap();
    drop(file);
    recovery::backup(dir.path(), &draft).unwrap();
    assert_eq!(recovery::candidates(dir.path(), "lumi").unwrap().len(), 1);
    assert_eq!(Archive::read(&original).unwrap().revision, 2);
    save_checked(&original, &sample(4).encode().unwrap()).unwrap();
    assert!(recovery::candidates(dir.path(), "lumi").unwrap().is_empty());
}

fn image(format: ImageFormat) -> Vec<u8> {
    let mut bytes = Cursor::new(vec![]);
    DynamicImage::new_rgb8(2, 2).write_to(&mut bytes, format).unwrap();
    bytes.into_inner()
}

#[test]
fn reopened_nested_unicode_project_restores_revision_images_and_masks() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("저장 폴더/테스트 1/캐릭터.mks");
    save_checked(&path, &sample(7).encode().unwrap()).unwrap();
    let mut edit = sample(8);
    edit.project["clips"][0]["events"] = json!([
        {"id":"attack","name":"attack_slash_start","time":12.0/30.0}
    ]);
    edit.project["bones"] = json!([{"id":"b","name":"뼈","parentId":null,"locked":false,"hidden":false,
        "x":0,"y":0,"r":0,"sx":1,"sy":1}]);
    for (id, format) in [("one", ImageFormat::Png), ("two", ImageFormat::Jpeg), ("three", ImageFormat::WebP)] {
        edit.project["slots"].as_array_mut().unwrap().push(json!({"id": id, "kind":"art",
            "name":id,"boneId":"b","locked":false,"hidden":false,"excluded":false,
            "assetId":id,"maskId":"mask","width":2,"height":2,"px":1,"py":1}));
        edit.assets.insert(id.into(), image(format));
    }
    edit.masks.insert("mask".into(), image(ImageFormat::Png));
    save_checked(&path, &edit.encode().unwrap()).unwrap();
    let reopened = Archive::read(&path).unwrap();
    assert_eq!(reopened.revision, 8);
    assert_eq!(reopened.project["clips"][0]["events"][0]["time"], 0.4);
    assert_eq!(reopened.project["name"], "새 작업 8");
    assert_eq!(reopened.assets, edit.assets);
    assert_eq!(reopened.masks, edit.masks);
    let zip = zip::ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
    for name in ["project.json","images/one.png","images/two.jpg","images/three.webp","masks/mask.png"] {
        assert!(zip.file_names().any(|file| file == name));
    }
    edit.masks.clear();
    assert!(edit.encode().is_err());
}

#[test]
fn changed_only_transfer_saves_complete_archive_and_does_not_leak_to_other_projects() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use motionkit_studio_lib::WriteRequest;
    let dir = tempdir().unwrap();
    let path = dir.path().join("미리 보기.mks");
    let mut cache = Archive::default();
    let draft = sample(1);
    let png = image(ImageFormat::Png);
    let mut request = json!({"project":draft.project, "path":path, "backup":false, "revision":1,
        "assetIds":["body"], "maskIds":[], "assets":{"body": STANDARD.encode(&png)},"masks":{}});
    let run = |req: &serde_json::Value, cache: &mut Archive|
        serde_json::from_value::<WriteRequest>(req.clone()).unwrap().write(dir.path(), cache);
    run(&request, &mut cache).unwrap();
    request["assets"] = json!({});
    request["revision"] = json!(2);
    run(&request, &mut cache).unwrap();
    let saved = Archive::read(&path).unwrap();
    assert_eq!(saved.assets["body"], png);
    assert_eq!(saved.revision, 2);
    request["project"]["id"] = json!("new");
    assert!(run(&request, &mut cache).is_err());
    assert_eq!(Archive::read(&path).unwrap().id().unwrap(), "lumi");
}

#[test]
fn save_as_supersedes_untitled_recovery() {
    use motionkit_studio_lib::WriteRequest;
    let dir = tempdir().unwrap();
    recovery::backup(dir.path(), &sample(11)).unwrap();
    let request: WriteRequest = serde_json::from_value(json!({
        "project": sample(11).project, "path": dir.path().join("처음.mks"),
        "firstSave": true, "backup": false, "revision": 11,
        "assetIds": [], "maskIds": [], "assets": {}, "masks": {}
    })).unwrap();
    request.write(dir.path(), &mut Archive::default()).unwrap();
    assert!(recovery::candidates(dir.path(), "lumi").unwrap().is_empty());
}

#[test]
fn saving_another_path_with_the_same_id_does_not_hide_my_draft() {
    use motionkit_studio_lib::WriteRequest;
    let dir = tempdir().unwrap();
    let mut draft = sample(5);
    let original = dir.path().join("원본.mks");
    let copy = dir.path().join("복사본.mks");
    save_checked(&original, &sample(2).encode().unwrap()).unwrap();
    fs::File::options().write(true).open(&original).unwrap()
        .set_modified(std::time::UNIX_EPOCH).unwrap();
    draft.origin = Some(original.clone());
    recovery::backup(dir.path(), &draft).unwrap();
    draft.origin = Some(copy.clone());
    recovery::backup(dir.path(), &draft).unwrap();
    let request: WriteRequest = serde_json::from_value(json!({
        "project": draft.project, "path": copy, "backup": false, "revision":6,
        "firstSave": true,
        "assetIds": [], "maskIds": [], "assets": {}, "masks": {}
    })).unwrap();
    request.write(dir.path(), &mut Archive::default()).unwrap();
    let valid = recovery::candidates(dir.path(), "lumi").unwrap();
    assert_eq!(valid.len(), 1);
    assert_eq!(valid[0].origin, Some(original));
}

#[test]
fn pruning_backups_for_one_path_keeps_the_other_paths_history() {
    let dir = tempdir().unwrap();
    let mut draft = sample(1);
    draft.origin = Some(dir.path().join("원본.mks"));
    recovery::backup(dir.path(), &draft).unwrap();
    draft.origin = Some(dir.path().join("다른 경로.mks"));
    for revision in 2..=5 {
        draft.revision = revision;
        recovery::backup(dir.path(), &draft).unwrap();
    }
    let valid = recovery::candidates(dir.path(), "lumi").unwrap();
    let mut revisions: Vec<_> = valid.into_iter().map(|a| a.revision).collect();
    revisions.sort_unstable();
    assert_eq!(revisions, [1, 3, 4, 5]);
}

#[test]
fn failed_backup_keeps_three_valid_drafts_and_exposes_their_times() {
    let dir = tempdir().unwrap();
    for revision in 1..=3 {
        recovery::backup(dir.path(), &sample(revision)).unwrap();
    }
    let mut broken = sample(4);
    broken.assets.insert("face".into(), b"\x89PNG\r\n\x1a\n".to_vec());
    assert!(recovery::backup(dir.path(), &broken).is_err());
    let valid = recovery::candidates(dir.path(), "lumi").unwrap();
    assert_eq!(valid.len(), 3);
    assert!(valid.iter().all(|a| a.modified > 0));
}

fn v2_sample(revision: u64) -> Archive {
    let mut a = sample(revision);
    a.project["version"] = json!(2);
    a.project["slots"] = json!([
        {"id":"arm","kind":"effect","name":"arm","boneId":"eye_anchor","locked":false,"hidden":false,"excluded":false},
        {"id":"body","kind":"effect","name":"body","boneId":"slash_anchor","locked":false,"hidden":false,"excluded":false}
    ]);
    a.project["clips"][0]["drawOrder"] = json!([
        {"frame": 12, "ids": ["body", "arm"]},
        {"frame": 24, "ids": ["arm", "body"]}
    ]);
    a
}

#[test]
fn validates_v2_draw_order_roundtrip_and_rejects_bad_versions_or_permutations() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("순서.mks");
    let v2 = v2_sample(1);
    save_checked(&path, &v2.encode().unwrap()).unwrap();
    let reopened = Archive::read(&path).unwrap();
    assert_eq!(reopened.project["version"], 2);
    assert_eq!(reopened.project["clips"][0]["drawOrder"], v2.project["clips"][0]["drawOrder"]);

    let mut v1_with_order = sample(2);
    v1_with_order.project["clips"][0]["drawOrder"] = json!([]);
    assert!(v1_with_order.encode().is_err());

    let mut v3 = v2_sample(3);
    v3.project["version"] = json!(3);
    assert!(v3.encode().is_err());

    for bad_order in [
        json!(null),
        json!([{"frame": 12, "ids": ["arm", "arm"]}]),
        json!([{"frame": 12, "ids": ["arm"]}]),
        json!([{"frame": 12, "ids": ["arm", "unknown"]}]),
        json!([{"frame": 12, "ids": ["body", "arm"]}, {"frame": 12, "ids": ["arm", "body"]}]),
        json!([{"frame": -1, "ids": ["body", "arm"]}]),
        json!([{"frame": 1.5, "ids": ["body", "arm"]}]),
        json!([{"frame": 61, "ids": ["body", "arm"]}]),
    ] {
        let mut bad = v2_sample(4);
        bad.project["clips"][0]["drawOrder"] = bad_order;
        assert!(bad.encode().is_err());
    }
}

#[test]
fn damaged_newest_v2_backup_falls_back_to_prior_valid() {
    let dir = tempdir().unwrap();
    recovery::backup(dir.path(), &v2_sample(1)).unwrap();
    let newest = recovery::backup(dir.path(), &v2_sample(2)).unwrap();
    fs::write(newest, "손상").unwrap();
    let valid_revisions: Vec<_> = recovery::candidates(dir.path(), "lumi").unwrap()
        .into_iter().map(|a| a.revision).collect();
    assert_eq!(valid_revisions, vec![1]);
}
