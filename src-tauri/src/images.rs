use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use std::io::Cursor;
use tauri::ipc::{InvokeBody, Request};

/// Decode original bytes into the same pixel coordinates as WebView2.
/// Use this for atlas artwork before applying the already oriented mask alpha.
pub fn decode_oriented(bytes: &[u8]) -> Result<DynamicImage, String> {
    let format = match image::guess_format(bytes) {
        Ok(f @ (ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP)) => f,
        _ => return Err("PNG, JPEG 또는 WebP 그림을 선택하세요.".into()),
    };
    let invalid = |_| "그림이 손상되어 읽을 수 없습니다.";
    let mut decoder = ImageReader::with_format(Cursor::new(bytes), format)
        .into_decoder().map_err(invalid)?;
    let orientation = decoder.orientation().map_err(invalid)?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(invalid)?;
    image.apply_orientation(orientation);
    Ok(image)
}

pub fn dimensions(bytes: &[u8]) -> Result<(u32, u32), String> {
    let image = decode_oriented(bytes)?;
    Ok((image.width(), image.height()))
}

#[tauri::command]
pub async fn image_dimensions(request: Request<'_>) -> Result<(u32, u32), String> {
    match request.body() {
        InvokeBody::Raw(bytes) => dimensions(bytes),
        _ => Err("그림 데이터를 읽을 수 없습니다.".into()),
    }
}
