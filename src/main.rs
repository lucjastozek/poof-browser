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

use std::time::{Duration, Instant};
use tao::{
    dpi::LogicalSize,
    event::{Event, StartCause, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};

const MAINTENANCE_EVERY: Duration = Duration::from_secs(60);

fn main() -> anyhow::Result<()> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    // A link or file this launch was asked to open goes to the browser that is already
    // running, if there is one; this process then exits before it creates a window.
    let root = browser::prepare_data_dir()?;
    let target = instance::startup_target();
    let listener = match instance::claim(&root, target.as_deref()) {
        instance::Claim::Forwarded => return Ok(()),
        instance::Claim::Primary(listener) => listener,
    };

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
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
    let window = builder.build(&event_loop)?;

    let mut browser = browser::Browser::new(window, event_loop.create_proxy(), root)?;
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
        match event {
            // The card's own window first: the rules below would take its close for the whole app.
            Event::WindowEvent {
                window_id, event, ..
            } if browser.is_pip_window(window_id) => browser.on_pip_window_event(&event),
            Event::NewEvents(StartCause::ResumeTimeReached { .. }) => {
                browser.flush_save();
                if Instant::now() >= next_maintenance {
                    browser.cleanup_expired_tabs();
                    browser.refresh_due_live_folders();
                    next_maintenance = Instant::now() + MAINTENANCE_EVERY;
                }
            }
            Event::WindowEvent {
                window_id, event, ..
            } if !browser.is_main_window(window_id) => {
                browser.on_popup_window_event(window_id, &event)
            }
            Event::WindowEvent {
                window_id,
                event: WindowEvent::Focused(true),
                ..
            } if browser.is_main_window(window_id) => browser.on_main_focus(),
            Event::WindowEvent {
                event: WindowEvent::Resized(_),
                ..
            } => browser.relayout(),
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                browser.shutdown();
                *flow = ControlFlow::Exit;
                return;
            }
            Event::UserEvent(UserEvent::CloseWindow) => {
                browser.shutdown();
                *flow = ControlFlow::Exit;
                return;
            }
            Event::UserEvent(UserEvent::Popup(request)) => {
                browser.open_popup_window(request, target)
            }
            Event::UserEvent(UserEvent::OpenMini { url }) => browser.open_mini_window(&url, target),
            Event::UserEvent(UserEvent::PipWindow) => browser.open_pip_window(target),
            Event::UserEvent(ev) => browser.on_user_event(ev),
            _ => {}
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
