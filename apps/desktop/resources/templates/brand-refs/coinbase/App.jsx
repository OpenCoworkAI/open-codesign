const { useState } = React;

const TOKENS = {
  colors: {
    primary: '#0052FF',
    secondary: '#0A0B0D',
    background: '#FFFFFF',
    surface: '#F5F8FF',
    text: '#0A0B0D',
    muted: '#5B616E',
    border: '#DEE1E6',
    accent: '#0052FF',
    successGreen: '#05B169',
    errorRed: '#CF202F',
    warningAmber: '#F0B90B',
  },
  typography: {
    display: {
      fontFamily: 'Coinbase Display, Coinbase Sans, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.1,
      letterSpacing: '-0.022em',
    },
    body: {
      fontFamily: 'Coinbase Sans, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0em',
    },
    mono: {
      fontFamily: 'Coinbase Mono, JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
};

function hexToRgb(hex) {
  const c = hex.replace('#', '');
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastInfo(hex) {
  const l = luminance(hex);
  const vsWhite = 1.05 / (l + 0.05);
  const vsInk = (l + 0.05) / (luminance('#0A0B0D') + 0.05);
  const light = vsWhite >= vsInk;
  const ratio = light ? vsWhite : vsInk;
  return {
    fg: light ? '#FFFFFF' : '#0A0B0D',
    label: `${ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'AA Lg'} ${ratio.toFixed(1)}:1`,
  };
}

const ASSETS = [
  {
    symbol: 'BTC',
    name: 'Bitcoin',
    price: 89420.5,
    delta: 2.48,
    holdings: 1.142,
    status: 'Verified',
    curves: {
      '1D': '0,122 52,114 104,118 156,96 208,101 260,82 312,88 364,66 416,58 468,44 520,34',
      '1W': '0,142 52,135 104,120 156,126 208,105 260,94 312,78 364,84 416,60 468,49 520,34',
      '1M': '0,156 52,148 104,132 156,140 208,118 260,112 312,96 364,74 416,68 468,52 520,34',
      '1Y': '0,174 52,160 104,164 156,144 208,128 260,134 312,102 364,86 416,74 468,46 520,34',
    },
  },
  {
    symbol: 'ETH',
    name: 'Ethereum',
    price: 3284.15,
    delta: 1.92,
    holdings: 8.45,
    status: 'Verified',
    curves: {
      '1D': '0,118 52,126 104,108 156,112 208,98 260,92 312,86 364,74 416,78 468,62 520,52',
      '1W': '0,138 52,130 104,122 156,114 208,120 260,104 312,92 364,84 416,72 468,66 520,52',
      '1M': '0,150 52,142 104,148 156,126 208,118 260,108 312,100 364,88 416,76 468,64 520,52',
      '1Y': '0,166 52,154 104,140 156,134 208,122 260,110 312,98 364,90 416,80 468,60 520,52',
    },
  },
  {
    symbol: 'SOL',
    name: 'Solana',
    price: 184.62,
    delta: -1.34,
    holdings: 42.0,
    status: 'Verified',
    curves: {
      '1D': '0,64 52,58 104,72 156,68 208,82 260,78 312,94 364,88 416,102 468,98 520,108',
      '1W': '0,54 52,66 104,60 156,74 208,80 260,86 312,78 364,92 416,96 468,104 520,108',
      '1M': '0,70 52,62 104,76 156,84 208,78 260,90 312,96 364,88 416,100 468,106 520,108',
      '1Y': '0,128 52,116 104,104 156,96 208,88 260,94 312,86 364,98 416,102 468,106 520,108',
    },
  },
  {
    symbol: 'USDC',
    name: 'USD Coin',
    price: 1.0,
    delta: 0.0,
    holdings: 5250.0,
    status: 'Pending ACH',
    curves: {
      '1D': '0,92 52,92 104,91 156,92 208,92 260,91 312,92 364,92 416,91 468,92 520,92',
      '1W': '0,92 52,91 104,92 156,92 208,92 260,92 312,91 364,92 416,92 468,92 520,92',
      '1M': '0,92 52,92 104,92 156,91 208,92 260,92 312,92 364,92 416,91 468,92 520,92',
      '1Y': '0,92 52,92 104,92 156,92 208,92 260,92 312,92 364,92 416,92 468,92 520,92',
    },
  },
];

function AssetIcon({ symbol }) {
  const fill = symbol === 'USDC' ? '#0052FF' : symbol === 'SOL' ? '#0A0B0D' : '#0052FF';
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill={symbol === 'ETH' ? '#F5F8FF' : fill} stroke={symbol === 'ETH' ? '#DEE1E6' : 'none'} />
      <text
        x="16"
        y="20"
        textAnchor="middle"
        fill={symbol === 'ETH' ? '#0A0B0D' : '#FFFFFF'}
        fontSize="10"
        fontWeight="600"
        fontFamily="Coinbase Mono, JetBrains Mono, ui-monospace, monospace"
      >
        {symbol.slice(0, 3)}
      </text>
    </svg>
  );
}

function Swatch({ name, hex, role, ...rest }) {
  const c = contrastInfo(hex);
  const lightBorder = hex === '#FFFFFF' || hex === '#F5F8FF' || hex === '#DEE1E6';
  return (
    <div className="cb-swatch" {...rest}>
      <div
        className="cb-swatch-fill"
        style={{ background: hex, color: c.fg, borderBottom: lightBorder ? '1px solid #DEE1E6' : 'none' }}
      >
        <span className="cb-wcag">{c.label}</span>
      </div>
      <div className="cb-swatch-meta">
        <div className="cb-swatch-row">
          <strong>{name}</strong>
          <span className="cb-mono">{hex}</span>
        </div>
        <div className="cb-swatch-desc">{role}</div>
      </div>
    </div>
  );
}

function RadiusTile({ name, value, note, ...rest }) {
  return (
    <div className="cb-radius-tile" {...rest}>
      <div className="cb-radius-sample" style={{ borderRadius: value }} />
      <div className="cb-radius-head">
        <strong>{name}</strong>
        <span className="cb-mono">{value}</span>
      </div>
      <span className="cb-radius-note">{note}</span>
    </div>
  );
}

function SpacingBar({ name, value, px, ...rest }) {
  const pct = Math.min(100, Math.max(4, Math.round((px / 96) * 100)));
  return (
    <div className="cb-spacing-row" {...rest}>
      <span className="cb-mono" style={{ fontWeight: 500, color: '#0A0B0D' }}>{name}</span>
      <span className="cb-mono" style={{ color: '#5B616E' }}>{value}</span>
      <div className="cb-spacing-track">
        <div className="cb-spacing-bar" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function App() {
  const [timeframe, setTimeframe] = useState('1D');
  const [selectedSymbol, setSelectedSymbol] = useState('BTC');
  const [side, setSide] = useState('Buy');
  const [orderAmount, setOrderAmount] = useState(500);
  const [ordersPlaced, setOrdersPlaced] = useState(0);

  const asset = ASSETS.find((a) => a.symbol === selectedSymbol) || ASSETS[0];
  const basePortfolio = ASSETS.reduce((acc, item) => acc + item.price * item.holdings, 0);
  const portfolioTotal = basePortfolio + ordersPlaced * (side === 'Buy' ? orderAmount : -orderAmount);
  const estUnits = (orderAmount / asset.price).toFixed(asset.price > 100 ? 5 : 2);

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #FFFFFF; color: #0A0B0D; }
    .cb-page {
      min-height: 100vh;
      background: #FFFFFF;
      color: #0A0B0D;
      font-family: Coinbase Sans, Inter, system-ui, sans-serif;
      font-weight: 400;
      line-height: 1.5;
      overflow-x: hidden;
    }
    .cb-canvas {
      width: 100%;
      max-width: 1280px;
      margin: 0 auto;
      background: #FFFFFF;
      overflow-x: hidden;
    }
    .cb-mono {
      font-family: Coinbase Mono, JetBrains Mono, ui-monospace, monospace;
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }
    .cb-num { font-variant-numeric: tabular-nums; }

    /* Top Banking Chrome */
    .cb-header {
      height: 68px;
      padding: 0 32px;
      border-bottom: 1px solid #DEE1E6;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      background: #FFFFFF;
    }
    .cb-brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font-family: Coinbase Display, Coinbase Sans, Inter, system-ui, sans-serif;
      font-size: 22px;
      font-weight: 500;
      letter-spacing: -0.022em;
      color: #0052FF;
    }
    .cb-brand-tag {
      font-size: 11px;
      font-family: Coinbase Mono, JetBrains Mono, ui-monospace, monospace;
      color: #5B616E;
      background: #F5F8FF;
      border: 1px solid #DEE1E6;
      padding: 3px 9px;
      border-radius: 9999px;
    }
    .cb-nav {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #F5F8FF;
      border: 1px solid #DEE1E6;
      padding: 4px;
      border-radius: 12px;
    }
    .cb-nav button {
      border: 0;
      background: transparent;
      color: #5B616E;
      font-family: Coinbase Sans, Inter, system-ui, sans-serif;
      font-size: 13px;
      font-weight: 500;
      padding: 7px 14px;
      border-radius: 8px;
      cursor: pointer;
    }
    .cb-nav button[aria-selected="true"] {
      background: #0052FF;
      color: #FFFFFF;
    }
    .cb-header-right {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      color: #5B616E;
    }
    .cb-status-dot {
      width: 8px;
      height: 8px;
      border-radius: 9999px;
      background: #05B169;
      display: inline-block;
    }

    /* Dashboard Shell: 220px sidebar + main chart/holdings + 320px trade rail */
    .cb-workspace {
      display: grid;
      grid-template-columns: 210px minmax(0, 1fr) 320px;
      border-bottom: 1px solid #DEE1E6;
      background: #FFFFFF;
    }
    .cb-sidebar {
      border-right: 1px solid #DEE1E6;
      padding: 24px 16px;
      display: grid;
      gap: 6px;
      align-content: start;
      background: #FFFFFF;
    }
    .cb-side-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 11px 14px;
      border-radius: 12px;
      font-size: 14px;
      font-weight: 500;
      color: #5B616E;
      border: 0;
      background: transparent;
      cursor: pointer;
      text-align: left;
      width: 100%;
    }
    .cb-side-item.active {
      background: #F5F8FF;
      color: #0052FF;
    }
    .cb-main {
      padding: 28px 32px;
      min-width: 0;
      border-right: 1px solid #DEE1E6;
    }
    .cb-kicker {
      font-size: 13px;
      color: #5B616E;
      margin-bottom: 6px;
    }
    .cb-balance-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 18px;
    }
    .cb-balance {
      margin: 0;
      font-family: Coinbase Display, Coinbase Sans, Inter, system-ui, sans-serif;
      font-size: 46px;
      font-weight: 500;
      line-height: 1.1;
      letter-spacing: -0.022em;
      color: #0A0B0D;
    }
    .cb-delta {
      font-size: 14px;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 9999px;
    }

    /* Flat Coinbase Chart — no gradient fills, no glow */
    .cb-chart-box {
      border: 1px solid #DEE1E6;
      border-radius: 12px;
      padding: 16px 18px 12px;
      background: #FFFFFF;
      margin-bottom: 22px;
    }
    .cb-chart-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
      font-size: 13px;
    }
    .cb-tf-bar {
      display: inline-flex;
      gap: 4px;
    }
    .cb-tf-btn {
      border: 0;
      background: transparent;
      color: #5B616E;
      font-family: Coinbase Mono, JetBrains Mono, ui-monospace, monospace;
      font-size: 12px;
      padding: 4px 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    .cb-tf-btn.active {
      background: #F5F8FF;
      color: #0052FF;
      font-weight: 600;
    }

    /* 56px Asset Rows */
    .cb-holdings-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
    }
    .cb-holdings-head h2 {
      margin: 0;
      font-size: 18px;
      font-weight: 500;
      letter-spacing: -0.02em;
    }
    .cb-asset-list {
      border: 1px solid #DEE1E6;
      border-radius: 12px;
      overflow: hidden;
    }
    .cb-asset-row {
      min-height: 58px;
      padding: 10px 16px;
      display: grid;
      grid-template-columns: minmax(150px, 1.3fr) minmax(100px, 0.9fr) minmax(80px, 0.7fr) auto;
      gap: 12px;
      align-items: center;
      border-bottom: 1px solid #DEE1E6;
      background: #FFFFFF;
      cursor: pointer;
      transition: background 120ms ease, transform 120ms ease;
    }
    .cb-asset-row:last-child { border-bottom: 0; }
    .cb-asset-row:hover { background: #F5F8FF; }
    .cb-asset-row.selected { background: #F5F8FF; }

    /* Right Trade Rail */
    .cb-trade-rail {
      padding: 24px 22px;
      background: #F5F8FF;
      display: grid;
      gap: 16px;
      align-content: start;
    }
    .cb-trade-card {
      background: #FFFFFF;
      border: 1px solid #DEE1E6;
      border-radius: 20px;
      padding: 20px;
      display: grid;
      gap: 16px;
      box-shadow: 0 2px 8px rgba(10, 11, 13, 0.04);
    }
    .cb-side-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      background: #F5F8FF;
      padding: 4px;
      border-radius: 12px;
      border: 1px solid #DEE1E6;
    }
    .cb-side-tabs button {
      border: 0;
      background: transparent;
      color: #5B616E;
      font-size: 14px;
      font-weight: 500;
      padding: 9px 10px;
      border-radius: 8px;
      cursor: pointer;
    }
    .cb-side-tabs button.active {
      background: #FFFFFF;
      color: #0052FF;
      box-shadow: 0 1px 2px rgba(10, 11, 13, 0.06);
    }
    .cb-input-box {
      height: 48px;
      border: 1px solid #DEE1E6;
      border-radius: 8px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #FFFFFF;
    }
    .cb-input-box:focus-within {
      border-color: #0052FF;
    }
    .cb-amount-chips {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .cb-chip-btn {
      height: 36px;
      border-radius: 8px;
      border: 1px solid #DEE1E6;
      background: #FFFFFF;
      color: #0A0B0D;
      font-family: Coinbase Mono, JetBrains Mono, ui-monospace, monospace;
      font-size: 12.5px;
      cursor: pointer;
    }
    .cb-chip-btn.active {
      border-color: #0052FF;
      background: #F5F8FF;
      color: #0052FF;
      font-weight: 600;
    }
    .cb-primary-btn {
      width: 100%;
      height: 48px;
      border: 0;
      border-radius: 12px;
      background: #0052FF;
      color: #FFFFFF;
      font-family: Coinbase Sans, Inter, system-ui, sans-serif;
      font-size: 15px;
      font-weight: 500;
      cursor: pointer;
      transition: opacity 120ms ease;
    }
    .cb-primary-btn:hover { opacity: 0.92; }
    .cb-secondary-btn {
      width: 100%;
      height: 44px;
      border: 1px solid #0A0B0D;
      border-radius: 12px;
      background: #FFFFFF;
      color: #0A0B0D;
      font-family: Coinbase Sans, Inter, system-ui, sans-serif;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
    }

    /* Token Sections */
    .cb-section {
      padding: 44px 48px;
      border-bottom: 1px solid #DEE1E6;
      background: #FFFFFF;
    }
    .cb-section.tinted {
      background: #F5F8FF;
    }
    .cb-container {
      max-width: 1160px;
      margin: 0 auto;
    }
    .cb-sec-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 20px;
    }
    .cb-sec-head h2 {
      margin: 0;
      font-family: Coinbase Display, Coinbase Sans, Inter, system-ui, sans-serif;
      font-size: 28px;
      font-weight: 500;
      letter-spacing: -0.022em;
      color: #0A0B0D;
    }
    .cb-sec-head span {
      font-size: 13px;
      color: #5B616E;
    }
    .cb-swatch-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
    }
    .cb-swatch {
      background: #FFFFFF;
      border: 1px solid #DEE1E6;
      border-radius: 12px;
      overflow: hidden;
    }
    .cb-swatch-fill {
      height: 76px;
      padding: 10px;
      display: flex;
      align-items: flex-end;
      justify-content: flex-end;
    }
    .cb-wcag {
      font-family: Coinbase Mono, JetBrains Mono, ui-monospace, monospace;
      font-size: 10.5px;
      padding: 2px 6px;
      border-radius: 6px;
      background: rgba(10, 11, 13, 0.14);
    }
    .cb-swatch-meta { padding: 12px; }
    .cb-swatch-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      font-size: 13px;
    }
    .cb-swatch-row strong { font-weight: 500; }
    .cb-swatch-row .cb-mono { font-size: 11.5px; color: #5B616E; }
    .cb-swatch-desc { font-size: 12px; color: #5B616E; margin-top: 3px; }

    .cb-type-stack { display: grid; gap: 14px; }
    .cb-type-card {
      background: #FFFFFF;
      border: 1px solid #DEE1E6;
      border-radius: 12px;
      padding: 22px 24px;
      display: grid;
      grid-template-columns: minmax(0, 1.5fr) minmax(240px, 0.7fr);
      gap: 20px;
      align-items: center;
    }
    .cb-type-meta {
      border-left: 1px solid #DEE1E6;
      padding-left: 18px;
      display: grid;
      gap: 4px;
      font-size: 12px;
      color: #5B616E;
    }

    .cb-two-col {
      display: grid;
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      gap: 24px;
      align-items: start;
    }
    .cb-radii-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .cb-radius-tile {
      background: #FFFFFF;
      border: 1px solid #DEE1E6;
      border-radius: 12px;
      padding: 14px;
      display: grid;
      gap: 8px;
    }
    .cb-radius-sample {
      height: 52px;
      background: #F5F8FF;
      border: 2px solid #0052FF;
    }
    .cb-radius-head {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
    }
    .cb-radius-note { font-size: 11.5px; color: #5B616E; }

    .cb-spacing-box {
      background: #FFFFFF;
      border: 1px solid #DEE1E6;
      border-radius: 12px;
      padding: 16px 18px;
      display: grid;
      gap: 10px;
    }
    .cb-spacing-row {
      display: grid;
      grid-template-columns: 50px 50px minmax(0, 1fr);
      gap: 12px;
      align-items: center;
      font-size: 12px;
    }
    .cb-spacing-track {
      height: 10px;
      background: #F5F8FF;
      border-radius: 9999px;
      border: 1px solid #DEE1E6;
      overflow: hidden;
    }
    .cb-spacing-bar {
      height: 100%;
      background: #0052FF;
      border-radius: 9999px;
    }

    .cb-comp-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
    }
    .cb-comp-card {
      background: #FFFFFF;
      border: 1px solid #DEE1E6;
      border-radius: 12px;
      padding: 20px;
      display: grid;
      gap: 14px;
    }
    .cb-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .cb-pill {
      font-family: Coinbase Mono, JetBrains Mono, ui-monospace, monospace;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 6px;
      background: #F5F8FF;
      border: 1px solid #DEE1E6;
      color: #5B616E;
    }
    .cb-footer {
      padding: 24px 48px;
      background: #0A0B0D;
      color: rgba(255, 255, 255, 0.78);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
    }
  `;

  return (
    <main className="cb-page">
      <style>{css}</style>
      <div className="cb-canvas" data-design-system-canvas>
        {/* TOP HEADER */}
        <header className="cb-header">
          <div className="cb-brand">
            <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
              <circle cx="13" cy="13" r="13" fill="#0052FF" />
              <path
                d="M13 7.2a5.8 5.8 0 1 0 4.6 9.3l-2.3-1.8a2.9 2.9 0 1 1 0-3.4l2.3-1.8A5.8 5.8 0 0 0 13 7.2Z"
                fill="#FFFFFF"
              />
            </svg>
            <span>coinbase</span>
            <span className="cb-brand-tag">DESIGN SYSTEM</span>
          </div>

          <nav
            className="cb-nav"
            data-design-system="components.navigation"
            role="tablist"
            aria-label="Chart timeframes"
          >
            {['1D', '1W', '1M', '1Y'].map((tf) => (
              <button
                key={tf}
                type="button"
                role="tab"
                aria-selected={timeframe === tf}
                onClick={() => setTimeframe(tf)}
              >
                {tf}
              </button>
            ))}
          </nav>

          <div className="cb-header-right">
            <span className="cb-status-dot" />
            <span>Markets open</span>
            <span className="cb-mono" style={{ color: '#0A0B0D' }}>
              {ordersPlaced} orders
            </span>
          </div>
        </header>

        {/* ABOVE-THE-FOLD BANKING DASHBOARD SLICE */}
        <section className="cb-workspace">
          <aside className="cb-sidebar">
            <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#5B616E', padding: '4px 14px 8px' }}>
              Assets
            </div>
            {ASSETS.map((item) => (
              <button
                key={item.symbol}
                type="button"
                className={`cb-side-item ${selectedSymbol === item.symbol ? 'active' : ''}`}
                onClick={() => setSelectedSymbol(item.symbol)}
              >
                <span>{item.name}</span>
                <span className="cb-mono" style={{ fontSize: 12 }}>{item.symbol}</span>
              </button>
            ))}
          </aside>

          <div className="cb-main">
            <div className="cb-kicker">Total portfolio balance · Institutional custody</div>
            <div className="cb-balance-row">
              <h1 className="cb-balance cb-num">
                ${portfolioTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </h1>
              <span
                className="cb-delta cb-mono"
                style={{
                  background: asset.delta >= 0 ? 'rgba(5, 177, 105, 0.12)' : 'rgba(207, 32, 47, 0.12)',
                  color: asset.delta >= 0 ? '#05B169' : '#CF202F',
                }}
              >
                {asset.delta >= 0 ? '▲' : '▼'} {asset.delta >= 0 ? '+' : ''}
                {asset.delta.toFixed(2)}% ({timeframe})
              </span>
            </div>

            {/* Flat SVG Chart — strictly no gradient fill or glow */}
            <div className="cb-chart-box">
              <div className="cb-chart-meta">
                <div>
                  <strong style={{ fontWeight: 500 }}>{asset.name} ({asset.symbol})</strong>
                  <span className="cb-mono" style={{ marginLeft: 10, color: '#5B616E' }}>
                    ${asset.price.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="cb-tf-bar">
                  {['1D', '1W', '1M', '1Y'].map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      className={`cb-tf-btn ${timeframe === tf ? 'active' : ''}`}
                      onClick={() => setTimeframe(tf)}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>
              <svg width="100%" height="184" viewBox="0 0 520 184" preserveAspectRatio="none" role="img" aria-label={`${asset.name} ${timeframe} flat line chart`}>
                <line x1="0" y1="36" x2="520" y2="36" stroke="#DEE1E6" strokeWidth="1" />
                <line x1="0" y1="92" x2="520" y2="92" stroke="#DEE1E6" strokeWidth="1" />
                <line x1="0" y1="148" x2="520" y2="148" stroke="#DEE1E6" strokeWidth="1" />
                <polyline
                  fill="none"
                  stroke="#0052FF"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={asset.curves[timeframe]}
                />
              </svg>
            </div>

            <div className="cb-holdings-head">
              <h2>Your assets</h2>
              <span className="cb-mono" style={{ fontSize: 12, color: '#5B616E' }}>
                Click any row to inspect
              </span>
            </div>
            <div className="cb-asset-list">
              {ASSETS.map((item) => {
                const pos = item.delta >= 0;
                const val = item.price * item.holdings;
                return (
                  <div
                    key={item.symbol}
                    className={`cb-asset-row ${selectedSymbol === item.symbol ? 'selected' : ''}`}
                    onClick={() => setSelectedSymbol(item.symbol)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setSelectedSymbol(item.symbol);
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <AssetIcon symbol={item.symbol} />
                      <div>
                        <div style={{ fontWeight: 500, fontSize: 14 }}>{item.name}</div>
                        <div className="cb-mono" style={{ fontSize: 12, color: '#5B616E' }}>
                          {item.holdings} {item.symbol}
                        </div>
                      </div>
                    </div>
                    <div className="cb-mono" style={{ fontSize: 14, color: '#0A0B0D', textAlign: 'right' }}>
                      ${item.price.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div
                      className="cb-mono"
                      style={{
                        fontSize: 13,
                        textAlign: 'right',
                        color: item.delta === 0 ? '#5B616E' : pos ? '#05B169' : '#CF202F',
                      }}
                    >
                      {pos ? '+' : ''}
                      {item.delta.toFixed(2)}%
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="cb-mono" style={{ fontSize: 13.5, fontWeight: 500 }}>
                        ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: item.status === 'Pending ACH' ? '#0A0B0D' : '#5B616E',
                          background: item.status === 'Pending ACH' ? 'rgba(240, 185, 11, 0.24)' : 'transparent',
                          padding: item.status === 'Pending ACH' ? '1px 6px' : 0,
                          borderRadius: 6,
                          display: 'inline-block',
                        }}
                      >
                        {item.status}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <aside className="cb-trade-rail">
            <div className="cb-trade-card">
              <div className="cb-side-tabs">
                <button
                  type="button"
                  className={side === 'Buy' ? 'active' : ''}
                  onClick={() => setSide('Buy')}
                >
                  Buy
                </button>
                <button
                  type="button"
                  className={side === 'Sell' ? 'active' : ''}
                  onClick={() => setSide('Sell')}
                >
                  Sell
                </button>
              </div>

              <div>
                <div style={{ fontSize: 12, color: '#5B616E', marginBottom: 6 }}>Order amount (USD)</div>
                <div className="cb-input-box">
                  <span className="cb-mono" style={{ fontSize: 20, fontWeight: 500 }}>${orderAmount}</span>
                  <span className="cb-mono" style={{ fontSize: 12, color: '#5B616E' }}>
                    ≈ {estUnits} {asset.symbol}
                  </span>
                </div>
              </div>

              <div className="cb-amount-chips">
                {[250, 500, 1000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className={`cb-chip-btn ${orderAmount === amt ? 'active' : ''}`}
                    onClick={() => setOrderAmount(amt)}
                  >
                    ${amt}
                  </button>
                ))}
              </div>

              <div style={{ borderTop: '1px solid #DEE1E6', paddingTop: 12, display: 'grid', gap: 6, fontSize: 12.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#5B616E' }}>Asset</span>
                  <span className="cb-mono">{asset.name}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#5B616E' }}>Settlement</span>
                  <span style={{ color: '#05B169', fontWeight: 500 }}>Instant</span>
                </div>
              </div>

              <button
                type="button"
                className="cb-primary-btn"
                data-design-system="components.button-primary"
                data-design-system-role="primary-button"
                onClick={() => setOrdersPlaced((n) => n + 1)}
              >
                {side} ${orderAmount} of {asset.symbol}
              </button>

              <button
                type="button"
                className="cb-secondary-btn"
                onClick={() => setOrdersPlaced(0)}
              >
                Clear paper orders
              </button>

              <div role="status" style={{ fontSize: 12, color: '#5B616E', textAlign: 'center' }}>
                {ordersPlaced > 0
                  ? `${ordersPlaced} ${side.toLowerCase()} order(s) filled · ${estUnits} ${asset.symbol}`
                  : 'Banking-grade execution · 48px primary CTA'}
              </div>
            </div>
          </aside>
        </section>

        {/* COLOR PALETTE (11/11 TOKENS) */}
        <section className="cb-section" data-design-system="colors">
          <div className="cb-container">
            <div className="cb-sec-head">
              <h2>Color Palette</h2>
              <span className="cb-mono">11 tokens · Single royal blue anchor</span>
            </div>
            <div className="cb-swatch-grid">
              <Swatch data-design-system="colors.primary" name="primary" hex="#0052FF" role="Coinbase blue · CTAs & charts" />
              <Swatch data-design-system="colors.accent" name="accent" hex="#0052FF" role="Unified primary blue accent" />
              <Swatch data-design-system="colors.secondary" name="secondary" hex="#0A0B0D" role="Institutional near-black" />
              <Swatch data-design-system="colors.text" name="text" hex="#0A0B0D" role="Primary copy ink" />
              <Swatch data-design-system="colors.background" name="background" hex="#FFFFFF" role="Default white canvas" />
              <Swatch data-design-system="colors.surface" name="surface" hex="#F5F8FF" role="Pale blue bands & rails" />
              <Swatch data-design-system="colors.muted" name="muted" hex="#5B616E" role="Secondary captions & labels" />
              <Swatch data-design-system="colors.border" name="border" hex="#DEE1E6" role="Hairlines & chart gridlines" />
              <Swatch data-design-system="colors.successGreen" name="successGreen" hex="#05B169" role="Positive 24h gains" />
              <Swatch data-design-system="colors.errorRed" name="errorRed" hex="#CF202F" role="Negative 24h losses" />
              <Swatch data-design-system="colors.warningAmber" name="warningAmber" hex="#F0B90B" role="Pending ACH & caution" />
            </div>
          </div>
        </section>

        {/* TYPOGRAPHY (3/3 TOKENS) */}
        <section className="cb-section tinted" data-design-system="typography">
          <div className="cb-container">
            <div className="cb-sec-head">
              <h2>Typography</h2>
              <span className="cb-mono">3 roles · Medium 500 display · Tabular financial numerals</span>
            </div>
            <div className="cb-type-stack">
              <div className="cb-type-card" data-design-system="typography.display">
                <div
                  style={{
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 500,
                    lineHeight: 1.1,
                    letterSpacing: '-0.022em',
                    fontSize: '40px',
                    color: '#0A0B0D',
                  }}
                >
                  Trusted financial clarity at global scale.
                </div>
                <div className="cb-type-meta">
                  <strong style={{ color: '#0A0B0D' }}>typography.display</strong>
                  <span className="cb-mono">Coinbase Display, Coinbase Sans, Inter</span>
                  <span className="cb-mono">weight 500 · lh 1.1 · ls -0.022em</span>
                </div>
              </div>

              <div className="cb-type-card" data-design-system="typography.body">
                <div
                  style={{
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: 400,
                    lineHeight: 1.5,
                    letterSpacing: '0em',
                    fontSize: '16px',
                    color: '#5B616E',
                  }}
                >
                  Clear institutional hierarchy moves cleanly from hero totals to dense asset tables without decorative distraction or visual noise.
                </div>
                <div className="cb-type-meta">
                  <strong style={{ color: '#0A0B0D' }}>typography.body</strong>
                  <span className="cb-mono">Coinbase Sans, Inter, system-ui</span>
                  <span className="cb-mono">weight 400 · lh 1.5 · ls 0em</span>
                </div>
              </div>

              <div className="cb-type-card" data-design-system="typography.mono">
                <div
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontWeight: 400,
                    fontSize: '15px',
                    color: '#0A0B0D',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  BTC/USD 89,420.50 · 24H +2.48% · VOL $28,410,920.00 · 0x71C...9A4E
                </div>
                <div className="cb-type-meta">
                  <strong style={{ color: '#0A0B0D' }}>typography.mono</strong>
                  <span className="cb-mono">Coinbase Mono, JetBrains Mono</span>
                  <span className="cb-mono">weight 400 · tabular numerals</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RADII (5/5) & SPACING (10/10) */}
        <section className="cb-section">
          <div className="cb-container cb-two-col">
            <div data-design-system="rounded">
              <div className="cb-sec-head">
                <h2>Corner Radii</h2>
                <span className="cb-mono">5 tokens</span>
              </div>
              <div className="cb-radii-grid">
                <RadiusTile data-design-system="rounded.none" name="none" value="0px" note="Chart gridlines" />
                <RadiusTile data-design-system="rounded.sm" name="sm" value="6px" note="Badges & pills" />
                <RadiusTile data-design-system="rounded.md" name="md" value="12px" note="Buttons & cards" />
                <RadiusTile data-design-system="rounded.lg" name="lg" value="20px" note="Trade tickets" />
                <RadiusTile data-design-system="rounded.full" name="full" value="9999px" note="Asset medallions" />
              </div>
            </div>

            <div data-design-system="spacing">
              <div className="cb-sec-head">
                <h2>Spacing Scale</h2>
                <span className="cb-mono">10 tokens · 4px unit</span>
              </div>
              <div className="cb-spacing-box">
                <SpacingBar data-design-system="spacing.unit" name="unit" value="4" px={4} />
                <SpacingBar data-design-system="spacing.xs" name="xs" value="4px" px={4} />
                <SpacingBar data-design-system="spacing.sm" name="sm" value="8px" px={8} />
                <SpacingBar data-design-system="spacing.md" name="md" value="12px" px={12} />
                <SpacingBar data-design-system="spacing.lg" name="lg" value="16px" px={16} />
                <SpacingBar data-design-system="spacing.xl" name="xl" value="24px" px={24} />
                <SpacingBar data-design-system="spacing.2xl" name="2xl" value="32px" px={32} />
                <SpacingBar data-design-system="spacing.3xl" name="3xl" value="48px" px={48} />
                <SpacingBar data-design-system="spacing.4xl" name="4xl" value="64px" px={64} />
                <SpacingBar data-design-system="spacing.5xl" name="5xl" value="96px" px={96} />
              </div>
            </div>
          </div>
        </section>

        {/* COMPONENTS (2/2 FRONTMATTER) */}
        <section className="cb-section tinted" data-design-system="components">
          <div className="cb-container">
            <div className="cb-sec-head">
              <h2>Component Primitives</h2>
              <span className="cb-mono">Resolved DESIGN.md specs</span>
            </div>
            <div className="cb-comp-grid">
              <div className="cb-comp-card" data-design-system="components.button-primary">
                <strong style={{ fontWeight: 500 }}>components.button-primary</strong>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setOrdersPlaced((n) => n + 1)}
                    style={{
                      background: '#0052FF',
                      color: '#FFFFFF',
                      fontFamily: TOKENS.typography.body.fontFamily,
                      fontSize: '15px',
                      fontWeight: 500,
                      borderRadius: '9999px',
                      padding: '12px 24px',
                      border: 0,
                      cursor: 'pointer',
                    }}
                  >
                    Get started
                  </button>
                  <button
                    type="button"
                    onClick={() => setSide((s) => (s === 'Buy' ? 'Sell' : 'Buy'))}
                    style={{
                      background: '#0052FF',
                      color: '#FFFFFF',
                      height: 46,
                      padding: '0 22px',
                      borderRadius: '12px',
                      border: 0,
                      fontSize: '14px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    12px Banking CTA
                  </button>
                </div>
                <div className="cb-pills">
                  <span className="cb-pill">bg: #0052FF</span>
                  <span className="cb-pill">text: #FFFFFF</span>
                  <span className="cb-pill">rounded: 9999px</span>
                  <span className="cb-pill">padding: 12px</span>
                </div>
              </div>

              <div className="cb-comp-card" data-design-system="components.card">
                <strong style={{ fontWeight: 500 }}>components.card</strong>
                <div
                  style={{
                    background: '#F5F8FF',
                    color: '#0A0B0D',
                    borderRadius: '12px',
                    padding: '12px 16px',
                    border: '1px solid #DEE1E6',
                    display: 'grid',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontWeight: 500, fontSize: 14 }}>Recurring Buy</strong>
                    <span className="cb-mono" style={{ fontSize: 12, color: '#05B169' }}>Every Monday</span>
                  </div>
                  <div style={{ fontSize: 13, color: '#5B616E' }}>
                    Automate weekly purchases with zero manual timing decisions.
                  </div>
                </div>
                <div className="cb-pills">
                  <span className="cb-pill">bg: #F5F8FF</span>
                  <span className="cb-pill">text: #0A0B0D</span>
                  <span className="cb-pill">rounded: 12px</span>
                  <span className="cb-pill">padding: 12px</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="cb-footer">
          <span>Coinbase Design Reference · Inspired by public brand materials · Not affiliated</span>
          <span className="cb-mono">31 tokens · 1280px offline specimen</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
