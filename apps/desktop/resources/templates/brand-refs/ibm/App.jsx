const { useState, useMemo } = React;

const TOKENS = {
  colors: {
    primary: '#0F62FE',
    secondary: '#161616',
    background: '#FFFFFF',
    surface: '#F4F4F4',
    text: '#161616',
    muted: '#525252',
    border: '#E0E0E0',
    accent: '#0F62FE',
    brandBlue90: '#001D6C',
    brandBlue70: '#0043CE',
    successGreen: '#24A148',
    errorRed: '#DA1E28',
    warningYellow: '#F1C21B',
  },
  typography: {
    display: {
      fontFamily: 'IBM Plex Sans, Helvetica Neue, Inter, system-ui, sans-serif',
      fontWeight: 300,
      lineHeight: 1.1,
      letterSpacing: '0em',
    },
    body: {
      fontFamily: 'IBM Plex Sans, Helvetica Neue, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0.16px',
    },
    mono: {
      fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '0px',
    md: '0px',
    lg: '0px',
    full: '0px',
  },
  spacing: {
    unit: 8,
    xs: '4px',
    sm: '8px',
    md: '16px',
    lg: '24px',
    xl: '32px',
    '2xl': '40px',
    '3xl': '48px',
    '4xl': '64px',
    '5xl': '80px',
    '6xl': '96px',
  },
  components: {
    'button-primary': {
      backgroundColor: '#0F62FE',
      textColor: '#FFFFFF',
      typography: 'typography.body',
      rounded: '0px',
      padding: '16px',
    },
    card: {
      backgroundColor: '#F4F4F4',
      textColor: '#161616',
      rounded: '0px',
      padding: '16px',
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

const INITIAL_CLUSTERS = [
  { id: 'CLU-0419', region: 'us-east-1', workload: 'Hybrid Core Banking', status: 'healthy', cpu: '64.2%', latency: '11.4 ms', nodes: 24 },
  { id: 'CLU-0422', region: 'eu-de-2', workload: 'Ledger Settlement Bus', status: 'healthy', cpu: '48.9%', latency: '14.8 ms', nodes: 18 },
  { id: 'CLU-0428', region: 'ap-jp-1', workload: 'Inference Batch Mesh', status: 'warning', cpu: '87.4%', latency: '38.2 ms', nodes: 32 },
  { id: 'CLU-0435', region: 'us-south-3', workload: 'Cold Vault Replication', status: 'error', cpu: '94.1%', latency: '112.0 ms', nodes: 12 },
];

const COLOR_GROUPS = [
  {
    title: 'Neutral Surfaces & Hairlines',
    items: [
      { key: 'background', role: 'Light canvas (White)' },
      { key: 'surface', role: 'Gray 10 band & field fill' },
      { key: 'border', role: 'Gray 20 structural hairline' },
      { key: 'muted', role: 'Gray 70 secondary copy' },
      { key: 'text', role: 'Gray 100 primary ink' },
      { key: 'secondary', role: 'UI Shell chrome & dark frame' },
    ],
  },
  {
    title: 'IBM Blue Interactive Spectrum',
    items: [
      { key: 'primary', role: 'Blue 60 primary CTA & focus' },
      { key: 'accent', role: 'Active underline & link token' },
      { key: 'brandBlue70', role: 'Blue 70 pressed / active fill' },
      { key: 'brandBlue90', role: 'Blue 90 deep navy emphasis' },
    ],
  },
  {
    title: 'Semantic Operational Status',
    items: [
      { key: 'successGreen', role: 'Nominal telemetry & healthy' },
      { key: 'warningYellow', role: 'Threshold caution alert' },
      { key: 'errorRed', role: 'Critical fault & failure' },
    ],
  },
];

const CSS = `
  .ibm-root, .ibm-root * { box-sizing: border-box; }
  .ibm-root {
    min-height: 100vh;
    background: #FFFFFF;
    color: #161616;
    font-family: IBM Plex Sans, Helvetica Neue, Inter, system-ui, sans-serif;
    font-size: 14px;
    line-height: 1.5;
    letter-spacing: 0.16px;
    -webkit-font-smoothing: antialiased;
  }
  .ibm-shell {
    background: #161616;
    color: #FFFFFF;
    height: 48px;
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    padding: 0 32px;
    border-bottom: 1px solid #525252;
  }
  .ibm-nav {
    display: flex;
    align-items: stretch;
    gap: 0;
  }
  .ibm-nav-btn {
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    color: #E0E0E0;
    font-family: IBM Plex Sans, Helvetica Neue, Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 400;
    letter-spacing: 0.16px;
    padding: 0 16px;
    cursor: pointer;
    border-radius: 0px;
    transition: background-color 110ms ease, color 110ms ease;
  }
  .ibm-nav-btn:hover {
    background: #525252;
    color: #FFFFFF;
  }
  .ibm-nav-btn[aria-selected="true"] {
    color: #FFFFFF;
    border-bottom: 2px solid #0F62FE;
  }
  .ibm-btn-primary {
    background: #0F62FE;
    color: #FFFFFF;
    border: none;
    border-radius: 0px;
    height: 48px;
    padding: 0 24px 0 16px;
    min-width: 176px;
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    font-family: IBM Plex Sans, Helvetica Neue, Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 400;
    letter-spacing: 0.16px;
    cursor: pointer;
    transition: background-color 100ms ease;
  }
  .ibm-btn-primary:hover { background: #0043CE; }
  .ibm-btn-primary:active { background: #001D6C; }
  .ibm-btn-secondary {
    background: transparent;
    color: #161616;
    border: 1px solid #161616;
    border-radius: 0px;
    height: 48px;
    padding: 0 24px 0 16px;
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    font-family: IBM Plex Sans, Helvetica Neue, Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 400;
    letter-spacing: 0.16px;
    cursor: pointer;
    transition: background-color 100ms ease, color 100ms ease;
  }
  .ibm-btn-secondary:hover { background: #161616; color: #FFFFFF; }
  .ibm-input {
    height: 40px;
    background: #F4F4F4;
    color: #161616;
    border: none;
    border-bottom: 1px solid #525252;
    border-radius: 0px;
    padding: 0 16px;
    font-family: IBM Plex Sans, Helvetica Neue, Inter, system-ui, sans-serif;
    font-size: 14px;
    outline: none;
    width: 100%;
    transition: border-color 100ms ease;
  }
  .ibm-input:focus {
    border-bottom: 2px solid #0F62FE;
  }
  .ibm-tab-light {
    background: transparent;
    border: none;
    border-bottom: 2px solid #E0E0E0;
    color: #525252;
    padding: 10px 16px;
    font-family: IBM Plex Sans, Helvetica Neue, Inter, system-ui, sans-serif;
    font-size: 14px;
    cursor: pointer;
    border-radius: 0px;
  }
  .ibm-tab-light:hover { color: #161616; border-bottom-color: #525252; }
  .ibm-tab-light[data-active="true"] {
    color: #161616;
    font-weight: 600;
    border-bottom: 2px solid #0F62FE;
  }
  .ibm-row {
    cursor: pointer;
    transition: background-color 90ms ease;
  }
  .ibm-row:hover {
    background: #E0E0E0;
  }
`;

function IbmStripedMark() {
  return (
    <svg width="46" height="18" viewBox="0 0 46 18" fill="none" aria-hidden="true">
      {[0, 2.5, 5, 7.5, 10, 12.5, 15].map((y, idx) => (
        <g key={y} fill="#FFFFFF">
          <rect x="0" y={y} width="10" height="1.4" />
          <rect x="14" y={y} width={idx === 0 || idx === 6 ? 13 : 11} height="1.4" />
          <rect x="31" y={y} width="15" height="1.4" />
        </g>
      ))}
    </svg>
  );
}

function App() {
  const [shellView, setShellView] = useState('Operations');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [clusters, setClusters] = useState(INITIAL_CLUSTERS);
  const [selectedId, setSelectedId] = useState('CLU-0428');
  const [provisionCount, setProvisionCount] = useState(0);

  const visibleClusters = useMemo(() => {
    return clusters.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          row.id.toLowerCase().includes(q) ||
          row.region.toLowerCase().includes(q) ||
          row.workload.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [clusters, statusFilter, searchQuery]);

  const selectedCluster = clusters.find((c) => c.id === selectedId) || clusters[0];

  function handleProvisionNode() {
    const nextNum = 440 + provisionCount * 3;
    const nextId = 'CLU-0' + nextNum;
    const newRow = {
      id: nextId,
      region: provisionCount % 2 === 0 ? 'us-east-2' : 'eu-gb-1',
      workload: 'Carbon Compute Node ' + (provisionCount + 1),
      status: 'healthy',
      cpu: '21.6%',
      latency: '9.2 ms',
      nodes: 8,
    };
    setClusters((prev) => [newRow, ...prev.slice(0, 5)]);
    setSelectedId(nextId);
    setProvisionCount((c) => c + 1);
  }

  function handleCycleHealth(id) {
    const order = ['healthy', 'warning', 'error'];
    setClusters((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next = order[(order.indexOf(item.status) + 1) % order.length];
        return {
          ...item,
          status: next,
          cpu: next === 'healthy' ? '44.0%' : next === 'warning' ? '86.5%' : '96.2%',
          latency: next === 'healthy' ? '12.1 ms' : next === 'warning' ? '41.0 ms' : '118.4 ms',
        };
      })
    );
  }

  function statusMeta(status) {
    if (status === 'healthy') return { label: 'Nominal', color: TOKENS.colors.successGreen };
    if (status === 'warning') return { label: 'Degraded', color: TOKENS.colors.warningYellow };
    return { label: 'Critical', color: TOKENS.colors.errorRed };
  }

  return (
    <main className="ibm-root">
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
        {/* Carbon Global UI Shell (Gray 100, 48px, 0px radius) */}
        <header className="ibm-shell">
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <IbmStripedMark />
            <span style={{ color: '#525252' }}>|</span>
            <span style={{ fontWeight: 600, fontSize: '14px', letterSpacing: '0.16px' }}>
              Carbon Design System
            </span>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: '#E0E0E0',
                paddingLeft: '8px',
              }}
            >
              G10 · 2x GRID
            </span>
          </div>
          <nav
            className="ibm-nav"
            data-design-system="components.navigation"
            role="tablist"
            aria-label="Carbon workspace views"
          >
            {['Operations', 'Infrastructure', 'Token Matrix'].map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                className="ibm-nav-btn"
                aria-selected={shellView === item}
                onClick={() => setShellView(item)}
              >
                {item}
              </button>
            ))}
          </nav>
        </header>

        {/* Above-the-fold Hero + Enterprise Telemetry Table (4:3 1280x960 anchor) */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 5fr) minmax(0, 7fr)',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          {/* Left Hero Column — Expressive Light 300 IBM Plex */}
          <div
            style={{
              padding: '40px 32px 32px 32px',
              borderRight: '1px solid ' + TOKENS.colors.border,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '24px',
              backgroundColor: TOKENS.colors.background,
            }}
          >
            <div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  color: TOKENS.colors.muted,
                  textTransform: 'uppercase',
                  letterSpacing: '0.32px',
                  marginBottom: '16px',
                }}
              >
                {shellView} / Enterprise G10 · IBM Plex Sans 300
              </div>
              <h1
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  fontSize: '54px',
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  color: TOKENS.colors.text,
                }}
              >
                Precision built for mission-critical scale.
              </h1>
              <p
                style={{
                  margin: '16px 0 0 0',
                  fontFamily: TOKENS.typography.body.fontFamily,
                  fontWeight: TOKENS.typography.body.fontWeight,
                  fontSize: '14px',
                  lineHeight: TOKENS.typography.body.lineHeight,
                  letterSpacing: TOKENS.typography.body.letterSpacing,
                  color: TOKENS.colors.muted,
                  maxWidth: '420px',
                }}
              >
                Rectilinear 2x grid architecture, flat tonal layering, and tabular IBM Plex
                telemetry engineered for dense enterprise operations.
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  className="ibm-btn-primary"
                  data-design-system="components.button-primary"
                  data-design-system-role="primary-button"
                  onClick={handleProvisionNode}
                >
                  <span>
                    {provisionCount > 0
                      ? 'Provision Node (' + provisionCount + ' added)'
                      : 'Provision Node'}
                  </span>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M8 3V13M3 8H13" stroke="#FFFFFF" strokeWidth="1.5" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="ibm-btn-secondary"
                  onClick={() => handleCycleHealth(selectedCluster.id)}
                >
                  <span>Cycle {selectedCluster.id} State</span>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M3 8H13M9 4L13 8L9 12" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </button>
              </div>

              {/* Carbon Inline Notification with 3px left status rail */}
              <div
                role="status"
                style={{
                  backgroundColor: TOKENS.colors.surface,
                  border: '1px solid ' + TOKENS.colors.border,
                  borderLeft: '3px solid ' + statusMeta(selectedCluster.status).color,
                  padding: '12px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: '13px', color: TOKENS.colors.text }}>
                    {selectedCluster.id} · {selectedCluster.workload}
                  </div>
                  <div
                    style={{
                      fontSize: '12px',
                      color: TOKENS.colors.muted,
                      fontFamily: TOKENS.typography.mono.fontFamily,
                    }}
                  >
                    {selectedCluster.region} · CPU {selectedCluster.cpu} · P95{' '}
                    {selectedCluster.latency}
                  </div>
                </div>
                <span
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '2px 8px',
                    backgroundColor: TOKENS.colors.background,
                    border: '1px solid ' + TOKENS.colors.border,
                    color: TOKENS.colors.text,
                  }}
                >
                  {statusMeta(selectedCluster.status).label.toUpperCase()}
                </span>
              </div>
            </div>
          </div>

          {/* Right Hero Column — Dense Carbon Data Table (Flat, Hairlines, Mono IDs) */}
          <div
            style={{
              backgroundColor: TOKENS.colors.surface,
              padding: '32px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: '16px',
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: '20px',
                    fontWeight: 400,
                    color: TOKENS.colors.text,
                    lineHeight: 1.25,
                  }}
                >
                  Cluster Fleet Telemetry
                </div>
                <div style={{ fontSize: '12px', color: TOKENS.colors.muted }}>
                  Click any row to inspect · Filter by operational status or cluster ID
                </div>
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  color: TOKENS.colors.brandBlue90,
                  backgroundColor: TOKENS.colors.background,
                  border: '1px solid ' + TOKENS.colors.border,
                  padding: '4px 10px',
                }}
              >
                {visibleClusters.length} / {clusters.length} NODES
              </div>
            </div>

            {/* Carbon Text-Only Tabs + Bottom-Border Search Input */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'auto 1fr',
                alignItems: 'center',
                gap: '16px',
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
                padding: '0 16px 0 0',
              }}
            >
              <div style={{ display: 'flex' }}>
                {[
                  { id: 'all', label: 'All' },
                  { id: 'healthy', label: 'Nominal' },
                  { id: 'warning', label: 'Degraded' },
                  { id: 'error', label: 'Critical' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className="ibm-tab-light"
                    data-active={statusFilter === f.id}
                    onClick={() => setStatusFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                className="ibm-input"
                aria-label="Filter clusters"
                placeholder="Filter by CLU-ID, region, or workload..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ height: '36px', backgroundColor: TOKENS.colors.background }}
              />
            </div>

            {/* Dense Rectilinear Table */}
            <div
              style={{
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: TOKENS.colors.surface,
                      borderBottom: '1px solid ' + TOKENS.colors.border,
                      textAlign: 'left',
                    }}
                  >
                    {['CLUSTER ID', 'WORKLOAD', 'REGION', 'CPU', 'P95', 'STATE'].map((col) => (
                      <th
                        key={col}
                        style={{
                          padding: '10px 12px',
                          fontSize: '11px',
                          fontWeight: 600,
                          letterSpacing: '0.4px',
                          color: TOKENS.colors.muted,
                        }}
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleClusters.map((row) => {
                    const meta = statusMeta(row.status);
                    const active = row.id === selectedCluster.id;
                    return (
                      <tr
                        key={row.id}
                        className="ibm-row"
                        onClick={() => setSelectedId(row.id)}
                        style={{
                          borderBottom: '1px solid ' + TOKENS.colors.border,
                          backgroundColor: active ? TOKENS.colors.surface : TOKENS.colors.background,
                          borderLeft: active
                            ? '3px solid ' + TOKENS.colors.primary
                            : '3px solid transparent',
                        }}
                      >
                        <td
                          style={{
                            padding: '10px 12px',
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '12px',
                            color: TOKENS.colors.brandBlue70,
                          }}
                        >
                          {row.id}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: '13px', color: TOKENS.colors.text }}>
                          {row.workload}
                        </td>
                        <td
                          style={{
                            padding: '10px 12px',
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '12px',
                            color: TOKENS.colors.muted,
                          }}
                        >
                          {row.region}
                        </td>
                        <td
                          style={{
                            padding: '10px 12px',
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '12px',
                          }}
                        >
                          {row.cpu}
                        </td>
                        <td
                          style={{
                            padding: '10px 12px',
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '12px',
                          }}
                        >
                          {row.latency}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              fontSize: '12px',
                              color: TOKENS.colors.text,
                            }}
                          >
                            <span
                              style={{
                                width: '8px',
                                height: '8px',
                                backgroundColor: meta.color,
                                display: 'inline-block',
                              }}
                            />
                            {meta.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Key KPI Strip — Flat 4-up Tiles */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
              {[
                { label: 'AVAILABILITY', value: '99.98%', tone: TOKENS.colors.successGreen },
                { label: 'ACTIVE NODES', value: String(clusters.reduce((a, b) => a + b.nodes, 0)), tone: TOKENS.colors.primary },
                { label: 'OPEN ALERTS', value: String(clusters.filter((c) => c.status !== 'healthy').length), tone: TOKENS.colors.errorRed },
                { label: 'BASE UNIT', value: '8 px', tone: TOKENS.colors.brandBlue90 },
              ].map((stat) => (
                <div
                  key={stat.label}
                  style={{
                    backgroundColor: TOKENS.colors.background,
                    border: '1px solid ' + TOKENS.colors.border,
                    borderTop: '2px solid ' + stat.tone,
                    padding: '12px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      color: TOKENS.colors.muted,
                    }}
                  >
                    {stat.label}
                  </div>
                  <div
                    style={{
                      fontSize: '24px',
                      fontWeight: 300,
                      lineHeight: 1.2,
                      marginTop: '4px',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 1: Color Tokens (All 13 keys) */}
        <section
          data-design-system="colors"
          style={{
            padding: '48px 32px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
            backgroundColor: TOKENS.colors.background,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginBottom: '24px',
            }}
          >
            <div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  color: TOKENS.colors.primary,
                  marginBottom: '4px',
                }}
              >
                01 / COLOR SYSTEM
              </div>
              <h2
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 300,
                  fontSize: '32px',
                  lineHeight: 1.1,
                }}
              >
                G10 Tonal & Brand Palette
              </h2>
            </div>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.muted,
              }}
            >
              13 TOKENS · FLAT LAYER CONTRAST
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            {COLOR_GROUPS.map((group) => (
              <div key={group.title}>
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    letterSpacing: '0.4px',
                    color: TOKENS.colors.muted,
                    marginBottom: '8px',
                  }}
                >
                  {group.title}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
                    gap: '1px',
                    backgroundColor: TOKENS.colors.border,
                    border: '1px solid ' + TOKENS.colors.border,
                  }}
                >
                  {group.items.map(({ key, role }) => {
                    const hex = TOKENS.colors[key];
                    const onWhite = contrastRatio(hex, '#FFFFFF');
                    const onInk = contrastRatio(hex, '#161616');
                    const labelColor = onInk >= onWhite ? '#161616' : '#FFFFFF';
                    const bestRatio = Math.max(onWhite, onInk).toFixed(1);
                    return (
                      <div
                        key={key}
                        data-design-system={'colors.' + key}
                        style={{
                          backgroundColor: TOKENS.colors.background,
                          display: 'flex',
                          flexDirection: 'column',
                        }}
                      >
                        <div
                          style={{
                            height: '72px',
                            backgroundColor: hex,
                            color: labelColor,
                            padding: '10px 12px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            borderBottom: '1px solid ' + TOKENS.colors.border,
                          }}
                        >
                          <span
                            style={{
                              fontFamily: TOKENS.typography.mono.fontFamily,
                              fontSize: '11px',
                              opacity: 0.9,
                            }}
                          >
                            {hex}
                          </span>
                          <span
                            style={{
                              fontFamily: TOKENS.typography.mono.fontFamily,
                              fontSize: '11px',
                            }}
                          >
                            {bestRatio}:1 {Number(bestRatio) >= 7 ? 'AAA' : Number(bestRatio) >= 4.5 ? 'AA' : 'UI'}
                          </span>
                        </div>
                        <div style={{ padding: '12px' }}>
                          <div style={{ fontWeight: 600, fontSize: '13px', color: TOKENS.colors.text }}>
                            {key}
                          </div>
                          <div style={{ fontSize: '12px', color: TOKENS.colors.muted, marginTop: '2px' }}>
                            {role}
                          </div>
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
            padding: '48px 32px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
            backgroundColor: TOKENS.colors.surface,
          }}
        >
          <div style={{ marginBottom: '24px' }}>
            <div
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.primary,
                marginBottom: '4px',
              }}
            >
              02 / TYPOGRAPHY
            </div>
            <h2
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 300,
                fontSize: '32px',
                lineHeight: 1.1,
              }}
            >
              IBM Plex Expressive Scale
            </h2>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr',
              gap: '1px',
              backgroundColor: TOKENS.colors.border,
              border: '1px solid ' + TOKENS.colors.border,
            }}
          >
            {/* Display */}
            <div
              data-design-system="typography.display"
              style={{
                backgroundColor: TOKENS.colors.background,
                padding: '24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '24px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '12px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text, fontWeight: 600 }}>typography.display</div>
                <div>IBM Plex Sans · 300</div>
                <div>LH 1.1 · LS 0em</div>
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  fontSize: '42px',
                  color: TOKENS.colors.text,
                }}
              >
                Type is the brand. Thin light-300 clarity.
              </div>
            </div>

            {/* Body */}
            <div
              data-design-system="typography.body"
              style={{
                backgroundColor: TOKENS.colors.background,
                padding: '24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '24px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '12px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text, fontWeight: 600 }}>typography.body</div>
                <div>IBM Plex Sans · 400</div>
                <div>LH 1.5 · LS 0.16px</div>
              </div>
              <p
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.body.fontFamily,
                  fontWeight: TOKENS.typography.body.fontWeight,
                  lineHeight: TOKENS.typography.body.lineHeight,
                  letterSpacing: TOKENS.typography.body.letterSpacing,
                  fontSize: '14px',
                  color: TOKENS.colors.text,
                  maxWidth: '640px',
                }}
              >
                Body copy carries 0.16px positive tracking at 1.5 line-height so dense enterprise
                specifications, audit trails, and multi-column forms remain effortless to scan at
                14px across long operational sessions.
              </p>
            </div>

            {/* Mono */}
            <div
              data-design-system="typography.mono"
              style={{
                backgroundColor: TOKENS.colors.background,
                padding: '24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '24px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '12px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text, fontWeight: 600 }}>typography.mono</div>
                <div>IBM Plex Mono · 400</div>
                <div>Tabular Numerals</div>
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontWeight: TOKENS.typography.mono.fontWeight,
                  fontSize: '14px',
                  color: TOKENS.colors.brandBlue90,
                  backgroundColor: TOKENS.colors.surface,
                  border: '1px solid ' + TOKENS.colors.border,
                  padding: '12px 16px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                CLU-0419 | REGION=us-east-1 | SLA=99.980% | P95=11.4ms | SHA=8f2a91c
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: Rectilinear Geometry (rounded.*) + 2x Grid Spacing (spacing.*) */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: '5fr 7fr',
            borderBottom: '1px solid ' + TOKENS.colors.border,
            backgroundColor: TOKENS.colors.background,
          }}
        >
          {/* Rounded (All 5 keys: 0px) */}
          <div
            data-design-system="rounded"
            style={{
              padding: '48px 32px',
              borderRight: '1px solid ' + TOKENS.colors.border,
            }}
          >
            <div
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.primary,
                marginBottom: '4px',
              }}
            >
              03 / CORNER GEOMETRY
            </div>
            <h2
              style={{
                margin: '0 0 24px 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 300,
                fontSize: '28px',
                lineHeight: 1.1,
              }}
            >
              Rectilinear 0px Discipline
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
              {Object.entries(TOKENS.rounded).map(([key, val]) => (
                <div
                  key={key}
                  data-design-system={'rounded.' + key}
                  style={{
                    backgroundColor: TOKENS.colors.surface,
                    border: '1px solid ' + TOKENS.colors.border,
                    padding: '16px',
                    borderRadius: val,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: val,
                      backgroundColor: TOKENS.colors.background,
                      border: '2px solid ' + TOKENS.colors.primary,
                      flexShrink: 0,
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '13px' }}>rounded.{key}</div>
                    <div
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '12px',
                        color: TOKENS.colors.muted,
                      }}
                    >
                      {val}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Spacing (All 11 keys: unit..6xl) */}
          <div data-design-system="spacing" style={{ padding: '48px 32px' }}>
            <div
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.primary,
                marginBottom: '4px',
              }}
            >
              04 / 2X GRID SPACING
            </div>
            <h2
              style={{
                margin: '0 0 24px 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 300,
                fontSize: '28px',
                lineHeight: 1.1,
              }}
            >
              8px Base Modular Scale
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {Object.entries(TOKENS.spacing).map(([key, val]) => {
                const px = typeof val === 'number' ? val : parseInt(val, 10);
                const label = typeof val === 'number' ? val + 'px base' : val;
                return (
                  <div
                    key={key}
                    data-design-system={'spacing.' + key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '110px 76px 1fr',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '4px 0',
                      borderBottom: '1px solid ' + TOKENS.colors.surface,
                    }}
                  >
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '12px',
                        color: TOKENS.colors.text,
                      }}
                    >
                      spacing.{key}
                    </span>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '12px',
                        color: TOKENS.colors.muted,
                      }}
                    >
                      {label}
                    </span>
                    <div style={{ backgroundColor: TOKENS.colors.surface, height: '12px', width: '100%' }}>
                      <div
                        style={{
                          width: Math.min(px * 3.2, 340) + 'px',
                          maxWidth: '100%',
                          height: '12px',
                          backgroundColor: key === 'unit' ? TOKENS.colors.brandBlue90 : TOKENS.colors.primary,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION 5: Component Specimens (components.button-primary, components.card) */}
        <section
          data-design-system="components"
          style={{
            padding: '48px 32px',
            backgroundColor: TOKENS.colors.surface,
          }}
        >
          <div style={{ marginBottom: '24px' }}>
            <div
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.primary,
                marginBottom: '4px',
              }}
            >
              05 / COMPONENTS
            </div>
            <h2
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 300,
                fontSize: '32px',
                lineHeight: 1.1,
              }}
            >
              Carbon Primitives
            </h2>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            {/* Primary Button Token Specimen */}
            <div
              style={{
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '20px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>components.button-primary</span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  #0F62FE / #FFFFFF · 0px
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="ibm-btn-primary"
                  data-design-system="components.button-primary"
                  onClick={handleProvisionNode}
                >
                  <span>Deploy Workload</span>
                  <span>+</span>
                </button>
                <button
                  type="button"
                  className="ibm-btn-secondary"
                  onClick={() => setStatusFilter('all')}
                >
                  <span>Reset Filter</span>
                </button>
              </div>
            </div>

            {/* Card / Tile Token Specimen */}
            <div
              data-design-system="components.card"
              style={{
                backgroundColor: TOKENS.components.card.backgroundColor,
                color: TOKENS.components.card.textColor,
                borderRadius: TOKENS.components.card.rounded,
                padding: TOKENS.components.card.padding,
                border: '1px solid ' + TOKENS.colors.border,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>components.card (Carbon Tile)</span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  surface #F4F4F4 · flat · 0px
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '14px', color: TOKENS.colors.muted }}>
                Flat tonal container differentiated by Gray 10 fill and hairline boundaries without
                elevation shadow.
              </p>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  color: TOKENS.colors.primary,
                }}
              >
                Inspect tile contract -&gt;
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
