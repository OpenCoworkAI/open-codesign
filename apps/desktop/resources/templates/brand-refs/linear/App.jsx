const { useState, useMemo } = React;

const TOKENS = {
  colors: {
    primary: '#5E6AD2',
    secondary: '#26282F',
    background: '#08090A',
    surface: '#101113',
    text: '#F7F8F8',
    muted: '#8A8F98',
    border: '#23252A',
    accent: '#5E6AD2',
    highlight: '#7B8AFF',
    success: '#4CB782',
    warning: '#F2C94C',
    error: '#EB5757',
  },
  typography: {
    display: {
      fontFamily: 'Inter Display, Inter, system-ui, sans-serif',
      fontWeight: 600,
      lineHeight: 1.1,
      letterSpacing: '-0.022em',
    },
    body: {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '-0.011em',
    },
    mono: {
      fontFamily: 'Berkeley Mono, JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '4px',
    md: '6px',
    lg: '8px',
    xl: '12px',
    full: '9999px',
  },
  spacing: {
    unit: 4,
    xs: '4px',
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '20px',
    '2xl': '24px',
    '3xl': '32px',
    '4xl': '40px',
    '5xl': '48px',
    '6xl': '64px',
  },
  components: {
    'button-primary': {
      backgroundColor: '#5E6AD2',
      textColor: '#08090A',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#101113',
      textColor: '#F7F8F8',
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

const INITIAL_ISSUES = [
  { id: 'LIN-418', title: 'Incremental sync engine deltas under 16ms budget', status: 'in-progress', priority: 'Urgent', cycle: 'Cycle 24', assignee: 'AL', updated: '4m' },
  { id: 'LIN-421', title: 'Command menu fuzzy scoring for nested project views', status: 'in-review', priority: 'High', cycle: 'Cycle 24', assignee: 'MK', updated: '19m' },
  { id: 'LIN-426', title: 'Keyboard shortcut hints on inline triage actions', status: 'done', priority: 'Medium', cycle: 'Cycle 24', assignee: 'JR', updated: '1h' },
  { id: 'LIN-429', title: 'Fix stale websocket cursor replay after sleep wake', status: 'urgent', priority: 'Urgent', cycle: 'Cycle 24', assignee: 'SC', updated: '2h' },
  { id: 'LIN-432', title: 'Zero-latency issue detail inspector rail transitions', status: 'in-progress', priority: 'High', cycle: 'Cycle 24', assignee: 'AL', updated: '3h' },
];

const COLOR_GROUPS = [
  {
    title: 'Slate Cathedral Surfaces & Hairlines',
    items: [
      { key: 'background', role: 'Near-black app canvas' },
      { key: 'surface', role: 'Sidebar & raised panels' },
      { key: 'secondary', role: 'Row hover & control fill' },
      { key: 'border', role: 'Single hairline divider' },
      { key: 'text', role: 'Off-white primary ink' },
      { key: 'muted', role: 'Timestamps & metadata' },
    ],
  },
  {
    title: 'Single Periwinkle Accent',
    items: [
      { key: 'primary', role: 'Primary CTA & active state' },
      { key: 'accent', role: 'Selected row & brand mark' },
      { key: 'highlight', role: 'Brighter periwinkle hover' },
    ],
  },
  {
    title: 'Issue Status Semantics',
    items: [
      { key: 'success', role: 'Done & verified' },
      { key: 'warning', role: 'In progress' },
      { key: 'error', role: 'Urgent / blocked' },
    ],
  },
];

const CSS = `
  .lin-root, .lin-root * { box-sizing: border-box; }
  .lin-root {
    min-height: 100vh;
    background: #08090A;
    color: #F7F8F8;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    line-height: 1.5;
    letter-spacing: -0.011em;
    -webkit-font-smoothing: antialiased;
  }
  .lin-aurora {
    background: radial-gradient(62% 72% at 50% -10%, rgba(94, 106, 210, 0.24) 0%, rgba(8, 9, 10, 0) 72%);
  }
  .lin-kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: Berkeley Mono, JetBrains Mono, ui-monospace, monospace;
    font-size: 11px;
    line-height: 1;
    color: #8A8F98;
    background: #101113;
    border: 1px solid #23252A;
    border-radius: 6px;
    padding: 3px 6px;
    min-width: 20px;
  }
  .lin-nav-btn {
    background: transparent;
    border: 1px solid transparent;
    border-radius: 6px;
    color: #8A8F98;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    padding: 5px 10px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
  }
  .lin-nav-btn:hover { color: #F7F8F8; background: #101113; }
  .lin-nav-btn[aria-selected="true"] {
    color: #F7F8F8;
    background: #26282F;
    border-color: #23252A;
  }
  .lin-btn-primary {
    background: #5E6AD2;
    color: #F7F8F8;
    border: none;
    border-radius: 6px;
    height: 32px;
    padding: 0 12px;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    font-weight: 500;
    letter-spacing: -0.011em;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    transition: background-color 120ms ease;
  }
  .lin-btn-primary:hover { background: #7B8AFF; }
  .lin-btn-secondary {
    background: transparent;
    color: #F7F8F8;
    border: 1px solid #23252A;
    border-radius: 6px;
    height: 32px;
    padding: 0 12px;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    transition: background-color 120ms ease, border-color 120ms ease;
  }
  .lin-btn-secondary:hover { background: #101113; border-color: #8A8F98; }
  .lin-input {
    height: 32px;
    background: #08090A;
    color: #F7F8F8;
    border: 1px solid #23252A;
    border-radius: 6px;
    padding: 0 10px;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    outline: none;
    transition: border-color 120ms ease;
  }
  .lin-input:focus { border-color: #8A8F98; }
  .lin-issue-row {
    height: 34px;
    display: grid;
    grid-template-columns: 20px 68px 1fr 78px 28px 34px;
    align-items: center;
    gap: 10px;
    padding: 0 12px;
    border-radius: 6px;
    cursor: pointer;
    transition: background-color 110ms ease;
  }
  .lin-issue-row:hover { background: #26282F; }
  .lin-issue-row[data-selected="true"] {
    background: rgba(94, 106, 210, 0.16);
  }
`;

function LinearMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="#5E6AD2" strokeWidth="1.8" />
      <path d="M4.5 14.5L9.5 19.5M3.5 10.5L13.5 20.5M6 7L17 18" stroke="#F7F8F8" strokeWidth="1.6" />
    </svg>
  );
}

function StatusGlyph({ status }) {
  if (status === 'done') {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <circle cx="7" cy="7" r="6" fill="#4CB782" />
        <path d="M4.2 7.2L6.1 9.1L9.8 5.2" stroke="#08090A" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === 'urgent') {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <rect x="1.5" y="1.5" width="11" height="11" rx="3" fill="#EB5757" />
        <path d="M7 4V7.5M7 9.8V10.2" stroke="#08090A" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === 'in-review') {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <circle cx="7" cy="7" r="5.5" stroke="#5E6AD2" strokeWidth="1.5" />
        <path d="M7 3.5V7L9.5 8.5" stroke="#7B8AFF" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="5.5" stroke="#F2C94C" strokeWidth="1.5" />
      <path d="M7 3A4 4 0 0 1 11 7H7V3Z" fill="#F2C94C" />
    </svg>
  );
}

function App() {
  const [view, setView] = useState('Active');
  const [issues, setIssues] = useState(INITIAL_ISSUES);
  const [selectedId, setSelectedId] = useState('LIN-418');
  const [filterText, setFilterText] = useState('');
  const [createdCount, setCreatedCount] = useState(0);

  const visibleIssues = useMemo(() => {
    return issues.filter((item) => {
      if (view === 'Done' && item.status !== 'done') return false;
      if (view === 'Active' && item.status === 'done' && filterText === '') return true;
      if (filterText.trim()) {
        const q = filterText.trim().toLowerCase();
        return item.id.toLowerCase().includes(q) || item.title.toLowerCase().includes(q);
      }
      return true;
    });
  }, [issues, view, filterText]);

  const selected = issues.find((i) => i.id === selectedId) || issues[0];

  function handleCreateIssue() {
    const nextNum = 433 + createdCount;
    const id = 'LIN-' + nextNum;
    const item = {
      id,
      title: 'Refine keyboard triage bindings for Cycle ' + (24 + createdCount),
      status: 'in-progress',
      priority: 'High',
      cycle: 'Cycle 24',
      assignee: 'AL',
      updated: 'now',
    };
    setIssues((prev) => [item, ...prev.slice(0, 6)]);
    setSelectedId(id);
    setCreatedCount((c) => c + 1);
  }

  function handleCycleStatus(id) {
    const flow = ['in-progress', 'in-review', 'done', 'urgent'];
    setIssues((prev) =>
      prev.map((row) =>
        row.id === id
          ? { ...row, status: flow[(flow.indexOf(row.status) + 1) % flow.length], updated: 'now' }
          : row
      )
    );
  }

  function statusLabel(s) {
    if (s === 'done') return { text: 'Done', color: TOKENS.colors.success };
    if (s === 'in-review') return { text: 'In Review', color: TOKENS.colors.highlight };
    if (s === 'urgent') return { text: 'Urgent', color: TOKENS.colors.error };
    return { text: 'In Progress', color: TOKENS.colors.warning };
  }

  return (
    <main className="lin-root">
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
        {/* Top Bar + Subtle Marketing Aurora Haze */}
        <div className="lin-aurora" style={{ borderBottom: '1px solid ' + TOKENS.colors.border }}>
          <header
            style={{
              height: '52px',
              padding: '0 32px',
              borderBottom: '1px solid ' + TOKENS.colors.border,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <LinearMark />
              <span style={{ fontWeight: 600, fontSize: '14px', letterSpacing: '-0.02em' }}>
                Linear
              </span>
              <span style={{ color: TOKENS.colors.border }}>/</span>
              <span
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                DESIGN SYSTEM SPEC
              </span>
            </div>

            <nav
              data-design-system="components.navigation"
              role="tablist"
              aria-label="Issue board views"
              style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              {[
                { name: 'Active', keyHint: '1' },
                { name: 'Done', keyHint: '2' },
                { name: 'All Issues', keyHint: '3' },
              ].map((tab) => (
                <button
                  key={tab.name}
                  type="button"
                  role="tab"
                  className="lin-nav-btn"
                  aria-selected={view === tab.name}
                  onClick={() => setView(tab.name)}
                >
                  <span>{tab.name}</span>
                  <kbd className="lin-kbd">{tab.keyHint}</kbd>
                </button>
              ))}
            </nav>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="lin-kbd">⌘K</span>
              <button
                type="button"
                className="lin-btn-primary"
                data-design-system="components.button-primary"
                data-design-system-role="primary-button"
                onClick={handleCreateIssue}
              >
                <span>{createdCount > 0 ? 'New Issue (' + createdCount + ')' : 'New Issue'}</span>
                <kbd
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '10px',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(8, 9, 10, 0.28)',
                    color: TOKENS.colors.text,
                  }}
                >
                  C
                </kbd>
              </button>
            </div>
          </header>

          {/* Hero Statement + 3-Column Linear Product Slice */}
          <section style={{ padding: '28px 32px 32px 32px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                marginBottom: '20px',
                gap: '24px',
              }}
            >
              <div>
                <div
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: TOKENS.colors.highlight,
                    marginBottom: '8px',
                  }}
                >
                  CYCLE 24 · KEYBOARD-FIRST WORKSPACE
                </div>
                <h1
                  style={{
                    margin: 0,
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: TOKENS.typography.display.fontWeight,
                    fontSize: '40px',
                    lineHeight: TOKENS.typography.display.lineHeight,
                    letterSpacing: TOKENS.typography.display.letterSpacing,
                    color: TOKENS.colors.text,
                  }}
                >
                  Purpose-built for modern product teams.
                </h1>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="text"
                  className="lin-input"
                  aria-label="Filter issues"
                  placeholder="Filter issues..."
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  style={{ width: '210px' }}
                />
                <button
                  type="button"
                  className="lin-btn-secondary"
                  onClick={() => handleCycleStatus(selected.id)}
                >
                  <span>Cycle Status</span>
                  <kbd className="lin-kbd">S</kbd>
                </button>
              </div>
            </div>

            {/* 3-Column Linear Workspace Shell (Flat, 1px hairline border) */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '200px minmax(0, 1fr) 280px',
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                backgroundColor: TOKENS.colors.background,
                overflow: 'hidden',
              }}
            >
              {/* Left Sidebar */}
              <aside
                style={{
                  backgroundColor: TOKENS.colors.surface,
                  borderRight: '1px solid ' + TOKENS.colors.border,
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  {[
                    { label: 'Inbox', kbd: 'G I', count: 3, active: false },
                    { label: 'My Issues', kbd: 'G M', count: issues.length, active: true },
                    { label: 'Cycles', kbd: 'G C', count: 24, active: false },
                    { label: 'Roadmap', kbd: 'G R', count: 6, active: false },
                  ].map((nav) => (
                    <div
                      key={nav.label}
                      style={{
                        height: '28px',
                        padding: '0 8px',
                        borderRadius: TOKENS.rounded.md,
                        backgroundColor: nav.active ? TOKENS.colors.secondary : 'transparent',
                        color: nav.active ? TOKENS.colors.text : TOKENS.colors.muted,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '12px',
                      }}
                    >
                      <span>{nav.label}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <span
                          style={{
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '10px',
                            color: TOKENS.colors.muted,
                          }}
                        >
                          {nav.kbd}
                        </span>
                        <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px' }}>
                          {nav.count}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    borderTop: '1px solid ' + TOKENS.colors.border,
                    paddingTop: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '10px',
                      color: TOKENS.colors.muted,
                      letterSpacing: '0.04em',
                    }}
                  >
                    CYCLE VELOCITY
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                    <span style={{ color: TOKENS.colors.muted }}>Scope completed</span>
                    <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, color: TOKENS.colors.success }}>
                      78%
                    </span>
                  </div>
                  <div
                    style={{
                      height: '4px',
                      borderRadius: TOKENS.rounded.full,
                      backgroundColor: TOKENS.colors.secondary,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: '78%',
                        height: '100%',
                        backgroundColor: TOKENS.colors.primary,
                      }}
                    />
                  </div>
                </div>
              </aside>

              {/* Center Dense Issue List (32-34px rows, hover fill, no horizontal row lines) */}
              <div style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '4px 12px 8px 12px',
                    fontSize: '12px',
                    color: TOKENS.colors.muted,
                  }}
                >
                  <span>
                    Engineering / <strong style={{ color: TOKENS.colors.text, fontWeight: 500 }}>{view}</strong>
                  </span>
                  <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px' }}>
                    {visibleIssues.length} issues
                  </span>
                </div>
                {visibleIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="lin-issue-row"
                    data-selected={issue.id === selected.id}
                    onClick={() => setSelectedId(issue.id)}
                  >
                    <StatusGlyph status={issue.status} />
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: TOKENS.colors.muted,
                      }}
                    >
                      {issue.id}
                    </span>
                    <span
                      style={{
                        color: TOKENS.colors.text,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {issue.title}
                    </span>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: statusLabel(issue.status).color,
                        textAlign: 'right',
                      }}
                    >
                      {statusLabel(issue.status).text}
                    </span>
                    <span
                      style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: TOKENS.rounded.full,
                        backgroundColor: TOKENS.colors.secondary,
                        border: '1px solid ' + TOKENS.colors.border,
                        fontSize: '9px',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: TOKENS.colors.text,
                      }}
                    >
                      {issue.assignee}
                    </span>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: TOKENS.colors.muted,
                        textAlign: 'right',
                      }}
                    >
                      {issue.updated}
                    </span>
                  </div>
                ))}
              </div>

              {/* Right Detail Inspector Rail */}
              <aside
                style={{
                  backgroundColor: TOKENS.colors.surface,
                  borderLeft: '1px solid ' + TOKENS.colors.border,
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '12px',
                        color: TOKENS.colors.highlight,
                      }}
                    >
                      {selected.id}
                    </span>
                    <span className="lin-kbd">⇧ C</span>
                  </div>
                  <div style={{ fontWeight: 500, fontSize: '14px', lineHeight: 1.35 }}>
                    {selected.title}
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '84px 1fr',
                      rowGap: '8px',
                      fontSize: '12px',
                      paddingTop: '8px',
                      borderTop: '1px solid ' + TOKENS.colors.border,
                    }}
                  >
                    <span style={{ color: TOKENS.colors.muted }}>Status</span>
                    <span style={{ color: statusLabel(selected.status).color, fontWeight: 500 }}>
                      {statusLabel(selected.status).text}
                    </span>
                    <span style={{ color: TOKENS.colors.muted }}>Priority</span>
                    <span>{selected.priority}</span>
                    <span style={{ color: TOKENS.colors.muted }}>Cycle</span>
                    <span style={{ fontFamily: TOKENS.typography.mono.fontFamily }}>{selected.cycle}</span>
                    <span style={{ color: TOKENS.colors.muted }}>Assignee</span>
                    <span>{selected.assignee} · Core Eng</span>
                  </div>
                </div>

                <button
                  type="button"
                  className="lin-btn-secondary"
                  style={{ width: '100%', justifyContent: 'space-between' }}
                  onClick={() => handleCycleStatus(selected.id)}
                >
                  <span>Advance State</span>
                  <kbd className="lin-kbd">S</kbd>
                </button>
              </aside>
            </div>
          </section>
        </div>

        {/* SECTION 1: Colors (All 12 keys) */}
        <section
          data-design-system="colors"
          style={{
            padding: '40px 32px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginBottom: '20px',
            }}
          >
            <div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.highlight,
                  marginBottom: '4px',
                }}
              >
                01 / COLOR TOKENS
              </div>
              <h2
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 600,
                  fontSize: '24px',
                  letterSpacing: '-0.022em',
                }}
              >
                Desaturated Slate & Periwinkle
              </h2>
            </div>
            <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
              12 TOKENS · DARK DEFAULT
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {COLOR_GROUPS.map((group) => (
              <div key={group.title}>
                <div style={{ fontSize: '11px', color: TOKENS.colors.muted, marginBottom: '8px', fontWeight: 500 }}>
                  {group.title}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: '8px' }}>
                  {group.items.map(({ key, role }) => {
                    const hex = TOKENS.colors[key];
                    const onDark = contrastRatio(hex, '#08090A');
                    const onLight = contrastRatio(hex, '#F7F8F8');
                    const labelColor = onDark >= onLight ? '#08090A' : '#F7F8F8';
                    const ratio = Math.max(onDark, onLight).toFixed(1);
                    return (
                      <div
                        key={key}
                        data-design-system={'colors.' + key}
                        style={{
                          backgroundColor: TOKENS.colors.surface,
                          border: '1px solid ' + TOKENS.colors.border,
                          borderRadius: TOKENS.rounded.md,
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            height: '56px',
                            backgroundColor: hex,
                            color: labelColor,
                            padding: '8px 10px',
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
                        <div style={{ padding: '10px' }}>
                          <div style={{ fontWeight: 500, fontSize: '12px', color: TOKENS.colors.text }}>{key}</div>
                          <div style={{ fontSize: '11px', color: TOKENS.colors.muted, marginTop: '2px' }}>{role}</div>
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
            padding: '40px 32px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.highlight }}>
              02 / TYPOGRAPHY
            </div>
            <h2
              style={{
                margin: '4px 0 0 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '24px',
                letterSpacing: '-0.022em',
              }}
            >
              Tight Scale & Keyboard Monospace
            </h2>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px' }}>
            <div
              data-design-system="typography.display"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                padding: '20px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text }}>typography.display</div>
                <div>Inter Display · 600 · -0.022em</div>
                <div>LH 1.1</div>
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  fontSize: '34px',
                }}
              >
                Built for speed, precision, and focus.
              </div>
            </div>

            <div
              data-design-system="typography.body"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                padding: '20px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text }}>typography.body</div>
                <div>Inter · 400 · -0.011em</div>
                <div>LH 1.5</div>
              </div>
              <p
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.body.fontFamily,
                  fontWeight: TOKENS.typography.body.fontWeight,
                  lineHeight: TOKENS.typography.body.lineHeight,
                  letterSpacing: TOKENS.typography.body.letterSpacing,
                  fontSize: '14px',
                  color: TOKENS.colors.muted,
                }}
              >
                Hierarchy is carried by scale and tight tracking rather than chromatic noise—off-white
                primary ink paired with cool desaturated metadata.
              </p>
            </div>

            <div
              data-design-system="typography.mono"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                padding: '20px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'center',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text }}>typography.mono</div>
                <div>Berkeley Mono / JetBrains Mono</div>
                <div>Weight 400</div>
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontWeight: TOKENS.typography.mono.fontWeight,
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <span style={{ color: TOKENS.colors.highlight }}>LIN-418</span>
                <kbd className="lin-kbd">⌘ K</kbd>
                <kbd className="lin-kbd">G then I</kbd>
                <kbd className="lin-kbd">⇧ S</kbd>
                <span style={{ color: TOKENS.colors.muted }}>120ms ease · 32px row</span>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 & 4: Radii (6 keys) + Spacing (11 keys) */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: '5fr 7fr',
            gap: '24px',
            padding: '40px 32px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div data-design-system="rounded">
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.highlight }}>
              03 / RADII
            </div>
            <h2
              style={{
                margin: '4px 0 16px 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '20px',
                letterSpacing: '-0.022em',
              }}
            >
              Compact Corner Scale
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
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
                      width: '32px',
                      height: '32px',
                      borderRadius: val,
                      backgroundColor: TOKENS.colors.secondary,
                      border: '1px solid ' + TOKENS.colors.primary,
                      flexShrink: 0,
                    }}
                  />
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 500 }}>rounded.{key}</div>
                    <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                      {val}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div data-design-system="spacing">
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.highlight }}>
              04 / SPACING
            </div>
            <h2
              style={{
                margin: '4px 0 16px 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '20px',
                letterSpacing: '-0.022em',
              }}
            >
              4px Dense Rhythm
            </h2>
            <div
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                padding: '12px 16px',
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
                      gridTemplateColumns: '104px 64px 1fr',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.text }}>
                      spacing.{key}
                    </span>
                    <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                      {typeof val === 'number' ? val + 'px unit' : val}
                    </span>
                    <div style={{ height: '8px', backgroundColor: TOKENS.colors.background, borderRadius: '4px' }}>
                      <div
                        style={{
                          width: Math.min(px * 4.5, 320) + 'px',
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
        <section data-design-system="components" style={{ padding: '40px 32px' }}>
          <div style={{ marginBottom: '16px' }}>
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.highlight }}>
              05 / COMPONENTS
            </div>
            <h2
              style={{
                margin: '4px 0 0 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '24px',
                letterSpacing: '-0.022em',
              }}
            >
              Compact Keyboard Primitives
            </h2>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '16px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 500 }}>components.button-primary</span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  #5E6AD2 · hover #7B8AFF
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="lin-btn-primary"
                  data-design-system="components.button-primary"
                  onClick={handleCreateIssue}
                >
                  <span>Create Issue</span>
                  <kbd className="lin-kbd" style={{ background: 'rgba(8,9,10,0.3)', color: '#F7F8F8', borderColor: 'transparent' }}>C</kbd>
                </button>
                <button
                  type="button"
                  className="lin-btn-secondary"
                  onClick={() => setFilterText('')}
                >
                  <span>Clear Filter</span>
                  <kbd className="lin-kbd">Esc</kbd>
                </button>
              </div>
            </div>

            <div
              data-design-system="components.card"
              style={{
                backgroundColor: TOKENS.components.card.backgroundColor,
                color: TOKENS.components.card.textColor,
                borderRadius: TOKENS.components.card.rounded,
                padding: '20px',
                border: '1px solid ' + TOKENS.colors.border,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 500 }}>components.card</span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  #101113 · 6px · 1px #23252A
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                Flat surface container bounded by a single cool hairline border without inline drop
                shadow.
              </p>
              <div style={{ display: 'flex', gap: '6px' }}>
                <kbd className="lin-kbd">G</kbd>
                <kbd className="lin-kbd">I</kbd>
                <span style={{ fontSize: '11px', color: TOKENS.colors.muted }}>Open Inbox</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
