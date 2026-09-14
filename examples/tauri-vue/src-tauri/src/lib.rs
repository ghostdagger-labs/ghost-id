const ACCEPTANCE_CHECKS: &[&str] = &[
    "renderer",
    "indexeddb",
    "kaspa",
    "argon",
    "created",
    "persisted",
    "unlocked",
    "renamed",
    "restored",
    "webrtc",
    "camera-api",
    "camera-denial",
    "window-launch",
    "launch-settings",
    "secret-log",
    "disposed",
    "failure",
];

fn acceptance_enabled() -> bool {
    std::env::var("GHOSTID_NATIVE_ACCEPTANCE").as_deref() == Ok("1")
}

#[tauri::command]
fn native_acceptance_stage() -> Option<String> {
    if !acceptance_enabled() {
        return None;
    }
    match std::env::var("GHOSTID_NATIVE_ACCEPTANCE_STAGE").as_deref() {
        Ok("create") => Some("create".into()),
        Ok("verify") => Some("verify".into()),
        _ => None,
    }
}

#[tauri::command]
fn native_acceptance_report(stage: String, ok: bool, checks: Vec<String>) -> Result<(), String> {
    if !acceptance_enabled() {
        return Err("native acceptance is disabled".into());
    }
    if !matches!(stage.as_str(), "create" | "verify")
        || checks.is_empty()
        || checks.len() > ACCEPTANCE_CHECKS.len()
        || checks
            .iter()
            .any(|check| !ACCEPTANCE_CHECKS.contains(&check.as_str()))
    {
        return Err("native acceptance report is invalid".into());
    }
    // The vocabulary above prevents secrets or arbitrary renderer data from
    // crossing into process logs, even in the opt-in acceptance mode.
    println!(
        "GHOSTID_NATIVE_ACCEPTANCE_REPORT|{}|{}|{}",
        stage,
        ok,
        checks.join(",")
    );
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            native_acceptance_stage,
            native_acceptance_report
        ])
        .run(tauri::generate_context!())
        .expect("error while running the GhostID workbench");
}
