use image::{ImageFormat, Rgba, RgbaImage};
use motionkit_studio_lib::{
    archive::Archive,
    atlas::{pack_atlas, Region},
    export::{write_output, Output},
};
use serde_json::json;
use std::{fs, io::Cursor};
use zip::ZipArchive;

fn item(width: u32, height: u32) -> Region {
    Region { name: "팔".into(), image: RgbaImage::new(width, height) }
}

#[test]
fn atlas_limit() {
    assert_eq!(pack_atlas(&[item(4092, 1)]).unwrap().page.dimensions(), (4096,5));
    for large in [item(4093,1), item(1,4093)] {
        let error = pack_atlas(&[large]).err().unwrap();
        assert_eq!(error.part, "팔");
        assert!(error.reason.contains("4096"));
    }
    assert!(pack_atlas(&[item(4092,2045),item(4092,2045)]).is_err());
}

fn bytes(img:&RgbaImage) -> Vec<u8> {
    let mut cursor = Cursor::new(vec![]);
    img.write_to(&mut cursor, ImageFormat::Png).unwrap();
    cursor.into_inner()
}

fn example() -> Archive {
    let mut a = Archive::default();
    a.assets.insert("a".into(),bytes(&RgbaImage::from_pixel(2,1,Rgba([255,0,0,128]))));
    let mut mask = RgbaImage::new(2,1);
    mask.put_pixel(1,0,Rgba([255;4]));
    a.masks.insert("b".into(),bytes(&mask));
    a
}

#[test]
fn writes_masked_art_to_both_outputs_without_overwriting_on_failure() {
    let folder = tempfile::tempdir().unwrap();
    let zip = folder.path().join("한글 테스트.zip");
    let png = folder.path().join("그림.png");
    let mut archive = example();
    let part = json!({"id":"arm","name":"왼팔","assetId":"a","maskId":"b"});
    let output:Output = serde_json::from_value(json!({
        "kind":"zip", "regions":[part], "json":"{}", "skel":"AQI="
    })).unwrap();
    write_output(&archive,&zip,&output).unwrap();
    let original = fs::read(&zip).unwrap();
    let mut bundle = ZipArchive::new(Cursor::new(&original)).unwrap();
    assert_eq!(bundle.len(),5);
    for file in ["ironclad/ironclad.atlas","ironclad/ironclad.skel","source/ironclad.json"] {
        assert!(bundle.by_name(file).unwrap().size()>0);
    }
    for (name,x,y) in [("source/images/arm.png",0,0),("ironclad/ironclad.png",2,2)] {
        let mut bytes = vec![];
        std::io::copy(&mut bundle.by_name(name).unwrap(),&mut bytes).unwrap();
        let img = image::load_from_memory(&bytes).unwrap().to_rgba8();
        assert_eq!(img.get_pixel(x,y)[3],0);
        assert_eq!(img.get_pixel(x+1,y)[3],128);
    }
    let render:Output = serde_json::from_value(json!({
        "kind":"png","width":1,"height":2,
        "layers":[{"part":part,"matrix":[0,1,-1,0,1,0]}]
    })).unwrap();
    write_output(&archive,&png,&render).unwrap();
    let frame = image::open(png).unwrap().to_rgba8();
    assert_eq!(frame.dimensions(),(1,2));
    assert_eq!(frame.get_pixel(0,0)[3],0);
    assert_eq!(frame.get_pixel(0,1)[3],128);
    archive.assets.insert("a".into(),bytes(&RgbaImage::new(4093,1)));
    archive.masks.insert("b".into(),bytes(&RgbaImage::new(4093,1)));
    let err = write_output(&archive,&zip,&output).unwrap_err();
    assert!(err.contains("왼팔") && err.contains("4096"));
    assert_eq!(fs::read(zip).unwrap(),original);
}
