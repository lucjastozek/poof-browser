//! Entry point: builds the window and runs the event loop. Behaviour lives in `browser/`.

#![cfg_attr(all(not(debug_assertions), windows), windows_subsystem = "windows")]

mod app_icon;
mod browser;
mod default_browser;
mod events;
mod extensions;
mod gesture;
mod import;
mod instance;
mod live;
mod passwords;
mod pip;
mod state;
mod updater;

pub use events::UserEvent;

use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, StartCause, WindowEvent},
    event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopWindowTarget},
    window::{Window, WindowBuilder},
};

const MAINTENANCE_EVERY: Duration = Duration::from_secs(60);

/// Writes this run's log to `startup.log` in the data folder (replaced on every launch). A Windows
/// build has no console, so without this a failure at startup or a shutdown leaves no trace.
fn start_log(root: &Path) {
    let logger =
        || env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info"));
    match std::fs::File::create(root.join("startup.log")) {
        Ok(file) => logger()
            .target(env_logger::Target::Pipe(Box::new(file)))
            .init(),
        Err(error) => {
            eprintln!("could not create startup.log: {error}");
            logger().init();
        }
    }
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log::error!("panic: {info}");
        default_hook(info);
    }));
}

fn build_window(event_loop: &EventLoop<UserEvent>) -> anyhow::Result<Window> {
    let builder = WindowBuilder::new()
        .with_title("poof")
        .with_decorations(false)
        .with_window_icon(app_icon::window_icon())
        .with_inner_size(LogicalSize::new(1280.0, 800.0));
    #[cfg(windows)]
    let builder = {
        use tao::platform::windows::WindowBuilderExtWindows;
        builder.with_taskbar_icon(app_icon::taskbar_icon())
    };
    match builder.build(event_loop) {
        Ok(window) => {
            log::info!("startup: window made");
            Ok(window)
        }
        Err(error) => {
            log::error!("startup: the window could not be made: {error}");
            Err(error.into())
        }
    }
}

fn create_browser(
    window: Window,
    event_loop: &EventLoop<UserEvent>,
    root: PathBuf,
) -> anyhow::Result<browser::Browser> {
    match browser::Browser::new(window, event_loop.create_proxy(), root) {
        Ok(browser) => {
            log::info!("startup: browser made");
            Ok(browser)
        }
        Err(error) => {
            log::error!("startup: the browser could not start: {error:#}");
            Err(error)
        }
    }
}

fn log_main_window_event(browser: &browser::Browser, event: &Event<UserEvent>) {
    let Event::WindowEvent {
        window_id,
        event: window_event,
        ..
    } = event
    else {
        return;
    };
    if !browser.is_main_window(*window_id) {
        return;
    }
    if let WindowEvent::Destroyed | WindowEvent::Focused(_) | WindowEvent::CloseRequested =
        window_event
    {
        log::info!("main window event: {window_event:?}");
    }
}

/// Handles one event. Returns true when the browser must exit.
fn handle_event(
    browser: &mut browser::Browser,
    event: Event<UserEvent>,
    target: &EventLoopWindowTarget<UserEvent>,
    next_maintenance: &mut Instant,
) -> bool {
    match event {
        Event::NewEvents(StartCause::ResumeTimeReached { .. }) => {
            run_due_work(browser, next_maintenance)
        }
        Event::WindowEvent {
            window_id, event, ..
        } if !browser.is_main_window(window_id) => browser.on_popup_window_event(window_id, &event),
        Event::WindowEvent {
            window_id,
            event: WindowEvent::Focused(true),
            ..
        } if browser.is_main_window(window_id) => {
            browser.on_main_focus();
            browser.end_app_pip();
        }
        Event::WindowEvent {
            window_id,
            event: WindowEvent::Focused(false),
            ..
        } if browser.is_main_window(window_id) => browser.on_main_blur(),
        Event::WindowEvent {
            event: WindowEvent::Resized(_),
            ..
        } => browser.relayout(),
        Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } => {
            log::info!("exit: CloseRequested reached the main loop; shutting down");
            browser.shutdown();
            return true;
        }
        Event::UserEvent(ev) => return handle_user_event(browser, ev, target),
        _ => {}
    }
    false
}

/// Handles an event from a webview or a background thread. Returns true when the browser must exit.
fn handle_user_event(
    browser: &mut browser::Browser,
    event: UserEvent,
    target: &EventLoopWindowTarget<UserEvent>,
) -> bool {
    match event {
        UserEvent::CloseWindow => {
            log::info!("exit: a page or the sidebar asked to close the window; shutting down");
            browser.shutdown();
            true
        }
        UserEvent::Popup(request) => {
            browser.open_popup_window(request, target);
            false
        }
        UserEvent::OpenMini { url } => {
            browser.open_mini_window(&url, target);
            false
        }
        other => {
            browser.on_user_event(other);
            false
        }
    }
}

fn run_due_work(browser: &mut browser::Browser, next_maintenance: &mut Instant) {
    browser.flush_save();
    if Instant::now() >= *next_maintenance {
        browser.cleanup_expired_tabs();
        browser.refresh_due_live_folders();
        *next_maintenance = Instant::now() + MAINTENANCE_EVERY;
    }
}

fn main() -> anyhow::Result<()> {
    let root = browser::prepare_data_dir()?;
    start_log(&root);
    log::info!(
        "startup: poof {} launched from {:?}",
        env!("CARGO_PKG_VERSION"),
        std::env::current_exe().ok()
    );

    // A link or file this launch was asked to open goes to the browser that is already
    // running, if there is one; this process then exits before it creates a window.
    let target = instance::startup_target();
    let listener = match instance::claim(&root, target.as_deref()) {
        instance::Claim::Forwarded => {
            log::info!("startup: another poof holds the single-instance lock; this launch is handed over and exits");
            return Ok(());
        }
        instance::Claim::Primary(listener) => listener,
    };
    log::info!("startup: this process is the running browser");

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let window = build_window(&event_loop)?;
    let mut browser = create_browser(window, &event_loop, root)?;
    if let Some(listener) = listener {
        listener.spawn(event_loop.create_proxy());
    }
    if let Some(url) = target {
        browser.open_external(&url);
    }
    default_browser::spawn_refresh();
    browser.start_dev_services();

    let mut next_maintenance = Instant::now() + MAINTENANCE_EVERY;
    event_loop.run(move |event, target, flow| {
        log_main_window_event(&browser, &event);
        if handle_event(&mut browser, event, target, &mut next_maintenance) {
            *flow = ControlFlow::Exit;
            return;
        }
        // Sleep until the next maintenance pass, or sooner if a deferred sidebar update or save is
        // waiting to be flushed. The loop is otherwise fully idle (no timers, no polling).
        let deadline = match browser.flush_delay() {
            Some(delay) => next_maintenance.min(Instant::now() + delay),
            None => next_maintenance,
        };
        *flow = ControlFlow::WaitUntil(deadline);
    });
}
