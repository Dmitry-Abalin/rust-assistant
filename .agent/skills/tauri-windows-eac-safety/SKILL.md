---
name: tauri-windows-eac-safety
description: >-
  Windows Desktop Companion in Tauri v2 (WebView2), Borderless overlay, RegisterHotKey,
  Windows.Graphics.Capture, local ONNX OCR via ort, and strict Easy Anti-Cheat (EAC)
  safety rules. Use for all desktop client work.
---

# Tauri v2 Desktop Companion & EAC Safety

## EAC Zero-Tolerance Rules (STRICT)
NEVER propose, import, or generate code that:
- Reads/writes `RustClient.exe` process memory (`OpenProcess`, `ReadProcessMemory`, `WriteProcessMemory`).
- Performs DLL injection, DirectX/DXGI/Vulkan hooks, or game packet interception.
- Automates in-game input (macros, recoil scripts, auto-clickers, `SendInput` into Rust, or `WH_KEYBOARD_LL` low-level hooks).
- Modifies `client.cfg`, `keys.cfg`, or Windows registry/services (keep `SystemOptimizer.exe` completely separate).

## Approved Windows Mechanisms
- **Overlay:** Standard transparent click-through window (`WS_EX_TOPMOST | WS_EX_TRANSPARENT | WS_EX_LAYERED`) for **Borderless Windowed** mode only.
- **Global Hotkeys:** Use Win32 `RegisterHotKey` (e.g., `F7` clipboard SteamID64 lookup, OCR trigger).
- **Gene OCR:** Capture screen region passively via `Windows.Graphics.Capture` (OBS-safe) and run local inference with `ort` (ONNX Runtime + PaddleOCR/RapidOCR ONNX models) — no bundled Python interpreter.
- **Rust+ Auth & Audio:** Use system `WebView2` for Steam/Rust+ FCM pairing; play loud looping MP3 alarm sirens locally with instant stop on `alert.acknowledged`.
- **Distribution:** Sign binaries/installers (SmartScreen), configure `tauri-plugin-updater` with ed25519 keys, and never use UPX packing.
