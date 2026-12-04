import { CCTV_CAMERAS } from '@rust-saas/shared-types';
import { useMemo, useState } from 'react';

export function CctvTab() {
  const [cctvQuery, setCctvQuery] = useState('');
  const [cctvMonument, setCctvMonument] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const cctvMonuments = useMemo(() => Array.from(new Set(CCTV_CAMERAS.map((c) => c.monument))), []);
  const filteredCameras = useMemo(() => {
    const q = cctvQuery.trim().toLowerCase();
    return CCTV_CAMERAS.filter((c) => {
      if (cctvMonument && c.monument !== cctvMonument) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.monument.toLowerCase().includes(q)
      );
    });
  }, [cctvQuery, cctvMonument]);

  return (
    <section className="rc-panel rc-enter flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">
            📷 Камеры CCTV ({filteredCameras.length}/{CCTV_CAMERAS.length})
          </h2>
          <p className="text-xs text-app-muted">
            Нажмите на карточку, чтобы скопировать код камеры для компьютерной станции
          </p>
        </div>
        {copiedCode && <span className="text-xs font-medium text-emerald-400">Скопировано: {copiedCode}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          value={cctvQuery}
          onChange={(e) => setCctvQuery(e.target.value)}
          placeholder="Поиск кода или названия (OILRIG, SILO...)"
          className="min-w-44 flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-xs text-app-text outline-none focus:border-app-accent"
        />
        <select
          value={cctvMonument}
          onChange={(e) => setCctvMonument(e.target.value)}
          className="rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-xs text-app-text"
        >
          <option value="">Все монументы</option>
          {cctvMonuments.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {filteredCameras.map((cam) => (
          <button
            key={`${cam.monument}-${cam.code}`}
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(cam.code);
              setCopiedCode(cam.code);
            }}
            className="flex items-center justify-between rounded-lg border border-white/5 bg-app-bg px-3 py-2 text-left text-xs transition hover:border-white/15 hover:bg-white/5"
          >
            <div className="min-w-0">
              <div className="truncate font-medium text-white">{cam.name}</div>
              <div className="truncate text-[10px] text-app-muted">{cam.monument}</div>
            </div>
            <code className="ml-2 shrink-0 rounded bg-app-surface px-2 py-0.5 font-mono text-[11px] text-app-accent">
              {cam.code}
            </code>
          </button>
        ))}
      </div>
    </section>
  );
}
