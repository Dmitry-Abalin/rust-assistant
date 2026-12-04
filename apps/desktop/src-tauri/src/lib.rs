mod scanner;

use rust_core::{solve_best_cross, GeneticsPriority};
use serde::Serialize;
use std::path::PathBuf;

fn session_file_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("RustCompanionDesktop").join("session.json")
}

#[tauri::command]
fn load_saved_session() -> Option<String> {
    std::fs::read_to_string(session_file_path()).ok()
}

#[tauri::command]
fn save_saved_session(payload: String) -> Result<(), String> {
    let path = session_file_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, payload).map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_saved_session() -> Result<(), String> {
    let path = session_file_path();
    if path.exists() {
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossStepDto {
    step_number: u8,
    center_clone: String,
    neighbors: Vec<String>,
    child: String,
    green_count: usize,
    red_count: usize,
    success_chance_pct: u8,
    tie_slots: Vec<usize>,
    score: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SolveGeneticsDto {
    final_child: String,
    green_count: usize,
    red_count: usize,
    success_chance_pct: u8,
    score: i32,
    generations_used: u8,
    steps: Vec<CrossStepDto>,
}

#[tauri::command]
fn get_device_name() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Windows-PC".to_string())
}

#[tauri::command]
fn solve_genetics(
    clones: Vec<String>,
    priority: u8,
    max_generations: u8,
    allow_rng: Option<bool>,
) -> Option<SolveGeneticsDto> {
    let parsed_priority = match priority {
        1 => GeneticsPriority::FastGrowthG,
        2 => GeneticsPriority::HighYieldY,
        _ => GeneticsPriority::BestOverall,
    };
    solve_best_cross(
        &clones,
        parsed_priority,
        max_generations.clamp(1, 2),
        allow_rng.unwrap_or(true),
    )
    .map(|r| SolveGeneticsDto {
        final_child: r.final_child,
        green_count: r.green_count,
        red_count: r.red_count,
        success_chance_pct: r.success_chance_pct,
        score: r.score,
        generations_used: r.generations_used,
        steps: r
            .steps
            .into_iter()
            .map(|s| CrossStepDto {
                step_number: s.step_number,
                center_clone: s.center_clone,
                neighbors: s.neighbors,
                child: s.child,
                green_count: s.green_count,
                red_count: s.red_count,
                success_chance_pct: s.success_chance_pct,
                tie_slots: s.tie_slots,
                score: s.score,
            })
            .collect(),
    })
}

#[tauri::command]
fn get_screen_size() -> (i32, i32) {
    scanner::get_primary_screen_size()
}

#[tauri::command]
fn auto_scan_genes() -> Result<Option<String>, String> {
    scanner::auto_capture_and_scan_genes()
}

#[tauri::command]
fn scan_genes_region(x: i32, y: i32, width: i32, height: i32) -> Result<Option<String>, String> {
    scanner::capture_and_scan_genes(x, y, width, height)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            get_device_name,
            solve_genetics,
            get_screen_size,
            auto_scan_genes,
            scan_genes_region,
            load_saved_session,
            save_saved_session,
            clear_saved_session
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
