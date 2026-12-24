//! Ícones do Windows (HICON) e pixels em PNG, para mostrar no dock e na barra de menus.
use windows::Win32::Foundation::HANDLE;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GdiFlush, GetObjectW, SelectObject, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ,
};
use windows::Win32::UI::WindowsAndMessaging::{DrawIconEx, GetIconInfo, DI_NORMAL, HICON, ICONINFO};

/// tamanho de verdade do ícone (16, 24, 32…)
pub fn tamanho(ic: HICON) -> Option<i32> {
    unsafe {
        let mut i = ICONINFO::default();
        GetIconInfo(ic, &mut i).ok()?;
        let mut b = BITMAP::default();
        let alvo = if i.hbmColor.is_invalid() { i.hbmMask } else { i.hbmColor };
        let n = GetObjectW(HGDIOBJ(alvo.0), std::mem::size_of::<BITMAP>() as i32, Some(&mut b as *mut _ as *mut core::ffi::c_void));
        let _ = DeleteObject(HGDIOBJ(i.hbmColor.0));
        let _ = DeleteObject(HGDIOBJ(i.hbmMask.0));
        (n > 0 && b.bmWidth > 0).then_some(b.bmWidth)
    }
}

/// desenha um HICON num quadro transparente e devolve em PNG
pub fn desenhar_icone(ic: HICON, tam: i32) -> Option<String> {
    unsafe {
        let dc = CreateCompatibleDC(None);
        let mut bi = BITMAPINFO::default();
        bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = tam;
        bi.bmiHeader.biHeight = -tam;
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB.0;
        let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
        let Ok(bmp) = CreateDIBSection(Some(dc), &bi, DIB_RGB_COLORS, &mut bits, None::<HANDLE>, 0) else {
            let _ = DeleteDC(dc);
            return None;
        };
        let antes = SelectObject(dc, HGDIOBJ(bmp.0));
        let ok = DrawIconEx(dc, 0, 0, ic, tam, tam, 0, None, DI_NORMAL).is_ok();
        let _ = GdiFlush();
        let mut buf = Vec::new();
        if ok && !bits.is_null() {
            buf = std::slice::from_raw_parts(bits as *const u8, (tam * tam * 4) as usize).to_vec();
        }
        SelectObject(dc, antes);
        let _ = DeleteObject(HGDIOBJ(bmp.0));
        let _ = DeleteDC(dc);
        bgra_em_png(buf, tam, tam)
    }
}

/// pixels BGRA do Windows → PNG; imagem vazia não vale (o dock mostraria um quadro em branco)
pub fn bgra_em_png(mut buf: Vec<u8>, wd: i32, ht: i32) -> Option<String> {
    if buf.is_empty() {
        return None;
    }
    // ícone antigo, sem transparência: o Windows devolve tudo com transparência zero
    if buf.chunks_exact(4).all(|p| p[3] == 0) {
        if buf.iter().all(|b| *b == 0) {
            return None;
        }
        for p in buf.chunks_exact_mut(4) {
            p[3] = if p[0] | p[1] | p[2] == 0 { 0 } else { 255 };
        }
    }
    for px in buf.chunks_exact_mut(4) {
        px.swap(0, 2);
    }
    let mut png_bytes = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut png_bytes, wd as u32, ht as u32);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut wr = enc.write_header().ok()?;
        wr.write_image_data(&buf).ok()?;
    }
    use base64::Engine;
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png_bytes)))
}
