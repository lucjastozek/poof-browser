use super::locate::from_source_map;
use super::*;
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

struct Project(PathBuf);
impl Project {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!("poof-source-{}", crate::state::new_id()));
        fs::create_dir_all(base.join("app/src")).unwrap();
        fs::write(
            base.join("app/src/app.css"),
            ".btn.primary {\n  padding: 12px 24px;\n}\n",
        )
        .unwrap();
        fs::write(
            base.join("secret.css"),
            ".btn.primary {\n  padding: 1px;\n}\n",
        )
        .unwrap();
        Self(base)
    }
    fn root(&self) -> String {
        self.0.join("app").to_string_lossy().to_string()
    }
}
impl Drop for Project {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn plans_writes_and_undoes_inside_the_project_only() {
    let project = Project::new();
    let root = project.root();
    let edit = RuleEdit {
        sheet: "http://localhost:5173/src/app.css?t=1".into(),
        ..rule(".btn.primary", &[("padding", "16px 24px")])
    };
    let planned = plan_edits(&root, &[edit]).unwrap();
    assert_eq!(planned.len(), 1);
    assert_eq!(planned[0].rel, "src/app.css");
    assert_eq!(planned[0].confidence, Confidence::Exact);
    assert!(planned[0].diff.contains("+  padding: 16px 24px;"));
    let done = write_plan(&root, &planned).unwrap();
    let file = project.0.join("app/src/app.css");
    assert!(fs::read_to_string(&file)
        .unwrap()
        .contains("padding: 16px 24px;"));
    assert!(
        write_plan(&root, &planned).is_err(),
        "a stale plan must not overwrite"
    );
    undo_group(&root, &done).unwrap();
    assert!(fs::read_to_string(&file)
        .unwrap()
        .contains("padding: 12px 24px;"));
}

#[test]
fn css_module_files_are_found_by_their_scrambled_class() {
    let project = Project::new();
    fs::write(
        project.0.join("app/src/Form.module.css"),
        ".primary {\n  padding: 1px;\n}\n",
    )
    .unwrap();
    fs::write(
        project.0.join("app/src/Other.module.css"),
        ".primary {\n  padding: 2px;\n}\n",
    )
    .unwrap();
    let edit = RuleEdit {
        sheet: "http://localhost:5173/src/Form.module.css?used".into(),
        ..rule("._primary_1x9yz_12", &[("padding", "9px")])
    };
    let planned = plan_edits(&project.root(), &[edit]).unwrap();
    assert_eq!(planned[0].rel, "src/Form.module.css");
    assert_eq!(planned[0].confidence, Confidence::Exact);
    assert!(planned[0].how.contains("matched .primary"));
    let by_name = rule(".Form_primary__aB3dE", &[("padding", "9px")]);
    let planned = plan_edits(&project.root(), &[by_name]).unwrap();
    assert_eq!(planned[0].rel, "src/Form.module.css");
}

#[test]
fn a_source_map_names_the_file_among_look_alikes() {
    let project = Project::new();
    let scss = ".card {\n  padding: 8px;\n  &__title {\n    padding: 1px;\n  }\n}\n";
    fs::write(project.0.join("app/src/App.scss"), scss).unwrap();
    fs::write(project.0.join("app/src/Other.scss"), scss).unwrap();
    for source in [
        "webpack://x/./src/App.scss",
        "../../../../code/app/src/App.scss?used",
        "C:\\Users\\me\\proj\\src\\App.scss",
    ] {
        let edit = RuleEdit {
            sources: vec![source.into()],
            ..rule(".card__title", &[("padding", "9px")])
        };
        let planned = plan_edits(&project.root(), &[edit]).unwrap();
        assert_eq!(planned[0].rel, "src/App.scss", "{source}");
        assert_eq!(planned[0].confidence, Confidence::Exact);
        assert!(planned[0].new.contains("&__title {\n    padding: 9px;"));
    }
    // Without the map there are two candidates and poof refuses to guess.
    assert!(plan_edits(
        &project.root(),
        &[rule(".card__title", &[("padding", "9px")])]
    )
    .is_err());
    // A map entry cannot lead outside the project.
    let outside = project
        .0
        .join("secret.css")
        .to_string_lossy()
        .replace('\\', "/");
    assert!(from_source_map(
        &Path::new(&project.root()).canonicalize().unwrap(),
        &outside
    )
    .is_none());
}

#[test]
fn a_file_outside_the_project_is_never_planned() {
    let project = Project::new();
    let outside = url::Url::from_file_path(project.0.join("secret.css")).unwrap();
    let edit = RuleEdit {
        sheet: outside.to_string(),
        ..rule(".btn.primary", &[("padding", "2px")])
    };
    // The search still finds the project's own rule, never the file outside it.
    let planned = plan_edits(&project.root(), &[edit]).unwrap();
    assert_eq!(planned[0].rel, "src/app.css");
    assert_eq!(planned[0].confidence, Confidence::Likely);
}
