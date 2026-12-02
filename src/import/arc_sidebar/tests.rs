//! Tests for parsing Arc's `StorableSidebar.json`.

use super::*;

const SAMPLE: &str = r##"{
  "version": 1,
  "sidebar": { "containers": [
    { "global": {}, "topAppsContainerIDs": [
        {"default": true}, "top-default",
        {"custom": {"_0": {"directoryBasename": "Profile 1"}}}, "top-work"
    ]},
    { "spaces": [
        "space-1",
        { "id": "space-1", "title": "Personal",
          "newContainerIDs": [{"pinned": {}}, "pin-1", {"unpinned": {"_0": {"shared": {}}}}, "unpin-1"],
          "profile": {"default": true},
          "customInfo": {
            "iconType": {"emoji_v2": "🚀"},
            "windowTheme": {"primaryColorPalette": {"midTone": {"red": 1.0, "green": 0.5, "blue": 0.0, "alpha": 1}}}
          } },
        "space-2",
        { "id": "space-2", "title": "",
          "containerIDs": ["pinned", "pin-2", "unpinned", "unpin-2"],
          "profile": {"custom": {"_0": {"directoryBasename": "Profile 1"}}},
          "customInfo": {"iconType": {"icon": "star.fill"}} }
      ],
      "items": [
        "pin-1", {"id": "pin-1", "parentID": "space-1", "childrenIds": ["t1", "f1", "junk"], "title": null, "data": {"itemContainer": {}}},
        "t1", {"id": "t1", "parentID": "pin-1", "title": null, "data": {"tab": {"savedURL": "https://example.com/a", "savedTitle": "Example A"}}},
        "f1", {"id": "f1", "parentID": "pin-1", "title": "Docs", "childrenIds": ["t2", "t3"], "data": {"list": {}}},
        "t2", {"id": "t2", "parentID": "f1", "title": "Renamed", "data": {"tab": {"savedURL": "https://docs.rs/", "savedTitle": "docs.rs"}}},
        "t3", {"id": "t3", "parentID": "f1", "data": {"tab": {"savedURL": "javascript:alert(1)", "savedTitle": "bad"}}},
        "junk", {"id": "junk", "parentID": "pin-1", "data": {"easel": {}}},
        "pin-2", {"id": "pin-2", "parentID": "space-2", "data": {"itemContainer": {}}},
        "t4", {"id": "t4", "parentID": "pin-2", "data": {"tab": {"savedURL": "http://localhost:3000/", "savedTitle": ""}}},
        "top-default", {"id": "top-default", "childrenIds": ["t5"], "data": {"itemContainer": {}}},
        "t5", {"id": "t5", "parentID": "top-default", "data": {"tab": {"savedURL": "https://mail.google.com/", "savedTitle": "Gmail"}}},
        "top-work", {"id": "top-work", "data": {"itemContainer": {}}},
        "t6", {"id": "t6", "parentID": "top-work", "data": {"tab": {"savedURL": "https://github.com/", "savedTitle": "GitHub"}}}
      ] }
  ] } }"##;

#[test]
fn reads_spaces_with_profile_icon_and_color() {
    let sidebar = parse(SAMPLE).unwrap();
    assert_eq!(sidebar.spaces.len(), 2);
    let (a, b) = (&sidebar.spaces[0], &sidebar.spaces[1]);
    assert_eq!(
        (a.name.as_str(), a.icon.as_str(), a.color.as_str()),
        ("Personal", "rocket", "#ff8000")
    );
    assert_eq!(a.profile_dir, "Default");
    assert_eq!(b.name, "Space 2");
    assert_eq!((b.icon.as_str(), b.color.as_str()), ("star", "#6dc5e2"));
    assert_eq!(b.profile_dir, "Profile 1");
}

#[test]
fn pinned_tabs_and_folders_keep_their_order_and_names() {
    let sidebar = parse(SAMPLE).unwrap();
    let tab = |url: &str, title: &str| ImportedTab {
        url: url.into(),
        title: title.into(),
    };
    assert_eq!(
        sidebar.spaces[0].pinned,
        vec![
            PinnedEntry::Tab(tab("https://example.com/a", "Example A")),
            PinnedEntry::Folder {
                name: "Docs".into(),
                tabs: vec![tab("https://docs.rs/", "Renamed")],
            },
        ]
    );
    // Falls back to the address when Arc has no title.
    assert_eq!(
        sidebar.spaces[1].pinned,
        vec![PinnedEntry::Tab(tab(
            "http://localhost:3000/",
            "http://localhost:3000/"
        ))]
    );
}

#[test]
fn favorites_follow_their_profile() {
    let sidebar = parse(SAMPLE).unwrap();
    let favs: Vec<(&str, &str)> = sidebar
        .favorites
        .iter()
        .map(|(dir, t)| (dir.as_str(), t.url.as_str()))
        .collect();
    assert_eq!(
        favs,
        vec![
            ("Default", "https://mail.google.com/"),
            ("Profile 1", "https://github.com/")
        ]
    );
}

#[test]
fn profile_directories_cannot_escape_the_data_folder() {
    let evil = serde_json::json!({"custom": {"_0": {"directoryBasename": "../../Windows"}}});
    assert_eq!(profile_dir(&evil), "Default");
    assert!(safe_dir_name("Profile 12"));
    assert!(!safe_dir_name("a/b") && !safe_dir_name("..") && !safe_dir_name(""));
}

#[test]
fn rejects_files_that_are_not_the_sidebar() {
    assert!(parse("{}").is_err());
    assert!(parse("not json").is_err());
}
