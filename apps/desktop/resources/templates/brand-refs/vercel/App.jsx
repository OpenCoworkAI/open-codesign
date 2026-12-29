const { useState, useMemo } = React;

const TOKENS = {
  name: 'Vercel',
  colors: {
    primary: '#0070F3',
    secondary: '#000000',
    background: '#FFFFFF',
    surface: '#FAFAFA',
    text: '#171717',
    muted: '#666666',
    border: '#EAEAEA',
    accent: '#0070F3',
    success: '#0070F3',
    warning: '#F5A623',
    error: '#E00',
    gradientFrom: '#7928CA',
    gradientTo: '#FF0080',
  },
  typography: {
    display: {
      fontFamily: 'Geist, Inter, system-ui, sans-serif',
      fontWeight: 600,
      lineHeight: 1.1,
      letterSpacing: '-0.04em',
      sampleSize: '48px',
      sample: 'Develop. Preview. Ship.',
    },
    body: {
      fontFamily: 'Geist, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.6,
      letterSpacing: '-0.011em',
      sampleSize: '16px',
      sample:
        'Monochrome architectural surfaces built on hairline borders, tabular telemetry, and quiet typographic scale.',
    },
    mono: {
      fontFamily: 'Geist Mono, JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0em',
      sampleSize: '13px',
      sample: 'vc deploy --prod --regions=iad1,fra1,hnd1  # dpl_9f4a2c8e · 412ms',
    },
  },
  rounded: [
    ['none', '0px'],
    ['sm', '4px'],
    ['md', '6px'],
    ['lg', '8px'],
    ['xl', '12px'],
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
      backgroundColor: '#0070F3',
      textColor: '#FFFFFF',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#FAFAFA',
      textColor: '#171717',
      rounded: '6px',
      padding: '12px',
    },
  },
};

const COLOR_GROUPS = [
  {
    title: 'Surfaces',
    items: [
      { key: 'background', role: 'Pure white light-mode canvas' },
      { key: 'surface', role: 'Subtle section separation without border' },
    ],
  },
  {
    title: 'Text & Borders',
    items: [
      { key: 'text', role: 'Primary body copy, never pure black' },
      { key: 'muted', role: 'Secondary captions and inactive labels' },
      { key: 'border', role: 'Single 1px structural hairline' },
    ],
  },
  {
    title: 'Brand & Hero Accent',
    items: [
      { key: 'secondary', role: 'Default UI CTA, wordmark, focus ring' },
      { key: 'primary', role: 'Historic link & informational highlight' },
      { key: 'accent', role: 'Active informational accent' },
      { key: 'gradientFrom', role: 'Hero-only violet conic origin' },
      { key: 'gradientTo', role: 'Hero-only magenta conic terminus' },
    ],
  },
  {
    title: 'Semantic Status',
    items: [
      { key: 'success', role: 'Ready deployment & healthy edge' },
      { key: 'warning', role: 'Queued build & cold-start caution' },
      { key: 'error', role: 'Failed build & runtime fault' },
    ],
  },
];

const DEPLOYMENTS = {
  production: [
    {
      id: 'dpl_9f4a2c8e',
      branch: 'main',
      domain: 'web-prod.vercel.app',
      region: 'iad1 · fra1 · hnd1',
      duration: '38s',
      status: 'Ready',
      tone: 'success',
      commit: 'feat: tighten edge middleware cache headers',
    },
    {
      id: 'dpl_8c1b7e04',
      branch: 'main',
      domain: 'docs-prod.vercel.app',
      region: 'iad1 · sfo1',
      duration: '29s',
      status: 'Ready',
      tone: 'success',
      commit: 'chore: sync geist mono tabular metrics',
    },
    {
      id: 'dpl_7a03d519',
      branch: 'release/2.4',
      domain: 'api-prod.vercel.app',
      region: 'fra1 · sin1',
      duration: '44s',
      status: 'Building',
      tone: 'warning',
      commit: 'perf: pre-warm fluid compute functions',
    },
  ],
  preview: [
    {
      id: 'dpl_6e21a9b0',
      branch: 'feat/design-board',
      domain: 'web-git-design-board.vercel.app',
      region: 'iad1',
      duration: '21s',
      status: 'Ready',
      tone: 'success',
      commit: 'ui: hairline 12-col architecture grid',
    },
    {
      id: 'dpl_5b89c3d1',
      branch: 'fix/og-font',
      domain: 'web-git-og-font.vercel.app',
      region: 'sfo1',
      duration: '14s',
      status: 'Error',
      tone: 'error',
      commit: 'fix: missing fallback glyph subset',
    },
  ],
  edge: [
    {
      id: 'req_019f4e2a',
      branch: 'edge-middleware',
      domain: 'edge.vercel.app/api/flags',
      region: 'fra1 · 11ms',
      duration: '200 OK',
      status: 'Ready',
      tone: 'success',
      commit: 'HIT · x-vercel-cache: STALE-WHILE-REVALIDATE',
    },
    {
      id: 'req_019f4e18',
      branch: 'isr-revalidate',
      domain: 'web-prod.vercel.app/changelog',
      region: 'hnd1 · 19ms',
      duration: '200 OK',
      status: 'Ready',
      tone: 'success',
      commit: 'REVALIDATED · tag=releases · 4.2 KB',
    },
    {
      id: 'req_019f4d9c',
      branch: 'image-opt',
      domain: 'web-prod.vercel.app/_next/image',
      region: 'iad1 · 84ms',
      duration: '429',
      status: 'Warning',
      tone: 'warning',
      commit: 'THROTTLED · burst limit recovered in 120ms',
    },
  ],
};

function parseHex(hex) {
  const c = hex.replace('#', '');
  const full = c.length === 3 ? c.split('').map((x) => x + x).join('') : c;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function luminance(rgb) {
  const lin = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function getContrastInfo(hex) {
  const rgb = parseHex(hex);
  const bgRgb = parseHex(TOKENS.colors.background);
  const textRgb = parseHex(TOKENS.colors.text);
  const l1 = luminance(rgb);
  const lBg = luminance(bgRgb);
  const lTxt = luminance(textRgb);
  const vsBg = (Math.max(l1, lBg) + 0.05) / (Math.min(l1, lBg) + 0.05);
  const vsTxt = (Math.max(l1, lTxt) + 0.05) / (Math.min(l1, lTxt) + 0.05);
  const useTxt = vsBg < 1.8;
  const ratio = useTxt ? vsTxt : vsBg;
  const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA+' : 'Low';
  const onColor = l1 > 0.36 ? TOKENS.colors.text : TOKENS.colors.background;
  return {
    ratio: ratio.toFixed(1) + ':1',
    grade,
    against: useTxt ? 'vs text' : 'vs bg',
    onColor,
  };
}

const STYLES = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #FFFFFF;
    color: #171717;
    font-family: Geist, Inter, system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .vc-page {
    min-height: 100vh;
    background: #FFFFFF;
    color: #171717;
  }
  .vc-canvas {
    width: 100%;
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 32px 64px;
  }
  .vc-topbar {
    height: 60px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid #EAEAEA;
    gap: 24px;
  }
  .vc-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-family: Geist, Inter, system-ui, sans-serif;
    font-weight: 600;
    font-size: 15px;
    letter-spacing: -0.02em;
    color: #000000;
  }
  .vc-tabs {
    display: flex;
    align-items: stretch;
    gap: 24px;
    height: 100%;
  }
  .vc-tab {
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    padding: 0 2px;
    cursor: pointer;
    font-family: Geist, Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 400;
    color: #666666;
    transition: color 120ms ease, border-color 120ms ease;
  }
  .vc-tab:hover { color: #171717; }
  .vc-tab[aria-selected="true"] {
    color: #000000;
    font-weight: 600;
    border-bottom-color: #000000;
  }
  .vc-pill {
    display: inline-flex;
    align-items: center;
    padding: 3px 10px;
    border-radius: 9999px;
    background: #FAFAFA;
    border: 1px solid #EAEAEA;
    font-family: Geist Mono, JetBrains Mono, ui-monospace, monospace;
    font-size: 11px;
    color: #666666;
    font-variant-numeric: tabular-nums;
  }
  .vc-hero-grid {
    margin-top: 32px;
    border: 1px solid #EAEAEA;
    display: grid;
    grid-template-columns: 1.25fr 0.95fr;
    position: relative;
    background: #FFFFFF;
  }
  .vc-crosshair {
    position: absolute;
    width: 11px;
    height: 11px;
    pointer-events: none;
  }
  .vc-hero-left {
    padding: 44px 40px 40px;
    border-right: 1px solid #EAEAEA;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 28px;
  }
  .vc-eyebrow {
    font-family: Geist Mono, JetBrains Mono, ui-monospace, monospace;
    font-size: 12px;
    color: #666666;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .vc-hero-title {
    margin: 12px 0 0;
    font-family: Geist, Inter, system-ui, sans-serif;
    font-weight: 600;
    font-size: 56px;
    line-height: 1.1;
    letter-spacing: -0.04em;
    color: #000000;
  }
  .vc-hero-sub {
    margin: 16px 0 0;
    font-family: Geist, Inter, system-ui, sans-serif;
    font-weight: 400;
    font-size: 16px;
    line-height: 1.6;
    letter-spacing: -0.011em;
    color: #666666;
    max-width: 520px;
  }
  .vc-actions {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  .vc-btn-black {
    height: 40px;
    padding: 0 20px;
    border-radius: 6px;
    border: none;
    background: #000000;
    color: #FFFFFF;
    font-family: Geist, Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 500;
    letter-spacing: -0.011em;
    cursor: pointer;
    transition: background-color 140ms ease;
  }
  .vc-btn-black:hover { background: #171717; }
  .vc-btn-secondary {
    height: 40px;
    padding: 0 18px;
    border-radius: 6px;
    border: 1px solid #EAEAEA;
    background: #FFFFFF;
    color: #171717;
    font-family: Geist, Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, border-color 140ms ease;
  }
  .vc-btn-secondary:hover {
    background: #FAFAFA;
    border-color: #171717;
  }
  .vc-hero-metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border-top: 1px solid #EAEAEA;
    margin: 0 -40px -40px;
  }
  .vc-metric {
    padding: 16px 24px;
    border-right: 1px solid #EAEAEA;
  }
  .vc-metric:last-child { border-right: none; }
  .vc-metric-val {
    font-family: Geist, Inter, system-ui, sans-serif;
    font-weight: 600;
    font-size: 22px;
    letter-spacing: -0.03em;
    font-variant-numeric: tabular-nums;
    color: #000000;
  }
  .vc-metric-lbl {
    margin-top: 2px;
    font-family: Geist Mono, JetBrains Mono, ui-monospace, monospace;
    font-size: 11px;
    color: #666666;
  }
  .vc-hero-right {
    position: relative;
    background: #FAFAFA;
    padding: 28px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
  }
  .vc-prism-stage {
    position: relative;
    height: 196px;
    background: #FFFFFF;
    border: 1px solid #EAEAEA;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .vc-prism-glow {
    position: absolute;
    width: 300px;
    height: 300px;
    border-radius: 9999px;
    background: conic-gradient(from 140deg at 50% 50%, #7928CA 0deg, #FF0080 180deg, #7928CA 360deg);
    opacity: 0.22;
    filter: blur(28px);
  }
  .vc-deploy-banner {
    margin-top: 16px;
    background: #FFFFFF;
    border: 1px solid #EAEAEA;
    border-radius: 6px;
    padding: 14px 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .vc-slice {
    margin-top: 24px;
    border: 1px solid #EAEAEA;
    border-radius: 8px;
    background: #FFFFFF;
    overflow: hidden;
  }
  .vc-slice-head {
    padding: 0 20px;
    height: 52px;
    border-bottom: 1px solid #EAEAEA;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    background: #FAFAFA;
  }
  .vc-input {
    height: 36px;
    width: 260px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid #EAEAEA;
    background: #FFFFFF;
    color: #171717;
    font-family: Geist, Inter, system-ui, sans-serif;
    font-size: 13px;
    outline: none;
  }
  .vc-input:focus {
    border: 2px solid #000000;
    padding: 0 11px;
  }
  .vc-row {
    display: grid;
    grid-template-columns: 130px 1.2fr 1.3fr 140px 88px 92px;
    align-items: center;
    gap: 12px;
    padding: 13px 20px;
    border-bottom: 1px solid #EAEAEA;
    font-size: 13px;
    transition: background-color 120ms ease;
  }
  .vc-row:last-child { border-bottom: none; }
  .vc-row:hover { background: #FAFAFA; }
  .vc-mono {
    font-family: Geist Mono, JetBrains Mono, ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
  }
  .vc-section {
    margin-top: 48px;
  }
  .vc-section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding-bottom: 14px;
    border-bottom: 1px solid #EAEAEA;
    margin-bottom: 24px;
  }
  .vc-section-title {
    margin: 0;
    font-family: Geist, Inter, system-ui, sans-serif;
    font-weight: 600;
    font-size: 24px;
    line-height: 1.2;
    letter-spacing: -0.03em;
    color: #000000;
  }
  .vc-group-label {
    font-family: Geist Mono, JetBrains Mono, ui-monospace, monospace;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #666666;
    margin: 0 0 10px;
  }
  .vc-swatch-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 24px;
  }
  .vc-swatch {
    border: 1px solid #EAEAEA;
    border-radius: 6px;
    overflow: hidden;
    background: #FFFFFF;
  }
  .vc-swatch-chip {
    height: 64px;
    padding: 8px 10px;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    border-bottom: 1px solid #EAEAEA;
  }
  .vc-swatch-meta {
    padding: 10px 12px;
  }
  .vc-type-stack {
    display: grid;
    grid-template-columns: 1fr;
    border: 1px solid #EAEAEA;
    border-radius: 8px;
    overflow: hidden;
  }
  .vc-type-row {
    padding: 24px 28px;
    border-bottom: 1px solid #EAEAEA;
    background: #FFFFFF;
    display: grid;
    grid-template-columns: 220px 1fr;
    gap: 24px;
    align-items: baseline;
  }
  .vc-type-row:last-child { border-bottom: none; }
  .vc-two-col {
    display: grid;
    grid-template-columns: 0.95fr 1.05fr;
    gap: 24px;
  }
  .vc-panel {
    border: 1px solid #EAEAEA;
    border-radius: 8px;
    padding: 24px;
    background: #FFFFFF;
  }
  .vc-radii-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .vc-radius-tile {
    background: #FAFAFA;
    border: 1px solid #EAEAEA;
    padding: 16px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    align-items: flex-start;
  }
  .vc-radius-box {
    width: 48px;
    height: 48px;
    background: #FFFFFF;
    border: 1px solid #000000;
  }
  .vc-spacing-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .vc-spacing-row {
    display: grid;
    grid-template-columns: 64px 56px 1fr;
    align-items: center;
    gap: 12px;
    font-size: 12px;
  }
  .vc-spacing-track {
    height: 10px;
    background: #FAFAFA;
    border: 1px solid #EAEAEA;
    border-radius: 4px;
    overflow: hidden;
  }
  .vc-spacing-fill {
    height: 100%;
    background: #000000;
  }
  .vc-comp-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
  }
  .vc-comp-box {
    border: 1px solid #EAEAEA;
    border-radius: 8px;
    padding: 24px;
    background: #FFFFFF;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .vc-footer {
    margin-top: 56px;
    padding-top: 20px;
    border-top: 1px solid #EAEAEA;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    color: #666666;
  }
`;

function App() {
  const [activeTab, setActiveTab] = useState('production');
  const [query, setQuery] = useState('');
  const [deployCount, setDeployCount] = useState(1);
  const [promoted, setPromoted] = useState(false);
  const [tokenActionCount, setTokenActionCount] = useState(0);

  const visibleRows = useMemo(() => {
    const base = DEPLOYMENTS[activeTab] || [];
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return base;
    return base.filter(
      (item) =>
        item.branch.toLowerCase().includes(trimmed) ||
        item.domain.toLowerCase().includes(trimmed) ||
        item.region.toLowerCase().includes(trimmed) ||
        item.id.toLowerCase().includes(trimmed),
    );
  }, [activeTab, query]);

  const handleDeployToggle = () => {
    setPromoted((prev) => !prev);
    setDeployCount((c) => c + 1);
  };

  const activeDeployId = 'dpl_9f4a' + String(20 + deployCount);

  return (
    <main className="vc-page">
      <style>{STYLES}</style>
      <div className="vc-canvas" data-design-system-canvas>
        <header className="vc-topbar">
          <div className="vc-brand">
            <svg width="18" height="16" viewBox="0 0 76 65" fill="none" aria-hidden="true">
              <path d="M37.5274 0L75.0548 65H0L37.5274 0Z" fill="#000000" />
            </svg>
            <span>Vercel</span>
            <span style={{ color: '#EAEAEA' }}>/</span>
            <span style={{ color: '#666666', fontWeight: 400 }}>geist-system</span>
          </div>

          <nav className="vc-tabs" role="tablist" aria-label="Deployment views">
            {[
              ['production', 'Production'],
              ['preview', 'Preview'],
              ['edge', 'Edge Network'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className="vc-tab"
                onClick={() => setActiveTab(id)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="vc-pill">{activeDeployId}</span>
            <span className="vc-pill">12-COL · 4PX</span>
          </div>
        </header>

        <section className="vc-hero-grid">
          <svg className="vc-crosshair" style={{ top: -6, left: -6 }} viewBox="0 0 11 11" aria-hidden="true">
            <path d="M5.5 0V11M0 5.5H11" stroke="#666666" strokeWidth="1" />
          </svg>
          <svg className="vc-crosshair" style={{ bottom: -6, right: -6 }} viewBox="0 0 11 11" aria-hidden="true">
            <path d="M5.5 0V11M0 5.5H11" stroke="#666666" strokeWidth="1" />
          </svg>

          <div className="vc-hero-left">
            <div>
              <div className="vc-eyebrow">
                <span>GEIST DESIGN LANGUAGE</span>
                <span>·</span>
                <span>MONOCHROME ARCHITECTURE</span>
              </div>
              <h1 className="vc-hero-title">Develop. Preview. Ship.</h1>
              <p className="vc-hero-sub">
                Flat white surfaces, hairline borders, tight negative tracking, and a single conic
                hero spectrum reserved for launch moments.
              </p>
              <div className="vc-actions" style={{ marginTop: 24 }}>
                <button
                  type="button"
                  className="vc-btn-black"
                  data-design-system-role="primary-button"
                  onClick={handleDeployToggle}
                >
                  {promoted ? 'Rollback Snapshot #' + deployCount : 'Deploy Production'}
                </button>
                <button
                  type="button"
                  className="vc-btn-secondary"
                  onClick={() => setActiveTab((t) => (t === 'edge' ? 'production' : 'edge'))}
                >
                  {activeTab === 'edge' ? 'View Production' : 'Inspect Edge Logs'}
                </button>
              </div>
            </div>

            <div className="vc-hero-metrics">
              <div className="vc-metric">
                <div className="vc-metric-val">{promoted ? '99.998%' : '99.994%'}</div>
                <div className="vc-metric-lbl">EDGE UPTIME</div>
              </div>
              <div className="vc-metric">
                <div className="vc-metric-val">{promoted ? '11 ms' : '14 ms'}</div>
                <div className="vc-metric-lbl">P50 TTFB · IAD1</div>
              </div>
              <div className="vc-metric">
                <div className="vc-metric-val">#{deployCount}</div>
                <div className="vc-metric-lbl">
                  {promoted ? 'PROMOTED LIVE' : 'STAGED BUILD'}
                </div>
              </div>
            </div>
          </div>

          <div className="vc-hero-right">
            <div className="vc-prism-stage">
              <div className="vc-prism-glow" />
              <svg width="260" height="160" viewBox="0 0 260 160" fill="none" aria-hidden="true" style={{ position: 'relative' }}>
                <defs>
                  <linearGradient id="vcHeroGrad" x1="40" y1="20" x2="220" y2="145" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#7928CA" />
                    <stop offset="100%" stopColor="#FF0080" />
                  </linearGradient>
                </defs>
                <line x1="0" y1="80" x2="260" y2="80" stroke="#EAEAEA" strokeWidth="1" />
                <line x1="130" y1="0" x2="130" y2="160" stroke="#EAEAEA" strokeWidth="1" />
                <path d="M130 24L194 134H66L130 24Z" stroke="url(#vcHeroGrad)" strokeWidth="2.5" fill="none" />
                <path d="M130 52L166 114H94L130 52Z" fill="#000000" />
              </svg>
            </div>

            <div className="vc-deploy-banner">
              <div>
                <div className="vc-mono" style={{ fontSize: 12, color: '#000000', fontWeight: 500 }}>
                  {promoted ? 'PRODUCTION PROMOTED · ' + activeDeployId : 'READY FOR PROMOTION · ' + activeDeployId}
                </div>
                <div style={{ fontSize: 12, color: '#666666', marginTop: 2 }}>
                  {promoted
                    ? 'Global edge cache purged across iad1, fra1, and hnd1.'
                    : 'Zero-downtime atomic switch prepared on main branch.'}
                </div>
              </div>
              <span
                className="vc-pill"
                style={{
                  color: promoted ? '#0070F3' : '#171717',
                  borderColor: promoted ? '#0070F3' : '#EAEAEA',
                }}
              >
                {promoted ? 'LIVE' : 'STAGED'}
              </span>
            </div>
          </div>
        </section>

        <section className="vc-slice" aria-label="Deployment inspector">
          <div className="vc-slice-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <strong style={{ fontSize: 14, letterSpacing: '-0.02em', color: '#000000' }}>
                {activeTab === 'production'
                  ? 'Production Deployments'
                  : activeTab === 'preview'
                    ? 'Preview Branches'
                    : 'Edge Network Stream'}
              </strong>
              <span className="vc-pill">{visibleRows.length} entries</span>
            </div>
            <input
              type="text"
              className="vc-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter branch, region, or dpl_ id..."
              aria-label="Filter deployments"
            />
          </div>

          {visibleRows.length === 0 ? (
            <div style={{ padding: '24px 20px', color: '#666666', fontSize: 13 }}>
              No matching records for "{query}". Clear filter to inspect all {activeTab} entries.
            </div>
          ) : (
            visibleRows.map((row) => {
              const dotColor = TOKENS.colors[row.tone];
              return (
                <div className="vc-row" key={row.id}>
                  <span className="vc-mono" style={{ color: '#000000', fontWeight: 500 }}>
                    {row.id}
                  </span>
                  <span className="vc-mono" style={{ color: '#171717' }}>
                    {row.domain}
                  </span>
                  <span style={{ color: '#666666', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {row.commit}
                  </span>
                  <span className="vc-mono" style={{ color: '#666666', fontSize: 12 }}>
                    {row.region}
                  </span>
                  <span className="vc-mono" style={{ color: '#171717', fontSize: 12 }}>
                    {row.duration}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '9999px',
                        background: dotColor,
                        display: 'inline-block',
                      }}
                    />
                    <span className="vc-mono" style={{ fontSize: 12, color: '#171717' }}>
                      {row.status}
                    </span>
                  </span>
                </div>
              );
            })
          )}
        </section>

        <section className="vc-section" data-design-system="colors">
          <div className="vc-section-head">
            <h2 className="vc-section-title">Color Palette</h2>
            <span className="vc-mono" style={{ fontSize: 12, color: '#666666' }}>
              13 tokens · WCAG contrast verified
            </span>
          </div>

          {COLOR_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="vc-group-label">{group.title}</p>
              <div className="vc-swatch-grid">
                {group.items.map((item) => {
                  const hex = TOKENS.colors[item.key];
                  const contrast = getContrastInfo(hex);
                  return (
                    <div
                      key={item.key}
                      className="vc-swatch"
                      data-design-system={'colors.' + item.key}
                    >
                      <div className="vc-swatch-chip" style={{ background: hex, color: contrast.onColor }}>
                        <span className="vc-mono" style={{ fontSize: 11, fontWeight: 500 }}>
                          {hex}
                        </span>
                        <span
                          className="vc-mono"
                          style={{
                            fontSize: 10,
                            padding: '2px 6px',
                            borderRadius: '9999px',
                            border: '1px solid ' + contrast.onColor,
                            opacity: 0.88,
                          }}
                        >
                          {contrast.grade} {contrast.ratio}
                        </span>
                      </div>
                      <div className="vc-swatch-meta">
                        <div className="vc-mono" style={{ fontSize: 12, color: '#000000', fontWeight: 500 }}>
                          {item.key}
                        </div>
                        <div style={{ fontSize: 11, color: '#666666', marginTop: 3, lineHeight: 1.4 }}>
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

        <section className="vc-section" data-design-system="typography">
          <div className="vc-section-head">
            <h2 className="vc-section-title">Typography</h2>
            <span className="vc-mono" style={{ fontSize: 12, color: '#666666' }}>
              Geist Sans &amp; Geist Mono · 3 scales
            </span>
          </div>

          <div className="vc-type-stack">
            {Object.entries(TOKENS.typography).map(([key, spec]) => (
              <div key={key} className="vc-type-row" data-design-system={'typography.' + key}>
                <div>
                  <div className="vc-mono" style={{ fontSize: 13, color: '#000000', fontWeight: 600 }}>
                    typography.{key}
                  </div>
                  <div className="vc-mono" style={{ fontSize: 11, color: '#666666', marginTop: 6, lineHeight: 1.6 }}>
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
                    color: key === 'display' ? '#000000' : '#171717',
                    background: key === 'mono' ? '#FAFAFA' : 'transparent',
                    padding: key === 'mono' ? '12px 14px' : 0,
                    border: key === 'mono' ? '1px solid #EAEAEA' : 'none',
                    borderRadius: key === 'mono' ? '6px' : 0,
                  }}
                >
                  {spec.sample}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="vc-section">
          <div className="vc-two-col">
            <div className="vc-panel" data-design-system="rounded">
              <div className="vc-section-head" style={{ marginBottom: 18 }}>
                <h2 className="vc-section-title" style={{ fontSize: 20 }}>Corner Radii</h2>
                <span className="vc-mono" style={{ fontSize: 12, color: '#666666' }}>6 tokens</span>
              </div>
              <div className="vc-radii-grid">
                {TOKENS.rounded.map(([key, val]) => (
                  <div
                    key={key}
                    className="vc-radius-tile"
                    style={{ borderRadius: val === '9999px' ? '12px' : val }}
                    data-design-system={'rounded.' + key}
                  >
                    <div className="vc-radius-box" style={{ borderRadius: val }} />
                    <div>
                      <div className="vc-mono" style={{ fontSize: 12, color: '#000000', fontWeight: 500 }}>
                        {key}
                      </div>
                      <div className="vc-mono" style={{ fontSize: 11, color: '#666666' }}>
                        {val}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="vc-panel" data-design-system="spacing">
              <div className="vc-section-head" style={{ marginBottom: 18 }}>
                <h2 className="vc-section-title" style={{ fontSize: 20 }}>Spacing Scale</h2>
                <span className="vc-mono" style={{ fontSize: 12, color: '#666666' }}>4px base · 11 tokens</span>
              </div>
              <div className="vc-spacing-list">
                {TOKENS.spacing.map(([key, label, px]) => (
                  <div
                    key={key}
                    className="vc-spacing-row"
                    data-design-system={'spacing.' + key}
                  >
                    <span className="vc-mono" style={{ color: '#000000', fontWeight: 500 }}>
                      {key}
                    </span>
                    <span className="vc-mono" style={{ color: '#666666' }}>
                      {label}
                    </span>
                    <div className="vc-spacing-track">
                      <div
                        className="vc-spacing-fill"
                        style={{ width: Math.max(3, Math.round((px / 128) * 100)) + '%' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="vc-section" data-design-system="components">
          <div className="vc-section-head">
            <h2 className="vc-section-title">Components</h2>
            <span className="vc-mono" style={{ fontSize: 12, color: '#666666' }}>
              Resolved token primitives · flat elevation
            </span>
          </div>

          <div className="vc-comp-grid">
            <div className="vc-comp-box" data-design-system="components.button-primary">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="vc-mono" style={{ fontSize: 13, fontWeight: 600, color: '#000000' }}>
                  components.button-primary
                </span>
                <span className="vc-pill">interactive</span>
              </div>
              <div
                style={{
                  padding: '28px 20px',
                  background: '#FAFAFA',
                  border: '1px solid #EAEAEA',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  onClick={() => setTokenActionCount((n) => n + 1)}
                  style={{
                    backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                    color: TOKENS.components['button-primary'].textColor,
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: TOKENS.typography.body.fontWeight,
                    lineHeight: 1.2,
                    letterSpacing: TOKENS.typography.body.letterSpacing,
                    borderRadius: TOKENS.components['button-primary'].rounded,
                    padding: TOKENS.components['button-primary'].padding + ' 20px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '14px',
                  }}
                >
                  {tokenActionCount > 0 ? 'Triggered (' + tokenActionCount + ')' : 'Invoke Token CTA'}
                </button>
                <span className="vc-mono" style={{ fontSize: 11, color: '#666666' }}>
                  bg #0070F3 · fg #FFFFFF · radius 9999px · pad 12px
                </span>
              </div>
            </div>

            <div className="vc-comp-box" data-design-system="components.card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="vc-mono" style={{ fontSize: 13, fontWeight: 600, color: '#000000' }}>
                  components.card
                </span>
                <span className="vc-pill">surface #FAFAFA</span>
              </div>
              <div
                style={{
                  backgroundColor: TOKENS.components.card.backgroundColor,
                  color: TOKENS.components.card.textColor,
                  borderRadius: TOKENS.components.card.rounded,
                  padding: TOKENS.components.card.padding,
                  border: '1px solid #EAEAEA',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 14, color: '#000000', letterSpacing: '-0.02em' }}>
                    Edge Middleware Runtime
                  </strong>
                  <span className="vc-pill">iad1</span>
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.6, color: '#666666' }}>
                  Borderless on surface or raised with a single 1px #EAEAEA hairline. Zero default
                  drop shadows.
                </p>
                <div className="vc-mono" style={{ marginTop: 10, fontSize: 11, color: '#666666' }}>
                  bg #FAFAFA · fg #171717 · radius 6px · pad 12px
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="vc-footer">
          <span>Vercel · Design System Specimen</span>
          <span className="vc-mono">Geist · Monochrome · Flat Hairline Elevation</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
