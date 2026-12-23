const { useState } = React;

const TOKENS = {
  colors: {
    primary: '#000000',
    secondary: '#37352F',
    background: '#FFFFFF',
    surface: '#F7F6F3',
    text: '#37352F',
    muted: '#787774',
    border: '#E9E9E7',
    accent: '#2383E2',
    highlightYellow: '#FBF3DB',
    highlightBlue: '#DDEBF1',
    highlightPink: '#FAE4E4',
    red: '#E03E3E',
    green: '#0F7B6C',
  },
  typography: {
    display: {
      fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
      fontWeight: 700,
      lineHeight: 1.2,
      letterSpacing: '-0.02em',
    },
    body: {
      fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '-0.003em',
    },
    mono: {
      fontFamily: 'iA Writer Mono, JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '3px',
    md: '6px',
    lg: '10px',
    full: '9999px',
  },
  spacing: {
    unit: 4,
    xs: '4px',
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '24px',
    '2xl': '32px',
    '3xl': '48px',
    '4xl': '64px',
    '5xl': '96px',
    '6xl': '128px',
  },
  components: {
    'button-primary': {
      backgroundColor: '#000000',
      textColor: '#FFFFFF',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#F7F6F3',
      textColor: '#37352F',
      rounded: '6px',
      padding: '12px',
    },
  },
};

function hexToLum(hex) {
  const clean = hex.replace('#', '');
  const nums = [0, 2, 4].map((i) => {
    const v = parseInt(clean.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * nums[0] + 0.7152 * nums[1] + 0.0722 * nums[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = hexToLum(hexA);
  const l2 = hexToLum(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const CALLOUT_TINTS = [
  { key: 'highlightYellow', label: 'Amber Note', bg: '#FBF3DB', badge: 'GUIDANCE' },
  { key: 'highlightBlue', label: 'Info Callout', bg: '#DDEBF1', badge: 'CONTEXT' },
  { key: 'highlightPink', label: 'Review Flag', bg: '#FAE4E4', badge: 'ATTENTION' },
];

const COLOR_GROUPS = [
  {
    title: 'Warm Paper Neutrals',
    items: [
      { key: 'background', role: 'Document sheet white' },
      { key: 'surface', role: 'Warm ivory sidebar' },
      { key: 'border', role: 'Whisper hairline' },
      { key: 'muted', role: 'Warm secondary caption' },
      { key: 'text', role: 'Warm near-black body ink' },
      { key: 'secondary', role: 'Warm charcoal controls' },
      { key: 'primary', role: 'Wordmark & primary CTA' },
    ],
  },
  {
    title: 'Pastel Callout Surfaces',
    items: [
      { key: 'highlightYellow', role: 'Warm note callout block' },
      { key: 'highlightBlue', role: 'Reference callout block' },
      { key: 'highlightPink', role: 'Caution callout block' },
    ],
  },
  {
    title: 'Inline Text & Link Accents',
    items: [
      { key: 'accent', role: 'Links & block selection' },
      { key: 'green', role: 'Completed / verified tag' },
      { key: 'red', role: 'Inline alert / code highlight' },
    ],
  },
];

const CSS = `
  .not-root, .not-root * { box-sizing: border-box; }
  .not-root {
    min-height: 100vh;
    background: #FFFFFF;
    color: #37352F;
    font-family: Inter, system-ui, -apple-system, sans-serif;
    font-size: 15px;
    line-height: 1.5;
    letter-spacing: -0.003em;
    -webkit-font-smoothing: antialiased;
  }
  .not-side-item {
    width: 100%;
    height: 28px;
    padding: 0 10px;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: #37352F;
    font-family: Inter, system-ui, -apple-system, sans-serif;
    font-size: 13px;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
  }
  .not-side-item:hover { background: #E9E9E7; }
  .not-side-item[aria-selected="true"] {
    background: #E9E9E7;
    font-weight: 600;
  }
  .not-btn-primary {
    background: #000000;
    color: #FFFFFF;
    border: none;
    border-radius: 6px;
    height: 30px;
    padding: 0 12px;
    font-family: Inter, system-ui, -apple-system, sans-serif;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: opacity 120ms ease;
  }
  .not-btn-primary:hover { opacity: 0.86; }
  .not-btn-ghost {
    background: transparent;
    color: #37352F;
    border: 1px solid #E9E9E7;
    border-radius: 6px;
    height: 30px;
    padding: 0 10px;
    font-family: Inter, system-ui, -apple-system, sans-serif;
    font-size: 13px;
    cursor: pointer;
  }
  .not-btn-ghost:hover { background: #F7F6F3; }
  .not-block {
    position: relative;
    padding: 4px 8px 4px 26px;
    border-radius: 3px;
    transition: background-color 100ms ease;
  }
  .not-block:hover { background: #F7F6F3; }
  .not-block:hover .not-handle { opacity: 1; }
  .not-handle {
    position: absolute;
    left: 4px;
    top: 8px;
    color: #787774;
    font-size: 12px;
    letter-spacing: -1px;
    opacity: 0.25;
    user-select: none;
    transition: opacity 100ms ease;
  }
  .not-input {
    border: 1px solid transparent;
    border-radius: 3px;
    background: transparent;
    color: #37352F;
    font-family: Inter, system-ui, -apple-system, sans-serif;
    font-size: 14px;
    padding: 5px 8px;
    outline: none;
    width: 100%;
  }
  .not-input:hover { background: #F7F6F3; }
  .not-input:focus {
    background: #FFFFFF;
    border-color: #2383E2;
  }
`;

function NotionMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="3" stroke="#000000" strokeWidth="1.8" fill="#FFFFFF" />
      <path d="M8.5 16.5V7.5L15.5 16.5V7.5" stroke="#000000" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DragHandle() {
  return (
    <span className="not-handle" aria-hidden="true">
      ⋮⋮
    </span>
  );
}

function App() {
  const [activePage, setActivePage] = useState('Design System');
  const [calloutIdx, setCalloutIdx] = useState(0);
  const [published, setPublished] = useState(false);
  const [toggleOpen, setToggleOpen] = useState(true);
  const [tasks, setTasks] = useState([
    { id: 't1', text: 'Keep document body copy set in warm near-black #37352F', done: true },
    { id: 't2', text: 'Reserve pastel yellow, blue, and pink exclusively for callout blocks', done: true },
    { id: 't3', text: 'Publish updated Q2 workspace handbook tokens to team wiki', done: false },
  ]);
  const [noteInput, setNoteInput] = useState('Single-column notebook rhythm — 760px measure');

  const activeCallout = CALLOUT_TINTS[calloutIdx];
  const doneCount = tasks.filter((t) => t.done).length;

  function toggleTask(id) {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  }

  return (
    <main className="not-root">
      <style>{CSS}</style>
      <div
        data-design-system-canvas
        style={{
          width: '100%',
          maxWidth: '1280px',
          margin: '0 auto',
          display: 'grid',
          gridTemplateColumns: '240px minmax(0, 1fr)',
          backgroundColor: TOKENS.colors.background,
          borderLeft: '1px solid ' + TOKENS.colors.border,
          borderRight: '1px solid ' + TOKENS.colors.border,
        }}
      >
        {/* Warm Ivory 240px Sidebar */}
        <aside
          style={{
            backgroundColor: TOKENS.colors.surface,
            borderRight: '1px solid ' + TOKENS.colors.border,
            padding: '16px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0 6px' }}>
            <NotionMark />
            <span style={{ fontWeight: 600, fontSize: '14px', color: TOKENS.colors.text }}>
              Studio Notebook
            </span>
          </div>

          <div>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: TOKENS.colors.muted,
                padding: '0 10px 6px 10px',
              }}
            >
              WORKSPACE PAGES
            </div>
            <nav
              data-design-system="components.navigation"
              role="tablist"
              aria-label="Workspace pages"
              style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}
            >
              {[
                { name: 'Design System', glyph: '◫' },
                { name: 'Product Handbook', glyph: '▤' },
                { name: 'Release Notes', glyph: '✦' },
              ].map((pg) => (
                <button
                  key={pg.name}
                  type="button"
                  role="tab"
                  className="not-side-item"
                  aria-selected={activePage === pg.name}
                  onClick={() => setActivePage(pg.name)}
                >
                  <span style={{ color: TOKENS.colors.muted, width: '14px', textAlign: 'center' }}>
                    {pg.glyph}
                  </span>
                  <span>{pg.name}</span>
                </button>
              ))}
            </nav>
          </div>

          <div
            style={{
              borderTop: '1px solid ' + TOKENS.colors.border,
              paddingTop: '14px',
              paddingLeft: '10px',
              paddingRight: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              fontSize: '12px',
              color: TOKENS.colors.muted,
            }}
          >
            <div style={{ fontWeight: 600, fontSize: '11px' }}>DOCUMENT STATUS</div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Tasks</span>
              <span style={{ color: TOKENS.colors.green, fontWeight: 600 }}>
                {doneCount}/{tasks.length} done
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Visibility</span>
              <span style={{ color: published ? TOKENS.colors.accent : TOKENS.colors.muted }}>
                {published ? 'Published' : 'Workspace'}
              </span>
            </div>
          </div>
        </aside>

        {/* Document Sheet Column */}
        <div style={{ backgroundColor: TOKENS.colors.background }}>
          {/* Top Document Breadcrumb Bar */}
          <header
            style={{
              height: '44px',
              padding: '0 24px',
              borderBottom: '1px solid ' + TOKENS.colors.border,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '13px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: TOKENS.colors.muted }}>
              <span>Studio Notebook</span>
              <span>/</span>
              <span style={{ color: TOKENS.colors.text, fontWeight: 500 }}>{activePage}</span>
              {published && (
                <span
                  style={{
                    fontSize: '11px',
                    padding: '1px 7px',
                    borderRadius: TOKENS.rounded.sm,
                    backgroundColor: TOKENS.colors.highlightBlue,
                    color: TOKENS.colors.text,
                  }}
                >
                  Live
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                className="not-btn-ghost"
                onClick={() => setCalloutIdx((i) => (i + 1) % CALLOUT_TINTS.length)}
              >
                Tint: {activeCallout.label}
              </button>
              <button
                type="button"
                className="not-btn-primary"
                data-design-system="components.button-primary"
                data-design-system-role="primary-button"
                onClick={() => setPublished((v) => !v)}
              >
                {published ? 'Shared to Web ✓' : 'Share Page'}
              </button>
            </div>
          </header>

          {/* Subtle Paper Cover Strip (warm pastels only, zero external images) */}
          <div
            style={{
              height: '92px',
              backgroundColor: TOKENS.colors.surface,
              borderBottom: '1px solid ' + TOKENS.colors.border,
              position: 'relative',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              padding: '0 48px',
            }}
          >
            <svg width="260" height="80" viewBox="0 0 260 80" fill="none" aria-hidden="true">
              <rect x="12" y="18" width="68" height="44" rx="6" fill="#FBF3DB" stroke="#E9E9E7" />
              <rect x="92" y="10" width="74" height="58" rx="6" fill="#DDEBF1" stroke="#E9E9E7" />
              <rect x="178" y="22" width="66" height="40" rx="6" fill="#FAE4E4" stroke="#E9E9E7" />
              <path d="M26 36H64M106 30H150M106 42H138M192 40H230" stroke="#37352F" strokeWidth="1.5" strokeLinecap="round" opacity="0.55" />
            </svg>
          </div>

          {/* Single-Column Document Canvas (~820px max width) */}
          <div style={{ maxWidth: '840px', margin: '0 auto', padding: '0 48px 56px 48px' }}>
            {/* Page Icon + H1 Title */}
            <div style={{ marginTop: '-28px', marginBottom: '20px' }}>
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: TOKENS.rounded.md,
                  backgroundColor: TOKENS.colors.background,
                  border: '1px solid ' + TOKENS.colors.border,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '12px',
                }}
              >
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M5 4H15L19 8V20H5V4Z" stroke="#37352F" strokeWidth="1.6" fill="#F7F6F3" />
                  <path d="M9 12H15M9 15.5H13.5" stroke="#37352F" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </div>
              <h1
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  fontSize: '34px',
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  color: TOKENS.colors.text,
                }}
              >
                {activePage} — Warm Paper Language
              </h1>
              <div
                style={{
                  marginTop: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  fontSize: '13px',
                  color: TOKENS.colors.muted,
                }}
              >
                <span>Owner: Design Systems</span>
                <span>·</span>
                <span style={{ color: TOKENS.colors.green }}>Status: Active</span>
                <span>·</span>
                <span style={{ color: TOKENS.colors.accent }}>#2383E2 Reference Link</span>
              </div>
            </div>

            {/* Interactive Pastel Callout Block */}
            <div className="not-block" style={{ marginBottom: '12px' }}>
              <DragHandle />
              <div
                style={{
                  backgroundColor: activeCallout.bg,
                  border: '1px solid ' + TOKENS.colors.border,
                  borderRadius: TOKENS.rounded.md,
                  padding: '14px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '16px',
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      letterSpacing: '0.04em',
                      color: TOKENS.colors.muted,
                      marginBottom: '4px',
                    }}
                  >
                    {activeCallout.badge} · {activeCallout.bg}
                  </div>
                  <div style={{ fontSize: '14px', color: TOKENS.colors.text }}>
                    A quiet paper notebook built from warm neutrals, single-column prose rhythm, and
                    restrained pastel callout blocks.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                  {CALLOUT_TINTS.map((tint, idx) => (
                    <button
                      key={tint.key}
                      type="button"
                      aria-label={'Switch callout to ' + tint.label}
                      onClick={() => setCalloutIdx(idx)}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: TOKENS.rounded.sm,
                        backgroundColor: tint.bg,
                        border:
                          idx === calloutIdx
                            ? '2px solid ' + TOKENS.colors.text
                            : '1px solid ' + TOKENS.colors.border,
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Interactive Checklist Blocks */}
            <div style={{ marginBottom: '12px' }}>
              {tasks.map((task) => (
                <div key={task.id} className="not-block">
                  <DragHandle />
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      cursor: 'pointer',
                      fontSize: '14px',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={task.done}
                      onChange={() => toggleTask(task.id)}
                      style={{ accentColor: TOKENS.colors.accent, width: '15px', height: '15px' }}
                    />
                    <span
                      style={{
                        textDecoration: task.done ? 'line-through' : 'none',
                        color: task.done ? TOKENS.colors.muted : TOKENS.colors.text,
                      }}
                    >
                      {task.text}
                    </span>
                  </label>
                </div>
              ))}
            </div>

            {/* Interactive Toggle Block + Inline Borderless Note Input */}
            <div className="not-block" style={{ marginBottom: '28px' }}>
              <DragHandle />
              <button
                type="button"
                onClick={() => setToggleOpen((o) => !o)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  fontFamily: TOKENS.typography.body.fontFamily,
                  fontSize: '14px',
                  fontWeight: 600,
                  color: TOKENS.colors.text,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span style={{ fontSize: '11px', color: TOKENS.colors.muted }}>
                  {toggleOpen ? '▼' : '▶'}
                </span>
                <span>Editable block note & inline code snippet</span>
              </button>
              {toggleOpen && (
                <div style={{ marginTop: '8px', paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <input
                    type="text"
                    className="not-input"
                    aria-label="Document block note"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                  <div
                    style={{
                      backgroundColor: TOKENS.colors.surface,
                      borderRadius: TOKENS.rounded.md,
                      padding: '10px 14px',
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '13px',
                      color: TOKENS.colors.text,
                    }}
                  >
                    <span style={{ color: TOKENS.colors.red }}>token</span>: warm-ink ={' '}
                    <span style={{ color: TOKENS.colors.green }}>#37352F</span> · sidebar = #F7F6F3
                  </div>
                </div>
              )}
            </div>

            <hr style={{ border: 'none', borderTop: '1px solid ' + TOKENS.colors.border, margin: '28px 0' }} />

            {/* SECTION 1: Colors (All 13 keys) */}
            <section data-design-system="colors" style={{ marginBottom: '40px' }}>
              <h2
                style={{
                  margin: '0 0 16px 0',
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 700,
                  fontSize: '24px',
                  lineHeight: 1.2,
                  letterSpacing: '-0.02em',
                }}
              >
                Color Tokens
              </h2>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {COLOR_GROUPS.map((group) => (
                  <div key={group.title}>
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: TOKENS.colors.muted,
                        marginBottom: '8px',
                      }}
                    >
                      {group.title}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: '8px' }}>
                      {group.items.map(({ key, role }) => {
                        const hex = TOKENS.colors[key];
                        const onWhite = contrastRatio(hex, '#FFFFFF');
                        const onInk = contrastRatio(hex, '#37352F');
                        const textCol = onInk >= onWhite ? '#37352F' : '#FFFFFF';
                        const ratio = Math.max(onWhite, onInk).toFixed(1);
                        return (
                          <div
                            key={key}
                            data-design-system={'colors.' + key}
                            style={{
                              border: '1px solid ' + TOKENS.colors.border,
                              borderRadius: TOKENS.rounded.md,
                              overflow: 'hidden',
                              backgroundColor: TOKENS.colors.background,
                            }}
                          >
                            <div
                              style={{
                                height: '48px',
                                backgroundColor: hex,
                                color: textCol,
                                padding: '6px 10px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'flex-end',
                                borderBottom: '1px solid ' + TOKENS.colors.border,
                                fontFamily: TOKENS.typography.mono.fontFamily,
                                fontSize: '11px',
                              }}
                            >
                              <span>{hex}</span>
                              <span>{ratio}:1</span>
                            </div>
                            <div style={{ padding: '8px 10px' }}>
                              <div style={{ fontSize: '13px', fontWeight: 600 }}>{key}</div>
                              <div style={{ fontSize: '11px', color: TOKENS.colors.muted }}>{role}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* SECTION 2: Typography (All 3 keys) */}
            <section data-design-system="typography" style={{ marginBottom: '40px' }}>
              <h2
                style={{
                  margin: '0 0 16px 0',
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 700,
                  fontSize: '24px',
                  lineHeight: 1.2,
                  letterSpacing: '-0.02em',
                }}
              >
                Typography Scale
              </h2>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div
                  data-design-system="typography.display"
                  className="not-block"
                  style={{ border: '1px solid ' + TOKENS.colors.border, borderRadius: TOKENS.rounded.md, padding: '14px 16px 14px 28px' }}
                >
                  <DragHandle />
                  <div style={{ fontSize: '11px', color: TOKENS.colors.muted, fontFamily: TOKENS.typography.mono.fontFamily }}>
                    typography.display · Inter 700 · LH 1.2 · LS -0.02em
                  </div>
                  <div
                    style={{
                      fontFamily: TOKENS.typography.display.fontFamily,
                      fontWeight: TOKENS.typography.display.fontWeight,
                      lineHeight: TOKENS.typography.display.lineHeight,
                      letterSpacing: TOKENS.typography.display.letterSpacing,
                      fontSize: '30px',
                      marginTop: '4px',
                    }}
                  >
                    H1 Document Heading — Clear Hierarchy
                  </div>
                </div>

                <div
                  data-design-system="typography.body"
                  className="not-block"
                  style={{ border: '1px solid ' + TOKENS.colors.border, borderRadius: TOKENS.rounded.md, padding: '14px 16px 14px 28px' }}
                >
                  <DragHandle />
                  <div style={{ fontSize: '11px', color: TOKENS.colors.muted, fontFamily: TOKENS.typography.mono.fontFamily }}>
                    typography.body · Inter 400 · LH 1.5 · LS -0.003em
                  </div>
                  <p
                    style={{
                      margin: '6px 0 0 0',
                      fontFamily: TOKENS.typography.body.fontFamily,
                      fontWeight: TOKENS.typography.body.fontWeight,
                      lineHeight: TOKENS.typography.body.lineHeight,
                      letterSpacing: TOKENS.typography.body.letterSpacing,
                      fontSize: '15px',
                    }}
                  >
                    Comfortable single-column reading measure in warm #37352F ink with generous block
                    breathing room so ideas read like a well-kept notebook.
                  </p>
                </div>

                <div
                  data-design-system="typography.mono"
                  className="not-block"
                  style={{ border: '1px solid ' + TOKENS.colors.border, borderRadius: TOKENS.rounded.md, padding: '14px 16px 14px 28px' }}
                >
                  <DragHandle />
                  <div style={{ fontSize: '11px', color: TOKENS.colors.muted, fontFamily: TOKENS.typography.mono.fontFamily }}>
                    typography.mono · iA Writer Mono · Weight 400
                  </div>
                  <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <code
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '13px',
                        backgroundColor: TOKENS.colors.surface,
                        color: TOKENS.colors.red,
                        padding: '2px 6px',
                        borderRadius: TOKENS.rounded.sm,
                      }}
                    >
                      inline-code-pill
                    </code>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '13px',
                        color: TOKENS.colors.text,
                      }}
                    >
                      block.dragHandle = true;
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION 3 & 4: Radii (5 keys) + Spacing (11 keys) */}
            <section
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1.25fr',
                gap: '24px',
                marginBottom: '40px',
              }}
            >
              <div data-design-system="rounded">
                <h3 style={{ margin: '0 0 12px 0', fontSize: '18px', fontWeight: 700, letterSpacing: '-0.015em' }}>
                  Corner Radii
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {Object.entries(TOKENS.rounded).map(([key, val]) => (
                    <div
                      key={key}
                      data-design-system={'rounded.' + key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        backgroundColor: TOKENS.colors.surface,
                        border: '1px solid ' + TOKENS.colors.border,
                        borderRadius: TOKENS.rounded.md,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '26px',
                            height: '26px',
                            backgroundColor: TOKENS.colors.background,
                            border: '1.5px solid ' + TOKENS.colors.text,
                            borderRadius: val,
                          }}
                        />
                        <span style={{ fontSize: '13px', fontWeight: 500 }}>rounded.{key}</span>
                      </div>
                      <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '12px', color: TOKENS.colors.muted }}>
                        {val}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div data-design-system="spacing">
                <h3 style={{ margin: '0 0 12px 0', fontSize: '18px', fontWeight: 700, letterSpacing: '-0.015em' }}>
                  Block Spacing Scale
                </h3>
                <div
                  style={{
                    border: '1px solid ' + TOKENS.colors.border,
                    borderRadius: TOKENS.rounded.md,
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  {Object.entries(TOKENS.spacing).map(([key, val]) => {
                    const px = typeof val === 'number' ? val : parseInt(val, 10);
                    return (
                      <div
                        key={key}
                        data-design-system={'spacing.' + key}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '94px 58px 1fr',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px' }}>
                          spacing.{key}
                        </span>
                        <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                          {typeof val === 'number' ? val + 'px' : val}
                        </span>
                        <div style={{ height: '8px', backgroundColor: TOKENS.colors.surface, borderRadius: '3px' }}>
                          <div
                            style={{
                              width: Math.min(px * 1.6, 200) + 'px',
                              maxWidth: '100%',
                              height: '8px',
                              borderRadius: '3px',
                              backgroundColor: key === 'unit' ? TOKENS.colors.accent : TOKENS.colors.text,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* SECTION 5: Components (button-primary, card) */}
            <section data-design-system="components">
              <h2
                style={{
                  margin: '0 0 14px 0',
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 700,
                  fontSize: '24px',
                  lineHeight: 1.2,
                  letterSpacing: '-0.02em',
                }}
              >
                Core Components
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div
                  style={{
                    border: '1px solid ' + TOKENS.colors.border,
                    borderRadius: TOKENS.rounded.md,
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '14px',
                  }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>components.button-primary</div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="not-btn-primary"
                      data-design-system="components.button-primary"
                      onClick={() => setPublished((v) => !v)}
                    >
                      {published ? 'Unpublish' : 'Publish to Web'}
                    </button>
                    <button
                      type="button"
                      className="not-btn-ghost"
                      onClick={() => setToggleOpen((o) => !o)}
                    >
                      Toggle Code
                    </button>
                  </div>
                </div>

                <div
                  data-design-system="components.card"
                  style={{
                    backgroundColor: TOKENS.components.card.backgroundColor,
                    color: TOKENS.components.card.textColor,
                    borderRadius: TOKENS.components.card.rounded,
                    padding: '16px',
                    border: '1px solid ' + TOKENS.colors.border,
                  }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    components.card
                  </div>
                  <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                    Warm #F7F6F3 surface tile with 6px radius and flat #E9E9E7 boundary.
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
