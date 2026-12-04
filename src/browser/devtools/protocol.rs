//! What the DevTools panel may ask of the page, and how the page's protocol events reach the
//! panel without flooding it.

use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    Mutex,
};

/// Protocol methods the panel may call. The panel shows content from the page, so it gets what an
/// inspector needs and nothing else (no navigation, storage or browser control). From the
/// network it gets the read-only request log (and the cache switch) for the Network tab: no
/// cookies, no extra headers, no request interception, no throttling.
const ALLOWED_METHODS: &[&str] = &[
    "DOM.enable",
    "DOM.disable",
    "DOM.getDocument",
    "DOM.requestChildNodes",
    "DOM.requestNode",
    "DOM.pushNodesByBackendIdsToFrontend",
    "DOM.setAttributeValue",
    "DOM.setAttributesAsText",
    "DOM.removeAttribute",
    "DOM.removeNode",
    "DOM.setNodeValue",
    "DOM.getOuterHTML",
    "DOM.setOuterHTML",
    "DOM.getBoxModel",
    "DOM.scrollIntoViewIfNeeded",
    "DOM.setInspectedNode",
    "DOM.performSearch",
    "DOM.getSearchResults",
    "DOM.discardSearchResults",
    "DOM.undo",
    "DOM.redo",
    "DOM.markUndoableState",
    "CSS.enable",
    "CSS.disable",
    "CSS.getMatchedStylesForNode",
    "CSS.getComputedStyleForNode",
    "CSS.setStyleTexts",
    "CSS.forcePseudoState",
    "Overlay.enable",
    "Overlay.disable",
    "Overlay.highlightNode",
    "Overlay.hideHighlight",
    "Overlay.setInspectMode",
    "Runtime.enable",
    "Runtime.disable",
    "Runtime.evaluate",
    "Runtime.callFunctionOn",
    "Runtime.getProperties",
    "Runtime.releaseObjectGroup",
    "Runtime.globalLexicalScopeNames",
    "Log.enable",
    "Log.disable",
    "Network.enable",
    "Network.disable",
    "Network.getResponseBody",
    "Network.setCacheDisabled",
];

/// Calls made when the panel closes, so the page stops tracking what nobody looks at.
pub(super) const DISABLE_ON_CLOSE: &[&str] = &[
    "Overlay.hideHighlight",
    "CSS.disable",
    "DOM.disable",
    "Overlay.disable",
    "Log.disable",
    "Runtime.disable",
    "Network.disable",
];

/// Protocol events forwarded to the panel; the browser subscribes to exactly these.
pub(super) const EVENTS: &[&str] = &[
    "DOM.documentUpdated",
    "DOM.setChildNodes",
    "DOM.childNodeInserted",
    "DOM.childNodeRemoved",
    "DOM.childNodeCountUpdated",
    "DOM.attributeModified",
    "DOM.attributeRemoved",
    "DOM.characterDataModified",
    "DOM.inlineStyleInvalidated",
    "DOM.shadowRootPushed",
    "DOM.shadowRootPopped",
    "DOM.pseudoElementAdded",
    "DOM.pseudoElementRemoved",
    "CSS.styleSheetAdded",
    "CSS.styleSheetRemoved",
    "CSS.styleSheetChanged",
    "Overlay.inspectNodeRequested",
    "Runtime.consoleAPICalled",
    "Runtime.exceptionThrown",
    "Runtime.executionContextsCleared",
    "Log.entryAdded",
    "Network.requestWillBeSent",
    "Network.responseReceived",
    "Network.loadingFinished",
    "Network.loadingFailed",
    "Network.requestServedFromCache",
];

/// Most events held for the panel at once. Past this only console output and network events are
/// dropped (a page that logs or fetches in a loop), never the DOM events the Elements tree
/// depends on.
const QUEUE_MAX: usize = 10_000;

/// The reply the panel gets when a call cannot be made.
pub(super) fn error_reply(message: &str) -> String {
    serde_json::json!({ "error": { "message": message } }).to_string()
}

pub(super) fn is_allowed(method: &str) -> bool {
    ALLOWED_METHODS.contains(&method)
}

/// Events a page can produce in any number, which may be dropped when the queue is full.
fn is_droppable(name: &str) -> bool {
    matches!(name, "Runtime.consoleAPICalled" | "Log.entryAdded") || name.starts_with("Network.")
}

/// Events from the page, waiting for the panel. The page's event handlers fill it; the browser
/// empties it in one go, so a burst reaches the panel as one message.
#[derive(Default)]
pub(in crate::browser) struct DevToolsQueue {
    items: Mutex<Vec<(String, String)>>,
    waiting: AtomicBool,
    dropped: AtomicUsize,
}

impl DevToolsQueue {
    /// Adds an event. Returns true when the browser has to be told there is something to send,
    /// that is for the first event since the last `take`.
    pub(super) fn push(&self, name: &str, params: String) -> bool {
        let Ok(mut items) = self.items.lock() else {
            return false;
        };
        if items.len() >= QUEUE_MAX && is_droppable(name) {
            self.dropped.fetch_add(1, Ordering::Relaxed);
        } else {
            items.push((name.to_string(), params));
        }
        !self.waiting.swap(true, Ordering::AcqRel)
    }

    /// Everything queued so far, oldest first.
    pub(super) fn take(&self) -> Vec<(String, String)> {
        self.waiting.store(false, Ordering::Release);
        let mut batch = self
            .items
            .lock()
            .map(|mut items| std::mem::take(&mut *items))
            .unwrap_or_default();
        let dropped = self.dropped.swap(0, Ordering::Relaxed);
        if dropped > 0 {
            batch.push(("Poof.dropped".to_string(), format!(r#"{{"n":{dropped}}}"#)));
        }
        batch
    }

    pub(super) fn clear(&self) {
        let _ = self.take();
    }
}

/// The script that hands a batch of events to the panel (`[[name, params], ...]`).
pub(super) fn events_script(batch: &[(String, String)]) -> String {
    let entries: Vec<String> = batch
        .iter()
        .map(|(name, params)| {
            let params = if params.trim_start().starts_with('{') {
                params.as_str()
            } else {
                "{}"
            };
            format!("[{},{params}]", serde_json::Value::from(name.as_str()))
        })
        .collect();
    format!("window.__cdp&&window.__cdp.events([{}])", entries.join(","))
}

/// The script that hands one answer to the panel.
pub(super) fn reply_script(id: u64, reply: &str) -> String {
    let reply = if reply.trim_start().starts_with('{') {
        reply.to_string()
    } else {
        error_reply("The page sent an unreadable answer")
    };
    format!("window.__cdp&&window.__cdp.reply({id},{reply})")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_inspector_methods_are_allowed() {
        assert!(is_allowed("DOM.getDocument"));
        assert!(is_allowed("Runtime.evaluate"));
        assert!(is_allowed("Network.getResponseBody"));
        for method in [
            "Page.navigate",
            "Network.getCookies",
            "Network.getAllCookies",
            "Network.setExtraHTTPHeaders",
            "Network.emulateNetworkConditions",
            "Network.setRequestInterception",
            "Network.deleteCookies",
            "Network.clearBrowserCookies",
            "Storage.clearDataForOrigin",
            "Browser.close",
            "Target.createTarget",
            "Fetch.enable",
            "DOM.setFileInputFiles",
            "Runtime.runScript ",
            "",
        ] {
            assert!(!is_allowed(method), "{method}");
        }
    }

    #[test]
    fn every_method_and_event_is_in_a_known_domain() {
        for name in ALLOWED_METHODS.iter().chain(EVENTS) {
            let domain = name.split('.').next().unwrap();
            assert!(
                ["DOM", "CSS", "Overlay", "Runtime", "Log", "Network"].contains(&domain),
                "{name}"
            );
        }
        for method in DISABLE_ON_CLOSE {
            assert!(is_allowed(method), "{method}");
        }
    }

    #[test]
    fn the_first_event_asks_for_a_flush_and_later_ones_do_not() {
        let queue = DevToolsQueue::default();
        assert!(queue.push("DOM.documentUpdated", "{}".into()));
        assert!(!queue.push("DOM.documentUpdated", "{}".into()));
        assert_eq!(queue.take().len(), 2);
        assert!(queue.push("DOM.documentUpdated", "{}".into()));
    }

    #[test]
    fn a_log_flood_is_cut_but_dom_events_never_are() {
        let queue = DevToolsQueue::default();
        for _ in 0..QUEUE_MAX {
            queue.push("DOM.attributeModified", "{}".into());
        }
        for _ in 0..50 {
            queue.push("Runtime.consoleAPICalled", "{}".into());
        }
        queue.push("DOM.childNodeRemoved", "{}".into());
        let batch = queue.take();
        assert_eq!(batch.len(), QUEUE_MAX + 1 + 1);
        let (name, params) = batch.last().unwrap();
        assert_eq!(name, "Poof.dropped");
        assert_eq!(params, r#"{"n":50}"#);
    }

    #[test]
    fn a_network_flood_is_cut_too_and_no_event_carries_cookies() {
        let queue = DevToolsQueue::default();
        for _ in 0..QUEUE_MAX {
            queue.push("DOM.attributeModified", "{}".into());
        }
        for _ in 0..30 {
            queue.push("Network.requestWillBeSent", "{}".into());
        }
        let batch = queue.take();
        assert_eq!(batch.len(), QUEUE_MAX + 1);
        assert_eq!(batch.last().unwrap().1, r#"{"n":30}"#);
        // The extra-info events carry cookie and authorization headers: never forwarded.
        assert!(EVENTS.iter().all(|name| !name.contains("ExtraInfo")));
    }

    #[test]
    fn scripts_carry_json_and_refuse_anything_else() {
        let batch = vec![
            ("Log.entryAdded".to_string(), r#"{"entry":{}}"#.to_string()),
            ("Log.entryAdded".to_string(), "alert(1)".to_string()),
        ];
        assert_eq!(
            events_script(&batch),
            r#"window.__cdp&&window.__cdp.events([["Log.entryAdded",{"entry":{}}],["Log.entryAdded",{}]])"#
        );
        assert_eq!(
            reply_script(7, r#"{"a":1}"#),
            r#"window.__cdp&&window.__cdp.reply(7,{"a":1})"#
        );
        assert!(reply_script(7, "alert(1)").contains(r#""error""#));
        assert!(!reply_script(7, "alert(1)").contains("alert"));
    }
}
