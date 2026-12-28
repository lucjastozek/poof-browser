//! Selectors written one way, so that the browser's spelling and the file's can be compared.

use super::super::css_edit::strip_comments;

/// `text` cut at `separator`, except inside brackets, parentheses and strings.
pub(super) fn split_top_level(text: &str, separator: char) -> Vec<String> {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut depth = 0usize;
    let mut quote: Option<char> = None;
    for c in text.chars() {
        if let Some(q) = quote {
            current.push(c);
            if c == q {
                quote = None;
            }
            continue;
        }
        match c {
            '"' | '\'' => {
                quote = Some(c);
                current.push(c);
            }
            '(' | '[' => {
                depth += 1;
                current.push(c);
            }
            ')' | ']' => {
                depth = depth.saturating_sub(1);
                current.push(c);
            }
            c if c == separator && depth == 0 => parts.push(std::mem::take(&mut current)),
            _ => current.push(c),
        }
    }
    parts.push(current);
    parts
}

/// `:global(.a)` and `:local(.a)` (CSS modules) as just `.a`.
fn unwrap_modifiers(selector: &str) -> String {
    let mut out = selector.to_string();
    for open in [":global(", ":local("] {
        while let Some(at) = out.find(open) {
            let inner = at + open.len();
            let mut depth = 1usize;
            let mut end = None;
            for (i, c) in out[inner..].char_indices() {
                match c {
                    '(' => depth += 1,
                    ')' => {
                        depth -= 1;
                        if depth == 0 {
                            end = Some(inner + i);
                            break;
                        }
                    }
                    _ => {}
                }
            }
            let Some(end) = end else {
                break;
            };
            let text = out[inner..end].to_string();
            out.replace_range(at..=end, &text);
        }
    }
    out.replace(":global ", "").replace(":local ", "")
}

/// A selector in one spelling, so the browser's and the file's can be compared.
pub(super) fn normalize_selector(selector: &str) -> String {
    let cleaned = unwrap_modifiers(&strip_comments(selector));
    let mut out = String::with_capacity(cleaned.len() + 8);
    let mut depth = 0usize;
    let mut quote: Option<char> = None;
    for c in cleaned.chars() {
        if let Some(q) = quote {
            out.push(c);
            if c == q {
                quote = None;
            }
            continue;
        }
        match c {
            '"' | '\'' => {
                quote = Some(c);
                out.push(c);
            }
            '(' | '[' => {
                depth += 1;
                out.push(c);
            }
            ')' | ']' => {
                depth = depth.saturating_sub(1);
                out.push(c);
            }
            '>' | '+' | '~' if depth == 0 => {
                out.push(' ');
                out.push(c);
                out.push(' ');
            }
            _ => out.push(c),
        }
    }
    let mut text = out.split_whitespace().collect::<Vec<_>>().join(" ");
    for name in ["before", "after", "first-line", "first-letter"] {
        text = text.replace(&format!("::{name}"), &format!(":{name}"));
        text = text.replace(&format!(":{name}"), &format!("::{name}"));
    }
    text
}

/// The full selectors of a rule written as `prelude` inside rules with the selectors `parents`:
/// `&` stands for the parent (`&__title`, `&:hover`, `.dark &`), anything else is a descendant.
pub(super) fn resolve(prelude: &str, parents: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for part in split_top_level(prelude, ',') {
        let child = part.trim();
        if child.is_empty() {
            continue;
        }
        if parents.is_empty() {
            out.push(normalize_selector(child));
            continue;
        }
        for parent in parents {
            let joined = if child.contains('&') {
                child.replace('&', parent)
            } else {
                format!("{parent} {child}")
            };
            out.push(normalize_selector(&joined));
        }
    }
    out
}
