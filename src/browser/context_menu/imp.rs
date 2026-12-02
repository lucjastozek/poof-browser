//! The WebView2 side of the page context menu: takes over the menu request and reports the pick.

use super::*;
use std::cell::RefCell;
use webview2_com::{ContextMenuRequestedEventHandler, Microsoft::Web::WebView2::Win32::*};
use windows::core::{Interface, BOOL, PWSTR};
use windows::Win32::Foundation::POINT;
use windows::Win32::System::Com::CoTaskMemFree;

/// The menu request that is waiting for an answer.
struct Open {
    args: ICoreWebView2ContextMenuRequestedEventArgs,
    deferral: ICoreWebView2Deferral,
    tab: String,
    token: String,
    link: String,
    image: String,
    text: String,
}

thread_local! {
    static OPEN: RefCell<Option<Open>> = const { RefCell::new(None) };
}

/// Completes the held-back request. A positive id runs that WebView2 command; anything else
/// just closes the menu (the request stays handled, so no native menu appears).
fn complete(open: &Open, id: i32) {
    unsafe {
        if id > 0 {
            let _ = open.args.SetSelectedCommandId(id);
        }
        let _ = open.deferral.Complete();
    }
}

/// Gives the waiting request its token. Returns false when there is none for `tab`.
pub(in crate::browser) fn arm(tab: &str, token: &str) -> bool {
    OPEN.with(|slot| match slot.borrow_mut().as_mut() {
        Some(open) if open.tab == tab && open.token.is_empty() => {
            open.token = token.to_string();
            true
        }
        _ => false,
    })
}

/// The page chose (`id` 0 = dismissed). Needs the token the menu was armed with.
pub(in crate::browser) fn finish(tab: &str, token: &str, id: i32) -> Option<Picked> {
    let open = OPEN.with(|slot| {
        let mut slot = slot.borrow_mut();
        match slot.as_ref() {
            Some(o) if o.tab == tab && !o.token.is_empty() && o.token == token => slot.take(),
            _ => None,
        }
    })?;
    complete(&open, id);
    Some(Picked {
        action: if id < 0 { id } else { 0 },
        link: open.link,
        image: open.image,
        text: open.text,
    })
}

/// Drops a menu that can no longer be shown (the tab went away, the script could not run).
pub(in crate::browser) fn cancel() {
    if let Some(open) = OPEN.with(|slot| slot.borrow_mut().take()) {
        complete(&open, 0);
    }
}

pub(in crate::browser) fn watch_context_menu(
    wv: &WebView,
    proxy: &EventLoopProxy<UserEvent>,
    tab: &str,
) {
    let proxy = proxy.clone();
    let tab = tab.to_string();
    unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else {
            return;
        };
        let Ok(core11) = core.cast::<ICoreWebView2_11>() else {
            log::warn!("WebView2 runtime lacks context menu support (ICoreWebView2_11)");
            return;
        };
        let handler = ContextMenuRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            // If anything fails before the request is taken over, WebView2 shows its own menu.
            if let Err(error) = take_over(&args, &proxy, &tab) {
                log::warn!("custom context menu unavailable, using the native one: {error}");
            }
            Ok(())
        }));
        let mut token = 0;
        if let Err(error) = core11.add_ContextMenuRequested(&handler, &mut token) {
            log::warn!("registering WebView2 context menu handler failed: {error}");
        }
    }
}

unsafe fn read(get: impl FnOnce(*mut PWSTR) -> windows::core::Result<()>) -> String {
    let mut value = PWSTR::null();
    if get(&mut value as *mut PWSTR).is_err() || value.is_null() {
        return String::new();
    }
    let text = value.to_string().unwrap_or_default();
    CoTaskMemFree(Some(value.0 as *const std::ffi::c_void));
    text
}

unsafe fn flag(get: impl FnOnce(*mut BOOL) -> windows::core::Result<()>) -> bool {
    let mut value = BOOL(0);
    get(&mut value as *mut BOOL).is_ok() && value.as_bool()
}

/// WebView2's entries as plain data for the page. `k`: s separator, i item, c check box,
/// r radio, x submenu.
unsafe fn describe(items: &ICoreWebView2ContextMenuItemCollection, depth: u8) -> Vec<Value> {
    let mut count = 0u32;
    let _ = items.Count(&mut count);
    let mut out = Vec::new();
    for index in 0..count {
        let Ok(item) = items.GetValueAtIndex(index) else {
            continue;
        };
        let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND;
        let _ = item.Kind(&mut kind);
        if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR {
            out.push(json!({ "k": "s" }));
            continue;
        }
        let label = read(|p| item.Label(p));
        let name = read(|p| item.Name(p)).to_lowercase();
        // Replaced by entries made here, or already covered by the browser (screenshot).
        if label.is_empty()
            || name.contains("newwindow")
            || name.contains("webcapture")
            || name.contains("share")
        {
            continue;
        }
        let mut id = 0i32;
        let _ = item.CommandId(&mut id);
        let mut enabled_flag = BOOL(1);
        let _ = item.IsEnabled(&mut enabled_flag);
        let enabled = enabled_flag.as_bool();
        let checked = flag(|p| item.IsChecked(p));
        let hint = read(|p| item.ShortcutKeyDescription(p));
        if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SUBMENU {
            let children = if depth < 1 {
                item.Children()
                    .map(|c| describe(&c, depth + 1))
                    .unwrap_or_default()
            } else {
                Vec::new()
            };
            out.push(json!({ "k": "x", "l": label, "c": children, "e": enabled }));
            continue;
        }
        let k = if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_CHECK_BOX {
            "c"
        } else if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_RADIO {
            "r"
        } else {
            "i"
        };
        out.push(json!({ "k": k, "i": id, "l": label, "h": hint, "e": enabled, "v": checked }));
    }
    out
}

unsafe fn take_over(
    args: &ICoreWebView2ContextMenuRequestedEventArgs,
    proxy: &EventLoopProxy<UserEvent>,
    tab: &str,
) -> windows::core::Result<()> {
    let target = args.ContextMenuTarget()?;
    let mut kind = COREWEBVIEW2_CONTEXT_MENU_TARGET_KIND_PAGE;
    let _ = target.Kind(&mut kind);
    let link = read(|p| target.LinkUri(p));
    let link = if ok_url(&link, URL_MAX, false) {
        link
    } else {
        String::new()
    };
    let image = if kind == COREWEBVIEW2_CONTEXT_MENU_TARGET_KIND_IMAGE {
        read(|p| target.SourceUri(p))
    } else {
        String::new()
    };
    let image = if ok_url(&image, URL_MAX, false) {
        image
    } else {
        String::new()
    };
    let editable = flag(|p| target.IsEditable(p));
    let text = if flag(|p| target.HasSelection(p)) && !editable {
        read(|p| target.SelectionText(p))
            .chars()
            .take(300)
            .collect::<String>()
    } else {
        String::new()
    };

    let mut entries: Vec<Value> = Vec::new();
    if !link.is_empty() {
        entries.push(json!({ "k": "i", "i": OPEN_LINK, "l": "Open link in new tab", "e": true }));
        entries.push(json!({ "k": "i", "i": COPY_LINK, "l": "Copy clean link", "e": true }));
    }
    if !image.is_empty() {
        entries.push(json!({ "k": "i", "i": OPEN_IMAGE, "l": "Open image in new tab", "e": true }));
    }
    let search = text.trim();
    if !search.is_empty() {
        let short: String = search.chars().take(24).collect();
        let dots = if search.chars().count() > 24 {
            "…"
        } else {
            ""
        };
        entries.push(
            json!({ "k": "i", "i": SEARCH, "l": format!("Search for “{short}{dots}”"), "e": true }),
        );
    }
    if !entries.is_empty() {
        entries.push(json!({ "k": "s" }));
    }
    entries.extend(describe(&args.MenuItems()?, 0));

    let mut at = POINT::default();
    let _ = args.Location(&mut at);
    let deferral = args.GetDeferral()?;
    let target = if !link.is_empty() { &link } else { &image };
    let body = json!({
        "t": "ctx_open", "tab": tab, "items": entries, "x": at.x, "y": at.y, "u": target,
    })
    .to_string();
    let open = Open {
        args: args.clone(),
        deferral,
        tab: tab.to_string(),
        token: String::new(),
        link,
        image,
        text,
    };
    // A menu still waiting (it was never shown, or the page ignored it) is closed first.
    if let Some(old) = OPEN.with(|slot| slot.borrow_mut().replace(open)) {
        complete(&old, 0);
    }
    // From here on the request is ours: no native menu unless the page's menu fails to show.
    args.SetHandled(true)?;
    if proxy
        .send_event(UserEvent::Page {
            tab: String::new(),
            body,
        })
        .is_err()
    {
        cancel();
    }
    Ok(())
}
