//! Finding a rule in a stylesheet the way the browser names it. Preprocessors nest rules
//! (`.card { &__title { } }`) and CSS modules scramble class names (`._title_1x9yz_4`), so the
//! selector the browser shows is written nowhere in the file: every rule's full selector is worked
//! out first, and scrambled class names are mapped back to the file's own.

use super::css_edit::{skip_quoted, strip_comments};
use std::collections::HashSet;

/// Where a rule's declarations sit in a file: `open..close` is the text between the braces.
#[derive(Clone)]
pub(super) struct Block {
    pub(super) open: usize,
    pub(super) close: usize,
    pub(super) line: usize,
    /// Inside `@media`, `@supports`, `@container` or `@layer`.
    pub(super) media: bool,
}

/// A rule with its selectors written out in full (sorted). Preprocessors nest rules
/// (`.card { &__title { } .body > p { } }`), so the selector the browser shows for a rule is not
/// written anywhere in the file: it is worked out here the way the compiler does it.
struct Rule {
    selectors: Vec<String>,
    block: Block,
}

/// A block being read: the selectors its children are nested in, and what it stands for.
struct Frame {
    open: usize,
    selectors: Vec<String>,
    media: bool,
    /// Holds declarations of its own (a rule, or `@media` inside a rule), not only rules.
    own: bool,
    /// Its content is not made of selectors (`@keyframes`, `@mixin`, nested properties).
    skip: bool,
}

/// At-rules whose content is not made of selectors (or depends on where it is used).
const OPAQUE_AT_RULES: &[&str] = &[
    "keyframes",
    "-webkit-keyframes",
    "font-face",
    "mixin",
    "function",
    "page",
    "property",
    "counter-style",
    "font-feature-values",
    "view-transition",
    "position-try",
];
/// At-rules that wrap rules, or declarations when written inside a rule, in a condition.
const CONDITION_AT_RULES: &[&str] = &[
    "media",
    "supports",
    "container",
    "layer",
    "scope",
    "starting-style",
];

/// `text` cut at `separator`, except inside brackets, parentheses and strings.
fn split_top_level(text: &str, separator: char) -> Vec<String> {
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

/// A selector in one spelling, so the browser's and the file's can be compared: spaces around
/// combinators, one space between parts, `::before`-style pseudo-elements, no CSS-module wrappers.
fn normalize_selector(selector: &str) -> String {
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
fn resolve(prelude: &str, parents: &[String]) -> Vec<String> {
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

/// What the block that opens after `prelude_text` stands for, given the block it is inside.
fn open_frame(prelude_text: &str, open: usize, parent: Option<&Frame>) -> Frame {
    let prelude = strip_comments(prelude_text)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let parents: &[String] = parent.map_or(&[][..], |p| p.selectors.as_slice());
    let parent_media = parent.is_some_and(|p| p.media);
    let opaque = Frame {
        open,
        selectors: Vec::new(),
        media: false,
        own: false,
        skip: true,
    };
    if parent.is_some_and(|p| p.skip) || prelude.is_empty() || prelude.ends_with(':') {
        return opaque;
    }
    if let Some(rest) = prelude.strip_prefix('@') {
        let name = rest
            .split(|c: char| !(c.is_alphanumeric() || c == '-'))
            .next()
            .unwrap_or("");
        if OPAQUE_AT_RULES.contains(&name) {
            return opaque;
        }
        if name == "at-root" {
            let selector = rest[name.len()..].trim();
            let selectors = if selector.is_empty() {
                Vec::new()
            } else {
                resolve(selector, &[])
            };
            return Frame {
                open,
                own: !selectors.is_empty(),
                selectors,
                media: parent_media,
                skip: false,
            };
        }
        let condition = CONDITION_AT_RULES.contains(&name);
        // `@include`, `@if`, `@each`...: the rules inside are nested in the same selectors.
        return Frame {
            open,
            selectors: parents.to_vec(),
            media: parent_media || condition,
            own: condition,
            skip: false,
        };
    }
    Frame {
        open,
        selectors: resolve(&prelude, parents),
        media: parent_media,
        own: true,
        skip: false,
    }
}

/// The class names written in a selector.
fn class_names(selector: &str) -> Vec<String> {
    let chars: Vec<char> = selector.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let starts = chars[i] == '.'
            && chars
                .get(i + 1)
                .is_some_and(|c| c.is_alphabetic() || *c == '_' || *c == '-');
        if !starts {
            i += 1;
            continue;
        }
        let mut j = i + 1;
        while j < chars.len() && (chars[j].is_alphanumeric() || chars[j] == '_' || chars[j] == '-')
        {
            j += 1;
        }
        out.push(chars[i + 1..j].iter().collect::<String>());
        i = j;
    }
    out
}

/// Every rule of a stylesheet, with its selectors in full, and the class names they use.
pub(super) struct RuleIndex {
    rules: Vec<Rule>,
    classes: HashSet<String>,
}

impl RuleIndex {
    pub(super) fn new(text: &str, line_comments: bool) -> Self {
        let bytes = text.as_bytes();
        let mut rules: Vec<Rule> = Vec::new();
        let mut stack: Vec<Frame> = Vec::new();
        let mut prelude = 0usize;
        let mut i = 0usize;
        while i < bytes.len() {
            let next = skip_quoted(bytes, i, line_comments);
            if next != i {
                i = next;
                continue;
            }
            match bytes[i] {
                // `#{...}` (Sass interpolation) is part of a selector, not a block.
                b'#' if bytes.get(i + 1) == Some(&b'{') => {
                    let mut depth = 0usize;
                    let mut j = i + 1;
                    while j < bytes.len() {
                        match bytes[j] {
                            b'{' => depth += 1,
                            b'}' => {
                                depth -= 1;
                                if depth == 0 {
                                    break;
                                }
                            }
                            _ => {}
                        }
                        j += 1;
                    }
                    i = j;
                }
                b'{' => {
                    let frame = open_frame(&text[prelude..i], i, stack.last());
                    stack.push(frame);
                    prelude = i + 1;
                }
                b'}' => {
                    if let Some(frame) = stack.pop() {
                        if !frame.skip && frame.own && !frame.selectors.is_empty() {
                            let mut selectors = frame.selectors;
                            selectors.sort();
                            selectors.dedup();
                            let line = bytes[..frame.open].iter().filter(|b| **b == b'\n').count();
                            let block = Block {
                                open: frame.open + 1,
                                close: i,
                                line,
                                media: frame.media,
                            };
                            rules.push(Rule { selectors, block });
                        }
                    }
                    prelude = i + 1;
                }
                b';' => prelude = i + 1,
                _ => {}
            }
            i += 1;
        }
        rules.sort_by_key(|r| r.block.open);
        let classes = rules
            .iter()
            .flat_map(|r| r.selectors.iter())
            .flat_map(|s| class_names(s))
            .collect();
        Self { rules, classes }
    }

    /// The rules whose selectors, written out in full, are those of `selector` (a list or not).
    fn matching(&self, selector: &str) -> Vec<Block> {
        let mut want: Vec<String> = split_top_level(selector, ',')
            .iter()
            .map(|part| normalize_selector(part))
            .filter(|part| !part.is_empty())
            .collect();
        want.sort();
        want.dedup();
        self.rules
            .iter()
            .filter(|r| r.selectors == want)
            .map(|r| r.block.clone())
            .collect()
    }

    /// The file has a class with this name: written out, or built by `&__suffix`.
    fn knows(&self, text: &str, name: &str) -> bool {
        self.classes.contains(name) || class_in_text(text, name)
    }
}

/// Every rule whose selector, written out in full, is `selector`.
#[cfg(test)]
pub(super) fn find_blocks(text: &str, selector: &str, line_comments: bool) -> Vec<Block> {
    RuleIndex::new(text, line_comments).matching(selector)
}

/// True when the text has a class selector `.name` (and not just `.name-more`).
fn class_in_text(text: &str, name: &str) -> bool {
    let needle = format!(".{name}");
    text.match_indices(&needle).any(|(at, _)| {
        !text[at + needle.len()..]
            .starts_with(|c: char| c.is_alphanumeric() || c == '_' || c == '-')
    })
}

/// Names a scrambled class may have started as: every run of its words (split at `_` and `-`),
/// longest first. `_primary_1x9yz_12` gives `primary_1x9yz_12`, `primary_1x9yz`, `primary`, ...
fn local_names(token: &str) -> Vec<String> {
    let mut words: Vec<(&str, &str)> = Vec::new();
    let mut rest = token.trim_matches(|c: char| c == '_' || c == '-');
    while !rest.is_empty() && words.len() < 8 {
        let end = rest.find(['_', '-']).unwrap_or(rest.len());
        let after = &rest[end..];
        let run = after.len() - after.trim_start_matches(['_', '-']).len();
        words.push((&rest[..end], &after[..run]));
        rest = &after[run..];
    }
    let mut out: Vec<String> = Vec::new();
    for len in (1..=words.len()).rev() {
        for start in 0..=words.len() - len {
            let mut name = String::new();
            for (i, (word, separator)) in words[start..start + len].iter().enumerate() {
                name.push_str(word);
                if i + 1 < len {
                    name.push_str(separator);
                }
            }
            if !name.is_empty() && name != token && !out.contains(&name) {
                out.push(name);
            }
        }
    }
    out
}

/// The selector as it is written in the source file. CSS modules scramble class names
/// (`._primary_1x9yz_12`, `SignupForm_primary__aB3dE`): each one is mapped back to the local
/// name the file has. The marks of scoped styles (`[data-v-...]`, `.svelte-...`) are dropped.
/// `None` when nothing needed changing.
pub(super) fn unscramble(selector: &str, index: &RuleIndex, text: &str) -> Option<String> {
    let chars: Vec<char> = selector.chars().collect();
    let word = |c: char| c.is_alphanumeric() || c == '_' || c == '-';
    let mut out = String::new();
    let mut changed = false;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '[' {
            let end = chars[i..].iter().position(|&x| x == ']').map(|p| i + p);
            if let Some(end) = end {
                let inner: String = chars[i + 1..end].iter().collect();
                if ["data-v-", "_ngcontent", "_nghost"]
                    .iter()
                    .any(|p| inner.starts_with(p))
                {
                    changed = true;
                    i = end + 1;
                    continue;
                }
            }
        }
        if c == '.'
            && chars
                .get(i + 1)
                .is_some_and(|n| n.is_alphabetic() || *n == '_' || *n == '-')
        {
            let mut j = i + 1;
            while j < chars.len() && word(chars[j]) {
                j += 1;
            }
            let token: String = chars[i + 1..j].iter().collect();
            let known = index.knows(text, &token);
            if !known && token.starts_with("svelte-") && token.len() > 7 {
                changed = true;
            } else if !known && token.len() <= 80 {
                match local_names(&token)
                    .into_iter()
                    .find(|n| index.knows(text, n))
                {
                    Some(local) => {
                        out.push('.');
                        out.push_str(&local);
                        changed = true;
                    }
                    None => {
                        out.push('.');
                        out.push_str(&token);
                    }
                }
            } else {
                out.push('.');
                out.push_str(&token);
            }
            i = j;
            continue;
        }
        out.push(c);
        i += 1;
    }
    changed.then_some(out)
}

/// The rules for `selector` in `text`, and the selector as the file spells it when that differs
/// (CSS modules and scoped styles rename classes in the browser; nesting is written out in full).
pub(super) fn blocks_for(
    text: &str,
    selector: &str,
    line_comments: bool,
) -> (Vec<Block>, Option<String>) {
    let index = RuleIndex::new(text, line_comments);
    let exact = index.matching(selector);
    if !exact.is_empty() {
        return (exact, None);
    }
    match unscramble(selector, &index, text) {
        Some(local) => {
            let blocks = index.matching(&local);
            let mapped = (!blocks.is_empty()).then_some(local);
            (blocks, mapped)
        }
        None => (Vec::new(), None),
    }
}
