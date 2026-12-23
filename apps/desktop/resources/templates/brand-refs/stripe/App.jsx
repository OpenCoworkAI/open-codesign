const { useState } = React;

const TOKENS = {
  colors: {
    primary: '#635BFF',
    secondary: '#0A2540',
    background: '#FFFFFF',
    surface: '#F6F9FC',
    text: '#0A2540',
    muted: '#425466',
    border: '#E3E8EE',
    accent: '#00D4FF',
    highlight: '#7A73FF',
    success: '#3CB371',
    warning: '#F5A623',
    error: '#DF1B41',
  },
  typography: {
    display: {
      fontFamily: 'Sohne, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.1,
      letterSpacing: '-0.02em',
    },
    body: {
      fontFamily: 'Sohne, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.55,
      letterSpacing: '-0.003em',
    },
    mono: {
      fontFamily: 'Sohne Mono, JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '4px',
    md: '8px',
    lg: '16px',
    xl: '24px',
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
    '4xl': '48px',
    '5xl': '64px',
    '6xl': '96px',
  },
};

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastBadge(hex) {
  const l = luminance(hex);
  const vsWhite = (1.05) / (l + 0.05);
  const vsNavy = (l + 0.05) / (luminance('#0A2540') + 0.05);
  const useLight = vsWhite >= vsNavy;
  const ratio = useLight ? vsWhite : vsNavy;
  const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'AA Large';
  return {
    fg: useLight ? '#FFFFFF' : '#0A2540',
    label: `${grade} ${ratio.toFixed(1)}:1`,
  };
}

const CURRENCIES = {
  USD: { symbol: '$', amount: '480.00', intAmount: 48000, code: 'usd', tax: '$38.40', total: '$518.40' },
  EUR: { symbol: '€', amount: '442.00', intAmount: 44200, code: 'eur', tax: '€35.36', total: '€477.36' },
  GBP: { symbol: '£', amount: '378.00', intAmount: 37800, code: 'gbp', tax: '£30.24', total: '£408.24' },
};

const LEDGER_ROWS = [
  { id: 'pi_3Q8xM2LkdIwHu7ix', customer: 'Linear Orbit Inc.', method: 'Visa •••• 4242', amount: '$4,800.00', status: 'Succeeded', time: '2m ago' },
  { id: 'pi_3Q8xK9LkdIwHu7ix', customer: 'Northstar Labs', method: 'Mastercard •••• 8819', amount: '$1,250.00', status: 'Succeeded', time: '11m ago' },
  { id: 'pi_3Q8xH4LkdIwHu7ix', customer: 'Meridian Freight', method: 'ACH Direct Debit', amount: '$12,940.00', status: 'Pending', time: '24m ago' },
  { id: 'pi_3Q8xC1LkdIwHu7ix', customer: 'Helios Cloud EU', method: 'SEPA Debit', amount: '$690.00', status: 'Disputed', time: '47m ago' },
  { id: 'pi_3Q8xA7LkdIwHu7ix', customer: 'Vanguard Retail', method: 'Apple Pay •••• 1004', amount: '$3,120.00', status: 'Succeeded', time: '1h ago' },
];

const PRODUCT_TABS = [
  { id: 'payments', label: 'Payments API', endpoint: 'v1/payment_intents', metric: '$148,920.40', rate: '99.42%' },
  { id: 'checkout', label: 'Checkout', endpoint: 'v1/checkout/sessions', metric: '$84,310.00', rate: '98.85%' },
  { id: 'billing', label: 'Billing', endpoint: 'v1/subscriptions', metric: '$64,610.40', rate: '99.91%' },
];

function SwatchTile({ name, hex, role, ...rest }) {
  const badge = contrastBadge(hex);
  const needsBorder = hex === '#FFFFFF' || hex === '#F6F9FC' || hex === '#E3E8EE';
  return (
    <div className="st-swatch" {...rest}>
      <div
        className="st-swatch-chip"
        style={{
          background: hex,
          color: badge.fg,
          borderBottom: needsBorder ? '1px solid #E3E8EE' : 'none',
        }}
      >
        <span className="st-wcag">{badge.label}</span>
      </div>
      <div className="st-swatch-body">
        <div className="st-swatch-top">
          <strong>{name}</strong>
          <span className="st-mono">{hex}</span>
        </div>
        <div className="st-swatch-role">{role}</div>
      </div>
    </div>
  );
}

function RadiusTile({ name, value, note, ...rest }) {
  return (
    <div className="st-radius-tile" {...rest}>
      <div className="st-radius-box" style={{ borderRadius: value }} />
      <div className="st-radius-meta">
        <strong>{name}</strong>
        <span className="st-mono">{value}</span>
      </div>
      <span className="st-radius-note">{note}</span>
    </div>
  );
}

function SpacingRow({ name, value, px, ...rest }) {
  const pct = Math.min(100, Math.max(4, Math.round((px / 96) * 100)));
  return (
    <div className="st-spacing-row" {...rest}>
      <span className="st-mono st-spacing-key">{name}</span>
      <span className="st-mono st-spacing-val">{value}</span>
      <div className="st-spacing-track">
        <div className="st-spacing-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function App() {
  const [activeTab, setActiveTab] = useState('payments');
  const [currency, setCurrency] = useState('USD');
  const [capturedCount, setCapturedCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState('All');
  const [liveMode, setLiveMode] = useState(true);

  const cur = CURRENCIES[currency];
  const currentTab = PRODUCT_TABS.find((t) => t.id === activeTab) || PRODUCT_TABS[0];
  const visibleRows = LEDGER_ROWS.filter((r) => statusFilter === 'All' || r.status === statusFilter);

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #FFFFFF; color: #0A2540; }
    .st-page {
      min-height: 100vh;
      background: #FFFFFF;
      color: #0A2540;
      font-family: Sohne, Inter, system-ui, sans-serif;
      font-weight: 400;
      line-height: 1.55;
      letter-spacing: -0.003em;
      overflow-x: hidden;
    }
    .st-canvas {
      width: 100%;
      max-width: 1280px;
      margin: 0 auto;
      background: #FFFFFF;
      overflow-x: hidden;
    }
    .st-mono {
      font-family: Sohne Mono, JetBrains Mono, ui-monospace, monospace;
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }
    .st-num {
      font-variant-numeric: tabular-nums;
    }

    /* Marketing Hero Band with Stripe's signature angled multi-color mesh */
    .st-hero-band {
      position: relative;
      padding: 20px 48px 56px;
      overflow: hidden;
      background: #FFFFFF;
    }
    .st-hero-mesh {
      position: absolute;
      top: -110px;
      left: -8%;
      right: -8%;
      height: 390px;
      background: linear-gradient(125deg, #00D4FF 0%, #635BFF 42%, #7A73FF 72%, #F5A623 100%);
      transform: skewY(-6deg);
      transform-origin: top left;
      z-index: 0;
    }
    .st-hero-inner {
      position: relative;
      z-index: 1;
      max-width: 1120px;
      margin: 0 auto;
    }
    .st-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 36px;
    }
    .st-wordmark {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: #FFFFFF;
      font-size: 20px;
      font-weight: 500;
      letter-spacing: -0.03em;
    }
    .st-wordmark-badge {
      font-size: 11px;
      padding: 3px 10px;
      border-radius: 9999px;
      background: rgba(10, 37, 64, 0.28);
      color: #FFFFFF;
      letter-spacing: 0.02em;
    }
    .st-nav {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(10, 37, 64, 0.22);
      padding: 4px;
      border-radius: 9999px;
    }
    .st-nav button {
      border: 0;
      background: transparent;
      color: rgba(255, 255, 255, 0.88);
      font-family: Sohne, Inter, system-ui, sans-serif;
      font-size: 13px;
      font-weight: 500;
      padding: 6px 14px;
      border-radius: 9999px;
      cursor: pointer;
      transition: background 140ms ease, color 140ms ease;
    }
    .st-nav button[aria-selected="true"] {
      background: #FFFFFF;
      color: #0A2540;
    }
    .st-mode-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 9999px;
      border: 1px solid rgba(255, 255, 255, 0.35);
      background: rgba(10, 37, 64, 0.34);
      color: #FFFFFF;
      font-size: 12px;
      cursor: pointer;
    }
    .st-mode-dot {
      width: 8px;
      height: 8px;
      border-radius: 9999px;
      background: #3CB371;
    }

    .st-hero-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.02fr) minmax(0, 1.18fr);
      gap: 36px;
      align-items: start;
    }
    .st-hero-copy {
      padding-top: 12px;
    }
    .st-kicker {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 4px 12px;
      border-radius: 9999px;
      background: rgba(10, 37, 64, 0.72);
      color: #FFFFFF;
      font-size: 12px;
      margin-bottom: 18px;
    }
    .st-hero-h1 {
      margin: 0 0 18px;
      font-family: Sohne, Inter, system-ui, sans-serif;
      font-size: 56px;
      font-weight: 500;
      line-height: 1.06;
      letter-spacing: -0.02em;
      color: #0A2540;
      background: rgba(255, 255, 255, 0.92);
      padding: 18px 22px;
      border-radius: 16px;
      box-shadow: 0 30px 60px -12px rgba(10, 37, 64, 0.16), 0 18px 36px -18px rgba(10, 37, 64, 0.22);
    }
    .st-hero-sub {
      margin: 0 0 22px;
      font-size: 16px;
      line-height: 1.55;
      color: #425466;
      max-width: 470px;
    }
    .st-cta-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .st-btn-primary {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      border: 0;
      background: #635BFF;
      color: #FFFFFF;
      font-family: Sohne, Inter, system-ui, sans-serif;
      font-size: 14px;
      font-weight: 500;
      line-height: 1.2;
      padding: 12px 20px;
      border-radius: 9999px;
      cursor: pointer;
      box-shadow: 0 12px 24px -8px rgba(99, 91, 255, 0.45);
      transition: background 140ms ease, transform 120ms ease;
    }
    .st-btn-primary:hover {
      background: #7A73FF;
      transform: translateY(-1px);
    }
    .st-btn-secondary {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid #0A2540;
      background: #FFFFFF;
      color: #0A2540;
      font-family: Sohne, Inter, system-ui, sans-serif;
      font-size: 14px;
      font-weight: 500;
      padding: 11px 18px;
      border-radius: 8px;
      cursor: pointer;
    }
    .st-btn-secondary:hover {
      background: #F6F9FC;
    }
    .st-capture-note {
      margin-top: 12px;
      font-size: 13px;
      color: #425466;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .st-capture-pill {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 9999px;
      background: rgba(60, 179, 113, 0.14);
      color: #0A2540;
      font-size: 12px;
    }

    /* Right Hero: Layered Code-as-Art Terminal + Checkout Card */
    .st-hero-stage {
      position: relative;
      display: grid;
      gap: 14px;
    }
    .st-code-card {
      background: #0A2540;
      color: #FFFFFF;
      border-radius: 16px;
      padding: 18px 20px;
      box-shadow: 0 36px 70px -16px rgba(10, 37, 64, 0.42), 0 14px 28px -10px rgba(10, 37, 64, 0.25);
    }
    .st-code-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 12px;
      margin-bottom: 14px;
      border-bottom: 1px solid rgba(227, 232, 238, 0.14);
      font-size: 12px;
      color: rgba(255, 255, 255, 0.72);
    }
    .st-code-dots {
      display: inline-flex;
      gap: 6px;
    }
    .st-code-dots span {
      width: 9px;
      height: 9px;
      border-radius: 9999px;
      display: inline-block;
    }
    .st-code-pre {
      margin: 0;
      font-family: Sohne Mono, JetBrains Mono, ui-monospace, monospace;
      font-size: 12.5px;
      line-height: 1.65;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .st-floating-checkout {
      background: #FFFFFF;
      border-radius: 16px;
      padding: 16px 20px;
      border: 1px solid #E3E8EE;
      box-shadow: 0 24px 48px -12px rgba(10, 37, 64, 0.18);
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 12px;
      align-items: center;
    }
    .st-curr-group {
      display: inline-flex;
      gap: 4px;
      background: #F6F9FC;
      padding: 3px;
      border-radius: 8px;
      border: 1px solid #E3E8EE;
    }
    .st-curr-btn {
      border: 0;
      background: transparent;
      color: #425466;
      font-family: Sohne Mono, JetBrains Mono, ui-monospace, monospace;
      font-size: 12px;
      padding: 5px 10px;
      border-radius: 6px;
      cursor: pointer;
    }
    .st-curr-btn.active {
      background: #FFFFFF;
      color: #0A2540;
      box-shadow: 0 1px 2px rgba(10, 37, 64, 0.1);
    }

    /* Product UI Band (Strictly Flat, Hairline Borders, NO gradients) */
    .st-product-band {
      background: #F6F9FC;
      border-top: 1px solid #E3E8EE;
      border-bottom: 1px solid #E3E8EE;
      padding: 36px 48px;
    }
    .st-container {
      max-width: 1120px;
      margin: 0 auto;
    }
    .st-section-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 20px;
    }
    .st-section-head h2 {
      margin: 0;
      font-size: 26px;
      font-weight: 500;
      line-height: 1.15;
      letter-spacing: -0.02em;
      color: #0A2540;
    }
    .st-section-head span {
      font-size: 13px;
      color: #425466;
    }
    .st-dashboard-shell {
      display: grid;
      grid-template-columns: 220px minmax(0, 1fr);
      background: #FFFFFF;
      border: 1px solid #E3E8EE;
      border-radius: 8px;
      overflow: hidden;
    }
    .st-dash-nav {
      background: #F6F9FC;
      border-right: 1px solid #E3E8EE;
      padding: 16px;
      display: grid;
      gap: 4px;
      align-content: start;
    }
    .st-dash-nav-item {
      padding: 8px 10px;
      border-radius: 6px;
      font-size: 13px;
      color: #425466;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .st-dash-nav-item.active {
      background: #FFFFFF;
      color: #635BFF;
      border: 1px solid #E3E8EE;
      font-weight: 500;
    }
    .st-dash-main {
      padding: 20px 24px;
      min-width: 0;
    }
    .st-kpi-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .st-kpi-card {
      background: #F6F9FC;
      border: 1px solid #E3E8EE;
      border-radius: 8px;
      padding: 12px 14px;
    }
    .st-kpi-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #425466;
    }
    .st-kpi-value {
      font-size: 22px;
      font-weight: 500;
      color: #0A2540;
      letter-spacing: -0.02em;
      margin-top: 4px;
    }
    .st-filter-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
      flex-wrap: wrap;
    }
    .st-filter-pills {
      display: inline-flex;
      gap: 6px;
    }
    .st-filter-pill {
      border: 1px solid #E3E8EE;
      background: #FFFFFF;
      color: #425466;
      font-family: Sohne, Inter, system-ui, sans-serif;
      font-size: 12px;
      padding: 5px 12px;
      border-radius: 9999px;
      cursor: pointer;
    }
    .st-filter-pill.active {
      border-color: #635BFF;
      background: rgba(99, 91, 255, 0.08);
      color: #635BFF;
      font-weight: 500;
    }
    .st-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .st-table th {
      text-align: left;
      font-size: 11px;
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #425466;
      padding: 8px 10px;
      border-bottom: 1px solid #E3E8EE;
    }
    .st-table td {
      padding: 10px;
      border-bottom: 1px solid #E3E8EE;
      color: #0A2540;
    }
    .st-table tr:last-child td {
      border-bottom: 0;
    }
    .st-status-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 500;
    }

    /* Token Sections */
    .st-section {
      padding: 44px 48px;
      background: #FFFFFF;
      border-bottom: 1px solid #E3E8EE;
    }
    .st-section.alt {
      background: #F6F9FC;
    }
    .st-swatch-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
    }
    .st-swatch {
      background: #FFFFFF;
      border: 1px solid #E3E8EE;
      border-radius: 8px;
      overflow: hidden;
    }
    .st-swatch-chip {
      height: 76px;
      padding: 10px;
      display: flex;
      align-items: flex-end;
      justify-content: flex-end;
    }
    .st-wcag {
      font-family: Sohne Mono, JetBrains Mono, ui-monospace, monospace;
      font-size: 10.5px;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(10, 37, 64, 0.14);
    }
    .st-swatch-body {
      padding: 10px 12px;
    }
    .st-swatch-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      font-size: 13px;
    }
    .st-swatch-top strong {
      font-weight: 500;
      color: #0A2540;
    }
    .st-swatch-top .st-mono {
      font-size: 11.5px;
      color: #425466;
    }
    .st-swatch-role {
      font-size: 12px;
      color: #425466;
      margin-top: 3px;
    }

    .st-type-grid {
      display: grid;
      gap: 14px;
    }
    .st-type-card {
      background: #FFFFFF;
      border: 1px solid #E3E8EE;
      border-radius: 8px;
      padding: 20px 24px;
      display: grid;
      grid-template-columns: minmax(0, 1.5fr) minmax(240px, 0.75fr);
      gap: 20px;
      align-items: center;
    }
    .st-type-card.dark {
      background: #0A2540;
      color: #FFFFFF;
      border-color: #0A2540;
    }
    .st-type-specs {
      display: grid;
      gap: 4px;
      font-size: 12px;
      color: #425466;
      border-left: 1px solid #E3E8EE;
      padding-left: 18px;
    }
    .st-type-card.dark .st-type-specs {
      color: rgba(255, 255, 255, 0.74);
      border-left-color: rgba(227, 232, 238, 0.2);
    }

    .st-two-col {
      display: grid;
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      gap: 24px;
      align-items: start;
    }
    .st-radii-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .st-radius-tile {
      background: #FFFFFF;
      border: 1px solid #E3E8EE;
      border-radius: 8px;
      padding: 14px;
      display: grid;
      gap: 8px;
    }
    .st-radius-box {
      height: 50px;
      background: #F6F9FC;
      border: 2px solid #635BFF;
    }
    .st-radius-meta {
      display: flex;
      justify-content: space-between;
      font-size: 12.5px;
    }
    .st-radius-note {
      font-size: 11.5px;
      color: #425466;
    }

    .st-spacing-list {
      background: #FFFFFF;
      border: 1px solid #E3E8EE;
      border-radius: 8px;
      padding: 16px 18px;
      display: grid;
      gap: 9px;
    }
    .st-spacing-row {
      display: grid;
      grid-template-columns: 52px 52px minmax(0, 1fr);
      gap: 12px;
      align-items: center;
      font-size: 12px;
    }
    .st-spacing-key { color: #0A2540; font-weight: 500; }
    .st-spacing-val { color: #425466; }
    .st-spacing-track {
      height: 10px;
      background: #F6F9FC;
      border-radius: 9999px;
      overflow: hidden;
      border: 1px solid #E3E8EE;
    }
    .st-spacing-fill {
      height: 100%;
      background: #635BFF;
      border-radius: 9999px;
    }

    .st-comp-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
    }
    .st-comp-panel {
      background: #FFFFFF;
      border: 1px solid #E3E8EE;
      border-radius: 8px;
      padding: 20px;
      display: grid;
      gap: 14px;
    }
    .st-comp-tokens {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .st-token-pill {
      font-family: Sohne Mono, JetBrains Mono, ui-monospace, monospace;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 4px;
      background: #F6F9FC;
      border: 1px solid #E3E8EE;
      color: #425466;
    }
    .st-input {
      height: 40px;
      border-radius: 6px;
      border: 1px solid #E3E8EE;
      padding: 0 12px;
      font-family: Sohne, Inter, system-ui, sans-serif;
      font-size: 14px;
      color: #0A2540;
      background: #FFFFFF;
      outline: none;
    }
    .st-input:focus {
      border-color: #635BFF;
      box-shadow: 0 0 0 3px rgba(99, 91, 255, 0.2);
    }

    .st-footer {
      background: #0A2540;
      color: rgba(255, 255, 255, 0.8);
      padding: 24px 48px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
    }
  `;

  return (
    <main className="st-page">
      <style>{css}</style>
      <div className="st-canvas" data-design-system-canvas>
        {/* HERO MARKETING BAND */}
        <section className="st-hero-band">
          <div className="st-hero-mesh" aria-hidden="true" />
          <div className="st-hero-inner">
            <header className="st-topbar">
              <div className="st-wordmark">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <rect width="24" height="24" rx="6" fill="#0A2540" />
                  <path d="M11.1 9.4c0-.6.5-.9 1.4-.9 1.2 0 2.7.4 3.9 1.1V6.3c-1.3-.5-2.6-.8-3.9-.8-3.2 0-5.3 1.7-5.3 4.4 0 4.3 5.9 3.6 5.9 5.4 0 .7-.6 1-1.6 1-1.4 0-3.1-.6-4.4-1.4v3.4c1.5.6 3 .9 4.4.9 3.3 0 5.5-1.6 5.5-4.4 0-4.6-5.9-3.8-5.9-5.4Z" fill="#FFFFFF" />
                </svg>
                <span>stripe</span>
                <span className="st-wordmark-badge">DESIGN SYSTEM</span>
              </div>

              <nav
                className="st-nav"
                data-design-system="components.navigation"
                role="tablist"
                aria-label="Stripe product surfaces"
              >
                {PRODUCT_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === t.id}
                    onClick={() => setActiveTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </nav>

              <button
                type="button"
                className="st-mode-pill"
                onClick={() => setLiveMode((v) => !v)}
              >
                <span
                  className="st-mode-dot"
                  style={{ background: liveMode ? '#3CB371' : '#F5A623' }}
                />
                <span className="st-mono">{liveMode ? 'live_mode' : 'test_mode'}</span>
              </button>
            </header>

            <div className="st-hero-grid">
              <div className="st-hero-copy">
                <div className="st-kicker">
                  <span className="st-mono">POST /{currentTab.endpoint}</span>
                  <span>·</span>
                  <span>{currentTab.rate} auth</span>
                </div>
                <h1 className="st-hero-h1">
                  Financial infrastructure for the internet
                </h1>
                <p className="st-hero-sub">
                  Sohne medium display, deep navy ink on pure white, and syntax-colored code blocks paired with flat hairline product surfaces.
                </p>
                <div className="st-cta-row">
                  <button
                    type="button"
                    className="st-btn-primary"
                    data-design-system="components.button-primary"
                    data-design-system-role="primary-button"
                    onClick={() => setCapturedCount((c) => c + 1)}
                  >
                    <span>
                      {capturedCount > 0
                        ? `Captured ${cur.total} (${capturedCount})`
                        : `Create PaymentIntent · ${cur.total}`}
                    </span>
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <path d="M5 3l4 4-4 4" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="st-btn-secondary"
                    onClick={() => {
                      setCapturedCount(0);
                      setStatusFilter('All');
                    }}
                  >
                    Reset sandbox
                  </button>
                </div>
                <div className="st-capture-note" role="status">
                  <span className="st-capture-pill st-mono">
                    {capturedCount > 0 ? `200 OK · ${capturedCount} captured` : 'Ready · idempotent'}
                  </span>
                  <span>
                    Active surface: <strong>{currentTab.label}</strong> ({liveMode ? 'Live' : 'Test'})
                  </span>
                </div>
              </div>

              <div className="st-hero-stage">
                <div className="st-code-card">
                  <div className="st-code-head">
                    <div className="st-code-dots">
                      <span style={{ background: '#DF1B41' }} />
                      <span style={{ background: '#F5A623' }} />
                      <span style={{ background: '#3CB371' }} />
                    </div>
                    <span className="st-mono">{currentTab.endpoint}.js</span>
                    <span className="st-mono" style={{ color: '#00D4FF' }}>
                      {liveMode ? 'sk_live_•••89f' : 'sk_test_•••42a'}
                    </span>
                  </div>
                  <pre className="st-code-pre">
                    <span style={{ color: '#7A73FF' }}>const</span> intent ={' '}
                    <span style={{ color: '#7A73FF' }}>await</span> stripe.
                    <span style={{ color: '#00D4FF' }}>
                      {activeTab === 'billing'
                        ? 'subscriptions'
                        : activeTab === 'checkout'
                          ? 'checkout.sessions'
                          : 'paymentIntents'}
                    </span>
                    .create({'{'}
                    {'\n'}  amount: <span style={{ color: '#F5A623' }}>{cur.intAmount}</span>,
                    {'\n'}  currency: <span style={{ color: '#3CB371' }}>'{cur.code}'</span>,
                    {'\n'}  automatic_payment_methods: {'{'} enabled:{' '}
                    <span style={{ color: '#00D4FF' }}>true</span> {'}'},
                    {'\n'}  metadata: {'{'} captures: <span style={{ color: '#F5A623' }}>{capturedCount}</span> {'}'},
                    {'\n'}{'}'});
                  </pre>
                </div>

                <div className="st-floating-checkout">
                  <div>
                    <div style={{ fontSize: 12, color: '#425466' }}>Checkout Settlement Preview</div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 2 }}>
                      <span className="st-num" style={{ fontSize: 24, fontWeight: 500, color: '#0A2540', letterSpacing: '-0.02em' }}>
                        {cur.total}
                      </span>
                      <span className="st-mono" style={{ fontSize: 12, color: '#425466' }}>
                        incl. {cur.tax} tax
                      </span>
                    </div>
                  </div>
                  <div className="st-curr-group" role="group" aria-label="Currency selector">
                    {Object.keys(CURRENCIES).map((code) => (
                      <button
                        key={code}
                        type="button"
                        className={`st-curr-btn ${currency === code ? 'active' : ''}`}
                        onClick={() => setCurrency(code)}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FLAT PRODUCT DASHBOARD BAND */}
        <section className="st-product-band">
          <div className="st-container">
            <div className="st-section-head">
              <h2>Product Dashboard Surface</h2>
              <span className="st-mono">Flat elevation · #E3E8EE hairlines · tabular numerals</span>
            </div>

            <div className="st-dashboard-shell">
              <aside className="st-dash-nav">
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#425466', padding: '4px 10px 8px' }}>
                  Workspace
                </div>
                <div className="st-dash-nav-item active">
                  <span>Payments</span>
                  <span className="st-mono">{LEDGER_ROWS.length + capturedCount}</span>
                </div>
                <div className="st-dash-nav-item">
                  <span>Balances</span>
                  <span className="st-mono">{cur.symbol}42k</span>
                </div>
                <div className="st-dash-nav-item">
                  <span>Customers</span>
                  <span className="st-mono">1,284</span>
                </div>
                <div className="st-dash-nav-item">
                  <span>Developers</span>
                  <span className="st-mono" style={{ color: '#3CB371' }}>99.99%</span>
                </div>
              </aside>

              <div className="st-dash-main">
                <div className="st-kpi-strip">
                  <div className="st-kpi-card">
                    <div className="st-kpi-label">{currentTab.label} Volume</div>
                    <div className="st-kpi-value st-num">{currentTab.metric}</div>
                  </div>
                  <div className="st-kpi-card">
                    <div className="st-kpi-label">Authorization Rate</div>
                    <div className="st-kpi-value st-num" style={{ color: '#3CB371' }}>{currentTab.rate}</div>
                  </div>
                  <div className="st-kpi-card">
                    <div className="st-kpi-label">Session Captures</div>
                    <div className="st-kpi-value st-num" style={{ color: '#635BFF' }}>{14 + capturedCount}</div>
                  </div>
                </div>

                <div className="st-filter-bar">
                  <div className="st-filter-pills">
                    {['All', 'Succeeded', 'Pending', 'Disputed'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`st-filter-pill ${statusFilter === st ? 'active' : ''}`}
                        onClick={() => setStatusFilter(st)}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <span className="st-mono" style={{ fontSize: 12, color: '#425466' }}>
                    {visibleRows.length} transactions shown
                  </span>
                </div>

                <table className="st-table">
                  <thead>
                    <tr>
                      <th>Payment Intent</th>
                      <th>Customer</th>
                      <th>Method</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => {
                      const stBg =
                        row.status === 'Succeeded'
                          ? 'rgba(60, 179, 113, 0.14)'
                          : row.status === 'Pending'
                            ? 'rgba(245, 166, 35, 0.18)'
                            : 'rgba(223, 27, 65, 0.14)';
                      const stDot =
                        row.status === 'Succeeded'
                          ? '#3CB371'
                          : row.status === 'Pending'
                            ? '#F5A623'
                            : '#DF1B41';
                      return (
                        <tr key={row.id}>
                          <td className="st-mono" style={{ fontSize: 12, color: '#635BFF' }}>{row.id}</td>
                          <td>{row.customer}</td>
                          <td style={{ color: '#425466' }}>{row.method}</td>
                          <td>
                            <span className="st-status-chip" style={{ background: stBg, color: '#0A2540' }}>
                              <span style={{ width: 6, height: 6, borderRadius: 9999, background: stDot }} />
                              {row.status}
                            </span>
                          </td>
                          <td className="st-mono" style={{ textAlign: 'right', fontWeight: 500 }}>{row.amount}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* FULL COLOR PALETTE (12/12 TOKENS) */}
        <section className="st-section" data-design-system="colors">
          <div className="st-container">
            <div className="st-section-head">
              <h2>Color System</h2>
              <span className="st-mono">12 semantic tokens · Navy-on-white hierarchy</span>
            </div>
            <div className="st-swatch-grid">
              <SwatchTile data-design-system="colors.primary" name="primary" hex="#635BFF" role="Stripe indigo · CTAs & focus" />
              <SwatchTile data-design-system="colors.secondary" name="secondary" hex="#0A2540" role="Deep navy · headlines & code" />
              <SwatchTile data-design-system="colors.accent" name="accent" hex="#00D4FF" role="Cyan · marketing hero mesh" />
              <SwatchTile data-design-system="colors.highlight" name="highlight" hex="#7A73FF" role="Violet · hover & syntax" />
              <SwatchTile data-design-system="colors.background" name="background" hex="#FFFFFF" role="Pure white canvas" />
              <SwatchTile data-design-system="colors.surface" name="surface" hex="#F6F9FC" role="Blue-gray section bands" />
              <SwatchTile data-design-system="colors.text" name="text" hex="#0A2540" role="Primary navy body ink" />
              <SwatchTile data-design-system="colors.muted" name="muted" hex="#425466" role="Slate secondary copy" />
              <SwatchTile data-design-system="colors.border" name="border" hex="#E3E8EE" role="Hairlines & table dividers" />
              <SwatchTile data-design-system="colors.success" name="success" hex="#3CB371" role="Settled & live status" />
              <SwatchTile data-design-system="colors.warning" name="warning" hex="#F5A623" role="Pending & mesh warmth" />
              <SwatchTile data-design-system="colors.error" name="error" hex="#DF1B41" role="Declined & disputed alerts" />
            </div>
          </div>
        </section>

        {/* TYPOGRAPHY SCALE (3/3 TOKENS) */}
        <section className="st-section alt" data-design-system="typography">
          <div className="st-container">
            <div className="st-section-head">
              <h2>Typography</h2>
              <span className="st-mono">3 font roles · Weight 500 display cap · Tabular numerals</span>
            </div>
            <div className="st-type-grid">
              <div className="st-type-card" data-design-system="typography.display">
                <div
                  style={{
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: TOKENS.typography.display.fontWeight,
                    lineHeight: TOKENS.typography.display.lineHeight,
                    letterSpacing: TOKENS.typography.display.letterSpacing,
                    fontSize: '38px',
                    color: '#0A2540',
                  }}
                >
                  Payments infrastructure built for scale.
                </div>
                <div className="st-type-specs">
                  <strong style={{ color: '#0A2540' }}>typography.display</strong>
                  <span className="st-mono">Sohne, Inter, system-ui, sans-serif</span>
                  <span className="st-mono">weight 500 · lh 1.1 · ls -0.02em</span>
                </div>
              </div>

              <div className="st-type-card" data-design-system="typography.body">
                <div
                  style={{
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: TOKENS.typography.body.fontWeight,
                    lineHeight: TOKENS.typography.body.lineHeight,
                    letterSpacing: TOKENS.typography.body.letterSpacing,
                    fontSize: '16px',
                    color: '#425466',
                  }}
                >
                  Millions of businesses use Stripe to accept payments, send payouts, and automate financial operations with clear navy-on-white typography and $1,248,900.00 tabular precision.
                </div>
                <div className="st-type-specs">
                  <strong style={{ color: '#0A2540' }}>typography.body</strong>
                  <span className="st-mono">Sohne, Inter, system-ui, sans-serif</span>
                  <span className="st-mono">weight 400 · lh 1.55 · ls -0.003em</span>
                </div>
              </div>

              <div className="st-type-card dark" data-design-system="typography.mono">
                <div
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontWeight: TOKENS.typography.mono.fontWeight,
                    fontSize: '14px',
                    lineHeight: 1.65,
                  }}
                >
                  <span style={{ color: '#00D4FF' }}>GET</span> /v1/balance_transactions?limit=25{' '}
                  <span style={{ color: '#3CB371' }}>200 OK</span> ·{' '}
                  <span style={{ color: '#F5A623' }}>42ms</span> · 0123456789
                </div>
                <div className="st-type-specs">
                  <strong style={{ color: '#FFFFFF' }}>typography.mono</strong>
                  <span className="st-mono">Sohne Mono, JetBrains Mono, ui-monospace</span>
                  <span className="st-mono">weight 400 · code-as-art on #0A2540</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RADII (6/6) & SPACING (11/11) */}
        <section className="st-section">
          <div className="st-container st-two-col">
            <div data-design-system="rounded">
              <div className="st-section-head">
                <h2>Corner Radii</h2>
                <span className="st-mono">6 tokens</span>
              </div>
              <div className="st-radii-grid">
                <RadiusTile data-design-system="rounded.none" name="none" value="0px" note="Dividers" />
                <RadiusTile data-design-system="rounded.sm" name="sm" value="4px" note="Status pills" />
                <RadiusTile data-design-system="rounded.md" name="md" value="8px" note="Product cards" />
                <RadiusTile data-design-system="rounded.lg" name="lg" value="16px" note="Marketing cards" />
                <RadiusTile data-design-system="rounded.xl" name="xl" value="24px" note="Feature shells" />
                <RadiusTile data-design-system="rounded.full" name="full" value="9999px" note="Primary pill" />
              </div>
            </div>

            <div data-design-system="spacing">
              <div className="st-section-head">
                <h2>Spacing Scale</h2>
                <span className="st-mono">11 tokens · 4px grid</span>
              </div>
              <div className="st-spacing-list">
                <SpacingRow data-design-system="spacing.unit" name="unit" value="4" px={4} />
                <SpacingRow data-design-system="spacing.xs" name="xs" value="4px" px={4} />
                <SpacingRow data-design-system="spacing.sm" name="sm" value="8px" px={8} />
                <SpacingRow data-design-system="spacing.md" name="md" value="12px" px={12} />
                <SpacingRow data-design-system="spacing.lg" name="lg" value="16px" px={16} />
                <SpacingRow data-design-system="spacing.xl" name="xl" value="20px" px={20} />
                <SpacingRow data-design-system="spacing.2xl" name="2xl" value="24px" px={24} />
                <SpacingRow data-design-system="spacing.3xl" name="3xl" value="32px" px={32} />
                <SpacingRow data-design-system="spacing.4xl" name="4xl" value="48px" px={48} />
                <SpacingRow data-design-system="spacing.5xl" name="5xl" value="64px" px={64} />
                <SpacingRow data-design-system="spacing.6xl" name="6xl" value="96px" px={96} />
              </div>
            </div>
          </div>
        </section>

        {/* COMPONENTS (2/2 FRONTMATTER + FORM CONTROLS) */}
        <section className="st-section alt" data-design-system="components">
          <div className="st-container">
            <div className="st-section-head">
              <h2>Component Primitives</h2>
              <span className="st-mono">Resolved DESIGN.md component tokens</span>
            </div>
            <div className="st-comp-grid">
              <div className="st-comp-panel" data-design-system="components.button-primary">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontWeight: 500 }}>components.button-primary</strong>
                  <span className="st-mono" style={{ fontSize: 11.5, color: '#425466' }}>Interactive</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setCapturedCount((c) => c + 1)}
                    style={{
                      background: '#635BFF',
                      color: '#FFFFFF',
                      fontFamily: TOKENS.typography.body.fontFamily,
                      fontWeight: 500,
                      fontSize: '14px',
                      lineHeight: 1.2,
                      borderRadius: '9999px',
                      padding: '12px 20px',
                      border: 0,
                      cursor: 'pointer',
                    }}
                  >
                    Start now →
                  </button>
                  <button
                    type="button"
                    className="st-btn-secondary"
                    onClick={() => setLiveMode((v) => !v)}
                  >
                    Toggle {liveMode ? 'Test' : 'Live'}
                  </button>
                  <input
                    className="st-input"
                    aria-label="Webhook endpoint"
                    defaultValue="/v1/webhooks/orders"
                    readOnly
                    style={{ width: 220 }}
                  />
                </div>
                <div className="st-comp-tokens">
                  <span className="st-token-pill">bg: #635BFF</span>
                  <span className="st-token-pill">text: #FFFFFF</span>
                  <span className="st-token-pill">radius: 9999px</span>
                  <span className="st-token-pill">padding: 12px</span>
                </div>
              </div>

              <div className="st-comp-panel" data-design-system="components.card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontWeight: 500 }}>components.card</strong>
                  <span className="st-mono" style={{ fontSize: 11.5, color: '#425466' }}>Product surface</span>
                </div>
                <div
                  style={{
                    background: '#F6F9FC',
                    color: '#0A2540',
                    borderRadius: '8px',
                    padding: '12px 16px',
                    border: '1px solid #E3E8EE',
                    display: 'grid',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontWeight: 500, fontSize: 14 }}>Instant Payouts</strong>
                    <span className="st-mono" style={{ fontSize: 12, color: '#3CB371' }}>Active</span>
                  </div>
                  <div style={{ fontSize: 13, color: '#425466' }}>
                    Settle funds directly to eligible debit cards and bank accounts within minutes.
                  </div>
                </div>
                <div className="st-comp-tokens">
                  <span className="st-token-pill">bg: #F6F9FC</span>
                  <span className="st-token-pill">text: #0A2540</span>
                  <span className="st-token-pill">radius: 8px</span>
                  <span className="st-token-pill">padding: 12px</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="st-footer">
          <span>Stripe Design Reference · Inspired by public brand materials · Not affiliated</span>
          <span className="st-mono">34 tokens · 1280px offline specimen</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
