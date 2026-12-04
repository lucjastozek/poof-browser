//! Reading and editing CSS text for the Design tab: finding a rule, changing its declarations in
//! the file's own style, and showing the result as a diff. Pure text in, text out.

use super::css_rules::{blocks_for, Block};
use super::source::RuleEdit;
use std::path::Path;

const PROPS_MAX: usize = 24;
const VALUE_MAX: usize = 200;
const DIFF_LINES_MAX: usize = 300;
const EXTENSIONS: &[&str] = &[
    "css", "scss", "sass", "less", "vue", "svelte", "astro", "html",
];

// ---- checking what the panel sends -------------------------------------------------------------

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

// ---- reading and editing CSS -------------------------------------------------------------------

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
    edits.sort_by(|a, b| b.0.cmp(&a.0));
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

/// What changed between two texts, as one unified-diff hunk with three lines of context.
pub(super) fn unified_diff(old: &str, new: &str) -> String {
    let a: Vec<&str> = old.lines().collect();
    let b: Vec<&str> = new.lines().collect();
    let mut prefix = 0;
    while prefix < a.len() && prefix < b.len() && a[prefix] == b[prefix] {
        prefix += 1;
    }
    let mut suffix = 0;
    while suffix < a.len() - prefix
        && suffix < b.len() - prefix
        && a[a.len() - 1 - suffix] == b[b.len() - 1 - suffix]
    {
        suffix += 1;
    }
    let start = prefix.saturating_sub(3);
    let a_end = (a.len() - suffix + 3).min(a.len());
    let b_end = (b.len() - suffix + 3).min(b.len());
    let mut lines = vec![format!(
        "@@ -{},{} +{},{} @@",
        start + 1,
        a_end - start,
        start + 1,
        b_end - start
    )];
    lines.extend(a[start..prefix].iter().map(|l| format!(" {l}")));
    lines.extend(a[prefix..a.len() - suffix].iter().map(|l| format!("-{l}")));
    lines.extend(b[prefix..b.len() - suffix].iter().map(|l| format!("+{l}")));
    lines.extend(a[a.len() - suffix..a_end].iter().map(|l| format!(" {l}")));
    if lines.len() > DIFF_LINES_MAX {
        lines.truncate(DIFF_LINES_MAX);
        lines.push("… (the rest of the diff is not shown)".to_string());
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::super::css_rules::{find_blocks, unscramble, RuleIndex};
    use super::*;

    fn rule(selector: &str, props: &[(&str, &str)]) -> RuleEdit {
        RuleEdit {
            sheet: String::new(),
            selector: selector.into(),
            line: 0,
            media: false,
            sources: Vec::new(),
            props: props
                .iter()
                .map(|(n, v)| (n.to_string(), v.to_string()))
                .collect(),
        }
    }

    fn mapped(selector: &str, file: &str) -> Option<String> {
        unscramble(selector, &RuleIndex::new(file, false), file)
    }

    const CSS: &str = ".a { color: red; }\n/* .btn.primary { x: y } */\n@media (min-width: 600px) {\n  .btn.primary {\n    padding: 12px 24px;\n    background: #3b4cca !important;\n  }\n}\n.btn.primary {\n  border-radius: 8px;\n}\n";

    #[test]
    fn finds_rules_by_selector_even_inside_media_and_skips_comments() {
        let blocks = find_blocks(CSS, ".btn.primary", false);
        assert_eq!(blocks.len(), 2);
        assert_eq!(blocks[0].line, 3);
        assert_eq!(find_blocks(CSS, ".a", false).len(), 1);
        assert!(find_blocks(CSS, ".missing", false).is_empty());
    }

    #[test]
    fn strings_and_braces_in_values_do_not_confuse_the_scanner() {
        let css = ".x { content: \"}\"; color: red; }\n.y { color: blue; }";
        assert_eq!(find_blocks(css, ".y", false).len(), 1);
        assert_eq!(find_blocks(css, ".x", false).len(), 1);
    }

    #[test]
    fn changes_in_place_keeps_important_and_adds_missing() {
        let edit = rule(
            ".btn.primary",
            &[
                ("padding", "16px 24px"),
                ("background", "#2f3fb8"),
                ("border-radius", "12px"),
            ],
        );
        let (out, sure, _) = apply_rule(
            CSS,
            &RuleEdit {
                line: 3,
                media: true,
                ..edit
            },
            false,
        )
        .unwrap();
        assert!(sure);
        assert!(out.contains("padding: 16px 24px;"));
        assert!(out.contains("background: #2f3fb8 !important;"));
        assert!(out.contains("    border-radius: 12px;\n  }"));
        assert!(out.contains(".btn.primary {\n  border-radius: 8px;\n}"));
    }

    #[test]
    fn single_line_rules_and_crlf_files() {
        let (out, _, _) =
            apply_rule(".a { color: red }", &rule(".a", &[("margin", "0")]), false).unwrap();
        assert_eq!(out, ".a { color: red; margin: 0; }");
        let crlf = ".a {\r\n  color: red;\r\n}\r\n";
        let (out, _, _) = apply_rule(crlf, &rule(".a", &[("margin", "0")]), false).unwrap();
        assert_eq!(out, ".a {\r\n  color: red;\r\n  margin: 0;\r\n}\r\n");
    }

    #[test]
    fn a_duplicate_selector_far_from_the_line_is_only_likely() {
        let edit = RuleEdit {
            line: 40,
            ..rule(".btn.primary", &[("padding", "1px")])
        };
        let (_, sure, _) = apply_rule(CSS, &edit, false).unwrap();
        assert!(!sure);
    }

    #[test]
    fn diff_shows_only_what_changed() {
        let diff = unified_diff("a\nb\nc\nd\ne\nf\ng\n", "a\nb\nc\nX\ne\nf\ng\n");
        assert!(diff.starts_with("@@ -1,7 +1,7 @@"));
        assert!(diff.contains("-d\n+X"));
        assert!(diff.contains(" c"));
    }

    #[test]
    fn values_that_could_break_out_are_refused() {
        for bad in [
            "red; } body { display: none",
            "url(http://x/y)",
            "a/*b*/",
            "x\\y",
            "",
            "<b>",
        ] {
            assert!(!valid_value(bad), "{bad}");
        }
        assert!(valid_value("rgb(1, 2, 3)"));
        assert!(valid_prop("border-radius") && !valid_prop("Border") && !valid_prop("a:b"));
    }

    #[test]
    fn css_module_class_names_map_back_to_the_files_own_names() {
        let file = ".primary { color: red; }\n.rounded { margin: 0; }\n.primary-dark { x: y; }";
        assert_eq!(
            mapped("._primary_1x9yz_12", file).as_deref(),
            Some(".primary")
        );
        assert_eq!(
            mapped(".SignupForm_primary__aB3dE.SignupForm_rounded__x1", file).as_deref(),
            Some(".primary.rounded")
        );
        assert_eq!(mapped(".primary", file), None);
        assert_eq!(mapped(".unrelated_abc12", file), None);
        assert_eq!(
            mapped(".btn[data-v-7ba5bd90]", ".btn { a: b; }").as_deref(),
            Some(".btn")
        );
        assert_eq!(
            mapped(".btn.svelte-1abc2d", ".btn { a: b; }").as_deref(),
            Some(".btn")
        );
    }

    #[test]
    fn a_scrambled_selector_edits_the_rule_with_the_local_name() {
        let file = ".primary {\n  padding: 12px 24px;\n}\n";
        let edit = rule(".SignupForm_primary__aB3dE", &[("padding", "16px 24px")]);
        let (out, sure, mapped) = apply_rule(file, &edit, false).unwrap();
        assert!(sure);
        assert_eq!(mapped.as_deref(), Some(".primary"));
        assert_eq!(out, ".primary {\n  padding: 16px 24px;\n}\n");
        assert!(apply_rule(".other { a: b; }", &edit, false).is_none());
    }

    const SCSS: &str = ".card {\n  padding: 8px;\n  &__title {\n    font-size: 12px;\n  }\n  .body > p {\n    margin: 0;\n  }\n  &:hover {\n    color: red;\n  }\n  @media (min-width: 600px) {\n    padding: 16px;\n  }\n  .dark & {\n    color: white;\n  }\n}\n@mixin shadow {\n  &:focus {\n    outline: 0;\n  }\n}\n";

    #[test]
    fn nested_rules_are_matched_by_their_full_selector() {
        assert_eq!(find_blocks(SCSS, ".card__title", true).len(), 1);
        assert_eq!(find_blocks(SCSS, ".card .body>p", true).len(), 1);
        assert_eq!(find_blocks(SCSS, ".card:hover", true).len(), 1);
        assert_eq!(find_blocks(SCSS, ".dark .card", true).len(), 1);
        assert_eq!(
            find_blocks(SCSS, ".card:focus", true).len(),
            0,
            "a mixin is not a rule"
        );
        let cards = find_blocks(SCSS, ".card", true);
        assert_eq!(cards.len(), 2);
        assert!(!cards[0].media && cards[1].media);
    }

    #[test]
    fn selector_lists_pseudo_elements_and_css_module_wrappers_match() {
        let css = ".a, .b {\n  x: y;\n}\n.c:before {\n  x: y;\n}\n:global(.d) .e {\n  x: y;\n}\n.f {\n  .g, .h {\n    x: y;\n  }\n}\n";
        assert_eq!(find_blocks(css, ".b, .a", false).len(), 1);
        assert_eq!(find_blocks(css, ".c::before", false).len(), 1);
        assert_eq!(find_blocks(css, ".d .e", false).len(), 1);
        assert_eq!(find_blocks(css, ".f .h, .f .g", false).len(), 1);
        assert_eq!(
            find_blocks(".col-#{$i} { x: y; }\n.k { x: y; }", ".k", true).len(),
            1
        );
    }

    #[test]
    fn declarations_go_after_the_last_declaration_not_after_nested_rules() {
        let edit = rule(".card", &[("margin", "0")]);
        let (out, sure, _) = apply_rule(SCSS, &edit, true).unwrap();
        assert!(sure);
        assert!(out.starts_with(".card {\n  padding: 8px;\n  margin: 0;\n  &__title {"));
        let media = RuleEdit {
            media: true,
            ..rule(".card", &[("padding", "24px")])
        };
        let (out, _, _) = apply_rule(SCSS, &media, true).unwrap();
        assert!(out.contains("@media (min-width: 600px) {\n    padding: 24px;\n  }"));
        assert!(out.contains("  padding: 8px;\n  &__title"));
    }

    #[test]
    fn css_modules_on_top_of_scss_nesting() {
        let (out, _, name) = apply_rule(
            SCSS,
            &rule(".Card_card__title__x1", &[("font-size", "14px")]),
            true,
        )
        .unwrap();
        assert_eq!(name.as_deref(), Some(".card__title"));
        assert!(out.contains("&__title {\n    font-size: 14px;"));
        let (_, _, name) = apply_rule(
            SCSS,
            &rule("._card_1x9yz_1:hover", &[("color", "blue")]),
            true,
        )
        .unwrap();
        assert_eq!(name.as_deref(), Some(".card:hover"));
    }

    #[test]
    fn a_rule_with_no_declarations_gets_them_first() {
        let (out, _, _) = apply_rule(
            ".a {\n  .b {\n    x: y;\n  }\n}\n",
            &rule(".a", &[("margin", "0")]),
            true,
        )
        .unwrap();
        assert_eq!(out, ".a {\n  margin: 0;\n  .b {\n    x: y;\n  }\n}\n");
        let (out, _, _) = apply_rule(".a {}", &rule(".a", &[("margin", "0")]), false).unwrap();
        assert_eq!(out, ".a { margin: 0; }");
    }
}
