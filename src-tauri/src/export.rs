use crate::{
    archive::{check_id, invalid, Archive},
    atlas::{pack_atlas, Region},
    extension, images::decode_oriented,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{codecs::png::PngEncoder, ExtendedColorType, ImageEncoder, RgbaImage};
use serde::Deserialize;
use std::{io::{self, Write}, path::Path};
use tiny_skia::{ColorU8, FilterQuality, Pixmap, PixmapPaint, Transform};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Part {
    id: String,
    name: String,
    asset_id: String,
    mask_id: Option<String>,
}

#[derive(Deserialize)]
pub struct Layer {
    part: Part,
    matrix: [f32; 6],
}

#[derive(Deserialize)]
#[serde(tag="kind",rename_all="lowercase")]
pub enum Output {
    Png { width: u32, height: u32, layers: Vec<Layer> },
    Zip { regions: Vec<Part>, json: String, skel: String },
}

fn artwork(archive:&Archive, part:&Part) -> io::Result<RgbaImage> {
    let fail = |msg:&str| invalid(format!("{} · {msg}",part.name));
    let bytes = archive.assets.get(&part.asset_id).ok_or_else(|| fail("원본이 없습니다."))?;
    let mut image = decode_oriented(bytes).map_err(|s| fail(&s))?.into_rgba8();
    if let Some(id) = &part.mask_id {
        let bytes = archive.masks.get(id).ok_or_else(|| fail("마스크가 없습니다."))?;
        let mask = decode_oriented(bytes).map_err(|s| fail(&s))?.into_rgba8();
        if mask.dimensions()!=image.dimensions() {
            return Err(fail("마스크와 원본 크기가 다릅니다."));
        }
        for (pixel,alpha) in image.pixels_mut().zip(mask.pixels()) {
            pixel[3] = ((u16::from(pixel[3])*u16::from(alpha[3])+127)/255) as u8;
        }
    }
    Ok(image)
}

fn png(writer: impl Write, image:&RgbaImage) -> io::Result<()> {
    PngEncoder::new(writer)
        .write_image(image,image.width(),image.height(),ExtendedColorType::Rgba8)
        .map_err(io::Error::other)
}

fn render(archive:&Archive,width:u32,height:u32,layers:&[Layer]) -> io::Result<RgbaImage> {
    let size_error = || invalid("PNG 그림 크기가 너무 크거나 잘못되었습니다.");
    if u64::from(width)*u64::from(height)>128*1024*1024 {
        return Err(size_error());
    }
    let mut frame = Pixmap::new(width,height).ok_or_else(size_error)?;
    let paint = PixmapPaint { quality: FilterQuality::Bilinear, ..Default::default() };
    for layer in layers {
        let image = artwork(archive,&layer.part)?;
        let mut pixels = Pixmap::new(image.width(),image.height()).ok_or_else(size_error)?;
        for (out,pixel) in pixels.pixels_mut().iter_mut().zip(image.pixels()) {
            let [r,g,b,a] = pixel.0;
            *out = ColorU8::from_rgba(r,g,b,a).premultiply();
        }
        let [a,b,c,d,x,y] = layer.matrix;
        let transform = Transform::from_row(a,b,c,d,x,y);
        if transform.invert().is_none() {
            return Err(invalid(format!("{} · 그림 배율을 확인하세요.",layer.part.name)));
        }
        frame.draw_pixmap(0,0,pixels.as_ref(),&paint,transform,None);
    }
    RgbaImage::from_raw(width,height,frame.take_demultiplied()).ok_or_else(size_error)
}

fn bundle(archive:&Archive,file:&mut std::fs::File,parts:&[Part],json:&str,skel:&str) -> io::Result<()> {
    let mut items = Vec::new();
    let mut area = 0u64;
    for part in parts {
        check_id(&part.id).map_err(|_| invalid(format!("{} · 슬롯 이름을 확인하세요.",part.name)))?;
        let image = artwork(archive,part)?;
        area += (u64::from(image.width())+4)*(u64::from(image.height())+4);
        if area > 4096*4096 {
            return Err(invalid(format!("{} · 여백을 포함한 전체 그림이 4096 × 4096을 넘습니다.",part.name)));
        }
        items.push(Region {name:part.id.clone(),image});
    }
    let atlas = pack_atlas(&items).map_err(|e| {
        let name = parts.iter().find(|s| s.id==e.part).map_or(&e.part,|s| &s.name);
        invalid(format!("{name} · {}",e.reason))
    })?;
    let (width,height) = atlas.page.dimensions();
    let mut text = format!("ironclad.png\nsize:{width},{height}\nfilter:Linear,Linear\npma:false\n");
    for r in atlas.regions {
        text.push_str(&format!("{}\nbounds:{},{},{},{}\n",r.name,r.x,r.y,r.width,r.height));
    }
    let mut zip = ZipWriter::new(file);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file("ironclad/ironclad.skel",stored)?;
    zip.write_all(&STANDARD.decode(skel).map_err(|_| invalid("SKEL 변환에 실패했습니다."))?)?;
    zip.start_file("ironclad/ironclad.atlas",stored)?;
    zip.write_all(text.as_bytes())?;
    zip.start_file("ironclad/ironclad.png",stored)?;
    png(&mut zip,&atlas.page)?;
    zip.start_file("source/ironclad.json",stored.compression_method(CompressionMethod::Deflated))?;
    zip.write_all(json.as_bytes())?;
    for item in items {
        zip.start_file(format!("source/images/{}.png",item.name),stored)?;
        png(&mut zip,&item.image)?;
    }
    zip.finish()?;
    Ok(())
}

pub fn write_output(archive:&Archive,path:&Path,output:&Output) -> Result<(),String> {
    fn write(archive:&Archive,path:&Path,output:&Output) -> io::Result<()> {
        let ext = match output {Output::Png {..}=>"png", Output::Zip {..}=>"zip"};
        if !extension(path,ext) {
            return Err(invalid(format!(".{ext} 파일을 지정하세요.")));
        }
        let folder = path.parent().ok_or_else(|| invalid("파일 경로를 확인하세요."))?;
        let mut temp = tempfile::NamedTempFile::new_in(folder)?;
        match output {
            Output::Png{width,height,layers}=>png(&mut temp,&render(archive,*width,*height,layers)?)?,
            Output::Zip{regions,json,skel}=>bundle(archive,temp.as_file_mut(),regions,json,skel)?,
        }
        temp.as_file().sync_all()?;
        temp.persist(path).map_err(|e| e.error)?;
        Ok(())
    }
    write(archive,path,output).map_err(|e| format!("{} 내보내기 실패 · {e}",path.display()))
}
