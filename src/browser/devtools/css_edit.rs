//! Editing CSS text for the Design tab: changes one rule's declarations in the file's own style.
//! Pure text in, text out.

use super::css_rules::{blocks_for, Block};
use super::source::RuleEdit;
use std::path::Path;

const PROPS_MAX: usize = 24;
const VALUE_MAX: usize = 200;
const EXTENSIONS: &[&str] = &[
    "css", "scss", "sass", "less", "vue", "svelte", "astro", "html",
];

fn valid_prop(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 40
        && name.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
}

pub(super) fn valid_value(value: &str) -> bool {
    let v = value.trim();
    let lower = v.to_ascii_lowercase();
    !v.is_empty()
        && v.chars().count() <= VALUE_MAX
        && !v
            .chars()
            .any(|c| c.is_control() || matches!(c, ';' | '{' | '}' | '<' | '>' | '\\'))
        && !v.contains("/*")
        && !lower.contains("url(")
        && !lower.contains("expression(")
        && !lower.contains("@import")
}

pub(super) fn valid_props(props: &[(String, String)]) -> bool {
    !props.is_empty()
        && props.len() <= PROPS_MAX
        && props.iter().all(|(n, v)| valid_prop(n) && valid_value(v))
}

pub(super) fn strip_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("/*") {
        out.push_str(&rest[..start]);
        rest = match rest[start + 2..].find("*/") {
            Some(end) => &rest[start + 2 + end + 2..],
            None => "",
        };
    }
    out.push_str(rest);
    out
}

/// Index just after the string or comment that starts at `i`, or `i` when none does.
pub(super) fn skip_quoted(bytes: &[u8], i: usize, line_comments: bool) -> usize {
    let n = bytes.len();
    match bytes[i] {
        b'/' if bytes.get(i + 1) == Some(&b'*') => {
            let mut j = i + 2;
            while j + 1 < n && !(bytes[j] == b'*' && bytes[j + 1] == b'/') {
                j += 1;
            }
            (j + 2).min(n)
        }
        b'/' if line_comments && bytes.get(i + 1) == Some(&b'/') => {
            let mut j = i + 2;
            while j < n && bytes[j] != b'\n' {
                j += 1;
            }
            j
        }
        quote @ (b'"' | b'\'') => {
            let mut j = i + 1;
            while j < n && bytes[j] != quote {
                if bytes[j] == b'\\' {
                    j += 1;
                }
                j += 1;
            }
            (j + 1).min(n)
        }
        _ => i,
    }
}

/// One `name: value` inside a rule: the byte range without the `;` and surrounding blanks.
struct Decl {
    start: usize,
    end: usize,
    name: String,
}

fn declaration(body: &str, start: usize, end: usize) -> Option<Decl> {
    let segment = &body[start..end];
    let trimmed = segment.trim();
    if trimmed.contains('{') {
        return None;
    }
    let colon = trimmed.find(':')?;
    let name = strip_comments(&trimmed[..colon])
        .trim()
        .to_ascii_lowercase();
    if name.is_empty() || name.contains(char::is_whitespace) {
        return None;
    }
    let lead = segment.len() - segment.trim_start().len();
    Some(Decl {
        start: start + lead,
        end: start + lead + trimmed.len(),
        name,
    })
}

/// The declarations of a rule body (not those of rules nested in it).
fn declarations(body: &str, line_comments: bool) -> Vec<Decl> {
    let bytes = body.as_bytes();
    let mut out = Vec::new();
    let (mut start, mut parens, mut braces) = (0usize, 0usize, 0usize);
    let mut i = 0;
    while i < bytes.len() {
        let next = skip_quoted(bytes, i, line_comments);
        if next != i {
            i = next;
            continue;
        }
        match bytes[i] {
            b'(' => parens += 1,
            b')' => parens = parens.saturating_sub(1),
            b'{' => braces += 1,
            b'}' => {
                braces = braces.saturating_sub(1);
                if braces == 0 {
                    start = i + 1;
                }
            }
            b';' if parens == 0 && braces == 0 => {
                if let Some(decl) = declaration(body, start, i) {
                    out.push(decl);
                }
                start = i + 1;
            }
            _ => {}
        }
        i += 1;
    }
    if let Some(decl) = declaration(body, start, bytes.len()) {
        out.push(decl);
    }
    out
}

/// The whitespace in front of `pos` on its line, or two spaces if something else is there.
fn line_indent(body: &str, pos: usize) -> String {
    let line_start = body[..pos].rfind('\n').map_or(0, |p| p + 1);
    let lead = &body[line_start..pos];
    if lead.chars().all(char::is_whitespace) {
        lead.to_string()
    } else {
        "  ".to_string()
    }
}

/// A rule body with `props` set: existing declarations are changed in place (the last one wins,
/// `!important` is kept), new ones are added right after the last declaration, in the file's own
/// style (before any nested rules: that is where Sass wants them).
fn edit_body(body: &str, props: &[(String, String)], line_comments: bool, nl: &str) -> String {
    let decls = declarations(body, line_comments);
    let mut edits: Vec<(usize, usize, String)> = Vec::new();
    let mut added: Vec<(String, String)> = Vec::new();
    for (name, value) in props {
        match decls.iter().rev().find(|d| d.name == *name) {
            Some(decl) => {
                let segment = &body[decl.start..decl.end];
                let colon = segment.find(':').unwrap_or(0);
                let was_important = segment[colon + 1..]
                    .trim_end()
                    .to_ascii_lowercase()
                    .ends_with("!important");
                let keep = was_important && !value.to_ascii_lowercase().contains("!important");
                let text = format!(
                    "{} {}{}",
                    &segment[..=colon],
                    value.trim(),
                    if keep { " !important" } else { "" }
                );
                edits.push((decl.start, decl.end, text));
            }
            None => added.push((name.clone(), value.trim().to_string())),
        }
    }
    if !added.is_empty() {
        edits.push(insertion(body, &decls, &added, nl));
    }
    edits.sort_by_key(|e| std::cmp::Reverse(e.0));
    let mut out = body.to_string();
    for (start, end, text) in edits {
        out.replace_range(start..end, &text);
    }
    out
}

/// Where, and what, to insert for declarations a rule does not have yet.
fn insertion(
    body: &str,
    decls: &[Decl],
    added: &[(String, String)],
    nl: &str,
) -> (usize, usize, String) {
    let multiline = body.contains('\n');
    let lines = |indent: &str| -> String {
        added
            .iter()
            .map(|(n, v)| {
                if multiline {
                    format!("{nl}{indent}{n}: {v};")
                } else {
                    format!(" {n}: {v};")
                }
            })
            .collect()
    };
    if let (Some(first), Some(last)) = (decls.first(), decls.last()) {
        let indent = line_indent(body, first.start);
        let rest = &body[last.end..];
        let gap = rest.len() - rest.trim_start().len();
        return if rest.trim_start().starts_with(';') {
            let at = last.end + gap + 1;
            (at, at, lines(&indent))
        } else {
            (last.end, last.end, format!(";{}", lines(&indent)))
        };
    }
    let first = body.find(|c: char| !c.is_whitespace());
    let indent = match first {
        Some(at) if multiline => line_indent(body, at),
        _ => "  ".to_string(),
    };
    if multiline {
        (0, 0, lines(&indent))
    } else {
        (0, 0, format!("{} ", lines(&indent)))
    }
}

pub(super) fn uses_line_comments(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("scss" | "sass" | "less")
    )
}

pub(super) fn allowed_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// `text` with the rule changed, whether the match was certain (one matching selector overall,
/// or on the line the page reported), and the file's own spelling of the selector when it differs.
/// A rule inside a condition (`@media`...) is told apart from the same selector outside one.
pub(super) fn apply_rule(
    text: &str,
    rule: &RuleEdit,
    line_comments: bool,
) -> Option<(String, bool, Option<String>)> {
    let (all, mapped) = blocks_for(text, &rule.selector, line_comments);
    let same: Vec<&Block> = all.iter().filter(|b| b.media == rule.media).collect();
    let pool: Vec<&Block> = if same.is_empty() {
        all.iter().collect()
    } else {
        same
    };
    let wanted = rule.line as usize;
    let best = *pool.iter().min_by_key(|b| b.line.abs_diff(wanted))?;
    let sure = all.len() == 1 || best.line.abs_diff(wanted) <= 1;
    let nl = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let body = edit_body(&text[best.open..best.close], &rule.props, line_comments, nl);
    let mut out = String::with_capacity(text.len() + 64);
    out.push_str(&text[..best.open]);
    out.push_str(&body);
    out.push_str(&text[best.close..]);
    Some((out, sure, mapped))
}

#[cfg(test)]
mod tests;
