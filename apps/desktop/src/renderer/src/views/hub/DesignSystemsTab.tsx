import { useT, useTranslation } from '@open-codesign/i18n';
import { buildPreviewDocument } from '@open-codesign/runtime';
import type {
  DesignSystemImportSummary,
  LibraryDesignSystem,
  LibraryDesignSystemDetail,
} from '@open-codesign/shared';
import { Copy, Download, FolderSearch, Plus, RotateCcw, Sparkles, Upload, X } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCodesignStore } from '../../store';
import { DesignSystemDetail } from './DesignSystemDetail';
import {
  collectBuiltinCategories,
  editLibrarySystem,
  formatAnalyzeCodebasePrompt,
  groupDesignSystems,
} from './design-system-actions';
import './DesignSystemsTab.css';

interface EmptyCodebaseState {
  directoryName: string;
  analysisToken: string;
  summary: DesignSystemImportSummary;
}

const thumbnailModules = import.meta.glob<string>('../../assets/design-systems/*.png', {
  eager: true,
  import: 'default',
});

const builtinThumbnails: Record<string, string> = Object.fromEntries(
  Object.entries(thumbnailModules).flatMap(([filePath, url]) => {
    const match = /\/([^/]+)\.png$/i.exec(filePath);
    return match?.[1] ? [[`builtin:${match[1]}`, url]] : [];
  }),
);

export function SystemDialog({
  children,
  title,
  onClose,
}: {
  children: ReactNode;
  title: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useT();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="system-dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="system-dialog-header">
        <h2>{title}</h2>
        <button
          type="button"
          className="system-action"
          aria-label={t('library.close')}
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function DesignSystemsTab() {
  const t = useT();
  const { i18n } = useTranslation();
  const hubTab = useCodesignStore((s) => s.hubTab);
  const designs = useCodesignStore((s) => s.designs);
  const generating = useCodesignStore((s) => s.generationByDesign);
  const openNewDesign = useCodesignStore((s) => s.openNewDesignDialog);
  const [systems, setSystems] = useState<LibraryDesignSystem[]>([]);
  const [detail, setDetail] = useState<LibraryDesignSystemDetail | null>(null);
  const [form, setForm] = useState<
    'create' | 'import' | 'rename' | 'delete' | 'reset-sample' | 'empty-codebase' | null
  >(null);
  const [emptyImport, setEmptyImport] = useState<EmptyCodebaseState | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const api = typeof window === 'undefined' ? undefined : window.codesign?.designSystems;
  const refresh = useCallback(async () => {
    if (api) {
      setSystems(await api.list());
      setLoaded(true);
    }
  }, [api]);
  const work = useCallback(
    async (action: () => Promise<void>) => {
      setBusy(true);
      setError('');
      try {
        await action();
        await refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );
  useEffect(() => {
    if (hubTab !== 'resources') return;
    let live = true;
    void refresh().catch((err) => {
      if (live) setError(String(err));
    });
    return () => {
      live = false;
    };
  }, [hubTab, refresh]);
  const groups = groupDesignSystems(systems);
  const categories = useMemo(() => collectBuiltinCategories(systems), [systems]);
  const activeCategory =
    categoryFilter === 'all' || categories.includes(categoryFilter) ? categoryFilter : 'all';
  const visibleBuiltins =
    activeCategory === 'all'
      ? groups.builtin
      : groups.builtin.filter((system) => system.category === activeCategory);
  const running = detail?.system.sessionDesignId
    ? Boolean(generating[detail.system.sessionDesignId])
    : false;
  const preview = useMemo(() => {
    if (!detail) return '';
    try {
      return buildPreviewDocument(detail.previewSource, {
        path: 'App.jsx',
        disableRemoteFonts: true,
        ...(detail.system.sessionDesignId
          ? { baseHref: `workspace://${detail.system.sessionDesignId}/` }
          : {}),
      });
    } catch {
      return '';
    }
  }, [detail]);

  function categoryLabel(category: string): string {
    const key = `library.categories.${category}`;
    return i18n.exists(key) ? t(key) : category;
  }

  function cardDescription(system: LibraryDesignSystem): string {
    if (!system.builtin) return system.description;
    const slug = system.id.split(':')[1];
    const key = slug ? `library.brand.${slug}` : undefined;
    return key && i18n.exists(key) ? t(key) : system.description;
  }

  function show(system: LibraryDesignSystem) {
    setForm(null);
    void work(async () => {
      if (api) setDetail(await api.get(system.id));
    });
  }
  function cards(items: LibraryDesignSystem[]) {
    return (
      <div className="system-cards">
        {items.map((system) => (
          <button
            type="button"
            className="system-card"
            key={system.id}
            onClick={() => show(system)}
            disabled={busy}
          >
            <div className="system-card-art">
              {(system.thumbnail ?? builtinThumbnails[system.id]) ? (
                <img
                  src={system.thumbnail ?? builtinThumbnails[system.id]}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <span>{system.name}</span>
              )}
            </div>
            <div className="system-card-body">
              <div className="system-card-heading">
                <strong>{system.name}</strong>
                <span className="system-status">
                  {t(system.status === 'ready' ? 'library.ready' : 'library.draft')}
                </span>
              </div>
              <p>{cardDescription(system)}</p>
              <small>{system.source.name}</small>
            </div>
          </button>
        ))}
      </div>
    );
  }
  function beginCreate() {
    setName('');
    setDescription('');
    setError('');
    setForm('create');
  }
  function close() {
    if (!busy) {
      setDetail(null);
      setForm(null);
      setEmptyImport(null);
      setError('');
    }
  }
  function closeDialog() {
    if (!busy) {
      setForm(null);
      setEmptyImport(null);
      setError('');
    }
  }

  return (
    <section className={`system-library${detail ? ' has-detail' : ''}`}>
      <div hidden={Boolean(detail)}>
        <header className="system-library-header">
          <div>
            <h2>{t('library.title')}</h2>
            <p>{t('library.subtitle')}</p>
          </div>
          <div className="system-library-actions">
            <button
              type="button"
              className="system-action"
              disabled={busy}
              onClick={() =>
                void work(async () => {
                  if (!api?.importDirectory) return;
                  const result = await api.importDirectory();
                  if (result.status === 'imported') {
                    setDetail(result.detail);
                  } else if (result.status === 'empty') {
                    setEmptyImport({
                      directoryName: result.directoryName,
                      analysisToken: result.analysisToken,
                      summary: result.summary,
                    });
                    setForm('empty-codebase');
                  }
                })
              }
            >
              <FolderSearch size={16} />
              {t('library.importCodebase')}
            </button>
            <button
              type="button"
              className="system-action"
              disabled={busy}
              onClick={() => {
                setSourceId('');
                setError('');
                setForm('import');
              }}
            >
              <Upload size={16} />
              {t('library.fromDesign')}
            </button>
            <button
              type="button"
              className="system-action"
              disabled={busy}
              onClick={() =>
                void work(async () => {
                  if (api) {
                    const imported = await api.import();
                    if (imported) setDetail(imported);
                  }
                })
              }
            >
              {t('library.importFile')}
            </button>
            <button
              type="button"
              className="system-action primary"
              disabled={busy}
              onClick={beginCreate}
            >
              <Plus size={16} />
              {t('library.new')}
            </button>
          </div>
        </header>
        {error && !detail && !form && (
          <p role="alert" className="system-error">
            {error}
          </p>
        )}
        {!loaded && <p role="status">{t('library.loading')}</p>}
        <section className="system-group">
          <div className="system-group-header">
            <h3>{t('library.builtin')}</h3>
            {categories.length > 1 && (
              <div
                role="tablist"
                aria-label={t('library.builtin')}
                className="system-category-filters"
              >
                {['all', ...categories].map((category) => (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={activeCategory === category}
                    className="system-category-pill"
                    onClick={() => setCategoryFilter(category)}
                  >
                    {categoryLabel(category)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {cards(visibleBuiltins)}
        </section>
        <section className="system-group">
          <h3>{t('library.mine')}</h3>
          {groups.personal.length ? (
            cards(groups.personal)
          ) : (
            <p className="system-empty">{t('library.empty')}</p>
          )}
        </section>
      </div>
      {detail && (
        <DesignSystemDetail
          detail={detail}
          preview={preview}
          busy={busy}
          error={error}
          onClose={close}
        >
          <button
            type="button"
            className="system-action primary"
            disabled={busy || running || detail.system.status !== 'ready'}
            onClick={() => {
              const id = detail.system.id;
              close();
              openNewDesign(id);
            }}
          >
            {t('library.use')}
          </button>
          <button
            type="button"
            className="system-action"
            disabled={busy || running}
            onClick={() =>
              void work(async () => {
                if (api) {
                  const copy = await api.fork(detail.system.id);
                  setDetail(null);
                  await editLibrarySystem(copy.system.id);
                }
              })
            }
          >
            <Copy size={16} />
            {t('library.fork')}
          </button>
          {!detail.system.builtin && (
            <>
              <button
                type="button"
                className="system-action"
                disabled={busy || running}
                onClick={() =>
                  void work(async () => {
                    const id = detail.system.id;
                    setDetail(null);
                    await editLibrarySystem(id);
                  })
                }
              >
                {t('library.edit')}
              </button>
              <button
                type="button"
                className="system-action"
                disabled={busy || running}
                onClick={() =>
                  void work(async () => {
                    const id = detail.system.id;
                    setDetail(null);
                    await editLibrarySystem(id, t('library.refineBoardPrompt'));
                  })
                }
              >
                <Sparkles size={16} />
                {t('library.refineBoard')}
              </button>
              {detail.system.sampleMode === 'custom' && (
                <button
                  type="button"
                  className="system-action"
                  disabled={busy || running}
                  onClick={() => {
                    setError('');
                    setForm('reset-sample');
                  }}
                >
                  <RotateCcw size={16} />
                  {t('library.resetSample')}
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className="system-action"
            disabled={busy || running}
            onClick={() =>
              void work(async () => {
                if (api) setDetail(await api.validate(detail.system.id));
              })
            }
          >
            {busy
              ? t('library.checking')
              : t(detail.system.builtin ? 'library.checkPreview' : 'library.validate')}
          </button>
          <button
            type="button"
            className="system-action"
            disabled={busy || running}
            onClick={() =>
              void work(async () => {
                await api?.export(detail.system.id);
              })
            }
          >
            <Download size={16} />
            {t('library.export')}
          </button>
          {!detail.system.builtin && (
            <>
              <button
                type="button"
                className="system-action"
                disabled={busy || running}
                onClick={() => {
                  setName(detail.system.name);
                  setDescription(detail.system.description);
                  setForm('rename');
                }}
              >
                {t('library.rename')}
              </button>
              <button
                type="button"
                className="system-action"
                disabled={busy || running}
                onClick={() => setForm('delete')}
              >
                {t('library.delete')}
              </button>
            </>
          )}
        </DesignSystemDetail>
      )}
      {form && (
        <SystemDialog
          title={t(
            form === 'create'
              ? 'library.new'
              : form === 'import'
                ? 'library.fromDesign'
                : form === 'reset-sample'
                  ? 'library.resetSampleTitle'
                  : form === 'empty-codebase'
                    ? 'library.emptyCodebaseTitle'
                    : `library.${form}`,
          )}
          onClose={closeDialog}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void work(async () => {
                if (!api) return;
                if (form === 'create') {
                  const created = await api.create(name, description);
                  setForm(null);
                  await editLibrarySystem(
                    created.system.id,
                    description.trim()
                      ? `${t('library.createPrompt')}\n\n${description}`
                      : undefined,
                  );
                } else if (form === 'import') {
                  const imported = await api.import(sourceId);
                  if (imported) {
                    setForm(null);
                    setDetail(imported);
                  }
                } else if (form === 'rename' && detail) {
                  setDetail(await api.update(detail.system.id, name, description));
                  setForm(null);
                } else if (form === 'delete' && detail) {
                  await api.remove(detail.system.id);
                  setDetail(null);
                  setForm(null);
                } else if (form === 'reset-sample' && detail && api.resetSample) {
                  const refreshed = await api.resetSample(detail.system.id, detail.fingerprint);
                  setDetail(refreshed);
                  setForm(null);
                } else if (form === 'empty-codebase' && emptyImport && api.analyzeCodebase) {
                  const analyzed = await api.analyzeCodebase(emptyImport.analysisToken);
                  setForm(null);
                  setEmptyImport(null);
                  setDetail(null);
                  await editLibrarySystem(analyzed.systemId, formatAnalyzeCodebasePrompt(analyzed));
                }
              });
            }}
          >
            {(form === 'create' || form === 'rename') && (
              <>
                <label>
                  {t('library.name')}
                  <input
                    name="name"
                    required
                    maxLength={160}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={busy}
                  />
                </label>
                <label>
                  {t('library.description')}
                  <textarea
                    name="description"
                    rows={4}
                    maxLength={2000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={busy}
                  />
                </label>
              </>
            )}
            {form === 'import' && (
              <label>
                {t('library.chooseDesign')}
                <select
                  value={sourceId}
                  required
                  onChange={(e) => setSourceId(e.target.value)}
                  disabled={busy}
                >
                  <option value="">{t('library.chooseDesign')}</option>
                  {designs
                    .filter((d) => !d.designSystemId && !d.deletedAt && d.workspacePath)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {form === 'delete' && <p>{t('library.deleteHint')}</p>}
            {form === 'reset-sample' && <p>{t('library.resetSampleConfirm')}</p>}
            {form === 'empty-codebase' && emptyImport && (
              <div>
                <p>
                  {t('library.emptyCodebaseBody', {
                    name: emptyImport.directoryName,
                    visited: emptyImport.summary.visitedFiles,
                  })}
                </p>
                <p>{t('library.emptyCodebaseHint')}</p>
                <p className="system-import-report-meta">
                  {t('library.importReportSkipped', emptyImport.summary.reportCounts)}
                </p>
                {emptyImport.summary.examples.length > 0 && (
                  <ul className="system-import-examples">
                    {emptyImport.summary.examples.slice(0, 6).map((item, idx) => (
                      <li key={`${idx}:${item.kind}:${item.label}`}>
                        <span className="system-import-example-kind">[{item.kind}]</span>
                        <strong>{item.label}</strong> — {item.detail}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {error && (
              <p role="alert" className="system-error">
                {error}
              </p>
            )}
            <div className="system-library-actions">
              <button type="button" className="system-action" disabled={busy} onClick={closeDialog}>
                {t('library.cancel')}
              </button>
              <button type="submit" className="system-action primary" disabled={busy}>
                {t(
                  busy
                    ? 'library.loading'
                    : form === 'empty-codebase'
                      ? 'library.analyzeWithAi'
                      : 'library.confirm',
                )}
              </button>
            </div>
          </form>
        </SystemDialog>
      )}
    </section>
  );
}
