use super::super::css_rules::find_blocks;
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
