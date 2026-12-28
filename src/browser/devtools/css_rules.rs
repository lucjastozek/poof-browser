//! Finds the rules of a stylesheet by the selector the browser shows, nesting included.

use super::css_edit::{skip_quoted, strip_comments};
use std::collections::HashSet;

mod names;
mod selector;

use names::{class_in_text, class_names, unscramble};
use selector::{normalize_selector, resolve, split_top_level};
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
