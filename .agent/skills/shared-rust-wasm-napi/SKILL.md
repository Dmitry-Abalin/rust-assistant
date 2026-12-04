---
name: shared-rust-wasm-napi
description: >-
  Pure Rust computation crate for raid cost, decay timers, grid coordinates, and
  genetics crossbreeding, compiled to WASM (Mini App), native (Tauri), and napi-rs
  (Node.js). Use for domain math and unit tests.
---

# Shared Rust Math Core (WASM + Native + napi-rs)

## Scope (Pure Functions Only)
- **No I/O:** Zero network, filesystem, or database calls inside the core math crate so it compiles cleanly to `wasm32-unknown-unknown`, native Windows/Linux, and `napi-rs`.
- **Modules:**
  1. **Grid Converter:** `(X, Y)` + `map_size` -> Rust map grid (`A0..Z26`), handling boundaries (`0`, `map_size`, non-standard map sizes).
  2. **Decay Calculator:** Material (`twig`, `wood`, `stone`, `metal`, `hqm`), `current_hp`, and `decay_scale` -> remaining decay time and notification timestamps.
  3. **Genetics Solver:** Optimal crossbreeding for 2-8 clones (`Y/G/H/W/X` genes, weights `W/X = 1.0`, `G/Y/H = 0.6`), center + perimeter planter layout, handling red-gene conflicts.
  4. **Raid Calculator:** Accurate explosive & eco-raid costs (referencing verified stats from `D:\Programs\RustTweaker\fork\RustCompanionApp.cs` / `rusthelp.com`).

## Targets & Testing
- **3 Build Targets:**
  - Native Rust library -> `Tauri v2` Desktop
  - `wasm-pack` -> `React + Vite` Mini App
  - `napi-rs` -> `NestJS` Core API
- **100% Unit Test Coverage:** `cargo test` must cover edge cases (0/max HP, `decay_scale != 1.0`, grid edges, 2-8 clone genetics conflicts).
