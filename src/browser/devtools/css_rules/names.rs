//! CSS module and scoped-style class names: the browser renames them, so the file's own names are found here.

use super::RuleIndex;

/// The class names written in a selector.
pub(super) fn class_names(selector: &str) -> Vec<String> {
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

/// True when the text has a class selector `.name` (and not just `.name-more`).
pub(super) fn class_in_text(text: &str, name: &str) -> bool {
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

/// The selector with scrambled CSS-module classes mapped back to the file's own names and scoped-style
/// marks dropped; `None` when nothing needed changing.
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

#[cfg(test)]
mod tests {
    use super::*;

    fn mapped(selector: &str, file: &str) -> Option<String> {
        unscramble(selector, &RuleIndex::new(file, false), file)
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
}
