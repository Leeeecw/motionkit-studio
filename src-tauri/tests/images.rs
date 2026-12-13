use image::{DynamicImage, ImageFormat};
use motionkit_studio_lib::images::dimensions;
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
