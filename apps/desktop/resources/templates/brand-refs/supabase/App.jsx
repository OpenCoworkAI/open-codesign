const { useState, useMemo } = React;

const TOKENS = {
  name: 'Supabase',
  colors: {
    primary: '#3ECF8E',
    secondary: '#1F1F1F',
    background: '#1C1C1C',
    surface: '#2A2A2A',
    surfaceRaised: '#333333',
    text: '#EDEDED',
    muted: '#A0A0A0',
    border: '#383838',
    accent: '#3ECF8E',
    brandGreenDark: '#249361',
  },
  typography: {
    display: {
      fontFamily: 'Custom Display, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.1,
      letterSpacing: '-0.025em',
      sampleSize: '46px',
      sample: 'Build in a weekend. Scale to millions.',
    },
    body: {
      fontFamily: 'Custom Sans, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.55,
      letterSpacing: '-0.011em',
      sampleSize: '16px',
      sample:
        'Warm dark developer surfaces anchored by Postgres tables, first-class SQL code blocks, and a single unmistakable mint-green accent.',
    },
    mono: {
      fontFamily: 'Source Code Pro, JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
      lineHeight: 1.6,
      letterSpacing: '0em',
      sampleSize: '14px',
      sample: 'select id, email, plan, created_at from public.workspaces where rls_enabled = true;',
    },
  },
  rounded: [
    ['none', '0px'],
    ['sm', '4px'],
    ['md', '6px'],
    ['lg', '8px'],
    ['full', '9999px'],
  ],
  spacing: [
    ['unit', '4', 4],
    ['xs', '4px', 4],
    ['sm', '8px', 8],
    ['md', '12px', 12],
    ['lg', '16px', 16],
    ['xl', '24px', 24],
    ['2xl', '32px', 32],
    ['3xl', '48px', 48],
    ['4xl', '64px', 64],
    ['5xl', '96px', 96],
    ['6xl', '128px', 128],
  ],
  components: {
    'button-primary': {
      backgroundColor: '#3ECF8E',
      textColor: '#1C1C1C',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#2A2A2A',
      textColor: '#EDEDED',
      rounded: '6px',
      padding: '12px',
    },
  },
};

const COLOR_GROUPS = [
  {
    title: 'Warm Dark Surfaces',
    items: [
      { key: 'background', role: 'Warm dark gray canvas (never pure black)' },
      { key: 'secondary', role: 'Left studio rail & SQL editor well' },
      { key: 'surface', role: 'Section bands & flat dark cards' },
      { key: 'surfaceRaised', role: 'Hover rows & elevated popover panels' },
    ],
  },
  {
    title: 'Text & Hairlines',
    items: [
      { key: 'text', role: 'Primary readable copy on dark' },
      { key: 'muted', role: 'Secondary metadata & line numbers' },
      { key: 'border', role: '1px hairline dividers & table rules' },
    ],
  },
  {
    title: 'Mint Brand Accent',
    items: [
      { key: 'primary', role: 'Primary CTAs, wordmark & SQL keywords' },
      { key: 'accent', role: 'Active tab underline & focus ring' },
      { key: 'brandGreenDark', role: 'Pressed state on primary green CTAs' },
    ],
  },
];

const QUERIES = {
  users: {
    label: 'workspaces.sql',
    latency: '1.4 ms',
    sql: [
      { kw: 'SELECT', rest: ' id, slug, region, rows_count' },
      { kw: 'FROM', rest: ' public.workspaces' },
      { kw: 'WHERE', rest: ' rls_enabled = true' },
      { kw: 'ORDER BY', rest: ' rows_count DESC LIMIT 4;' },
    ],
    rows: [
      { id: 'ws_019f_8a21', slug: 'acme-prod', region: 'us-east-1', rows: '1,248,900', rls: 'enabled' },
      { id: 'ws_019f_4c09', slug: 'studio-edge', region: 'eu-central-1', rows: '418,220', rls: 'enabled' },
      { id: 'ws_019f_7e33', slug: 'realtime-io', region: 'ap-southeast-1', rows: '194,610', rls: 'enabled' },
      { id: 'ws_019f_2b84', slug: 'auth-canary', region: 'us-west-2', rows: '62,405', rls: 'enabled' },
    ],
  },
  policies: {
    label: 'rls_policies.sql',
    latency: '0.9 ms',
    sql: [
      { kw: 'CREATE POLICY', rest: ' "tenant_read" ON public.documents' },
      { kw: 'FOR SELECT', rest: ' TO authenticated' },
      { kw: 'USING', rest: ' (auth.uid() = owner_id);' },
      { kw: '--', rest: ' Verified zero unindexed scans' },
    ],
    rows: [
      { id: 'pol_9102', slug: 'tenant_read', region: 'documents', rows: 'SELECT', rls: 'strict' },
      { id: 'pol_9108', slug: 'owner_write', region: 'documents', rows: 'UPDATE', rls: 'strict' },
      { id: 'pol_9114', slug: 'service_sync', region: 'embeddings', rows: 'INSERT', rls: 'strict' },
    ],
  },
  vectors: {
    label: 'pgvector.sql',
    latency: '2.1 ms',
    sql: [
      { kw: 'SELECT', rest: ' id, title, 1 - (embedding <=> $1) AS score' },
      { kw: 'FROM', rest: ' public.doc_chunks' },
      { kw: 'WHERE', rest: ' namespace = \'design-md\'' },
      { kw: 'ORDER BY', rest: ' score DESC LIMIT 3;' },
    ],
    rows: [
      { id: 'chk_401a', slug: 'postgres-rls-guide', region: 'hnsw-1536', rows: '0.964', rls: 'indexed' },
      { id: 'chk_402b', slug: 'realtime-broadcast', region: 'hnsw-1536', rows: '0.931', rls: 'indexed' },
      { id: 'chk_409c', slug: 'edge-functions-ts', region: 'hnsw-1536', rows: '0.908', rls: 'indexed' },
    ],
  },
};

function parseHex(hex) {
  const c = hex.replace('#', '');
  return [
    parseInt(c.slice(0, 2), 16),
    parseInt(c.slice(2, 4), 16),
    parseInt(c.slice(4, 6), 16),
  ];
}

function luminance(rgb) {
  const lin = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastInfo(hex) {
  const l = luminance(parseHex(hex));
  const lBg = luminance(parseHex(TOKENS.colors.background));
  const lTxt = luminance(parseHex(TOKENS.colors.text));
  const vsBg = (Math.max(l, lBg) + 0.05) / (Math.min(l, lBg) + 0.05);
  const vsTxt = (Math.max(l, lTxt) + 0.05) / (Math.min(l, lTxt) + 0.05);
  const ratio = vsBg < 1.8 ? vsTxt : vsBg;
  const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA+' : 'Low';
  const onColor = l > 0.35 ? '#1C1C1C' : '#EDEDED';
  return { ratio: ratio.toFixed(1) + ':1', grade, onColor };
}

const STYLES = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #1C1C1C;
    color: #EDEDED;
    font-family: Custom Sans, Inter, system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .sb-page {
    min-height: 100vh;
    background: #1C1C1C;
    color: #EDEDED;
  }
  .sb-canvas {
    width: 100%;
    max-width: 1240px;
    margin: 0 auto;
    padding: 24px 28px 64px;
  }
  .sb-shell {
    display: grid;
    grid-template-columns: 216px minmax(0, 1fr);
    border: 1px solid #383838;
    border-radius: 8px;
    overflow: hidden;
    background: #1C1C1C;
  }
  .sb-rail {
    background: #1F1F1F;
    border-right: 1px solid #383838;
    padding: 18px 14px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 20px;
  }
  .sb-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 2px 6px 14px;
    border-bottom: 1px solid #383838;
    font-weight: 500;
    font-size: 15px;
    color: #EDEDED;
  }
  .sb-rail-btn {
    width: 100%;
    text-align: left;
    padding: 8px 10px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: #A0A0A0;
    font-family: Custom Sans, Inter, system-ui, sans-serif;
    font-size: 13px;
    cursor: pointer;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .sb-rail-btn:hover { background: #2A2A2A; color: #EDEDED; }
  .sb-rail-btn[data-active="true"] {
    background: #2A2A2A;
    color: #EDEDED;
  }
  .sb-main {
    padding: 24px 28px 28px;
    min-width: 0;
  }
  .sb-hero-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 20px;
    padding-bottom: 22px;
    border-bottom: 1px solid #383838;
  }
  .sb-title {
    margin: 8px 0 0;
    font-family: Custom Display, Inter, system-ui, sans-serif;
    font-weight: 500;
    font-size: 44px;
    line-height: 1.1;
    letter-spacing: -0.025em;
    color: #EDEDED;
  }
  .sb-btn-mint {
    height: 38px;
    padding: 0 18px;
    border-radius: 6px;
    border: none;
    background: #3ECF8E;
    color: #1C1C1C;
    font-family: Custom Sans, Inter, system-ui, sans-serif;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 120ms ease;
  }
  .sb-btn-mint:hover { background: #249361; color: #EDEDED; }
  .sb-btn-mint:active { background: #249361; }
  .sb-btn-sec {
    height: 38px;
    padding: 0 14px;
    border-radius: 6px;
    border: 1px solid #383838;
    background: transparent;
    color: #EDEDED;
    font-size: 13px;
    cursor: pointer;
  }
  .sb-btn-sec:hover { background: #2A2A2A; }
  .sb-tabs {
    margin-top: 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid #383838;
    gap: 12px;
  }
  .sb-tab-list {
    display: flex;
    gap: 20px;
  }
  .sb-tab {
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    padding: 10px 2px;
    color: #A0A0A0;
    font-family: Source Code Pro, JetBrains Mono, ui-monospace, monospace;
    font-size: 13px;
    cursor: pointer;
  }
  .sb-tab[aria-selected="true"] {
    color: #EDEDED;
    border-bottom-color: #3ECF8E;
  }
  .sb-split {
    margin-top: 18px;
    display: grid;
    grid-template-columns: 1fr 1.15fr;
    gap: 16px;
  }
  .sb-sql-box {
    background: #1F1F1F;
    border-radius: 8px;
    padding: 16px 18px;
    font-family: Source Code Pro, JetBrains Mono, ui-monospace, monospace;
    font-size: 13px;
    line-height: 1.7;
    overflow-x: auto;
  }
  .sb-table-wrap {
    background: #2A2A2A;
    border: 1px solid #383838;
    border-radius: 8px;
    overflow: hidden;
  }
  .sb-table-bar {
    padding: 10px 12px;
    border-bottom: 1px solid #383838;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    background: #1F1F1F;
  }
  .sb-input {
    height: 36px;
    width: 210px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid #383838;
    background: #1C1C1C;
    color: #EDEDED;
    font-size: 12px;
    outline: none;
  }
  .sb-input:focus {
    border-color: #3ECF8E;
    box-shadow: 0 0 0 2px rgba(62, 207, 142, 0.22);
  }
  .sb-trow {
    display: grid;
    grid-template-columns: 112px 1.1fr 100px 88px 72px;
    align-items: center;
    height: 34px;
    padding: 0 12px;
    border-bottom: 1px solid #383838;
    font-family: Source Code Pro, JetBrains Mono, ui-monospace, monospace;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .sb-trow:last-child { border-bottom: none; }
  .sb-trow:hover { background: #333333; }
  .sb-section {
    margin-top: 44px;
  }
  .sb-section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding-bottom: 12px;
    border-bottom: 1px solid #383838;
    margin-bottom: 20px;
  }
  .sb-section-title {
    margin: 0;
    font-family: Custom Display, Inter, system-ui, sans-serif;
    font-weight: 500;
    font-size: 26px;
    letter-spacing: -0.025em;
    color: #EDEDED;
  }
  .sb-mono {
    font-family: Source Code Pro, JetBrains Mono, ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
  }
  .sb-swatch-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 20px;
  }
  .sb-swatch {
    background: #2A2A2A;
    border: 1px solid #383838;
    border-radius: 8px;
    overflow: hidden;
  }
  .sb-swatch-top {
    height: 64px;
    padding: 8px 10px;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    border-bottom: 1px solid #383838;
  }
  .sb-type-list {
    background: #2A2A2A;
    border: 1px solid #383838;
    border-radius: 8px;
    overflow: hidden;
  }
  .sb-type-row {
    padding: 22px 24px;
    border-bottom: 1px solid #383838;
    display: grid;
    grid-template-columns: 220px 1fr;
    gap: 20px;
    align-items: baseline;
  }
  .sb-type-row:last-child { border-bottom: none; }
  .sb-two-col {
    display: grid;
    grid-template-columns: 0.92fr 1.08fr;
    gap: 20px;
  }
  .sb-panel {
    background: #2A2A2A;
    border: 1px solid #383838;
    border-radius: 8px;
    padding: 22px;
  }
  .sb-radii-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .sb-radius-tile {
    background: #1F1F1F;
    border: 1px solid #383838;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .sb-spacing-row {
    display: grid;
    grid-template-columns: 56px 56px 1fr;
    align-items: center;
    gap: 12px;
    font-size: 12px;
  }
  .sb-spacing-track {
    height: 9px;
    background: #1C1C1C;
    border: 1px solid #383838;
    border-radius: 4px;
    overflow: hidden;
  }
  .sb-spacing-fill {
    height: 100%;
    background: #3ECF8E;
  }
  .sb-comp-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
  }
  .sb-comp-card {
    background: #2A2A2A;
    border: 1px solid #383838;
    border-radius: 8px;
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .sb-footer {
    margin-top: 48px;
    padding-top: 18px;
    border-top: 1px solid #383838;
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: #A0A0A0;
  }
`;

function App() {
  const [activeQuery, setActiveQuery] = useState('users');
  const [runCount, setRunCount] = useState(1);
  const [filterText, setFilterText] = useState('');
  const [strictRls, setStrictRls] = useState(true);
  const [tokenPressed, setTokenPressed] = useState(false);

  const current = QUERIES[activeQuery];
  const filteredRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return current.rows;
    return current.rows.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.slug.toLowerCase().includes(q) ||
        r.region.toLowerCase().includes(q),
    );
  }, [current, filterText]);

  return (
    <main className="sb-page">
      <style>{STYLES}</style>
      <div className="sb-canvas" data-design-system-canvas>
        <section className="sb-shell" aria-label="Supabase Studio Workspace">
          <aside className="sb-rail">
            <div>
              <div className="sb-brand">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M13.2 21.3c-.6.8-1.9.3-1.9-.7V13h7.8c1 0 1.6 1.1.9 1.9l-6.8 6.4Z" fill="#3ECF8E" />
                  <path d="M10.8 2.7c.6-.8 1.9-.3 1.9.7V11H4.9c-1 0-1.6-1.1-.9-1.9l6.8-6.4Z" fill="#249361" />
                </svg>
                <span>Supabase</span>
              </div>

              <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {[
                  ['users', 'Table Editor', '4'],
                  ['policies', 'RLS Policies', '3'],
                  ['vectors', 'pgvector', '3'],
                ].map(([id, name, count]) => (
                  <button
                    key={id}
                    type="button"
                    className="sb-rail-btn"
                    data-active={activeQuery === id}
                    onClick={() => setActiveQuery(id)}
                  >
                    <span>{name}</span>
                    <span
                      className="sb-mono"
                      style={{
                        fontSize: 11,
                        color: activeQuery === id ? '#3ECF8E' : '#A0A0A0',
                      }}
                    >
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{
                padding: '12px',
                borderRadius: '6px',
                background: '#2A2A2A',
                border: '1px solid #383838',
              }}
            >
              <div className="sb-mono" style={{ fontSize: 11, color: '#3ECF8E' }}>
                POSTGRES 16.4
              </div>
              <div className="sb-mono" style={{ fontSize: 11, color: '#A0A0A0', marginTop: 4 }}>
                RLS: {strictRls ? 'ENFORCED' : 'AUDIT ONLY'}
              </div>
              <div className="sb-mono" style={{ fontSize: 11, color: '#EDEDED', marginTop: 4 }}>
                Runs: #{runCount} · {current.latency}
              </div>
            </div>
          </aside>

          <div className="sb-main">
            <div className="sb-hero-top">
              <div>
                <div className="sb-mono" style={{ fontSize: 12, color: '#3ECF8E' }}>
                  STUDIO · WARM DARK #1C1C1C · MINT ACCENT
                </div>
                <h1 className="sb-title">Build in a weekend. Scale to millions.</h1>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                <button
                  type="button"
                  className="sb-btn-mint"
                  data-design-system-role="primary-button"
                  onClick={() => setRunCount((n) => n + 1)}
                >
                  Run Query (#{runCount})
                </button>
                <button
                  type="button"
                  className="sb-btn-sec"
                  onClick={() => setStrictRls((v) => !v)}
                >
                  {strictRls ? 'RLS: Enforced' : 'RLS: Audit'}
                </button>
              </div>
            </div>

            <div className="sb-tabs">
              <div className="sb-tab-list" role="tablist" aria-label="SQL snippets">
                {Object.entries(QUERIES).map(([id, q]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={activeQuery === id}
                    className="sb-tab"
                    onClick={() => setActiveQuery(id)}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              <span className="sb-mono" style={{ fontSize: 11, color: '#A0A0A0' }}>
                Execution #{runCount} · {current.latency} · {filteredRows.length} rows
              </span>
            </div>

            <div className="sb-split">
              <div className="sb-sql-box" aria-label="SQL editor snippet">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                    fontSize: 11,
                    color: '#A0A0A0',
                  }}
                >
                  <span>-- {current.label}</span>
                  <span style={{ color: '#3ECF8E' }}>
                    {strictRls ? 'role: authenticated' : 'role: audit_readonly'}
                  </span>
                </div>
                {current.sql.map((line, i) => (
                  <div key={i} style={{ display: 'flex', gap: 12 }}>
                    <span style={{ color: '#A0A0A0', width: 16, textAlign: 'right', userSelect: 'none' }}>
                      {i + 1}
                    </span>
                    <span>
                      <span style={{ color: line.kw === '--' ? '#A0A0A0' : '#3ECF8E' }}>{line.kw}</span>
                      <span style={{ color: line.kw === '--' ? '#A0A0A0' : '#EDEDED' }}>{line.rest}</span>
                    </span>
                  </div>
                ))}
              </div>

              <div className="sb-table-wrap">
                <div className="sb-table-bar">
                  <span className="sb-mono" style={{ fontSize: 12, color: '#EDEDED' }}>
                    Result Grid · run #{runCount}
                  </span>
                  <input
                    type="text"
                    className="sb-input"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="Filter id or slug..."
                    aria-label="Filter result rows"
                  />
                </div>
                <div className="sb-trow" style={{ background: '#1F1F1F', color: '#A0A0A0', fontSize: 11 }}>
                  <span>ID</span>
                  <span>TARGET</span>
                  <span>SCOPE</span>
                  <span>METRIC</span>
                  <span>STATE</span>
                </div>
                {filteredRows.length === 0 ? (
                  <div className="sb-mono" style={{ padding: '16px 12px', fontSize: 12, color: '#A0A0A0' }}>
                    0 rows matched "{filterText}"
                  </div>
                ) : (
                  filteredRows.map((row) => (
                    <div className="sb-trow" key={row.id}>
                      <span style={{ color: '#3ECF8E' }}>{row.id}</span>
                      <span style={{ color: '#EDEDED' }}>{row.slug}</span>
                      <span style={{ color: '#A0A0A0' }}>{row.region}</span>
                      <span style={{ color: '#EDEDED' }}>{row.rows}</span>
                      <span style={{ color: strictRls ? '#3ECF8E' : '#A0A0A0' }}>
                        {strictRls ? row.rls : 'audit'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="sb-section" data-design-system="colors">
          <div className="sb-section-head">
            <h2 className="sb-section-title">Color System</h2>
            <span className="sb-mono" style={{ fontSize: 12, color: '#A0A0A0' }}>
              10 tokens · Brightness-stepped warm dark palette
            </span>
          </div>

          {COLOR_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="sb-mono" style={{ fontSize: 11, color: '#A0A0A0', marginBottom: 10, textTransform: 'uppercase' }}>
                {group.title}
              </div>
              <div className="sb-swatch-grid">
                {group.items.map((item) => {
                  const hex = TOKENS.colors[item.key];
                  const c = contrastInfo(hex);
                  return (
                    <div
                      key={item.key}
                      className="sb-swatch"
                      data-design-system={'colors.' + item.key}
                    >
                      <div className="sb-swatch-top" style={{ background: hex, color: c.onColor }}>
                        <span className="sb-mono" style={{ fontSize: 11, fontWeight: 600 }}>
                          {hex}
                        </span>
                        <span
                          className="sb-mono"
                          style={{
                            fontSize: 10,
                            padding: '2px 6px',
                            borderRadius: '9999px',
                            border: '1px solid ' + c.onColor,
                          }}
                        >
                          {c.grade} {c.ratio}
                        </span>
                      </div>
                      <div style={{ padding: '10px 12px' }}>
                        <div className="sb-mono" style={{ fontSize: 12, color: '#EDEDED' }}>
                          {item.key}
                        </div>
                        <div style={{ fontSize: 11, color: '#A0A0A0', marginTop: 3, lineHeight: 1.4 }}>
                          {item.role}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

        <section className="sb-section" data-design-system="typography">
          <div className="sb-section-head">
            <h2 className="sb-section-title">Typography</h2>
            <span className="sb-mono" style={{ fontSize: 12, color: '#A0A0A0' }}>
              Custom Display · Custom Sans · Source Code Pro
            </span>
          </div>

          <div className="sb-type-list">
            {Object.entries(TOKENS.typography).map(([key, spec]) => (
              <div key={key} className="sb-type-row" data-design-system={'typography.' + key}>
                <div>
                  <div className="sb-mono" style={{ fontSize: 13, color: '#3ECF8E' }}>
                    typography.{key}
                  </div>
                  <div className="sb-mono" style={{ fontSize: 11, color: '#A0A0A0', marginTop: 6, lineHeight: 1.6 }}>
                    <div>{spec.fontFamily}</div>
                    <div>
                      weight {spec.fontWeight} · lh {spec.lineHeight} · ls {spec.letterSpacing}
                    </div>
                  </div>
                </div>
                <div
                  style={{
                    fontFamily: spec.fontFamily,
                    fontWeight: spec.fontWeight,
                    lineHeight: spec.lineHeight,
                    letterSpacing: spec.letterSpacing,
                    fontSize: spec.sampleSize,
                    color: key === 'mono' ? '#3ECF8E' : '#EDEDED',
                    background: key === 'mono' ? '#1F1F1F' : 'transparent',
                    padding: key === 'mono' ? '12px 14px' : 0,
                    borderRadius: key === 'mono' ? '6px' : 0,
                  }}
                >
                  {spec.sample}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="sb-section">
          <div className="sb-two-col">
            <div className="sb-panel" data-design-system="rounded">
              <div className="sb-section-head" style={{ marginBottom: 16 }}>
                <h2 className="sb-section-title" style={{ fontSize: 22 }}>Corner Radii</h2>
                <span className="sb-mono" style={{ fontSize: 12, color: '#A0A0A0' }}>5 tokens</span>
              </div>
              <div className="sb-radii-grid">
                {TOKENS.rounded.map(([key, val]) => (
                  <div
                    key={key}
                    className="sb-radius-tile"
                    style={{ borderRadius: val === '9999px' ? '8px' : val }}
                    data-design-system={'rounded.' + key}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        background: '#2A2A2A',
                        border: '1px solid #3ECF8E',
                        borderRadius: val,
                      }}
                    />
                    <div className="sb-mono" style={{ fontSize: 12, color: '#EDEDED' }}>{key}</div>
                    <div className="sb-mono" style={{ fontSize: 11, color: '#A0A0A0' }}>{val}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="sb-panel" data-design-system="spacing">
              <div className="sb-section-head" style={{ marginBottom: 16 }}>
                <h2 className="sb-section-title" style={{ fontSize: 22 }}>Spacing Scale</h2>
                <span className="sb-mono" style={{ fontSize: 12, color: '#A0A0A0' }}>4px unit · 11 tokens</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {TOKENS.spacing.map(([key, label, px]) => (
                  <div key={key} className="sb-spacing-row" data-design-system={'spacing.' + key}>
                    <span className="sb-mono" style={{ color: '#EDEDED' }}>{key}</span>
                    <span className="sb-mono" style={{ color: '#A0A0A0' }}>{label}</span>
                    <div className="sb-spacing-track">
                      <div
                        className="sb-spacing-fill"
                        style={{ width: Math.max(3, Math.round((px / 128) * 100)) + '%' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="sb-section" data-design-system="components">
          <div className="sb-section-head">
            <h2 className="sb-section-title">Components</h2>
            <span className="sb-mono" style={{ fontSize: 12, color: '#A0A0A0' }}>
              Flat dark primitives · single mint accent
            </span>
          </div>

          <div className="sb-comp-grid">
            <div className="sb-comp-card" data-design-system="components.button-primary">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="sb-mono" style={{ fontSize: 13, color: '#EDEDED' }}>
                  components.button-primary
                </span>
                <span className="sb-mono" style={{ fontSize: 11, color: '#3ECF8E' }}>
                  pressed: #249361
                </span>
              </div>
              <div
                style={{
                  padding: '26px 20px',
                  background: '#1C1C1C',
                  border: '1px solid #383838',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  onClick={() => setTokenPressed((v) => !v)}
                  style={{
                    backgroundColor: tokenPressed
                      ? TOKENS.colors.brandGreenDark
                      : TOKENS.components['button-primary'].backgroundColor,
                    color: tokenPressed
                      ? TOKENS.colors.text
                      : TOKENS.components['button-primary'].textColor,
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: 600,
                    lineHeight: 1.2,
                    letterSpacing: TOKENS.typography.body.letterSpacing,
                    borderRadius: TOKENS.components['button-primary'].rounded,
                    padding: TOKENS.components['button-primary'].padding + ' 20px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '14px',
                  }}
                >
                  {tokenPressed ? 'Pressed (#249361)' : 'Start your project'}
                </button>
                <span className="sb-mono" style={{ fontSize: 11, color: '#A0A0A0' }}>
                  bg #3ECF8E · fg #1C1C1C · radius 9999px · pad 12px
                </span>
              </div>
            </div>

            <div className="sb-comp-card" data-design-system="components.card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="sb-mono" style={{ fontSize: 13, color: '#EDEDED' }}>
                  components.card
                </span>
                <span className="sb-mono" style={{ fontSize: 11, color: '#A0A0A0' }}>
                  surface #2A2A2A
                </span>
              </div>
              <div
                style={{
                  backgroundColor: TOKENS.components.card.backgroundColor,
                  color: TOKENS.components.card.textColor,
                  borderRadius: TOKENS.components.card.rounded,
                  padding: TOKENS.components.card.padding,
                  border: '1px solid #383838',
                }}
              >
                <div style={{ fontSize: 14, fontWeight: 500, color: '#EDEDED' }}>
                  Row Level Security Active
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.55, color: '#A0A0A0' }}>
                  Surfaces step cleanly from #1C1C1C to #2A2A2A to #333333 without relying on drop
                  shadows.
                </p>
                <div className="sb-mono" style={{ marginTop: 10, fontSize: 11, color: '#3ECF8E' }}>
                  bg #2A2A2A · fg #EDEDED · radius 6px · pad 12px
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="sb-footer">
          <span>Supabase · Design System Specimen</span>
          <span className="sb-mono">Warm Dark #1C1C1C · Mint #3ECF8E · Source Code Pro</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
