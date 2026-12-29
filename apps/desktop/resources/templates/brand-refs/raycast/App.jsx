const { useState, useMemo } = React;

const TOKENS = {
  colors: {
    primary: '#FF6363',
    secondary: '#0D0D0D',
    background: '#0D0D0D',
    surface: '#171717',
    surfaceRaised: '#1F1F1F',
    text: '#F2F2F2',
    muted: '#8C8C8C',
    border: '#262626',
    accent: '#FF6363',
    highlight: '#FF8E8E',
  },
  typography: {
    display: {
      fontFamily: 'Söhne, Inter Display, Inter, system-ui, sans-serif',
      fontWeight: 600,
      lineHeight: 1.05,
      letterSpacing: '-0.025em',
    },
    body: {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.55,
      letterSpacing: '-0.011em',
    },
    mono: {
      fontFamily: 'JetBrains Mono, SF Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '4px',
    md: '8px',
    lg: '12px',
    xl: '16px',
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
      backgroundColor: '#FF6363',
      textColor: '#0D0D0D',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#171717',
      textColor: '#F2F2F2',
      rounded: '8px',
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

const COMMANDS = [
  { id: 'cmd-1', name: 'Clipboard History', scope: 'Productivity', category: 'Commands', keys: ['⌘', '⇧', 'V'], detail: 'Search last 400 snippets and images' },
  { id: 'cmd-2', name: 'Window Management: Left Half', scope: 'System', category: 'Commands', keys: ['⌃', '⌥', '←'], detail: 'Snap focused window to 50% width' },
  { id: 'cmd-3', name: 'Quick AI Chat', scope: 'AI', category: 'Extensions', keys: ['⌥', 'Space'], detail: 'Ask inline without leaving active app' },
  { id: 'cmd-4', name: 'Search Linear Issues', scope: 'Developer', category: 'Extensions', keys: ['⌘', 'L'], detail: 'Jump directly to Cycle 24 tickets' },
  { id: 'cmd-5', name: 'Create Floating Note', scope: 'Productivity', category: 'Commands', keys: ['⌘', '⇧', 'N'], detail: 'Pin translucent scratchpad above apps' },
];

const COLOR_GROUPS = [
  {
    title: 'Layered Dark Glass Surfaces',
    items: [
      { key: 'background', role: 'Near-black stage canvas' },
      { key: 'secondary', role: 'Deep backdrop anchor' },
      { key: 'surface', role: 'Card & palette body' },
      { key: 'surfaceRaised', role: 'Active row & kbd chips' },
    ],
  },
  {
    title: 'Ink & Hairlines',
    items: [
      { key: 'text', role: 'Crisp off-white copy' },
      { key: 'muted', role: 'Subtitles & chip labels' },
      { key: 'border', role: '1px floating frame hairline' },
    ],
  },
  {
    title: 'Signature Coral Accent',
    items: [
      { key: 'primary', role: 'Raycast coral CTA & mark' },
      { key: 'accent', role: 'Accent rule & selection' },
      { key: 'highlight', role: 'Coral CTA hover elevation' },
    ],
  },
];

const CSS = `
  .ray-root, .ray-root * { box-sizing: border-box; }
  .ray-root {
    min-height: 100vh;
    background: #0D0D0D;
    color: #F2F2F2;
    font-family: Inter, system-ui, sans-serif;
    font-size: 14px;
    line-height: 1.55;
    letter-spacing: -0.011em;
    -webkit-font-smoothing: antialiased;
  }
  .ray-wash {
    background:
      radial-gradient(56% 68% at 50% 34%, rgba(255, 99, 99, 0.16) 0%, rgba(13, 13, 13, 0) 70%),
      radial-gradient(40% 50% at 22% 18%, rgba(255, 142, 142, 0.08) 0%, rgba(13, 13, 13, 0) 68%);
  }
  .ray-nav-btn {
    background: transparent;
    border: 1px solid transparent;
    border-radius: 8px;
    color: #8C8C8C;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    padding: 6px 12px;
    cursor: pointer;
    transition: color 130ms ease, background-color 130ms ease, border-color 130ms ease;
  }
  .ray-nav-btn:hover { color: #F2F2F2; background: #171717; }
  .ray-nav-btn[aria-selected="true"] {
    color: #F2F2F2;
    background: #1F1F1F;
    border-color: #262626;
  }
  .ray-btn-primary {
    background: #FF6363;
    color: #0D0D0D;
    border: none;
    border-radius: 8px;
    height: 38px;
    padding: 0 16px;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: -0.011em;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    transition: background-color 130ms ease, transform 130ms ease;
  }
  .ray-btn-primary:hover { background: #FF8E8E; transform: translateY(-1px); }
  .ray-btn-secondary {
    background: transparent;
    color: #F2F2F2;
    border: 1px solid #262626;
    border-radius: 8px;
    height: 38px;
    padding: 0 14px;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    transition: background-color 130ms ease, border-color 130ms ease;
  }
  .ray-btn-secondary:hover { background: #1F1F1F; border-color: #8C8C8C; }
  .ray-kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    border-radius: 4px;
    background: #1F1F1F;
    border: 1px solid #262626;
    color: #8C8C8C;
    font-family: JetBrains Mono, SF Mono, ui-monospace, monospace;
    font-size: 11px;
    line-height: 1;
  }
  .ray-palette {
    background: #171717;
    border: 1px solid #262626;
    border-radius: 16px;
    box-shadow: 0 32px 72px rgba(0, 0, 0, 0.72), 0 8px 24px rgba(0, 0, 0, 0.5);
    overflow: hidden;
  }
  .ray-cmd-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    border-radius: 8px;
    cursor: pointer;
    transition: background-color 100ms ease;
  }
  .ray-cmd-row:hover { background: #1F1F1F; }
  .ray-cmd-row[data-active="true"] {
    background: #1F1F1F;
    box-shadow: inset 0 0 0 1px #262626;
  }
  .ray-search {
    width: 100%;
    height: 44px;
    background: transparent;
    border: none;
    color: #F2F2F2;
    font-family: Inter, system-ui, sans-serif;
    font-size: 15px;
    outline: none;
  }
  .ray-card-lift {
    transition: transform 150ms ease, border-color 150ms ease;
  }
  .ray-card-lift:hover {
    transform: translateY(-2px);
    border-color: #8C8C8C;
  }
`;

function RaycastMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2L22 12L12 22L2 12L12 2Z" stroke="#FF6363" strokeWidth="1.6" />
      <path d="M12 6.5L17.5 12L12 17.5L6.5 12L12 6.5Z" fill="#FF6363" />
    </svg>
  );
}

function App() {
  const [navScope, setNavScope] = useState('All');
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState('cmd-1');
  const [runLog, setRunLog] = useState('Ready · Press Enter or click Launch');
  const [runCount, setRunCount] = useState(0);

  const filtered = useMemo(() => {
    return COMMANDS.filter((c) => {
      if (navScope !== 'All' && c.category !== navScope) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          c.scope.toLowerCase().includes(q) ||
          c.detail.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [navScope, query]);

  const activeCmd = filtered.find((c) => c.id === activeId) || filtered[0] || COMMANDS[0];

  function handleRunCommand() {
    setRunCount((n) => n + 1);
    setRunLog('Executed "' + activeCmd.name + '" (' + activeCmd.keys.join(' + ') + ')');
  }

  return (
    <main className="ray-root">
      <style>{CSS}</style>
      <div
        data-design-system-canvas
        style={{
          width: '100%',
          maxWidth: '1280px',
          margin: '0 auto',
          backgroundColor: TOKENS.colors.background,
        }}
      >
        {/* Atmospheric Floating-Glass Hero */}
        <div className="ray-wash" style={{ borderBottom: '1px solid ' + TOKENS.colors.border }}>
          <header
            style={{
              height: '64px',
              padding: '0 40px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <RaycastMark />
              <span
                style={{
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 600,
                  fontSize: '16px',
                  letterSpacing: '-0.02em',
                }}
              >
                Raycast
              </span>
              <span
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                  marginLeft: '6px',
                }}
              >
                DESIGN SPEC
              </span>
            </div>

            <nav
              data-design-system="components.navigation"
              role="tablist"
              aria-label="Command categories"
              style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              {['All', 'Commands', 'Extensions'].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  className="ray-nav-btn"
                  aria-selected={navScope === tab}
                  onClick={() => setNavScope(tab)}
                >
                  {tab}
                </button>
              ))}
            </nav>

            <button
              type="button"
              className="ray-btn-primary"
              data-design-system="components.button-primary"
              data-design-system-role="primary-button"
              onClick={handleRunCommand}
            >
              <span>{runCount > 0 ? 'Run Again (' + runCount + ')' : 'Launch Command'}</span>
              <span
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  padding: '1px 6px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(13, 13, 13, 0.16)',
                  color: '#0D0D0D',
                }}
              >
                ↵
              </span>
            </button>
          </header>

          {/* Centered Display + Iconic Floating Command Palette */}
          <section style={{ padding: '24px 40px 56px 40px' }}>
            <div style={{ textAlign: 'center', maxWidth: '680px', margin: '0 auto 28px auto' }}>
              <h1
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  fontSize: '56px',
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  color: TOKENS.colors.text,
                }}
              >
                Your shortcut to everything.
              </h1>
              <p
                style={{
                  margin: '12px 0 0 0',
                  color: TOKENS.colors.muted,
                  fontSize: '16px',
                  lineHeight: TOKENS.typography.body.lineHeight,
                }}
              >
                Floating dark glass elevation, tight 600-weight display typography, and keyboard
                chips on every action.
              </p>
            </div>

            {/* Signature Floating Command Palette Panel (rounded-xl 16px, long dark shadow) */}
            <div className="ray-palette" style={{ maxWidth: '760px', margin: '0 auto' }}>
              {/* Search Bar */}
              <div
                style={{
                  padding: '8px 18px',
                  borderBottom: '1px solid ' + TOKENS.colors.border,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="7" cy="7" r="5" stroke="#8C8C8C" strokeWidth="1.5" />
                  <path d="M11 11L14 14" stroke="#8C8C8C" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <input
                  type="text"
                  className="ray-search"
                  aria-label="Search commands"
                  placeholder="Search for apps and commands..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <span className="ray-kbd">ESC</span>
              </div>

              {/* Results List */}
              <div style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div
                  style={{
                    fontSize: '11px',
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    color: TOKENS.colors.muted,
                    padding: '4px 12px',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>SUGGESTIONS · {navScope.toUpperCase()}</span>
                  <span>{filtered.length} RESULTS</span>
                </div>
                {filtered.map((cmd) => {
                  const isActive = cmd.id === activeCmd.id;
                  return (
                    <div
                      key={cmd.id}
                      className="ray-cmd-row"
                      data-active={isActive}
                      onClick={() => setActiveId(cmd.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: TOKENS.rounded.md,
                            backgroundColor: isActive ? TOKENS.colors.primary : TOKENS.colors.surfaceRaised,
                            border: '1px solid ' + TOKENS.colors.border,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: isActive ? TOKENS.colors.background : TOKENS.colors.text,
                            fontSize: '12px',
                            fontWeight: 600,
                          }}
                        >
                          {cmd.name.slice(0, 1)}
                        </div>
                        <div>
                          <div style={{ fontSize: '14px', fontWeight: 500, color: TOKENS.colors.text }}>
                            {cmd.name}
                          </div>
                          <div style={{ fontSize: '12px', color: TOKENS.colors.muted }}>
                            {cmd.scope} · {cmd.detail}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        {cmd.keys.map((k, idx) => (
                          <kbd key={idx} className="ray-kbd">
                            {k}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Floating Action Footer Bar */}
              <div
                style={{
                  backgroundColor: TOKENS.colors.surfaceRaised,
                  borderTop: '1px solid ' + TOKENS.colors.border,
                  padding: '10px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                }}
              >
                <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: TOKENS.colors.muted }}>
                  <span
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: TOKENS.rounded.full,
                      backgroundColor: TOKENS.colors.primary,
                    }}
                  />
                  <span style={{ color: TOKENS.colors.text }}>{runLog}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <button
                    type="button"
                    onClick={handleRunCommand}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: TOKENS.colors.text,
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <span>Open Command</span>
                    <kbd className="ray-kbd">↵</kbd>
                  </button>
                  <span style={{ color: TOKENS.colors.border }}>|</span>
                  <span style={{ color: TOKENS.colors.muted, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span>Actions</span>
                    <kbd className="ray-kbd">⌘</kbd>
                    <kbd className="ray-kbd">K</kbd>
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* SECTION 1: Colors (All 10 keys) */}
        <section
          data-design-system="colors"
          style={{
            padding: '48px 40px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '24px' }}>
            <div>
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.primary }}>
                01 / COLOR PALETTE
              </div>
              <h2
                style={{
                  margin: '4px 0 0 0',
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 600,
                  fontSize: '30px',
                  lineHeight: 1.05,
                  letterSpacing: '-0.025em',
                }}
              >
                Obsidian Layers & Coral Accent
              </h2>
            </div>
            <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
              10 TOKENS · ONE CHROMATIC HUE
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {COLOR_GROUPS.map((group) => (
              <div key={group.title}>
                <div style={{ fontSize: '12px', color: TOKENS.colors.muted, marginBottom: '8px' }}>
                  {group.title}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '12px' }}>
                  {group.items.map(({ key, role }) => {
                    const hex = TOKENS.colors[key];
                    const onDark = contrastRatio(hex, '#0D0D0D');
                    const onLight = contrastRatio(hex, '#F2F2F2');
                    const ink = onDark >= onLight ? '#0D0D0D' : '#F2F2F2';
                    const ratio = Math.max(onDark, onLight).toFixed(1);
                    return (
                      <div
                        key={key}
                        data-design-system={'colors.' + key}
                        className="ray-card-lift"
                        style={{
                          backgroundColor: TOKENS.colors.surface,
                          border: '1px solid ' + TOKENS.colors.border,
                          borderRadius: TOKENS.rounded.lg,
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            height: '60px',
                            backgroundColor: hex,
                            color: ink,
                            padding: '8px 12px',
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
                        <div style={{ padding: '12px' }}>
                          <div style={{ fontWeight: 600, fontSize: '13px' }}>{key}</div>
                          <div style={{ fontSize: '12px', color: TOKENS.colors.muted, marginTop: '2px' }}>{role}</div>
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
        <section
          data-design-system="typography"
          style={{
            padding: '48px 40px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div style={{ marginBottom: '24px' }}>
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.primary }}>
              02 / TYPOGRAPHY
            </div>
            <h2
              style={{
                margin: '4px 0 0 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '30px',
                lineHeight: 1.05,
                letterSpacing: '-0.025em',
              }}
            >
              Söhne Tight Display & Shortcut Mono
            </h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              data-design-system="typography.display"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text }}>typography.display</div>
                <div>Söhne / Inter Display · 600</div>
                <div>LH 1.05 · LS -0.025em</div>
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  fontSize: '38px',
                }}
              >
                Supercharged macOS productivity.
              </div>
            </div>

            <div
              data-design-system="typography.body"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text }}>typography.body</div>
                <div>Inter · 400 · LH 1.55</div>
                <div>LS -0.011em</div>
              </div>
              <p
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.body.fontFamily,
                  fontWeight: TOKENS.typography.body.fontWeight,
                  lineHeight: TOKENS.typography.body.lineHeight,
                  letterSpacing: TOKENS.typography.body.letterSpacing,
                  fontSize: '15px',
                  color: TOKENS.colors.muted,
                }}
              >
                Clean Inter body copy keeps feature descriptions effortless against dark obsidian
                panels while preserving contrast for every secondary caption.
              </p>
            </div>

            <div
              data-design-system="typography.mono"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'center',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text }}>typography.mono</div>
                <div>JetBrains Mono / SF Mono</div>
                <div>Weight 400</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontFamily: TOKENS.typography.mono.fontFamily }}>
                <kbd className="ray-kbd">⌥</kbd>
                <span style={{ color: TOKENS.colors.muted }}>+</span>
                <kbd className="ray-kbd">Space</kbd>
                <span style={{ color: TOKENS.colors.muted }}>→</span>
                <kbd className="ray-kbd">⌘</kbd>
                <kbd className="ray-kbd">⇧</kbd>
                <kbd className="ray-kbd">V</kbd>
                <span style={{ color: TOKENS.colors.highlight, marginLeft: '8px', fontSize: '12px' }}>
                  raycast://extensions/clipboard
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 & 4: Radii (6 keys) + Spacing (11 keys) */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: '5fr 7fr',
            gap: '28px',
            padding: '48px 40px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div data-design-system="rounded">
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.primary }}>
              03 / RADII
            </div>
            <h2
              style={{
                margin: '4px 0 16px 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '22px',
                letterSpacing: '-0.025em',
              }}
            >
              Floating Panel Curvature
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
              {Object.entries(TOKENS.rounded).map(([key, val]) => (
                <div
                  key={key}
                  data-design-system={'rounded.' + key}
                  style={{
                    backgroundColor: TOKENS.colors.surface,
                    border: '1px solid ' + TOKENS.colors.border,
                    borderRadius: TOKENS.rounded.md,
                    padding: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div
                    style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: val,
                      backgroundColor: TOKENS.colors.surfaceRaised,
                      border: '1.5px solid ' + TOKENS.colors.primary,
                      flexShrink: 0,
                    }}
                  />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 500 }}>rounded.{key}</div>
                    <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                      {val}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div data-design-system="spacing">
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.primary }}>
              04 / SPACING
            </div>
            <h2
              style={{
                margin: '4px 0 16px 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '22px',
                letterSpacing: '-0.025em',
              }}
            >
              4px Base Scale (4px–128px)
            </h2>
            <div
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '14px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '7px',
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
                      gridTemplateColumns: '104px 64px 1fr',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px' }}>
                      spacing.{key}
                    </span>
                    <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                      {typeof val === 'number' ? val + 'px unit' : val}
                    </span>
                    <div style={{ height: '8px', backgroundColor: TOKENS.colors.background, borderRadius: '4px' }}>
                      <div
                        style={{
                          width: Math.min(px * 2.4, 320) + 'px',
                          maxWidth: '100%',
                          height: '8px',
                          borderRadius: '4px',
                          backgroundColor: key === 'unit' ? TOKENS.colors.highlight : TOKENS.colors.primary,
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
        <section data-design-system="components" style={{ padding: '48px 40px' }}>
          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.primary }}>
              05 / COMPONENTS
            </div>
            <h2
              style={{
                margin: '4px 0 0 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '30px',
                lineHeight: 1.05,
                letterSpacing: '-0.025em',
              }}
            >
              Floating Surfaces & Single Coral CTA
            </h2>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '18px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 600 }}>components.button-primary</span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  #FF6363 / #0D0D0D
                </span>
              </div>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="ray-btn-primary"
                  data-design-system="components.button-primary"
                  onClick={handleRunCommand}
                >
                  <span>Download for Mac</span>
                  <span>→</span>
                </button>
                <button
                  type="button"
                  className="ray-btn-secondary"
                  onClick={() => setQuery('')}
                >
                  <span>Reset Search</span>
                  <kbd className="ray-kbd">Esc</kbd>
                </button>
              </div>
            </div>

            <div
              data-design-system="components.card"
              className="ray-card-lift"
              style={{
                backgroundColor: TOKENS.components.card.backgroundColor,
                color: TOKENS.components.card.textColor,
                borderRadius: TOKENS.rounded.lg,
                padding: '24px',
                border: '1px solid ' + TOKENS.colors.border,
                boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>components.card</span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  #171717 · 12px · soft shadow
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                Dark elevated card with hairline #262626 frame and subtle hover lift over the
                near-black canvas.
              </p>
              <div style={{ display: 'flex', gap: '6px' }}>
                <kbd className="ray-kbd">⌘</kbd>
                <kbd className="ray-kbd">,</kbd>
                <span style={{ fontSize: '12px', color: TOKENS.colors.muted }}>Extension Settings</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
