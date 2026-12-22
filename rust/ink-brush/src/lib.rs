use wasm_bindgen::prelude::*;

/// Modify a *bounded RGBA patch*, avoiding transfers of an entire layer.
/// Coordinates are in full-document pixels; origin is the patch's upper-left corner.
/// This is an illustrative brush, not an oil/watercolor simulation.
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
    let w = patch_width as usize;
    let h = patch_height as usize;
    if w == 0 || h == 0 || pixels.len() != w.saturating_mul(h).saturating_mul(4) {
        return;
    }
    let values = [origin_x, origin_y, x0, y0, p0, x1, y1, p1, size, opacity];
    if values.iter().any(|v| !v.is_finite()) || size <= 0.0 {
        return;
    }

    let distance = (x1 - x0).hypot(y1 - y0);
    let stamps = ((distance / (size * 0.15).max(0.5)).ceil() as usize).clamp(1, 8192);
    let strength = opacity.clamp(0.0, 1.0);
    for index in 0..=stamps {
        let t = index as f32 / stamps as f32;
        let x = x0 + (x1 - x0) * t - origin_x;
        let y = y0 + (y1 - y0) * t - origin_y;
        let pressure = (p0 + (p1 - p0) * t).clamp(0.0, 1.0);
        let radius = (size * (0.18 + 0.82 * pressure.powf(0.75)) / 2.0).max(0.5);
        stamp(
            pixels,
            w,
            h,
            x,
            y,
            radius,
            strength,
            [red, green, blue],
            eraser,
            origin_x,
            origin_y,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn stamp(
    pixels: &mut [u8],
    w: usize,
    h: usize,
    x: f32,
    y: f32,
    radius: f32,
    opacity: f32,
    rgb: [u8; 3],
    eraser: bool,
    origin_x: f32,
    origin_y: f32,
) {
    let left = ((x - radius - 1.0).floor() as isize).max(0) as usize;
    let top = ((y - radius - 1.0).floor() as isize).max(0) as usize;
    let right = ((x + radius + 1.0).ceil() as usize).min(w - 1);
    let bottom = ((y + radius + 1.0).ceil() as usize).min(h - 1);
    if right < left || bottom < top {
        return;
    }

    for py in top..=bottom {
        for px in left..=right {
            let dist = ((px as f32 + 0.5 - x).hypot(py as f32 + 0.5 - y)) / radius;
            if dist >= 1.0 {
                continue;
            }
            let coverage = ((1.0 - dist) / 0.3).clamp(0.0, 1.0);
            // Stable light grain at document coordinates; no RNG or per-stroke allocations.
            let world_x = (px as i64 + origin_x as i64) as u32;
            let world_y = (py as i64 + origin_y as i64) as u32;
            let hash = world_x.wrapping_mul(374_761_393) ^ world_y.wrapping_mul(668_265_263);
            let grain = 0.80 + (hash & 255) as f32 / 1275.0;
            let src_a = (coverage * opacity * grain).clamp(0.0, 1.0);
            if src_a <= 0.0 {
                continue;
            }

            let i = (py * w + px) * 4;
            let dst_a = pixels[i + 3] as f32 / 255.0;
            if eraser {
                let out_a = dst_a * (1.0 - src_a);
                pixels[i + 3] = (out_a * 255.0).round() as u8;
                if out_a <= 0.0 {
                    pixels[i..i + 3].fill(0);
                }
                continue;
            }
            let out_a = src_a + dst_a * (1.0 - src_a);
            for channel in 0..3 {
                let source = rgb[channel] as f32;
                let dest = pixels[i + channel] as f32;
                pixels[i + channel] =
                    ((source * src_a + dest * dst_a * (1.0 - src_a)) / out_a).round() as u8;
            }
            pixels[i + 3] = (out_a * 255.0).round() as u8;
        }
    }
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
