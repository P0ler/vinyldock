//! Wallpaper mode: the main window drawn behind the desktop icons.
//!
//! Explorer draws the desktop in one of two window layouts. Sending Progman the
//! undocumented message 0x052C makes it set up the layer in between:
//!
//! - Before Windows 11 24H2 the icons move into a top-level WorkerW and the next
//!   WorkerW behind it is the wallpaper. Our window becomes a child of that one.
//! - From 24H2, Progman holds both the icons and the wallpaper WorkerW as
//!   children. Our window becomes a child of Progman, placed between the two,
//!   and has to be layered to be drawn there.
//!
//! Everything here must run on the main thread, which owns the window. Tauri
//! runs non-async commands there.
//!
//! While active, nothing else may show, hide or resize the window through Tauri:
//! doing so rewrites its styles and breaks the attachment. Turn the mode off first.

use std::sync::Mutex;

use tauri::Manager;
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, RedrawWindow, ScreenToClient, MONITORINFO,
    MONITOR_DEFAULTTOPRIMARY, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE,
};
use windows::Win32::UI::WindowsAndMessaging::*;

/// Where our window has to go for the layout Explorer is using.
#[derive(Clone, Copy)]
struct Target {
    parent: HWND,
    /// The sibling to sit directly below (the icons), or the top of the parent.
    below: HWND,
    layered: bool,
}

/// What the window was before it was attached.
#[derive(Clone, Copy)]
struct Saved {
    hwnd: isize,
    parent: isize,
    style: isize,
    ex_style: isize,
    placement: WINDOWPLACEMENT,
    visible: bool,
    minimized: bool,
    maximized: bool,
}

/// What the window was before it became an overlay.
#[derive(Clone, Copy)]
struct Before {
    position: tauri::PhysicalPosition<i32>,
    size: tauri::PhysicalSize<u32>,
    maximized: bool,
    fullscreen: bool,
}

static OVERLAY: Mutex<Option<Before>> = Mutex::new(None);

/// Overlay mode: the window fills the screen above the taskbar and stays under
/// every other window. The page draws nothing behind its overlay, so the
/// wallpaper shows through, and unlike wallpaper mode it still takes clicks.
#[tauri::command]
pub fn set_overlay(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    let window = app
        .get_webview_window("main")
        .ok_or("main window is missing")?;
    let text = |e: tauri::Error| e.to_string();
    let current = *OVERLAY.lock().unwrap_or_else(|e| e.into_inner());

    if !enabled {
        let Some(old) = current else { return Ok(false) };
        *OVERLAY.lock().unwrap_or_else(|e| e.into_inner()) = None;
        window.set_always_on_bottom(false).map_err(text)?;
        window.set_resizable(true).map_err(text)?;
        window.set_shadow(true).map_err(text)?;
        window.set_size(old.size).map_err(text)?;
        window.set_position(old.position).map_err(text)?;
        if old.maximized {
            window.maximize().map_err(text)?;
        }
        if old.fullscreen {
            window.set_fullscreen(true).map_err(text)?;
        }
        return Ok(false);
    }

    // The live wallpaper is already on the desktop, and keeps its own picture.
    if is_active() {
        return Ok(false);
    }
    if current.is_some() {
        return Ok(true);
    }
    let fullscreen = window.is_fullscreen().map_err(text)?;
    let maximized = window.is_maximized().map_err(text)?;
    if fullscreen {
        window.set_fullscreen(false).map_err(text)?;
    }
    if maximized {
        window.unmaximize().map_err(text)?;
    }
    let old = Before {
        position: window.outer_position().map_err(text)?,
        size: window.inner_size().map_err(text)?,
        maximized,
        fullscreen,
    };

    // The screen the window is on, without the taskbar.
    let hwnd = HWND(window.hwnd().map_err(text)?.0);
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY) };
    if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
        return Err("the screen was not found".into());
    }
    let area = info.rcWork;

    *OVERLAY.lock().unwrap_or_else(|e| e.into_inner()) = Some(old);
    window.set_shadow(false).map_err(text)?;
    window.set_resizable(false).map_err(text)?;
    window
        .set_position(tauri::PhysicalPosition::new(area.left, area.top))
        .map_err(text)?;
    window
        .set_size(tauri::PhysicalSize::new(
            (area.right - area.left) as u32,
            (area.bottom - area.top) as u32,
        ))
        .map_err(text)?;
    window.set_always_on_bottom(true).map_err(text)?;
    Ok(true)
}

/// The user's own wallpaper picture, as a data URL, for a theme to draw.
#[tauri::command]
pub fn wallpaper_image() -> Result<String, String> {
    let mut path = [0u16; 1024];
    unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            path.len() as u32,
            Some(path.as_mut_ptr().cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    }
    .map_err(|e| e.to_string())?;
    let end = path.iter().position(|&c| c == 0).unwrap_or(path.len());
    let bytes = std::fs::read(String::from_utf16_lossy(&path[..end]))
        // Windows keeps its own copy, for when the picture it was made from has gone.
        .or_else(|_| {
            let data = std::env::var("APPDATA").unwrap_or_default();
            std::fs::read(format!(r"{data}\Microsoft\Windows\Themes\TranscodedWallpaper"))
        })
        .map_err(|e| format!("the wallpaper could not be read: {e}"))?;
    let kind = match bytes.get(..2) {
        Some([0x89, b'P']) => "png",
        Some([b'B', b'M']) => "bmp",
        _ => "jpeg",
    };
    use base64::Engine;
    let text = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:image/{kind};base64,{text}"))
}

/// Never held across a Win32 call: those can call back into the app.
static SAVED: Mutex<Option<Saved>> = Mutex::new(None);

fn saved() -> Option<Saved> {
    *SAVED.lock().unwrap_or_else(|e| e.into_inner())
}

fn store(value: Option<Saved>) {
    *SAVED.lock().unwrap_or_else(|e| e.into_inner()) = value;
}

fn handle(value: isize) -> HWND {
    HWND(value as *mut core::ffi::c_void)
}

/// Whether the main window is currently the wallpaper.
pub fn is_active() -> bool {
    saved().is_some()
}

#[tauri::command]
pub fn set_wallpaper(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or("main window is missing")?;
    // Tauri may use another version of the `windows` crate, so take the raw handle.
    let hwnd = HWND(window.hwnd().map_err(|e| e.to_string())?.0);
    let text = |e: tauri::Error| e.to_string();

    // State left over from a window or a desktop that no longer exists, for
    // example after Explorer restarted, is dropped or undone here.
    let mut current = saved();
    if let Some(old) = current {
        if old.hwnd != hwnd.0 as isize {
            store(None);
            current = None;
        }
    }

    if !enabled {
        let Some(old) = current else { return Ok(()) };
        detach(&old)?;
        store(None);
        if old.maximized {
            window.maximize().map_err(text)?;
        }
        if old.minimized {
            window.minimize().map_err(text)?;
        }
        if !old.visible {
            window.hide().map_err(text)?;
        }
        return Ok(());
    }

    if let Some(old) = current {
        if unsafe { GetAncestor(hwnd, GA_PARENT) }.0 as isize == old.parent {
            return Ok(());
        }
        detach(&old)?;
        store(None);
    }

    set_overlay(app.clone(), false)?;
    let target = find_target()?;

    let mut placement = WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    unsafe { GetWindowPlacement(hwnd, &mut placement) }.map_err(|e| e.to_string())?;
    let visible = window.is_visible().map_err(text)?;
    let minimized = window.is_minimized().map_err(text)?;
    let maximized = window.is_maximized().map_err(text)?;

    // Go through Tauri so that its own idea of the window state stays right.
    window.show().map_err(text)?;
    if minimized {
        window.unminimize().map_err(text)?;
    }
    if maximized {
        window.unmaximize().map_err(text)?;
    }

    let old = Saved {
        hwnd: hwnd.0 as isize,
        parent: target.parent.0 as isize,
        style: unsafe { GetWindowLongPtrW(hwnd, GWL_STYLE) },
        ex_style: unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) },
        placement,
        visible,
        minimized,
        maximized,
    };
    store(Some(old));

    if let Err(error) = attach(hwnd, target) {
        let _ = detach(&old);
        store(None);
        if maximized {
            let _ = window.maximize();
        }
        if !visible {
            let _ = window.hide();
        }
        return Err(error);
    }
    Ok(())
}

fn find_child(parent: Option<HWND>, after: Option<HWND>, class: PCWSTR) -> Option<HWND> {
    unsafe { FindWindowExW(parent, after, class, PCWSTR::null()) }
        .ok()
        .filter(|window| !window.is_invalid())
}

/// The top-level window that holds the desktop icons, in the older layout.
unsafe extern "system" fn find_icon_host(window: HWND, found: LPARAM) -> windows::core::BOOL {
    if find_child(Some(window), None, w!("SHELLDLL_DefView")).is_some() {
        *(found.0 as *mut HWND) = window;
        return false.into();
    }
    true.into()
}

fn find_target() -> Result<Target, String> {
    let progman = unsafe { FindWindowW(w!("Progman"), PCWSTR::null()) }
        .map_err(|_| "the desktop window was not found")?;

    // Ask Explorer to create the wallpaper layer. Harmless if it already has.
    let sent = unsafe {
        SendMessageTimeoutW(
            progman,
            0x052C,
            WPARAM(0xD),
            LPARAM(0x1),
            SMTO_NORMAL,
            1000,
            None,
        )
    };
    if sent.0 == 0 {
        return Err("Explorer did not answer".into());
    }

    // 24H2 and later: Progman no longer has its own drawing surface.
    let ex_style = unsafe { GetWindowLongPtrW(progman, GWL_EXSTYLE) };
    if ex_style & WS_EX_NOREDIRECTIONBITMAP.0 as isize != 0 {
        if let Some(icons) = find_child(Some(progman), None, w!("SHELLDLL_DefView")) {
            return Ok(Target {
                parent: progman,
                below: icons,
                layered: true,
            });
        }
    }

    let mut host = HWND::default();
    // EnumWindows reports an error when the callback stops it early.
    let _ = unsafe { EnumWindows(Some(find_icon_host), LPARAM(&mut host as *mut HWND as isize)) };
    let behind = (!host.is_invalid())
        .then(|| find_child(None, Some(host), w!("WorkerW")))
        .flatten()
        // Some builds keep the WorkerW inside Progman without the flag above.
        .or_else(|| find_child(Some(progman), None, w!("WorkerW")));

    Ok(Target {
        parent: behind.ok_or("the desktop wallpaper layer was not found")?,
        below: HWND_TOP,
        layered: false,
    })
}

/// The primary monitor, in the coordinates of `parent`.
fn primary_monitor_in(parent: HWND) -> Result<RECT, String> {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let monitor = unsafe { MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY) };
    if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
        return Err("the primary monitor was not found".into());
    }
    let screen = info.rcMonitor;
    // The desktop starts at the top left of all monitors, not of the primary one.
    let mut origin = POINT {
        x: screen.left,
        y: screen.top,
    };
    if !unsafe { ScreenToClient(parent, &mut origin) }.as_bool() {
        return Err("the desktop could not be measured".into());
    }
    Ok(RECT {
        left: origin.x,
        top: origin.y,
        right: origin.x + screen.right - screen.left,
        bottom: origin.y + screen.bottom - screen.top,
    })
}

fn attach(hwnd: HWND, target: Target) -> Result<(), String> {
    let area = primary_monitor_in(target.parent)?;
    let frame = WS_POPUP.0
        | WS_CAPTION.0
        | WS_THICKFRAME.0
        | WS_SYSMENU.0
        | WS_MINIMIZEBOX.0
        | WS_MAXIMIZEBOX.0
        | WS_MINIMIZE.0
        | WS_MAXIMIZE.0
        | WS_VISIBLE.0;
    let edges =
        WS_EX_APPWINDOW.0 | WS_EX_WINDOWEDGE.0 | WS_EX_CLIENTEDGE.0 | WS_EX_DLGMODALFRAME.0;

    unsafe {
        // Hidden while it changes, which also takes it off the taskbar.
        let _ = ShowWindow(hwnd, SW_HIDE);

        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let style = (style & !(frame as isize)) | WS_CHILD.0 as isize;
        SetWindowLongPtrW(hwnd, GWL_STYLE, style);
        let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & !(edges as isize);
        if target.layered {
            ex_style |= WS_EX_LAYERED.0 as isize;
        }
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);

        SetParent(hwnd, Some(target.parent))
            .map_err(|e| format!("could not move the window to the desktop: {e}"))?;

        if target.layered {
            // Fails unless the program's manifest declares Windows 8 or later.
            SetLayeredWindowAttributes(hwnd, COLORREF(0), 255, LWA_ALPHA)
                .map_err(|e| format!("could not layer the window: {e}"))?;
        }

        SetWindowPos(
            hwnd,
            Some(target.below),
            area.left,
            area.top,
            area.right - area.left,
            area.bottom - area.top,
            SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
        )
        .map_err(|e| format!("could not place the window on the desktop: {e}"))
    }
}

/// Make the window top-level again with its old styles, size and position.
/// It is left shown and in the normal state; the caller restores the rest.
fn detach(old: &Saved) -> Result<(), String> {
    let hwnd = handle(old.hwnd);
    if !unsafe { IsWindow(Some(hwnd)) }.as_bool() {
        return Ok(());
    }
    unsafe {
        let _ = ShowWindow(hwnd, SW_HIDE);
        SetParent(hwnd, None)
            .map_err(|e| format!("could not take the window off the desktop: {e}"))?;
        SetWindowLongPtrW(hwnd, GWL_STYLE, old.style & !(WS_VISIBLE.0 as isize));
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, old.ex_style);
        SetWindowPos(
            hwnd,
            None,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        )
        .map_err(|e| format!("could not restore the window frame: {e}"))?;

        let mut placement = old.placement;
        placement.showCmd = SW_SHOWNORMAL.0 as u32;
        SetWindowPlacement(hwnd, &placement)
            .map_err(|e| format!("could not restore the window position: {e}"))?;

        // Clear what our window left painted on the desktop.
        let parent = handle(old.parent);
        if IsWindow(Some(parent)).as_bool() {
            let _ = RedrawWindow(
                Some(parent),
                None,
                None,
                RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN,
            );
        }
    }
    Ok(())
}
