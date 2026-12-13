use image::{imageops::replace, RgbaImage};
use std::cmp::Reverse;

pub struct Region {
    pub name: String,
    pub image: RgbaImage,
}

pub struct Bounds {
    pub name: String,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

pub struct Atlas {
    pub page: RgbaImage,
    pub regions: Vec<Bounds>,
}

#[derive(Debug)]
pub struct PackError {
    pub part: String,
    pub reason: String,
}

const SIDE: u32 = 4096;
const PAD: u32 = 2;

pub fn pack_atlas(items: &[Region]) -> Result<Atlas, PackError> {
    if items.is_empty() {
        return Err(PackError { part: "그림".into(), reason: "내보낼 그림이 없습니다.".into() });
    }
    // Place tall regions first. The skyline covers padding as well as image pixels.
    let mut sorted: Vec<_> = items.iter().collect();
    sorted.sort_by_key(|item| Reverse((item.image.height(), item.image.width())));
    let mut skyline = [0u32; SIDE as usize];
    let mut regions = Vec::new();
    let mut width = 0;
    let mut height = 0;
    for item in &sorted {
        let (w, h) = item.image.dimensions();
        let error = || PackError {
            part: item.name.clone(),
            reason: format!("그림 {w} × {h}px과 여백을 4096 × 4096 아틀라스 한 장에 넣을 수 없습니다."),
        };
        if w == 0 || h == 0 || w > SIDE - 2*PAD || h > SIDE - 2*PAD {
            return Err(error());
        }
        let span = (w+2*PAD) as usize;
        let (y,x) = (0..=skyline.len()-span)
            .filter(|&x| x == 0 || skyline[x] < skyline[x-1])
            .map(|x| (*skyline[x..x+span].iter().max().unwrap(),x))
            .min().unwrap();
        let bottom = y+h+2*PAD;
        if bottom > SIDE { return Err(error()); }
        skyline[x..x+span].fill(bottom);
        width = width.max((x+span) as u32);
        height = height.max(bottom);
        regions.push(Bounds { name:item.name.clone(), x:x as u32+PAD, y:y+PAD, width:w, height:h });
    }
    let mut page = RgbaImage::new(width,height);
    for (region, item) in regions.iter().zip(sorted) {
        replace(&mut page,&item.image,region.x.into(),region.y.into());
    }
    Ok(Atlas {page,regions})
}
