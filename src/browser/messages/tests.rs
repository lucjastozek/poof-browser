//! Tests for the sidebar and page message formats.

use super::*;

#[test]
fn grouped_commands_keep_their_flat_json_shape() {
    let add: Cmd = serde_json::from_str(
        r##"{"cmd":"add_space","name":"Work","icon":"house","color":"#d64933","new_profile":"Work"}"##,
    )
    .unwrap();
    match add {
        Cmd::AddSpace(s) => {
            assert_eq!(s.name, "Work");
            assert_eq!(s.new_profile.as_deref(), Some("Work"));
            assert!(s.profile_id.is_none());
        }
        _ => panic!("expected AddSpace"),
    }
    let rule: Cmd = serde_json::from_str(
        r#"{"cmd":"save_link_rule","matches":"domain","pattern":"github.com","target":{"kind":"profile","id":"p1"}}"#,
    )
    .unwrap();
    assert!(matches!(
        rule,
        Cmd::SaveLinkRule { id: None, matches: RuleMatch::Domain, target: RuleTarget::Profile(p), .. } if p == "p1"
    ));
    let fallback: Cmd = serde_json::from_str(r#"{"cmd":"set_link_fallback"}"#).unwrap();
    assert!(matches!(fallback, Cmd::SetLinkFallback { target: None }));
    let clean: Cmd = serde_json::from_str(
        r#"{"cmd":"update_profile_cleanup","tab_retention_hours":48,"cookie_retention_hours":0,"cache_retention_hours":24,"history_retention_hours":72}"#,
    )
    .unwrap();
    match clean {
        Cmd::UpdateProfileCleanup(c) => assert_eq!(c.history_retention_hours, 72),
        _ => panic!("expected UpdateProfileCleanup"),
    }
}

#[test]
fn import_command_carries_both_choices() {
    let cmd: Cmd =
        serde_json::from_str(r#"{"cmd":"import_arc","spaces":true,"passwords":false}"#).unwrap();
    assert!(matches!(
        cmd,
        Cmd::ImportArc {
            spaces: true,
            passwords: false
        }
    ));
}

#[test]
fn live_folder_commands_nest_the_source() {
    let create: Cmd = serde_json::from_str(
        r#"{"cmd":"create_live_folder","name":"News","source":{"kind":"feed","url":"https://example.com/f"},"interval_minutes":30}"#,
    )
    .unwrap();
    assert!(matches!(
        create,
        Cmd::CreateLiveFolder {
            source: LiveSource::Feed { .. },
            interval_minutes: 30,
            ..
        }
    ));
    let edit: Cmd = serde_json::from_str(
        r#"{"cmd":"edit_live_folder","id":"f","name":"","source":{"kind":"github","query":"is:pr"},"interval_minutes":60}"#,
    )
    .unwrap();
    assert!(matches!(
        edit,
        Cmd::EditLiveFolder {
            source: LiveSource::Github { .. },
            ..
        }
    ));
    assert!(serde_json::from_str::<Cmd>(r#"{"cmd":"refresh_live_folder","id":"f"}"#).is_ok());
}

#[test]
fn devtools_commands_accept_both_spellings() {
    assert!(serde_json::from_str::<Cmd>(r#"{"cmd":"devtools_toggle"}"#).is_ok());
    assert!(serde_json::from_str::<Cmd>(r#"{"cmd":"dev_tools_toggle"}"#).is_ok());
}

#[test]
fn import_chrome_command_parses() {
    assert!(matches!(
        serde_json::from_str::<Cmd>(r#"{"cmd":"import_chrome"}"#),
        Ok(Cmd::ImportChrome)
    ));
}

#[test]
fn update_commands_parse() {
    assert!(matches!(
        serde_json::from_str::<Cmd>(r#"{"cmd":"update_status"}"#),
        Ok(Cmd::UpdateStatus)
    ));
    assert!(matches!(
        serde_json::from_str::<Cmd>(r#"{"cmd":"check_updates"}"#),
        Ok(Cmd::CheckUpdates)
    ));
    assert!(matches!(
        serde_json::from_str::<Cmd>(r#"{"cmd":"update_restart"}"#),
        Ok(Cmd::UpdateRestart)
    ));
}

#[test]
fn download_and_default_browser_commands_parse() {
    let pause: Cmd = serde_json::from_str(r#"{"cmd":"pause_download","id":"d1"}"#).unwrap();
    assert!(matches!(pause, Cmd::PauseDownload { id } if id == "d1"));
    let panel: Cmd = serde_json::from_str(
        r#"{"cmd":"downloads_panel","open":true,"x":10.5,"y":44,"w":400,"h":300}"#,
    )
    .unwrap();
    assert!(matches!(panel, Cmd::DownloadsPanel { open: true, w, .. } if w == 400.0));
    assert!(matches!(
        serde_json::from_str::<Cmd>(r#"{"cmd":"downloads_panel","open":false}"#),
        Ok(Cmd::DownloadsPanel { open: false, .. })
    ));
    assert!(matches!(
        serde_json::from_str::<Cmd>(r#"{"cmd":"clear_downloads"}"#),
        Ok(Cmd::ClearDownloads)
    ));
    assert!(matches!(
        serde_json::from_str::<Cmd>(r#"{"cmd":"set_default_browser"}"#),
        Ok(Cmd::SetDefaultBrowser)
    ));
}

#[test]
fn page_messages_parse() {
    assert!(matches!(
        serde_json::from_str::<PageMsg>(r#"{"t":"pip","active":true}"#),
        Ok(PageMsg::Pip { active: true })
    ));
    assert!(matches!(
        serde_json::from_str::<PageMsg>(r#"{"t":"vid"}"#),
        Ok(PageMsg::Vid)
    ));
}

#[test]
fn welcome_done_command_parses() {
    assert!(matches!(
        serde_json::from_str::<Cmd>(r#"{"cmd":"welcome_done"}"#),
        Ok(Cmd::WelcomeDone)
    ));
}

#[test]
fn the_store_button_message_is_a_page_message() {
    // The Web Store's button reaches the browser through the page channel: if this does not parse,
    // the click is dropped without any trace (that is how it failed before).
    assert!(matches!(
        serde_json::from_str::<PageMsg>(r#"{"t":"store_install"}"#),
        Ok(PageMsg::StoreInstall)
    ));
}

#[test]
fn media_close_parses_with_its_tab() {
    let close: Cmd = serde_json::from_str(r#"{"cmd":"media_close","id":"t1"}"#).unwrap();
    assert!(matches!(close, Cmd::MediaClose { id } if id == "t1"));
}
