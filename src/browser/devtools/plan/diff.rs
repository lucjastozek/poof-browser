//! The change between two texts as a unified diff, for the preview the user reviews.

const DIFF_LINES_MAX: usize = 300;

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
    use super::*;

    #[test]
    fn diff_shows_only_what_changed() {
        let diff = unified_diff("a\nb\nc\nd\ne\nf\ng\n", "a\nb\nc\nX\ne\nf\ng\n");
        assert!(diff.starts_with("@@ -1,7 +1,7 @@"));
        assert!(diff.contains("-d\n+X"));
        assert!(diff.contains(" c"));
    }
}
