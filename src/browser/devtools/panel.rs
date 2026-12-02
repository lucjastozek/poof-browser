//! The panel's own page (`ui/devtools/`): its HTML, and the messages it sends back.

use super::*;

const INDEX: &str = include_str!("../../../ui/devtools/index.html");

const STYLES: &[&str] = &[
    include_str!("../../../ui/styles/foundation/theme.css"),
    include_str!("../../../ui/devtools/devtools.css"),
    include_str!("../../../ui/devtools/devtools-elements.css"),
    include_str!("../../../ui/devtools/devtools-console.css"),
];

/// Order matters: `dt-app.js` starts everything, so it comes last.
const SCRIPTS: &[&str] = &[
    include_str!(concat!(env!("OUT_DIR"), "/devtools-icons.js")),
    include_str!("../../../ui/devtools/js/dt-core.js"),
    include_str!("../../../ui/devtools/js/dt-values.js"),
    include_str!("../../../ui/devtools/js/dt-console.js"),
    include_str!("../../../ui/devtools/js/dt-console-input.js"),
    include_str!("../../../ui/devtools/js/dt-dom-model.js"),
    include_str!("../../../ui/devtools/js/dt-elements.js"),
    include_str!("../../../ui/devtools/js/dt-elements-tools.js"),
    include_str!("../../../ui/devtools/js/dt-styles-rules.js"),
    include_str!("../../../ui/devtools/js/dt-styles.js"),
    include_str!("../../../ui/devtools/js/dt-scrollbars.js"),
    include_str!("../../../ui/devtools/js/dt-app.js"),
];

/// The panel as one self-contained HTML page.
pub(super) fn panel_html() -> String {
    INDEX
        .replace("/*STYLES*/", &STYLES.join("\n"))
        .replace("/*SCRIPTS*/", &SCRIPTS.join("\n;\n"))
}

/// Longest message the panel may send (a protocol call with a long expression or HTML).
pub(super) const PANEL_MESSAGE_MAX: usize = 1 << 20;

/// What the panel page tells native code.
#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub(super) enum PanelMessage {
    /// The page has loaded and will start talking to the inspected page.
    Ready,
    /// A DevTools protocol call; the answer goes back with the same `id`.
    Cdp {
        id: u64,
        method: String,
        #[serde(default)]
        params: Value,
    },
    /// A source file (1-based line and column) to open in the editor.
    Open {
        u: String,
        #[serde(default)]
        l: u32,
        #[serde(default)]
        c: u32,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_is_complete_and_starts_last() {
        let html = panel_html();
        assert!(!html.contains("/*STYLES*/") && !html.contains("/*SCRIPTS*/"));
        for part in STYLES.iter().chain(SCRIPTS) {
            assert!(!part.contains("</script") && !part.contains("</style"));
        }
        assert!(SCRIPTS.last().unwrap().contains("const DT = "));
        assert!(
            html.len() < 1_500_000,
            "WebView2 limits an inline page to 2 MB"
        );
    }

    #[test]
    fn page_text_is_never_put_on_screen_as_html() {
        for script in SCRIPTS {
            assert!(!script.contains("innerHTML"), "innerHTML in the panel");
            assert!(!script.contains("insertAdjacentHTML"));
            assert!(!script.contains("document.write"));
        }
    }

    #[test]
    fn panel_messages_parse() {
        let call: PanelMessage = serde_json::from_str(
            r#"{"t":"cdp","id":3,"method":"DOM.getDocument","params":{"depth":2}}"#,
        )
        .unwrap();
        assert!(matches!(call, PanelMessage::Cdp { id: 3, .. }));
        let open: PanelMessage =
            serde_json::from_str(r#"{"t":"open","u":"http://localhost/a.js","l":4,"c":2}"#)
                .unwrap();
        assert!(matches!(open, PanelMessage::Open { l: 4, c: 2, .. }));
        assert!(serde_json::from_str::<PanelMessage>(r#"{"t":"nope"}"#).is_err());
    }
}
