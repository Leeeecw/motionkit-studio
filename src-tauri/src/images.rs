use image::ImageFormat;
use tauri::ipc::{InvokeBody, Request};

pub fn dimensions(bytes: &[u8]) -> Result<(u32, u32), String> {
    let format = match image::guess_format(bytes) {
        Ok(f @ (ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP)) => f,
        _ => return Err("PNG, JPEG 또는 WebP 그림을 선택하세요.".into()),
    };
    let image = image::load_from_memory_with_format(bytes, format)
        .map_err(|_| "그림이 손상되어 읽을 수 없습니다.")?;
    Ok((image.width(), image.height()))
}

#[tauri::command]
pub async fn image_dimensions(request: Request<'_>) -> Result<(u32, u32), String> {
    match request.body() {
        InvokeBody::Raw(bytes) => dimensions(bytes),
        _ => Err("그림 데이터를 읽을 수 없습니다.".into()),
    }
}
