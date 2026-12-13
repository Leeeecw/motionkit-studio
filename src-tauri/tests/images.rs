use image::{DynamicImage, ImageFormat};
use motionkit_studio_lib::images::{decode_oriented, dimensions};
use std::io::Cursor;

#[test]
fn imports_supported_images() {
    for format in [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP] {
        let mut output = Cursor::new(Vec::new());
        DynamicImage::new_rgb8(2, 2).write_to(&mut output, format).unwrap();
        let dimensions = dimensions(output.get_ref()).unwrap();
        assert_eq!(dimensions, (2, 2));
        assert!(motionkit_studio_lib::images::dimensions(&output.get_ref()[..12]).is_err());
    }
    assert!(dimensions(b"GIF89a").is_err());
}

#[test]
fn exif_6_reports_portrait_dimensions() {
    let mut output = Cursor::new(Vec::new());
    let source = image::RgbImage::from_fn(3, 2, |x, _| image::Rgb([if x == 2 { 255 } else { 0 }; 3]));
    source.write_to(&mut output, ImageFormat::Jpeg).unwrap();
    let mut jpeg = output.into_inner();
    // APP1 Exif, little-endian TIFF, orientation 6 (90° clockwise).
    let app1 = b"\xff\xe1\x00\x22Exif\0\0II\x2a\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
    jpeg.splice(2..2, app1.iter().copied());
    assert_eq!(dimensions(&jpeg).unwrap(), (2, 3));
    let pixels = decode_oriented(&jpeg).unwrap().to_rgb8();
    assert!(pixels.get_pixel(0, 0)[0] < 50);
    assert!(pixels.get_pixel(0, 2)[0] > 200);
}
