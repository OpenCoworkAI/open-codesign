import { useT } from '@open-codesign/i18n';
import { ChevronDown, Loader2, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProviderRow } from '../../../preload/index';
import { recordAction } from '../lib/action-timeline';
import { useCodesignStore } from '../store';

interface ModelSwitcherProps {
  variant: 'topbar' | 'sidebar';
}

interface DiscoveryState {
  key: string;
  models: string[] | null;
  loading: boolean;
  hintKey: string | null;
}

export function buildModelDiscoveryKey(
  config: { provider?: string | null; baseUrl?: string | null; hasKey?: boolean } | null,
): string | null {
  if (!config?.provider) return null;
  return `${config.provider}\0${config.baseUrl ?? ''}\0${config.hasKey ? '1' : '0'}`;
}

// Below this threshold the search input just adds UI chrome for no real win —
// a user with ~12 models can eyeball and scroll the list without filtering.
// Above it, scrolling becomes a chore (community feedback: providers like
// DeepSeek/Zhipu return 40+ IDs).
const SEARCH_VISIBILITY_THRESHOLD = 12;

function titleCaseWords(value: string): string {
  return value
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => {
      if (/^[A-Z0-9]+$/.test(word)) return word;
      return `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`;
    })
    .join(' ');
}

export function formatProviderLabel(label: string): string {
  const trimmed = label.trim();
  if (trimmed.length === 0) return label;
  if (/^[a-z0-9_-]+$/i.test(trimmed) && /[-_]/.test(trimmed)) return titleCaseWords(trimmed);
  return trimmed;
}

export function formatCompactProviderLabel(label: string): string {
  const formatted = formatProviderLabel(label);
  const compact = formatted
    .replace(/\s+\(imported\)$/i, '')
    .replace(/\s+Imported$/i, '')
    .trim();
  return compact.length > 0 ? compact : formatted;
}

export function formatModelLabel(model: string): string {
  const leaf = model.includes('/') ? (model.split('/').pop() ?? model) : model;
  const gpt = leaf.match(/^gpt[-_]?(.+)$/i);
  if (gpt?.[1]) return `GPT-${gpt[1]}`;
  const claude = leaf.match(/^claude[-_](sonnet|opus|haiku)[-_](.+)$/i);
  if (claude?.[1] && claude[2])
    return `Claude ${titleCaseWords(claude[1])} ${claude[2].replace(/-/g, '.')}`;
  const gemini = leaf.match(/^gemini[-_](.+)$/i);
  if (gemini?.[1]) return `Gemini ${gemini[1].replace(/-/g, ' ')}`;
  return leaf;
}

export function formatCompactModelLabel(providerLabel: string, modelLabel: string): string {
  const providerLower = providerLabel.toLowerCase();
  if (
    (providerLower.includes('claude') || providerLower.includes('anthropic')) &&
    modelLabel.startsWith('Claude ')
  ) {
    return modelLabel.slice('Claude '.length);
  }
  return modelLabel;
}

/**
 * Case-insensitive substring filter. Exported for unit tests — inlining it
 * into a useMemo would work, but a pure helper documents the "empty query
 * returns everything" and "trim" rules without reading the component.
 */
export function filterModels(models: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return models;
  return models.filter((m) => m.toLowerCase().includes(q));
}

export function ModelSwitcher({ variant }: ModelSwitcherProps) {
  const t = useT();
  const config = useCodesignStore((s) => s.config);
  const setConfig = useCodesignStore((s) => s.completeOnboarding);
  const reportableErrorToast = useCodesignStore((s) => s.reportableErrorToast);

  const [open, setOpen] = useState(false);
  const [discovery, setDiscovery] = useState<DiscoveryState | null>(null);
  const [providerRows, setProviderRows] = useState<ProviderRow[] | null>(null);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const discoveryRef = useRef<DiscoveryState | null>(null);
  const discoveryRequestIdRef = useRef(0);

  const provider = config?.provider ?? null;
  const currentModel = config?.modelPrimary ?? null;
  const discoveryKey = buildModelDiscoveryKey(config);
  const activeKeyRef = useRef<string | null>(discoveryKey);
  activeKeyRef.current = discoveryKey;

  const updateDiscovery = useCallback((next: DiscoveryState | null): void => {
    discoveryRef.current = next;
    setDiscovery(next);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Reset the filter every time the dropdown closes so the next open starts
  // fresh — otherwise a stale query from a previous session silently hides
  // models and looks like a loading bug.
  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  // Invalidate cached discovery, errors, search query, and in-flight requests
  // whenever the active provider or endpoint configuration changes.
  useEffect(() => {
    discoveryRequestIdRef.current += 1;
    setQuery('');
    if (discoveryRef.current !== null && discoveryRef.current.key !== discoveryKey) {
      updateDiscovery(null);
    }
  }, [discoveryKey, updateDiscovery]);

  // Load provider rows initially and refresh whenever the active provider changes
  useEffect(() => {
    if (!provider || !window.codesign?.settings?.listProviders) return;
    let cancelled = false;
    void window.codesign.settings
      .listProviders()
      .then((rows) => {
        if (!cancelled) setProviderRows(rows);
      })
      .catch(() => {
        if (!cancelled) setProviderRows((prev) => prev ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [provider]);

  useEffect(() => {
    if (!open || !discoveryKey || !provider || !window.codesign?.models?.listForProvider) return;
    const current = discoveryRef.current;
    if (
      current !== null &&
      current.key === discoveryKey &&
      !current.loading &&
      current.models !== null
    ) {
      return;
    }
    const requestId = ++discoveryRequestIdRef.current;
    const requestedKey = discoveryKey;
    let cancelled = false;
    updateDiscovery({ key: requestedKey, models: null, loading: true, hintKey: null });
    void window.codesign.models
      .listForProvider(provider)
      .then((res) => {
        if (
          cancelled ||
          discoveryRequestIdRef.current !== requestId ||
          activeKeyRef.current !== requestedKey
        ) {
          return;
        }
        if (res.ok) {
          updateDiscovery({
            key: requestedKey,
            models: res.models,
            loading: false,
            hintKey: null,
          });
        } else {
          updateDiscovery({
            key: requestedKey,
            models: [],
            loading: false,
            hintKey: res.hintKey ?? null,
          });
        }
      })
      .catch(() => {
        if (
          cancelled ||
          discoveryRequestIdRef.current !== requestId ||
          activeKeyRef.current !== requestedKey
        ) {
          return;
        }
        updateDiscovery({ key: requestedKey, models: [], loading: false, hintKey: null });
      });
    return () => {
      cancelled = true;
      if (discoveryRequestIdRef.current === requestId) {
        discoveryRequestIdRef.current += 1;
      }
      if (discoveryRef.current?.key === requestedKey && discoveryRef.current.loading) {
        updateDiscovery(null);
      }
    };
  }, [open, discoveryKey, provider, updateDiscovery]);

  const hasDiscoveryApi = Boolean(
    typeof window !== 'undefined' && window.codesign?.models?.listForProvider,
  );
  const activeDiscovery =
    discoveryKey !== null && discovery !== null && discovery.key === discoveryKey
      ? discovery
      : null;
  const models = activeDiscovery?.models ?? null;
  const discoveryHintKey = activeDiscovery?.hintKey ?? null;
  const loading = Boolean(
    open &&
      discoveryKey !== null &&
      hasDiscoveryApi &&
      (activeDiscovery === null || activeDiscovery.loading),
  );

  const showSearch = (models?.length ?? 0) > SEARCH_VISIBILITY_THRESHOLD;

  // Auto-focus the search box once the model list arrives so users who
  // opened the dropdown with keyboard don't need to grab the mouse.
  useEffect(() => {
    if (open && showSearch && !loading) {
      searchInputRef.current?.focus();
    }
  }, [open, showSearch, loading]);

  const filteredModels = useMemo(() => {
    if (models === null) return null;
    return filterModels(models, query);
  }, [models, query]);

  if (!provider || !currentModel) return null;

  const activeProviderRow = providerRows?.find((r) => r.provider === provider) ?? null;
  const fullProviderLabel = formatProviderLabel(activeProviderRow?.label ?? provider);
  const providerLabel = formatCompactProviderLabel(fullProviderLabel);
  const modelLabel = formatModelLabel(currentModel);
  const compactModelLabel = formatCompactModelLabel(providerLabel, modelLabel);

  async function switchModel(model: string, sourceKey: string) {
    if (
      !window.codesign ||
      !provider ||
      !discoveryKey ||
      sourceKey !== discoveryKey ||
      activeKeyRef.current !== discoveryKey ||
      model === currentModel
    ) {
      setOpen(false);
      return;
    }
    try {
      const next = await window.codesign.settings.setActiveProvider({
        provider,
        modelPrimary: model,
      });
      recordAction({ type: 'provider.switch', data: { provider, modelId: model } });
      setConfig(next);
    } catch (err) {
      reportableErrorToast({
        code: 'PROVIDER_MODEL_SAVE_FAILED',
        scope: 'settings',
        title: t('settings.providers.toast.modelSaveFailed'),
        description: err instanceof Error ? err.message : t('settings.common.unknownError'),
        ...(err instanceof Error && err.stack !== undefined ? { stack: err.stack } : {}),
        context: { provider, model },
      });
    } finally {
      setOpen(false);
      discoveryRequestIdRef.current += 1;
      updateDiscovery(null);
    }
  }

  const isSidebar = variant === 'sidebar';

  return (
    <div
      ref={rootRef}
      className={isSidebar ? 'relative min-w-0 max-w-full' : 'relative w-full min-w-0'}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={
          isSidebar
            ? 'inline-flex min-h-[var(--space-6)] max-w-full min-w-0 items-center gap-[var(--space-1)] rounded-[var(--radius-sm)] px-[2px] text-[var(--text-sm)] text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text-secondary)] cursor-pointer'
            : 'inline-flex h-10 w-full min-w-0 items-center gap-[var(--space-2)] rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-[var(--space-3)] select-none whitespace-nowrap transition-colors hover:bg-[var(--color-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]'
        }
        aria-haspopup="listbox"
        aria-expanded={open}
        title={isSidebar ? currentModel : `${fullProviderLabel} · ${currentModel}`}
      >
        {isSidebar ? (
          <span className="truncate" style={{ fontFamily: 'var(--font-sans)' }}>
            {modelLabel}
          </span>
        ) : (
          <span className="inline-flex min-w-0 flex-1 items-center gap-[6px] overflow-hidden text-[var(--text-xs)] leading-none">
            <span className="min-w-0 basis-[45%] truncate text-[var(--color-text-secondary)]">
              {providerLabel}
            </span>
            <span className="shrink-0 text-[var(--color-border-strong)]">·</span>
            <span
              className="min-w-0 basis-[55%] truncate text-[var(--color-text-muted)]"
              style={{ fontFamily: 'var(--font-sans)' }}
            >
              {compactModelLabel}
            </span>
          </span>
        )}
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''} ${isSidebar ? '' : 'text-[var(--color-text-muted)]'}`}
          aria-hidden
        />
      </button>

      {open ? (
        <div
          role="listbox"
          className={`absolute z-50 overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] shadow-[var(--shadow-card)] ${
            isSidebar
              ? 'bottom-full mb-[var(--space-1)] left-0 min-w-[220px]'
              : 'top-full mt-[var(--space-1)] right-0 min-w-[320px] max-w-[calc(100vw-2*var(--space-5))]'
          }`}
        >
          {showSearch && (
            <div className="relative p-[var(--space-2)] border-b border-[var(--color-border-muted)]">
              <Search
                className="absolute left-[calc(var(--space-2)+var(--space-2))] top-1/2 -translate-y-1/2 w-[var(--size-icon-xs)] h-[var(--size-icon-xs)] text-[var(--color-text-muted)] pointer-events-none"
                aria-hidden
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('topbar.modelSwitcher.searchPlaceholder', {
                  defaultValue: 'Search models…',
                })}
                aria-label={t('topbar.modelSwitcher.searchAriaLabel', {
                  defaultValue: 'Filter models by name',
                })}
                className="w-full h-[var(--size-control-xs)] pr-[calc(var(--space-2)+var(--size-icon-sm))] rounded-[var(--radius-sm)] bg-transparent border-0 text-[var(--text-xs)] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-focus-ring)]"
                style={{
                  fontFamily: 'var(--font-mono)',
                  paddingLeft: 'calc(var(--space-2) + var(--size-icon-xs) + var(--space-1_5))',
                }}
              />
              {query.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label={t('topbar.modelSwitcher.clearSearch', {
                    defaultValue: 'Clear search',
                  })}
                  className="absolute right-[calc(var(--space-2)+var(--space-1))] top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-[var(--size-icon-sm)] h-[var(--size-icon-sm)] rounded-full text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-hover)] transition-colors"
                >
                  <X className="w-[var(--size-icon-xs)] h-[var(--size-icon-xs)]" aria-hidden />
                </button>
              )}
            </div>
          )}

          <div className="codesign-scroll-area max-h-[280px] overflow-y-auto py-[var(--space-1)]">
            {loading ? (
              <div className="flex items-center justify-center py-[var(--space-3)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--color-text-muted)]" />
              </div>
            ) : activeDiscovery && filteredModels && filteredModels.length > 0 ? (
              filteredModels.map((m) => {
                const isActive = m === currentModel;
                return (
                  <button
                    key={m}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onClick={() => void switchModel(m, activeDiscovery.key)}
                    className={`relative w-full text-left px-[var(--space-3)] py-[var(--space-1_5)] text-[12px] [overflow-wrap:anywhere] transition-colors ${
                      isActive
                        ? 'bg-[var(--color-surface-hover)] font-medium text-[var(--color-text-primary)]'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]'
                    }`}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {isActive && (
                      <span
                        aria-hidden
                        className="absolute left-0 top-[3px] bottom-[3px] w-[2px] rounded-r-full bg-[var(--color-accent)]"
                      />
                    )}
                    {m}
                  </button>
                );
              })
            ) : models && models.length > 0 && query.trim().length > 0 ? (
              // Had models, filter produced none — distinct copy so the user
              // knows their search term, not the provider, is the reason the
              // list is empty.
              <div className="px-[var(--space-3)] py-[var(--space-2)] text-[var(--text-xs)] text-[var(--color-text-muted)]">
                {t('topbar.modelSwitcher.noMatches', {
                  defaultValue: 'No models match "{{query}}"',
                  query: query.trim(),
                })}
              </div>
            ) : (
              <div className="px-[var(--space-3)] py-[var(--space-2)] text-[var(--text-xs)] leading-5 text-[var(--color-text-muted)]">
                {discoveryHintKey !== null ? t(discoveryHintKey) : t('settings.providers.noModel')}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
