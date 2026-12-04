---
name: react-miniapp-tailwind-leaflet
description: >-
  Shared React + Vite + TypeScript + Tailwind CSS v4 frontend for Telegram Mini App
  and Tauri Desktop UI, including @telegram-apps/sdk-react, react-leaflet CRS.Simple,
  and TanStack Query. Use for all frontend and UI work.
---

# React + Vite + Tailwind CSS v4 + Leaflet UI

## Styling & Dark Mode (`Tailwind CSS v4`)
- **CSS-first setup:** Use `@tailwindcss/vite` plugin and `@import "tailwindcss";` (no `tailwind.config.js`).
- **Dark-mode default & Telegram themeParams:** Bind `--tg-theme-*` CSS variables in `@theme` with dark fallbacks for Tauri Desktop (`#16161d` bg, `#22222d` surface, `#e4e4e7` text). Ensure high contrast everywhere (no light-on-light inputs/selects).

## Shared UI Architecture (`packages/ui-core`)
- Keep business hooks, state (`TanStack Query`), `react-leaflet` map, and dashboard components in `packages/ui-core`.
- Abstract platform-specific calls (`Telegram WebApp SDK` vs `Tauri IPC`) behind a single `PlatformBridge` interface.

## Map & WebSocket Performance
- **Coordinate system:** Configure `react-leaflet` with `L.CRS.Simple` for Rust `map_size` and RustMaps tile layers.
- **No full tree re-renders:** High-frequency WebSocket updates (`map.markers_updated`, `team.state_updated`) must update Leaflet layers/markers directly by `entity_id`, not trigger full React map re-renders.
- **Validation:** Use `Chrome DevTools` plugin to inspect DOM, mobile Mini App viewports, and Leaflet tile rendering.
