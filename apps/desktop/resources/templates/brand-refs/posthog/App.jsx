const { useState, useMemo } = React;

const TOKENS = {
  name: 'PostHog',
  colors: {
    primary: '#1D4AFF',
    secondary: '#F54E00',
    background: '#EEEFE9',
    surface: '#FFFFFF',
    text: '#151515',
    muted: '#5F5F5F',
    border: '#000000',
    accent: '#F54E00',
    yellow: '#F9BD2B',
    green: '#29DBBB',
    brick: '#B62B17',
  },
  typography: {
    display: {
      fontFamily: 'MatterSQ, Matter, Inter, system-ui, sans-serif',
      fontWeight: 700,
      lineHeight: 1.05,
      letterSpacing: '-0.02em',
      sampleSize: '48px',
      sample: 'How developers build successful products.',
    },
    body: {
      fontFamily: 'MatterSQ, Matter, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0em',
      sampleSize: '16px',
      sample:
        'Cream paper canvas, 2px black neo-brutalist borders, hard offset sticker shadows, and playful telemetry that refuses to look like enterprise wallpaper.',
    },
    mono: {
      fontFamily: 'JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0em',
      sampleSize: '13px',
      sample: 'posthog.capture("checkout_started", { flag: "beta_checkout_v2", hog_mood: "wired" })',
    },
  },
  rounded: [
    ['none', '0px'],
    ['sm', '4px'],
    ['md', '8px'],
    ['lg', '16px'],
    ['xl', '24px'],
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
  ],
  components: {
    'button-primary': {
      backgroundColor: '#1D4AFF',
      textColor: '#EEEFE9',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#FFFFFF',
      textColor: '#151515',
      rounded: '8px',
      padding: '12px',
    },
  },
};

const COLOR_GROUPS = [
  {
    title: 'Paper Canvas & Ink',
    items: [
      { key: 'background', role: 'Defining cream paper canvas' },
      { key: 'surface', role: 'Stickered white card surface' },
      { key: 'text', role: 'Near-black primary zine ink' },
      { key: 'muted', role: 'Marginalia notes & secondary labels' },
      { key: 'border', role: 'Heavy 1.5-2px black border & hard shadow' },
    ],
  },
  {
    title: 'Primary Actions & Accents',
    items: [
      { key: 'primary', role: 'Stamped bright blue primary CTA' },
      { key: 'secondary', role: 'Bright orange signpost & mascot accent' },
      { key: 'accent', role: 'Active telemetry highlights' },
    ],
  },
  {
    title: 'Illustration & Zine Palette',
    items: [
      { key: 'yellow', role: 'Sticky callouts & warning stickers' },
      { key: 'green', role: 'Conversion uplift & active flag pills' },
      { key: 'brick', role: 'Editorial stamp & drop-off indicator' },
    ],
  },
];

const FUNNEL_STEPS = [
  { name: '$pageview', count: 14280, pct: 100, color: '#1D4AFF' },
  { name: 'signup_started', count: 6854, pct: 48, color: '#29DBBB' },
  { name: 'sdk_installed', count: 4426, pct: 31, color: '#F9BD2B' },
  { name: 'first_insight_saved', count: 2998, pct: 21, color: '#F54E00' },
];

const LIVE_EVENTS = [
  { id: 'ev_901', event: '$pageview', user: 'dev_karen', path: '/pricing', tag: 'web' },
  { id: 'ev_902', event: 'feature_flag_called', user: 'eng_tomas', path: '/app/funnels', tag: 'flag' },
  { id: 'ev_903', event: 'replay_bookmark', user: 'pm_lin', path: '/checkout', tag: 'replay' },
  { id: 'ev_904', event: 'hog_petted', user: 'ops_maya', path: '/docs/sql', tag: 'easter-egg' },
];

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
  const onColor = l > 0.36 ? '#151515' : '#FFFFFF';
  return { ratio: ratio.toFixed(1) + ':1', grade, onColor };
}

const STYLES = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #EEEFE9;
    color: #151515;
    font-family: MatterSQ, Matter, Inter, system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .ph-page {
    min-height: 100vh;
    background: #EEEFE9;
    color: #151515;
  }
  .ph-canvas {
    width: 100%;
    max-width: 1240px;
    margin: 0 auto;
    padding: 20px 28px 64px;
  }
  .ph-topbar {
    background: #FFFFFF;
    border: 2px solid #000000;
    border-radius: 16px;
    box-shadow: 4px 4px 0 #000000;
    padding: 12px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .ph-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 700;
    font-size: 18px;
    letter-spacing: -0.02em;
    color: #151515;
  }
  .ph-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    border-radius: 9999px;
    border: 2px solid #000000;
    font-size: 12px;
    font-weight: 700;
    color: #151515;
    background: #EEEFE9;
  }
  .ph-hero {
    margin-top: 24px;
    display: grid;
    grid-template-columns: 1.15fr 0.95fr;
    gap: 24px;
    align-items: stretch;
  }
  .ph-hero-left {
    background: #FFFFFF;
    border: 2px solid #000000;
    border-radius: 16px;
    box-shadow: 6px 6px 0 #000000;
    padding: 32px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 22px;
  }
  .ph-title {
    margin: 12px 0 0;
    font-family: MatterSQ, Matter, Inter, system-ui, sans-serif;
    font-weight: 700;
    font-size: 54px;
    line-height: 1.05;
    letter-spacing: -0.02em;
    color: #151515;
  }
  .ph-note {
    display: inline-block;
    background: #F9BD2B;
    border: 2px solid #000000;
    border-radius: 8px;
    box-shadow: 3px 3px 0 #000000;
    padding: 8px 12px;
    font-size: 13px;
    font-weight: 700;
    color: #151515;
    transform: rotate(-0.8deg);
  }
  .ph-btn-primary {
    height: 44px;
    padding: 0 22px;
    border-radius: 8px;
    border: 2px solid #000000;
    background: #1D4AFF;
    color: #FFFFFF;
    font-family: MatterSQ, Matter, Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 700;
    box-shadow: 4px 4px 0 #000000;
    cursor: pointer;
    transition: transform 90ms ease, box-shadow 90ms ease;
  }
  .ph-btn-primary:hover {
    transform: translate(4px, 4px);
    box-shadow: 0 0 0 #000000;
  }
  .ph-btn-orange {
    height: 44px;
    padding: 0 18px;
    border-radius: 8px;
    border: 2px solid #000000;
    background: #F54E00;
    color: #FFFFFF;
    font-family: MatterSQ, Matter, Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 700;
    box-shadow: 4px 4px 0 #000000;
    cursor: pointer;
    transition: transform 90ms ease, box-shadow 90ms ease;
  }
  .ph-btn-orange:hover {
    transform: translate(4px, 4px);
    box-shadow: 0 0 0 #000000;
  }
  .ph-card-brutal {
    background: #FFFFFF;
    border: 2px solid #000000;
    border-radius: 16px;
    box-shadow: 6px 6px 0 #000000;
    padding: 24px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 16px;
  }
  .ph-tab-btn {
    padding: 7px 14px;
    border-radius: 9999px;
    border: 2px solid #000000;
    background: #EEEFE9;
    color: #151515;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 90ms ease, box-shadow 90ms ease;
  }
  .ph-tab-btn[aria-selected="true"] {
    background: #151515;
    color: #FFFFFF;
  }
  .ph-input {
    height: 40px;
    width: 100%;
    padding: 0 12px;
    border-radius: 6px;
    border: 1.5px solid #000000;
    background: #FFFFFF;
    color: #151515;
    font-family: MatterSQ, Matter, Inter, system-ui, sans-serif;
    font-size: 13px;
    outline: none;
  }
  .ph-input:focus {
    border-color: #1D4AFF;
  }
  .ph-mono {
    font-family: JetBrains Mono, ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
  }
  .ph-section {
    margin-top: 40px;
  }
  .ph-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 18px;
    padding-bottom: 10px;
    border-bottom: 2px solid #000000;
  }
  .ph-section-title {
    margin: 0;
    font-family: MatterSQ, Matter, Inter, system-ui, sans-serif;
    font-weight: 700;
    font-size: 28px;
    letter-spacing: -0.02em;
    color: #151515;
  }
  .ph-swatch-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 14px;
    margin-bottom: 22px;
  }
  .ph-swatch {
    background: #FFFFFF;
    border: 2px solid #000000;
    border-radius: 12px;
    box-shadow: 4px 4px 0 #000000;
    overflow: hidden;
    transition: transform 90ms ease, box-shadow 90ms ease;
  }
  .ph-swatch:hover {
    transform: translate(2px, 2px);
    box-shadow: 2px 2px 0 #000000;
  }
  .ph-swatch-top {
    height: 66px;
    padding: 8px 10px;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    border-bottom: 2px solid #000000;
  }
  .ph-type-stack {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .ph-type-card {
    background: #FFFFFF;
    border: 2px solid #000000;
    border-radius: 16px;
    box-shadow: 4px 4px 0 #000000;
    padding: 22px 24px;
    display: grid;
    grid-template-columns: 230px 1fr;
    gap: 20px;
    align-items: baseline;
  }
  .ph-two-col {
    display: grid;
    grid-template-columns: 0.95fr 1.05fr;
    gap: 20px;
  }
  .ph-panel {
    background: #FFFFFF;
    border: 2px solid #000000;
    border-radius: 16px;
    box-shadow: 4px 4px 0 #000000;
    padding: 22px;
  }
  .ph-radii-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .ph-radius-tile {
    background: #EEEFE9;
    border: 2px solid #000000;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .ph-spacing-row {
    display: grid;
    grid-template-columns: 56px 56px 1fr;
    align-items: center;
    gap: 12px;
    font-size: 12px;
  }
  .ph-spacing-track {
    height: 12px;
    background: #EEEFE9;
    border: 2px solid #000000;
    border-radius: 4px;
    overflow: hidden;
  }
  .ph-spacing-fill {
    height: 100%;
    background: #F54E00;
  }
  .ph-comp-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
  }
  .ph-footer {
    margin-top: 48px;
    padding: 16px 20px;
    background: #FFFFFF;
    border: 2px solid #000000;
    border-radius: 12px;
    box-shadow: 4px 4px 0 #000000;
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 700;
  }
`;

function App() {
  const [panelTab, setPanelTab] = useState('funnel');
  const [capturedCount, setCapturedCount] = useState(14280);
  const [flagBeta, setFlagBeta] = useState(true);
  const [eventFilter, setEventFilter] = useState('');
  const [tokenTaps, setTokenTaps] = useState(0);

  const visibleEvents = useMemo(() => {
    const q = eventFilter.trim().toLowerCase();
    if (!q) return LIVE_EVENTS;
    return LIVE_EVENTS.filter(
      (e) =>
        e.event.toLowerCase().includes(q) ||
        e.user.toLowerCase().includes(q) ||
        e.tag.toLowerCase().includes(q),
    );
  }, [eventFilter]);

  return (
    <main className="ph-page">
      <style>{STYLES}</style>
      <div className="ph-canvas" data-design-system-canvas>
        <header className="ph-topbar">
          <div className="ph-brand">
            <svg width="28" height="24" viewBox="0 0 36 30" fill="none" aria-hidden="true">
              <rect x="2" y="4" width="32" height="22" rx="6" fill="#F54E00" stroke="#000000" strokeWidth="2.2" />
              <circle cx="13" cy="15" r="3.2" fill="#FFFFFF" stroke="#000000" strokeWidth="1.8" />
              <circle cx="23" cy="15" r="3.2" fill="#FFFFFF" stroke="#000000" strokeWidth="1.8" />
              <circle cx="14" cy="15" r="1.2" fill="#151515" />
              <circle cx="24" cy="15" r="1.2" fill="#151515" />
            </svg>
            <span>PostHog</span>
            <span className="ph-chip" style={{ background: '#F9BD2B' }}>
              PRODUCT OS · ZINE EDITION
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="ph-chip" style={{ background: '#29DBBB' }}>
              beta_checkout_v2: {flagBeta ? 'ON' : 'OFF'}
            </span>
            <span className="ph-chip ph-mono">EVENTS: {capturedCount.toLocaleString()}</span>
          </div>
        </header>

        <section className="ph-hero">
          <div className="ph-hero-left">
            <div>
              <span className="ph-chip" style={{ background: '#EEEFE9' }}>
                CREAM #EEEFE9 · OFFSET SHADOW 4PX 4PX 0 #000000
              </span>
              <h1 className="ph-title">How developers build successful products.</h1>
              <p style={{ margin: '14px 0 0', fontSize: 16, lineHeight: 1.5, color: '#5F5F5F' }}>
                Product analytics, session replay, feature flags, and A/B experiments stickered
                directly onto cream paper with unapologetic 2px black ink.
              </p>
              <div style={{ marginTop: 16 }}>
                <span className="ph-note">
                  Marginalia: Zero blur shadows were harmed in this build.
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button
                  type="button"
                  className="ph-btn-primary"
                  data-design-system-role="primary-button"
                  onClick={() => setCapturedCount((n) => n + 1)}
                >
                  Capture Test Event ({capturedCount - 14280 > 0 ? '+' + (capturedCount - 14280) : 'Live'})
                </button>
                <button
                  type="button"
                  className="ph-btn-orange"
                  onClick={() => setFlagBeta((v) => !v)}
                >
                  {flagBeta ? 'Disable Flag' : 'Enable Flag'}
                </button>
              </div>

              <svg width="92" height="72" viewBox="0 0 110 86" fill="none" aria-label="PostHog hedgehog mascot">
                <path
                  d="M16 58 L26 26 L38 36 L48 16 L58 32 L72 18 L78 36 L94 34 L88 58 Z"
                  fill="#B62B17"
                  stroke="#000000"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
                <ellipse cx="56" cy="58" rx="34" ry="20" fill="#F9BD2B" stroke="#000000" strokeWidth="2.5" />
                <ellipse cx="76" cy="58" rx="16" ry="13" fill="#FFFFFF" stroke="#000000" strokeWidth="2.2" />
                <circle cx="88" cy="57" r="4.5" fill="#151515" />
                <circle cx="72" cy="53" r="3" fill="#151515" />
                <circle cx="73" cy="52" r="1" fill="#FFFFFF" />
                <path d="M68 63 Q75 68 81 63" stroke="#000000" strokeWidth="2.2" strokeLinecap="round" fill="none" />
                <rect x="34" y="73" width="10" height="7" rx="3" fill="#F54E00" stroke="#000000" strokeWidth="2" />
                <rect x="64" y="73" width="10" height="7" rx="3" fill="#F54E00" stroke="#000000" strokeWidth="2" />
              </svg>
            </div>
          </div>

          <div className="ph-card-brutal" aria-label="Product analytics inspector">
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8 }} role="tablist" aria-label="Analytics views">
                  {[
                    ['funnel', 'Funnel'],
                    ['flags', 'Flags'],
                    ['events', 'Live Stream'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={panelTab === id}
                      className="ph-tab-btn"
                      onClick={() => setPanelTab(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="ph-mono" style={{ fontSize: 11, fontWeight: 700, color: '#5F5F5F' }}>
                  {capturedCount.toLocaleString()} EVTS
                </span>
              </div>

              {panelTab === 'funnel' && (
                <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {FUNNEL_STEPS.map((step, i) => {
                    const liveVal = i === 0 ? capturedCount : step.count + (capturedCount - 14280);
                    return (
                      <div key={step.name}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                          <span className="ph-mono" style={{ fontWeight: 700 }}>{step.name}</span>
                          <span className="ph-mono">
                            {liveVal.toLocaleString()} ({step.pct}%)
                          </span>
                        </div>
                        <div
                          style={{
                            height: 22,
                            background: '#EEEFE9',
                            border: '2px solid #000000',
                            borderRadius: '6px',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: step.pct + '%',
                              height: '100%',
                              background: step.color,
                              borderRight: step.pct < 100 ? '2px solid #000000' : 'none',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {panelTab === 'flags' && (
                <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {[
                    { key: 'beta_checkout_v2', rollout: flagBeta ? '100% rollout' : '0% paused', on: flagBeta },
                    { key: 'hog_sql_autocomplete', rollout: '50% team cohort', on: true },
                    { key: 'zero_shadow_mode', rollout: '0% heresy blocked', on: false },
                  ].map((f) => (
                    <div
                      key={f.key}
                      style={{
                        padding: '12px 14px',
                        background: '#EEEFE9',
                        border: '2px solid #000000',
                        borderRadius: '8px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <div className="ph-mono" style={{ fontSize: 13, fontWeight: 700 }}>{f.key}</div>
                        <div style={{ fontSize: 12, color: '#5F5F5F' }}>{f.rollout}</div>
                      </div>
                      <span
                        className="ph-chip"
                        style={{
                          background: f.on ? '#29DBBB' : '#B62B17',
                          color: f.on ? '#151515' : '#FFFFFF',
                        }}
                      >
                        {f.on ? 'ACTIVE' : 'OFF'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {panelTab === 'events' && (
                <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <input
                    type="text"
                    className="ph-input"
                    value={eventFilter}
                    onChange={(e) => setEventFilter(e.target.value)}
                    placeholder="Filter event name, user, or tag..."
                    aria-label="Filter live events"
                  />
                  {visibleEvents.map((ev) => (
                    <div
                      key={ev.id}
                      style={{
                        padding: '9px 12px',
                        border: '1.5px solid #000000',
                        borderRadius: '6px',
                        background: '#EEEFE9',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: 12,
                      }}
                    >
                      <span className="ph-mono" style={{ fontWeight: 700 }}>{ev.event}</span>
                      <span className="ph-mono" style={{ color: '#5F5F5F' }}>{ev.user} · {ev.path}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                border: '2px solid #000000',
                background: '#EEEFE9',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 12,
              }}
            >
              <span className="ph-mono">
                flag: beta_checkout_v2 = {flagBeta ? 'true' : 'false'}
              </span>
              <span className="ph-mono" style={{ color: '#B62B17', fontWeight: 700 }}>
                +21.4% conv
              </span>
            </div>
          </div>
        </section>

        <section className="ph-section" data-design-system="colors">
          <div className="ph-section-head">
            <h2 className="ph-section-title">Color Palette</h2>
            <span className="ph-chip" style={{ background: '#FFFFFF' }}>
              11 tokens · hard ink contrast
            </span>
          </div>

          {COLOR_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="ph-mono" style={{ fontSize: 12, fontWeight: 700, marginBottom: 10, textTransform: 'uppercase' }}>
                {group.title}
              </div>
              <div className="ph-swatch-grid">
                {group.items.map((item) => {
                  const hex = TOKENS.colors[item.key];
                  const c = contrastInfo(hex);
                  return (
                    <div
                      key={item.key}
                      className="ph-swatch"
                      data-design-system={'colors.' + item.key}
                    >
                      <div className="ph-swatch-top" style={{ background: hex, color: c.onColor }}>
                        <span className="ph-mono" style={{ fontSize: 11, fontWeight: 700 }}>
                          {hex}
                        </span>
                        <span
                          className="ph-mono"
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            padding: '2px 6px',
                            borderRadius: '9999px',
                            border: '1.5px solid ' + c.onColor,
                          }}
                        >
                          {c.grade} {c.ratio}
                        </span>
                      </div>
                      <div style={{ padding: '10px 12px' }}>
                        <div className="ph-mono" style={{ fontSize: 12, fontWeight: 700 }}>
                          {item.key}
                        </div>
                        <div style={{ fontSize: 11, color: '#5F5F5F', marginTop: 3, lineHeight: 1.4 }}>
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

        <section className="ph-section" data-design-system="typography">
          <div className="ph-section-head">
            <h2 className="ph-section-title">Typography</h2>
            <span className="ph-chip" style={{ background: '#F9BD2B' }}>
              MatterSQ 700 · Matter 400 · JetBrains Mono
            </span>
          </div>

          <div className="ph-type-stack">
            {Object.entries(TOKENS.typography).map(([key, spec]) => (
              <div key={key} className="ph-type-card" data-design-system={'typography.' + key}>
                <div>
                  <span className="ph-chip ph-mono" style={{ background: key === 'display' ? '#29DBBB' : '#EEEFE9' }}>
                    typography.{key}
                  </span>
                  <div className="ph-mono" style={{ fontSize: 11, color: '#5F5F5F', marginTop: 10, lineHeight: 1.6 }}>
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
                    color: '#151515',
                    background: key === 'mono' ? '#EEEFE9' : 'transparent',
                    padding: key === 'mono' ? '12px 14px' : 0,
                    border: key === 'mono' ? '1.5px solid #000000' : 'none',
                    borderRadius: key === 'mono' ? '8px' : 0,
                  }}
                >
                  {spec.sample}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="ph-section">
          <div className="ph-two-col">
            <div className="ph-panel" data-design-system="rounded">
              <div className="ph-section-head" style={{ marginBottom: 16 }}>
                <h2 className="ph-section-title" style={{ fontSize: 22 }}>Corner Radii</h2>
                <span className="ph-mono" style={{ fontSize: 12, fontWeight: 700 }}>6 tokens</span>
              </div>
              <div className="ph-radii-grid">
                {TOKENS.rounded.map(([key, val]) => (
                  <div
                    key={key}
                    className="ph-radius-tile"
                    style={{ borderRadius: val === '9999px' ? '16px' : val }}
                    data-design-system={'rounded.' + key}
                  >
                    <div
                      style={{
                        width: 46,
                        height: 46,
                        background: '#FFFFFF',
                        border: '2px solid #000000',
                        boxShadow: '3px 3px 0 #000000',
                        borderRadius: val,
                      }}
                    />
                    <div className="ph-mono" style={{ fontSize: 12, fontWeight: 700 }}>{key}</div>
                    <div className="ph-mono" style={{ fontSize: 11, color: '#5F5F5F' }}>{val}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="ph-panel" data-design-system="spacing">
              <div className="ph-section-head" style={{ marginBottom: 16 }}>
                <h2 className="ph-section-title" style={{ fontSize: 22 }}>Spacing Scale</h2>
                <span className="ph-mono" style={{ fontSize: 12, fontWeight: 700 }}>4px unit · 10 tokens</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {TOKENS.spacing.map(([key, label, px]) => (
                  <div key={key} className="ph-spacing-row" data-design-system={'spacing.' + key}>
                    <span className="ph-mono" style={{ fontWeight: 700 }}>{key}</span>
                    <span className="ph-mono" style={{ color: '#5F5F5F' }}>{label}</span>
                    <div className="ph-spacing-track">
                      <div
                        className="ph-spacing-fill"
                        style={{ width: Math.max(4, Math.round((px / 96) * 100)) + '%' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="ph-section" data-design-system="components">
          <div className="ph-section-head">
            <h2 className="ph-section-title">Components</h2>
            <span className="ph-chip" style={{ background: '#29DBBB' }}>
              Stamped stickers · hard offset shadows
            </span>
          </div>

          <div className="ph-comp-grid">
            <div className="ph-panel" data-design-system="components.button-primary">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <span className="ph-mono" style={{ fontSize: 13, fontWeight: 700 }}>
                  components.button-primary
                </span>
                <span className="ph-chip" style={{ background: '#F9BD2B' }}>#1D4AFF</span>
              </div>
              <div
                style={{
                  padding: '24px 18px',
                  background: '#EEEFE9',
                  border: '2px solid #000000',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  onClick={() => setTokenTaps((n) => n + 1)}
                  style={{
                    backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                    color: TOKENS.components['button-primary'].textColor,
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: 700,
                    lineHeight: 1.2,
                    borderRadius: TOKENS.components['button-primary'].rounded,
                    padding: TOKENS.components['button-primary'].padding + ' 22px',
                    border: '2px solid #000000',
                    boxShadow: '4px 4px 0 #000000',
                    cursor: 'pointer',
                    fontSize: '14px',
                  }}
                >
                  {tokenTaps > 0 ? 'Stamped (' + tokenTaps + ')' : 'Get started — free'}
                </button>
                <span className="ph-mono" style={{ fontSize: 11, color: '#5F5F5F' }}>
                  bg #1D4AFF · fg #EEEFE9 · radius 9999px · pad 12px
                </span>
              </div>
            </div>

            <div className="ph-panel" data-design-system="components.card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <span className="ph-mono" style={{ fontSize: 13, fontWeight: 700 }}>
                  components.card
                </span>
                <span className="ph-chip" style={{ background: '#FFFFFF' }}>#FFFFFF</span>
              </div>
              <div
                style={{
                  backgroundColor: TOKENS.components.card.backgroundColor,
                  color: TOKENS.components.card.textColor,
                  borderRadius: TOKENS.components.card.rounded,
                  padding: TOKENS.components.card.padding,
                  border: '2px solid #000000',
                  boxShadow: '4px 4px 0 #000000',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 15 }}>Session Replay No. 482</div>
                <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.5, color: '#5F5F5F' }}>
                  Crisp white surface over cream paper, framed in 2px black border with a tactile
                  offset shadow.
                </p>
                <div className="ph-mono" style={{ marginTop: 10, fontSize: 11, color: '#151515' }}>
                  bg #FFFFFF · fg #151515 · radius 8px · pad 12px
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="ph-footer">
          <span>PostHog · Design System Specimen</span>
          <span className="ph-mono">Cream #EEEFE9 · 2px #000000 · Neo-Brutalist Zine</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
