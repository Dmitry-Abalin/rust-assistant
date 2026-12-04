#[cfg(target_os = "windows")]
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};

pub fn recognize_genotype_from_bgra(bgra: &[u8], width: usize, height: usize) -> Option<String> {
    if width < 12 || height < 6 || bgra.len() < width * height * 4 {
        return None;
    }

    let slot_w = width as f64 / 6.0;
    let mut geno = String::with_capacity(6);

    for slot in 0..6 {
        let sx = (slot as f64 * slot_w) as usize;
        let ex = ((slot + 1) as f64 * slot_w) as usize;
        let sw = ex.saturating_sub(sx).max(1);

        let mut green_count = 0usize;
        let mut red_count = 0usize;
        let mut bright_pts: Vec<(usize, usize)> = Vec::new();

        for px in sx..ex.min(width) {
            for py in 0..height {
                let idx = (py * width + px) * 4;
                let b = bgra[idx] as i32;
                let g = bgra[idx + 1] as i32;
                let r = bgra[idx + 2] as i32;

                if g > 80 && g > r + 25 && g > b + 20 {
                    green_count += 1;
                }
                if r > 90 && r > g + 30 && r > b + 30 {
                    red_count += 1;
                }
                if r > 160 && g > 160 && b > 160 && (r - g).abs() < 35 && (r - b).abs() < 35 {
                    bright_pts.push((px - sx, py));
                }
            }
        }

        if (green_count + red_count) < ((sw * height) as f64 * 0.08) as usize {
            return None;
        }

        let is_green = green_count > red_count;
        if bright_pts.len() >= 8 {
            let mut min_x = usize::MAX;
            let mut max_x = 0usize;
            let mut min_y = usize::MAX;
            let mut max_y = 0usize;
            for &(x, y) in &bright_pts {
                min_x = min_x.min(x);
                max_x = max_x.max(x);
                min_y = min_y.min(y);
                max_y = max_y.max(y);
            }
            let lw = (max_x - min_x + 1).max(1) as f64;
            let lh = (max_y - min_y + 1).max(1) as f64;

            if is_green {
                let (mut btm_left, mut btm_mid, mut btm_right) = (0usize, 0usize, 0usize);
                let (mut top_left, mut top_mid, mut top_right) = (0usize, 0usize, 0usize);

                for &(x, y) in &bright_pts {
                    let ry = (y - min_y) as f64 / lh;
                    let rx = (x - min_x) as f64 / lw;
                    if ry > 0.65 {
                        if rx < 0.32 {
                            btm_left += 1;
                        } else if rx > 0.68 {
                            btm_right += 1;
                        } else {
                            btm_mid += 1;
                        }
                    }
                    if ry < 0.35 {
                        if rx < 0.32 {
                            top_left += 1;
                        } else if rx > 0.68 {
                            top_right += 1;
                        } else {
                            top_mid += 1;
                        }
                    }
                }

                if (btm_mid as f64) > ((btm_left + btm_right) as f64 * 1.3)
                    && (btm_left + btm_right) <= 3
                {
                    geno.push('Y');
                } else if (top_mid as f64) < ((top_left + top_right) as f64 * 0.3) {
                    geno.push('H');
                } else {
                    geno.push('G');
                }
            } else {
                let (mut mid_outer, mut mid_inner) = (0usize, 0usize);
                for &(x, y) in &bright_pts {
                    let ry = (y - min_y) as f64 / lh;
                    let rx = (x - min_x) as f64 / lw;
                    if (0.35..=0.65).contains(&ry) {
                        if rx < 0.22 || rx > 0.78 {
                            mid_outer += 1;
                        } else {
                            mid_inner += 1;
                        }
                    }
                }

                if mid_inner > 0 && mid_outer == 0 {
                    geno.push('X');
                } else {
                    geno.push('W');
                }
            }
        } else {
            geno.push(if is_green {
                if slot % 2 == 0 { 'G' } else { 'Y' }
            } else if slot % 2 == 0 {
                'W'
            } else {
                'X'
            });
        }
    }

    if geno.len() == 6 { Some(geno) } else { None }
}

#[inline]
fn is_gene_color(r: i32, g: i32, b: i32) -> bool {
    let is_g = g > 80 && g > r + 25 && g > b + 20;
    let is_r = r > 90 && r > g + 30 && r > b + 30;
    is_g || is_r
}

/// Automatically locates the 6-gene strip in a central screen capture and recognizes it.
pub fn auto_detect_genotype_from_bgra(bgra: &[u8], width: usize, height: usize) -> Option<String> {
    if width < 140 || height < 24 || bgra.len() < width * height * 4 {
        return None;
    }

    // Find horizontal runs of gene colors per row (step 2px for speed)
    let mut best_band: Option<(usize, usize, usize, usize)> = None; // (x1, y1, x2, y2)
    let mut y = 0usize;
    while y + 20 < height {
        let mut min_x = usize::MAX;
        let mut max_x = 0usize;
        let mut hits = 0usize;
        let mut x = 0usize;
        while x < width {
            let idx = (y * width + x) * 4;
            if is_gene_color(bgra[idx + 2] as i32, bgra[idx + 1] as i32, bgra[idx] as i32) {
                hits += 1;
                min_x = min_x.min(x);
                max_x = max_x.max(x);
            }
            x += 2;
        }

        // At least 6 gene circles span ~110..460px wide
        if hits >= 25 && max_x > min_x && (110..=460).contains(&(max_x - min_x)) {
            let mut y_top = y;
            while y_top > 0 && (y - y_top) < 40 {
                let mut row_hits = 0usize;
                for px in (min_x..=max_x).step_by(3) {
                    let idx = ((y_top - 1) * width + px) * 4;
                    if is_gene_color(bgra[idx + 2] as i32, bgra[idx + 1] as i32, bgra[idx] as i32) {
                        row_hits += 1;
                    }
                }
                if row_hits < 6 {
                    break;
                }
                y_top -= 1;
            }

            let mut y_bot = y;
            while y_bot + 1 < height && (y_bot - y_top) < 68 {
                let mut row_hits = 0usize;
                for px in (min_x..=max_x).step_by(3) {
                    let idx = ((y_bot + 1) * width + px) * 4;
                    if is_gene_color(bgra[idx + 2] as i32, bgra[idx + 1] as i32, bgra[idx] as i32) {
                        row_hits += 1;
                    }
                }
                if row_hits < 6 {
                    break;
                }
                y_bot += 1;
            }

            let band_h = y_bot - y_top + 1;
            if (18..=68).contains(&band_h) {
                best_band = Some((min_x, y_top, (max_x + 2).min(width), y_bot + 1));
                break;
            }
            y = y_bot + 4;
            continue;
        }
        y += 4;
    }

    let (x1, y1, x2, y2) = best_band?;
    let sub_w = x2 - x1;
    let sub_h = y2 - y1;
    let mut sub_buf = Vec::with_capacity(sub_w * sub_h * 4);
    for row in y1..y2 {
        let start = (row * width + x1) * 4;
        let end = (row * width + x2) * 4;
        sub_buf.extend_from_slice(&bgra[start..end]);
    }
    recognize_genotype_from_bgra(&sub_buf, sub_w, sub_h)
}

#[cfg(target_os = "windows")]
pub fn auto_capture_and_scan_genes() -> Result<Option<String>, String> {
    let (sw, sh) = get_primary_screen_size();
    let rx = (sw as f64 * 0.15) as i32;
    let ry = (sh as f64 * 0.25) as i32;
    let rw = (sw as f64 * 0.70) as i32;
    let rh = (sh as f64 * 0.55) as i32;
    let buf = capture_region_bgra(rx, ry, rw, rh)?;
    Ok(auto_detect_genotype_from_bgra(&buf, rw as usize, rh as usize))
}

#[cfg(not(target_os = "windows"))]
pub fn auto_capture_and_scan_genes() -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(target_os = "windows")]
fn capture_region_bgra(x: i32, y: i32, width: i32, height: i32) -> Result<Vec<u8>, String> {
    if width < 12 || height < 6 || width > 4096 || height > 2160 {
        return Err("Invalid capture dimensions".to_string());
    }

    unsafe {
        let hdc_screen = GetDC(None);
        if hdc_screen.is_invalid() {
            return Err("GetDC failed".to_string());
        }
        let hdc_mem = CreateCompatibleDC(Some(hdc_screen));
        let hbm = CreateCompatibleBitmap(hdc_screen, width, height);
        let old = SelectObject(hdc_mem, hbm.into());

        let blt_ok = BitBlt(hdc_mem, 0, 0, width, height, Some(hdc_screen), x, y, SRCCOPY);
        if blt_ok.is_err() {
            SelectObject(hdc_mem, old);
            let _ = DeleteObject(hbm.into());
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(None, hdc_screen);
            return Err("BitBlt failed".to_string());
        }

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut buf = vec![0u8; (width * height * 4) as usize];
        let lines = GetDIBits(
            hdc_mem,
            hbm,
            0,
            height as u32,
            Some(buf.as_mut_ptr().cast()),
            &mut bmi,
            DIB_RGB_COLORS,
        );

        SelectObject(hdc_mem, old);
        let _ = DeleteObject(hbm.into());
        let _ = DeleteDC(hdc_mem);
        ReleaseDC(None, hdc_screen);

        if lines == 0 {
            return Err("GetDIBits failed".to_string());
        }

        Ok(buf)
    }
}

#[cfg(target_os = "windows")]
pub fn capture_and_scan_genes(x: i32, y: i32, width: i32, height: i32) -> Result<Option<String>, String> {
    if width < 12 || height < 6 || width > 4096 || height > 2160 {
        return Err("Invalid capture dimensions".to_string());
    }
    let buf = capture_region_bgra(x, y, width, height)?;
    Ok(recognize_genotype_from_bgra(&buf, width as usize, height as usize))
}

#[cfg(target_os = "windows")]
pub fn get_primary_screen_size() -> (i32, i32) {
    unsafe { (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)) }
}

#[cfg(not(target_os = "windows"))]
pub fn capture_and_scan_genes(_x: i32, _y: i32, _width: i32, _height: i32) -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(not(target_os = "windows"))]
pub fn get_primary_screen_size() -> (i32, i32) {
    (1920, 1080)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draw_gene_glyph(buf: &mut [u8], img_w: usize, ox: usize, oy: usize, slot_w: usize, slot_h: usize, gene: char) {
        let is_green = matches!(gene, 'G' | 'Y' | 'H');
        let (cr, cg, cb) = if is_green { (68u8, 152u8, 52u8) } else { (186u8, 48u8, 42u8) };
        let cx = ox as f64 + slot_w as f64 / 2.0;
        let cy = oy as f64 + slot_h as f64 / 2.0;
        let rad = (slot_w.min(slot_h) as f64) * 0.44;

        for dy in 0..slot_h {
            for dx in 0..slot_w {
                let px = ox + dx;
                let py = oy + dy;
                let dist = (((px as f64 - cx).powi(2)) + ((py as f64 - cy).powi(2))).sqrt();
                if dist <= rad {
                    let idx = (py * img_w + px) * 4;
                    buf[idx] = cb;
                    buf[idx + 1] = cg;
                    buf[idx + 2] = cr;
                    buf[idx + 3] = 255;
                }
            }
        }

        // Draw normalized white glyph inside [0.28..0.72] x [0.22..0.78]
        let gx0 = ox + (slot_w as f64 * 0.28) as usize;
        let gx1 = ox + (slot_w as f64 * 0.72) as usize;
        let gy0 = oy + (slot_h as f64 * 0.22) as usize;
        let gy1 = oy + (slot_h as f64 * 0.78) as usize;
        let gw = (gx1 - gx0).max(1);
        let gh = (gy1 - gy0).max(1);

        let mut set_white = |rx: f64, ry: f64| {
            let px = gx0 + ((rx * gw as f64).round() as usize).min(gw - 1);
            let py = gy0 + ((ry * gh as f64).round() as usize).min(gh - 1);
            for sy in py..=(py + 1).min(oy + slot_h - 1) {
                for sx in px..=(px + 1).min(ox + slot_w - 1) {
                    let idx = (sy * img_w + sx) * 4;
                    buf[idx] = 245;
                    buf[idx + 1] = 245;
                    buf[idx + 2] = 245;
                    buf[idx + 3] = 255;
                }
            }
        };

        for step in 0..=20 {
            let t = step as f64 / 20.0;
            match gene {
                'G' => {
                    set_white(t, 0.0);
                    set_white(0.0, t);
                    set_white(t, 1.0);
                    if t >= 0.5 { set_white(1.0, t); set_white(t, 0.5); }
                }
                'Y' => {
                    if t <= 0.5 {
                        set_white(t, t);
                        set_white(1.0 - t, t);
                    } else {
                        set_white(0.5, t);
                    }
                }
                'H' => {
                    set_white(0.0, t);
                    set_white(1.0, t);
                    set_white(t, 0.5);
                }
                'W' => {
                    set_white(0.0, t);
                    set_white(1.0, t);
                    if t <= 0.5 {
                        set_white(t, 1.0 - t);
                        set_white(1.0 - t, 1.0 - t);
                    }
                }
                'X' => {
                    set_white(t, t);
                    set_white(1.0 - t, t);
                }
                _ => {}
            }
        }
    }

    #[test]
    fn recognizes_cropped_and_full_screen_genotypes() {
        for expected in ["GGGYYY", "YYYYGG", "GWXHXY", "HXWYGH"] {
            let img_w = 800usize;
            let img_h = 400usize;
            let mut buf = vec![24u8; img_w * img_h * 4];
            let slot_w = 34usize;
            let slot_h = 34usize;
            let start_x = 290usize;
            let start_y = 180usize;

            for (i, ch) in expected.chars().enumerate() {
                draw_gene_glyph(&mut buf, img_w, start_x + i * (slot_w + 4), start_y, slot_w, slot_h, ch);
            }

            let detected = auto_detect_genotype_from_bgra(&buf, img_w, img_h);
            assert_eq!(detected.as_deref(), Some(expected), "failed auto_detect for {expected}");
        }
    }
}
