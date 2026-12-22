use wasm_bindgen::prelude::*;

/// Distance between stamps, as a share of the brush size.
const STAMP_SPACING: f32 = 0.15;
/// Keeps a very long segment from blocking the browser.
const MAX_STAMPS: usize = 8192;
/// The outer share of the radius where the edge fades out.
const EDGE_SOFTNESS: f32 = 0.3;

/// The RGBA pixels of one area of a layer, so a whole layer is never copied.
struct Patch<'a> {
    pixels: &'a mut [u8],
    width: usize,
    height: usize,
    /// Position of the upper-left corner in the document.
    origin_x: f32,
    origin_y: f32,
}

struct Brush {
    rgb: [u8; 3],
    opacity: f32,
    eraser: bool,
}

/// Paints one stroke segment into a patch of RGBA pixels.
///
/// Coordinates are document pixels and the pressure goes from 0 to 1. Invalid
/// input leaves the pixels unchanged.
// JavaScript passes these arguments by position, so their order must not change.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn paint_patch(
    pixels: &mut [u8],
    patch_width: u32,
    patch_height: u32,
    origin_x: f32,
    origin_y: f32,
    x0: f32,
    y0: f32,
    p0: f32,
    x1: f32,
    y1: f32,
    p1: f32,
    size: f32,
    opacity: f32,
    red: u8,
    green: u8,
    blue: u8,
    eraser: bool,
) {
    let width = patch_width as usize;
    let height = patch_height as usize;
    let expected_len = width.saturating_mul(height).saturating_mul(4);
    if width == 0 || height == 0 || pixels.len() != expected_len {
        return;
    }
    let values = [origin_x, origin_y, x0, y0, p0, x1, y1, p1, size, opacity];
    if values.iter().any(|v| !v.is_finite()) || size <= 0.0 {
        return;
    }

    let mut patch = Patch {
        pixels,
        width,
        height,
        origin_x,
        origin_y,
    };
    let brush = Brush {
        rgb: [red, green, blue],
        opacity: opacity.clamp(0.0, 1.0),
        eraser,
    };
    let length = (x1 - x0).hypot(y1 - y0);
    let spacing = (size * STAMP_SPACING).max(0.5);
    let stamps = ((length / spacing).ceil() as usize).clamp(1, MAX_STAMPS);
    for index in 0..=stamps {
        let t = index as f32 / stamps as f32;
        let x = x0 + (x1 - x0) * t - origin_x;
        let y = y0 + (y1 - y0) * t - origin_y;
        let pressure = (p0 + (p1 - p0) * t).clamp(0.0, 1.0);
        stamp(&mut patch, &brush, x, y, radius_for(size, pressure));
    }
}

/// Light pressure still leaves a thin visible line.
fn radius_for(size: f32, pressure: f32) -> f32 {
    (size * (0.18 + 0.82 * pressure.powf(0.75)) / 2.0).max(0.5)
}

/// Paints one dab. `x` and `y` are relative to the patch.
fn stamp(patch: &mut Patch, brush: &Brush, x: f32, y: f32, radius: f32) {
    let left = ((x - radius - 1.0).floor() as isize).max(0) as usize;
    let top = ((y - radius - 1.0).floor() as isize).max(0) as usize;
    let right = ((x + radius + 1.0).ceil() as usize).min(patch.width - 1);
    let bottom = ((y + radius + 1.0).ceil() as usize).min(patch.height - 1);
    if right < left || bottom < top {
        return;
    }

    for py in top..=bottom {
        for px in left..=right {
            let distance = ((px as f32 + 0.5 - x).hypot(py as f32 + 0.5 - y)) / radius;
            if distance >= 1.0 {
                continue;
            }
            let coverage = ((1.0 - distance) / EDGE_SOFTNESS).clamp(0.0, 1.0);
            let document_x = (px as i64 + patch.origin_x as i64) as u32;
            let document_y = (py as i64 + patch.origin_y as i64) as u32;
            let grain = grain_at(document_x, document_y);
            let alpha = (coverage * brush.opacity * grain).clamp(0.0, 1.0);
            if alpha <= 0.0 {
                continue;
            }
            let start = (py * patch.width + px) * 4;
            let pixel = &mut patch.pixels[start..start + 4];
            if brush.eraser {
                erase(pixel, alpha);
            } else {
                paint_over(pixel, brush.rgb, alpha);
            }
        }
    }
}

/// Paper-like texture between 0.8 and 1. It depends only on the document position,
/// so it does not move or repeat at patch edges.
fn grain_at(document_x: u32, document_y: u32) -> f32 {
    let hash = document_x.wrapping_mul(374_761_393) ^ document_y.wrapping_mul(668_265_263);
    0.80 + (hash & 255) as f32 / 1275.0
}

fn erase(pixel: &mut [u8], alpha: f32) {
    let remaining = pixel[3] as f32 / 255.0 * (1.0 - alpha);
    pixel[3] = (remaining * 255.0).round() as u8;
    if remaining <= 0.0 {
        pixel[..3].fill(0);
    }
}

/// Canvas pixels are not premultiplied, so the colors are weighted by their alpha.
fn paint_over(pixel: &mut [u8], rgb: [u8; 3], alpha: f32) {
    let below = pixel[3] as f32 / 255.0;
    let result = alpha + below * (1.0 - alpha);
    for channel in 0..3 {
        let source = rgb[channel] as f32;
        let existing = pixel[channel] as f32;
        pixel[channel] =
            ((source * alpha + existing * below * (1.0 - alpha)) / result).round() as u8;
    }
    pixel[3] = (result * 255.0).round() as u8;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paints_visible_pixels() {
        let mut px = vec![0; 16 * 16 * 4];
        paint_patch(
            &mut px, 16, 16, 0., 0., 8., 8., 1., 8., 8., 1., 8., 1., 255, 0, 0, false,
        );
        assert!(px.chunks_exact(4).any(|p| p[0] > 0 && p[3] > 0));
    }

    #[test]
    fn erasing_reduces_alpha() {
        let mut px = vec![255; 16 * 16 * 4];
        paint_patch(
            &mut px, 16, 16, 0., 0., 8., 8., 1., 8., 8., 1., 8., 1., 0, 0, 0, true,
        );
        assert!(px.chunks_exact(4).any(|p| p[3] < 255));
    }

    #[test]
    fn invalid_buffer_is_ignored() {
        let mut px = vec![123; 5];
        paint_patch(
            &mut px, 16, 16, 0., 0., 8., 8., 1., 8., 8., 1., 8., 1., 0, 0, 0, false,
        );
        assert_eq!(px, vec![123; 5]);
    }

    #[test]
    fn segment_outside_patch_changes_nothing() {
        // The patch covers document pixels 40..56; the segment is far away.
        let mut px = vec![0; 16 * 16 * 4];
        paint_patch(
            &mut px, 16, 16, 40., 40., 2., 2., 1., 6., 3., 1., 4., 1., 255, 0, 0, false,
        );
        assert!(px.iter().all(|&v| v == 0));
    }

    #[test]
    fn footprint_overlapping_edge_paints_only_inside() {
        // A dab centred one pixel left of the patch reaches into its first
        // columns only, and the buffer keeps its size.
        let mut px = vec![0; 16 * 16 * 4];
        paint_patch(
            &mut px, 16, 16, 0., 0., -1., 8., 1., -1., 8., 1., 6., 1., 255, 0, 0, false,
        );
        assert_eq!(px.len(), 16 * 16 * 4);
        let painted: Vec<usize> = px
            .chunks_exact(4)
            .enumerate()
            .filter(|(_, p)| p[3] > 0)
            .map(|(i, _)| i % 16)
            .collect();
        assert!(!painted.is_empty());
        assert!(painted.iter().all(|&x| x <= 2));
    }
}
