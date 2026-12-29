import { useT } from '@open-codesign/i18n';
import type { LibraryDesignSystemDetail } from '@open-codesign/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCodesignStore } from '../store';
import '../views/hub/DesignSystemsTab.css';

export function DesignSystemWorkspaceActions() {
  const t = useT();
  const id = useCodesignStore((s) => s.currentDesignId);
  const design = useCodesignStore((s) => s.designs.find((d) => d.id === s.currentDesignId));
  const running = useCodesignStore((s) =>
    s.currentDesignId ? Boolean(s.generationByDesign[s.currentDesignId]) : false,
  );
  const source = useCodesignStore((s) => s.previewSource);
  const [detail, setDetail] = useState<LibraryDesignSystemDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState('');
  const systemId = design?.designSystemId;
  const previousRun = useRef(false);
  const active = useRef(id);
  active.current = id;
  const validate = useCallback(async () => {
    if (!systemId || !window.codesign?.designSystems) return;
    const ticket = id;
    setBusy(true);
    setConfirmReset(false);
    setError('');
    try {
      const result = await window.codesign.designSystems.validate(systemId);
      if (active.current === ticket) {
        useCodesignStore.getState().setPreviewSource(result.previewSource);
        setDetail(result);
      }
    } catch (err) {
      if (active.current === ticket) setError(String(err));
    } finally {
      if (active.current === ticket) setBusy(false);
    }
  }, [id, systemId]);
  const resetSample = useCallback(async () => {
    if (!systemId || !detail || !window.codesign?.designSystems?.resetSample) return;
    const ticket = id;
    setBusy(true);
    setError('');
    try {
      const refreshed = await window.codesign.designSystems.resetSample(
        systemId,
        detail.fingerprint,
      );
      if (active.current === ticket) {
        useCodesignStore.getState().setPreviewSource(refreshed.previewSource);
        setDetail(refreshed);
        setConfirmReset(false);
      }
    } catch (err) {
      if (active.current === ticket) setError(String(err));
    } finally {
      if (active.current === ticket) setBusy(false);
    }
  }, [detail, id, systemId]);
  useEffect(() => {
    let live = true;
    setDetail(null);
    setConfirmReset(false);
    setError('');
    setBusy(false);
    if (systemId && source !== null && window.codesign?.designSystems)
      void window.codesign.designSystems
        .get(systemId)
        .then((result) => {
          if (live) setDetail(result);
        })
        .catch((err) => {
          if (live) setError(String(err));
        });
    return () => {
      live = false;
    };
  }, [systemId, source]);
  useEffect(() => {
    if (previousRun.current && !running && systemId) void validate();
    previousRun.current = running;
  }, [running, systemId, validate]);
  if (!id || typeof window === 'undefined' || !window.codesign?.designSystems) return null;
  const warnings = detail?.system.warnings ?? [];
  const canResetSample = Boolean(
    detail && !detail.system.builtin && detail.system.sampleMode === 'custom',
  );
  return (
    <div className="system-library-actions">
      {systemId ? (
        <>
          <span className="system-status" title={detail?.system.issues.join('\n')}>
            {t(detail?.system.status === 'ready' ? 'library.ready' : 'library.draft')}
          </span>
          {canResetSample && (
            <span className="system-status" data-design-system-sample-mode="custom">
              {t('library.sampleModeCustom')}
            </span>
          )}
          {warnings.length > 0 && (
            <span className="system-status system-status-warning" title={warnings.join('\n')}>
              {t('library.checkWarnings', { count: warnings.length })}
            </span>
          )}
          <button
            type="button"
            className="system-action"
            disabled={busy || running}
            onClick={() => void validate()}
          >
            {t(busy ? 'library.checking' : 'library.validate')}
          </button>
          {canResetSample &&
            (confirmReset ? (
              <>
                <button
                  type="button"
                  className="system-action primary"
                  disabled={busy || running}
                  onClick={() => void resetSample()}
                >
                  {t('library.confirm')}
                </button>
                <button
                  type="button"
                  className="system-action"
                  disabled={busy || running}
                  onClick={() => setConfirmReset(false)}
                >
                  {t('library.cancel')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="system-action"
                disabled={busy || running}
                onClick={() => setConfirmReset(true)}
              >
                {t('library.resetSample')}
              </button>
            ))}
          <button
            type="button"
            className="system-action"
            disabled={busy || running}
            onClick={() => {
              const store = useCodesignStore.getState();
              store.setHubTab('resources');
              store.setView('hub');
            }}
          >
            {t('library.back')}
          </button>
        </>
      ) : (
        <button
          type="button"
          className="system-action"
          disabled={!source || busy || running}
          onClick={() => {
            setBusy(true);
            setError('');
            void window.codesign?.designSystems
              .import(id)
              .then((imported) => {
                if (!imported || active.current !== id) return;
                const store = useCodesignStore.getState();
                store.setHubTab('resources');
                store.setView('hub');
              })
              .catch((err) => setError(String(err)))
              .finally(() => setBusy(false));
          }}
        >
          {t('library.saveFromDesign')}
        </button>
      )}
      {error || detail?.system.issues.length ? (
        <span
          className="system-error"
          role="alert"
          title={error || detail?.system.issues.join('\n')}
        >
          {error || detail?.system.issues[0]}
        </span>
      ) : null}
    </div>
  );
}
