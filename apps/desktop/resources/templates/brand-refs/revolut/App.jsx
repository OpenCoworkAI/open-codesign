const { useState } = React;

const TOKENS = {
  colors: {
    primary: '#0666EB',
    secondary: '#191C1F',
    background: '#FFFFFF',
    surface: '#F5F6F8',
    text: '#191C1F',
    muted: '#6E7178',
    border: '#E4E6EA',
    accent: '#0666EB',
    brandBlack: '#000000',
    successGreen: '#00C46A',
    errorRed: '#FF5050',
  },
  typography: {
    display: {
      fontFamily: 'Aeonik, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.05,
      letterSpacing: '-0.025em',
    },
    body: {
      fontFamily: 'Aeonik, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0em',
    },
    mono: {
      fontFamily: 'JetBrains Mono, ui-monospace, monospace',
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
  const vsInk = (l + 0.05) / (luminance('#191C1F') + 0.05);
  const light = vsWhite >= vsInk;
  const ratio = light ? vsWhite : vsInk;
  return {
    fg: light ? '#FFFFFF' : '#191C1F',
    label: `${ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'AA Lg'} ${ratio.toFixed(1)}:1`,
  };
}

const POCKETS = [
  { code: 'GBP', label: 'British Pound', symbol: '£', balance: 12480.5, rateNote: '£1 = €1.1740' },
  { code: 'EUR', label: 'Euro', symbol: '€', balance: 14652.1, rateNote: '€1 = £0.8518' },
  { code: 'USD', label: 'US Dollar', symbol: '$', balance: 15890.25, rateNote: '$1 = £0.7854' },
];

const TRANSACTIONS = [
  { id: 'tx-1', merchant: 'Salary Deposit', category: 'Income', dot: '#00C46A', time: 'Today, 09:12', amount: '+2,850.00', kind: 'credit' },
  { id: 'tx-2', merchant: 'Eurostar London', category: 'Transport', dot: '#0666EB', time: 'Today, 08:40', amount: '-148.00', kind: 'debit' },
  { id: 'tx-3', merchant: 'Monmouth Coffee', category: 'Dining', dot: '#191C1F', time: 'Yesterday', amount: '-11.40', kind: 'debit' },
  { id: 'tx-4', merchant: 'FX Auto-Convert', category: 'Exchange', dot: '#00C46A', time: 'Yesterday', amount: '+420.00', kind: 'credit' },
  { id: 'tx-5', merchant: 'Declined · Unrecognized', category: 'Security', dot: '#FF5050', time: 'Tue, 19:05', amount: '-89.99', kind: 'alert' },
];

function Swatch({ name, hex, role, ...rest }) {
  const c = contrastInfo(hex);
  const lightBorder = hex === '#FFFFFF' || hex === '#F5F6F8' || hex === '#E4E6EA';
  return (
    <div className="rv-swatch" {...rest}>
      <div
        className="rv-swatch-chip"
        style={{ background: hex, color: c.fg, borderBottom: lightBorder ? '1px solid #E4E6EA' : 'none' }}
      >
        <span className="rv-wcag">{c.label}</span>
      </div>
      <div className="rv-swatch-meta">
        <div className="rv-swatch-top">
          <strong>{name}</strong>
          <span className="rv-mono">{hex}</span>
        </div>
        <div className="rv-swatch-role">{role}</div>
      </div>
    </div>
  );
}

function RadiusTile({ name, value, note, ...rest }) {
  return (
    <div className="rv-radius-tile" {...rest}>
      <div className="rv-radius-box" style={{ borderRadius: value }} />
      <div className="rv-radius-meta">
        <strong>{name}</strong>
        <span className="rv-mono">{value}</span>
      </div>
      <span className="rv-radius-note">{note}</span>
    </div>
  );
}

function SpacingRow({ name, value, px, ...rest }) {
  const pct = Math.min(100, Math.max(4, Math.round((px / 96) * 100)));
  return (
    <div className="rv-spacing-row" {...rest}>
      <span className="rv-mono" style={{ fontWeight: 500, color: '#191C1F' }}>{name}</span>
      <span className="rv-mono" style={{ color: '#6E7178' }}>{value}</span>
      <div className="rv-spacing-track">
        <div className="rv-spacing-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function App() {
  const [pocketCode, setPocketCode] = useState('GBP');
  const [cardFrozen, setCardFrozen] = useState(false);
  const [txFilter, setTxFilter] = useState('All');
  const [topUpCount, setTopUpCount] = useState(0);

  const pocket = POCKETS.find((p) => p.code === pocketCode) || POCKETS[0];
  const liveBalance = pocket.balance + topUpCount * 250;
  const visibleTx = TRANSACTIONS.filter((tx) => {
    if (txFilter === 'Income') return tx.kind === 'credit';
    if (txFilter === 'Spend') return tx.kind !== 'credit';
    return true;
  });

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #FFFFFF; color: #191C1F; }
    .rv-page {
      min-height: 100vh;
      background: #FFFFFF;
      color: #191C1F;
      font-family: Aeonik, Inter, system-ui, sans-serif;
      font-weight: 400;
      line-height: 1.5;
      overflow-x: hidden;
    }
    .rv-canvas {
      width: 100%;
      max-width: 1280px;
      margin: 0 auto;
      background: #FFFFFF;
      overflow-x: hidden;
    }
    .rv-mono {
      font-family: JetBrains Mono, ui-monospace, monospace;
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }
    .rv-num { font-variant-numeric: tabular-nums; }

    /* Glossy Black Marketing Hero Band */
    .rv-hero {
      background: #000000;
      color: #FFFFFF;
      padding: 24px 48px 56px;
    }
    .rv-hero-inner {
      max-width: 1160px;
      margin: 0 auto;
    }
    .rv-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 40px;
    }
    .rv-brand {
      display: inline-flex;
      align-items: center;
      gap: 12px;
      font-size: 24px;
      font-weight: 500;
      letter-spacing: -0.03em;
      color: #FFFFFF;
    }
    .rv-brand-badge {
      font-size: 11px;
      font-family: JetBrains Mono, ui-monospace, monospace;
      padding: 4px 10px;
      border-radius: 9999px;
      background: #191C1F;
      color: rgba(255, 255, 255, 0.8);
    }
    .rv-nav {
      display: inline-flex;
      gap: 6px;
      background: #191C1F;
      padding: 5px;
      border-radius: 9999px;
    }
    .rv-nav button {
      border: 0;
      background: transparent;
      color: rgba(255, 255, 255, 0.78);
      font-family: Aeonik, Inter, system-ui, sans-serif;
      font-size: 13px;
      font-weight: 500;
      padding: 7px 16px;
      border-radius: 9999px;
      cursor: pointer;
    }
    .rv-nav button[aria-selected="true"] {
      background: #FFFFFF;
      color: #191C1F;
    }

    .rv-hero-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
      gap: 44px;
      align-items: center;
    }
    .rv-hero-h1 {
      margin: 0 0 18px;
      font-family: Aeonik, Inter, system-ui, sans-serif;
      font-size: 64px;
      font-weight: 500;
      line-height: 1.05;
      letter-spacing: -0.025em;
      color: #FFFFFF;
    }
    .rv-hero-sub {
      margin: 0 0 28px;
      font-size: 17px;
      line-height: 1.5;
      color: rgba(255, 255, 255, 0.72);
      max-width: 470px;
    }
    .rv-cta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      margin-bottom: 24px;
    }
    .rv-pill-primary {
      height: 52px;
      padding: 0 28px;
      border: 0;
      border-radius: 9999px;
      background: #0666EB;
      color: #FFFFFF;
      font-family: Aeonik, Inter, system-ui, sans-serif;
      font-size: 15px;
      font-weight: 500;
      cursor: pointer;
    }
    .rv-pill-white {
      height: 52px;
      padding: 0 24px;
      border: 0;
      border-radius: 9999px;
      background: #FFFFFF;
      color: #191C1F;
      font-family: Aeonik, Inter, system-ui, sans-serif;
      font-size: 15px;
      font-weight: 500;
      cursor: pointer;
    }

    /* Metal Card Specimen */
    .rv-metal-card {
      background: #191C1F;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 24px;
      padding: 20px 24px;
      max-width: 390px;
      display: grid;
      gap: 18px;
      box-shadow: 0 24px 48px rgba(0, 0, 0, 0.65);
    }

    /* Tilted iOS App Mockup (32px radius, soft elevation) */
    .rv-phone-wrap {
      display: flex;
      justify-content: center;
      perspective: 1100px;
    }
    .rv-phone {
      width: 100%;
      max-width: 410px;
      background: #F5F6F8;
      color: #191C1F;
      border-radius: 32px;
      padding: 22px 20px;
      border: 6px solid #191C1F;
      box-shadow: 0 36px 72px rgba(0, 0, 0, 0.72);
      transform: rotateY(-7deg) rotateX(2deg);
      display: grid;
      gap: 16px;
    }
    .rv-phone-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      color: #6E7178;
    }
    .rv-phone-balance-card {
      background: #FFFFFF;
      border-radius: 24px;
      padding: 18px 20px;
      box-shadow: 0 4px 16px rgba(25, 28, 31, 0.05);
      display: grid;
      gap: 12px;
    }
    .rv-phone-actions {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .rv-phone-action {
      border: 0;
      border-radius: 9999px;
      padding: 8px 10px;
      font-family: Aeonik, Inter, system-ui, sans-serif;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .rv-tx-card {
      background: #FFFFFF;
      border-radius: 24px;
      padding: 14px 16px;
      box-shadow: 0 4px 16px rgba(25, 28, 31, 0.05);
      display: grid;
      gap: 10px;
    }
    .rv-tx-filters {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .rv-tx-pills {
      display: inline-flex;
      gap: 4px;
      background: #F5F6F8;
      padding: 3px;
      border-radius: 9999px;
    }
    .rv-tx-pills button {
      border: 0;
      background: transparent;
      color: #6E7178;
      font-size: 11.5px;
      padding: 4px 10px;
      border-radius: 9999px;
      cursor: pointer;
    }
    .rv-tx-pills button.active {
      background: #191C1F;
      color: #FFFFFF;
    }
    .rv-tx-row {
      min-height: 52px;
      display: grid;
      grid-template-columns: 36px minmax(0, 1fr) auto;
      gap: 12px;
      align-items: center;
      padding: 4px 0;
      border-bottom: 1px solid #E4E6EA;
    }
    .rv-tx-row:last-child { border-bottom: 0; }
    .rv-tx-icon {
      width: 36px;
      height: 36px;
      border-radius: 9999px;
      background: #F5F6F8;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
    }

    /* Rounded Light Token Bands */
    .rv-section {
      padding: 48px 48px;
      background: #FFFFFF;
    }
    .rv-section.alt {
      background: #F5F6F8;
    }
    .rv-container {
      max-width: 1160px;
      margin: 0 auto;
    }
    .rv-sec-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 22px;
    }
    .rv-sec-head h2 {
      margin: 0;
      font-size: 30px;
      font-weight: 500;
      line-height: 1.08;
      letter-spacing: -0.025em;
      color: #191C1F;
    }
    .rv-sec-head span {
      font-size: 13px;
      color: #6E7178;
    }

    .rv-swatch-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 16px;
    }
    .rv-swatch {
      background: #FFFFFF;
      border: 1px solid #E4E6EA;
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 2px 10px rgba(25, 28, 31, 0.04);
    }
    .rv-swatch-chip {
      height: 78px;
      padding: 12px;
      display: flex;
      align-items: flex-end;
      justify-content: flex-end;
    }
    .rv-wcag {
      font-family: JetBrains Mono, ui-monospace, monospace;
      font-size: 10.5px;
      padding: 3px 8px;
      border-radius: 9999px;
      background: rgba(25, 28, 31, 0.16);
    }
    .rv-swatch-meta { padding: 14px 16px; }
    .rv-swatch-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      font-size: 13.5px;
    }
    .rv-swatch-top strong { font-weight: 500; }
    .rv-swatch-top .rv-mono { font-size: 11.5px; color: #6E7178; }
    .rv-swatch-role { font-size: 12px; color: #6E7178; margin-top: 3px; }

    .rv-type-grid { display: grid; gap: 16px; }
    .rv-type-card {
      background: #FFFFFF;
      border-radius: 24px;
      padding: 24px 28px;
      border: 1px solid #E4E6EA;
      display: grid;
      grid-template-columns: minmax(0, 1.5fr) minmax(240px, 0.7fr);
      gap: 20px;
      align-items: center;
    }
    .rv-type-meta {
      border-left: 1px solid #E4E6EA;
      padding-left: 18px;
      display: grid;
      gap: 4px;
      font-size: 12px;
      color: #6E7178;
    }

    .rv-two-col {
      display: grid;
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      gap: 24px;
      align-items: start;
    }
    .rv-radii-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
    }
    .rv-radius-tile {
      background: #F5F6F8;
      border-radius: 24px;
      padding: 16px;
      display: grid;
      gap: 8px;
      border: 1px solid #E4E6EA;
    }
    .rv-radius-box {
      height: 52px;
      background: #FFFFFF;
      border: 2px solid #191C1F;
    }
    .rv-radius-meta {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
    }
    .rv-radius-note { font-size: 11.5px; color: #6E7178; }

    .rv-spacing-box {
      background: #F5F6F8;
      border: 1px solid #E4E6EA;
      border-radius: 24px;
      padding: 18px 20px;
      display: grid;
      gap: 10px;
    }
    .rv-spacing-row {
      display: grid;
      grid-template-columns: 50px 50px minmax(0, 1fr);
      gap: 12px;
      align-items: center;
      font-size: 12px;
    }
    .rv-spacing-track {
      height: 10px;
      background: #FFFFFF;
      border-radius: 9999px;
      border: 1px solid #E4E6EA;
      overflow: hidden;
    }
    .rv-spacing-fill {
      height: 100%;
      background: #0666EB;
      border-radius: 9999px;
    }

    .rv-comp-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
    }
    .rv-comp-card {
      background: #FFFFFF;
      border-radius: 24px;
      padding: 22px 24px;
      border: 1px solid #E4E6EA;
      display: grid;
      gap: 14px;
    }
    .rv-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .rv-pill {
      font-family: JetBrains Mono, ui-monospace, monospace;
      font-size: 11px;
      padding: 4px 10px;
      border-radius: 9999px;
      background: #F5F6F8;
      color: #6E7178;
    }
    .rv-footer {
      background: #191C1F;
      color: rgba(255, 255, 255, 0.78);
      padding: 24px 48px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
    }
  `;

  return (
    <main className="rv-page">
      <style>{css}</style>
      <div className="rv-canvas" data-design-system-canvas>
        {/* DARK NEOBANK HERO + TILTED IPHONE MOCKUP */}
        <section className="rv-hero">
          <div className="rv-hero-inner">
            <header className="rv-topbar">
              <div className="rv-brand">
                <span>Revolut</span>
                <span className="rv-brand-badge">DESIGN SYSTEM</span>
              </div>

              <nav
                className="rv-nav"
                data-design-system="components.navigation"
                role="tablist"
                aria-label="Currency pockets"
              >
                {POCKETS.map((p) => (
                  <button
                    key={p.code}
                    type="button"
                    role="tab"
                    aria-selected={pocketCode === p.code}
                    onClick={() => setPocketCode(p.code)}
                  >
                    {p.code} {p.symbol}
                  </button>
                ))}
              </nav>

              <span className="rv-mono" style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)' }}>
                {pocket.rateNote}
              </span>
            </header>

            <div className="rv-hero-grid">
              <div>
                <h1 className="rv-hero-h1">Change the way you money.</h1>
                <p className="rv-hero-sub">
                  Aeonik medium display at ultra-tight tracking, tall pill CTAs, glossy black hero bands, and large rounded mobile product surfaces.
                </p>
                <div className="rv-cta-row">
                  <button
                    type="button"
                    className="rv-pill-primary"
                    data-design-system="components.button-primary"
                    data-design-system-role="primary-button"
                    onClick={() => setTopUpCount((n) => n + 1)}
                  >
                    Add {pocket.symbol}250 to {pocket.code}
                  </button>
                  <button
                    type="button"
                    className="rv-pill-white"
                    onClick={() => setCardFrozen((f) => !f)}
                  >
                    {cardFrozen ? 'Unfreeze Metal Card' : 'Freeze Metal Card'}
                  </button>
                </div>

                <div className="rv-metal-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 500, letterSpacing: '-0.02em' }}>Revolut Metal</span>
                    <span
                      className="rv-mono"
                      style={{
                        fontSize: 11.5,
                        padding: '3px 10px',
                        borderRadius: 9999,
                        background: cardFrozen ? 'rgba(255, 80, 80, 0.2)' : 'rgba(0, 196, 106, 0.2)',
                        color: cardFrozen ? '#FF5050' : '#00C46A',
                      }}
                    >
                      {cardFrozen ? 'FROZEN' : 'ACTIVE'}
                    </span>
                  </div>
                  <div className="rv-mono" style={{ fontSize: 15, letterSpacing: '0.12em', color: 'rgba(255,255,255,0.86)' }}>
                    4532 •••• •••• 8841
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'rgba(255,255,255,0.6)' }} role="status">
                    <span>Pocket: {pocket.label}</span>
                    <span className="rv-mono">Top-ups: {topUpCount}</span>
                  </div>
                </div>
              </div>

              <div className="rv-phone-wrap">
                <div className="rv-phone">
                  <div className="rv-phone-top">
                    <span className="rv-mono">09:41</span>
                    <span style={{ fontWeight: 500, color: '#191C1F' }}>{pocket.label}</span>
                    <span className="rv-mono">{pocket.code}</span>
                  </div>

                  <div className="rv-phone-balance-card">
                    <div>
                      <div style={{ fontSize: 12, color: '#6E7178' }}>Available balance</div>
                      <div
                        className="rv-num"
                        style={{
                          fontSize: 34,
                          fontWeight: 500,
                          lineHeight: 1.08,
                          letterSpacing: '-0.025em',
                          color: '#191C1F',
                          marginTop: 4,
                        }}
                      >
                        {pocket.symbol}
                        {liveBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    </div>
                    <div className="rv-phone-actions">
                      <button
                        type="button"
                        className="rv-phone-action"
                        style={{ background: '#0666EB', color: '#FFFFFF' }}
                        onClick={() => setTopUpCount((n) => n + 1)}
                      >
                        + Add
                      </button>
                      <button
                        type="button"
                        className="rv-phone-action"
                        style={{ background: '#F5F6F8', color: '#191C1F' }}
                        onClick={() => {
                          const idx = POCKETS.findIndex((p) => p.code === pocketCode);
                          setPocketCode(POCKETS[(idx + 1) % POCKETS.length].code);
                        }}
                      >
                        Exchange
                      </button>
                      <button
                        type="button"
                        className="rv-phone-action"
                        style={{
                          background: cardFrozen ? '#FF5050' : '#191C1F',
                          color: '#FFFFFF',
                        }}
                        onClick={() => setCardFrozen((f) => !f)}
                      >
                        {cardFrozen ? 'Unfreeze' : 'Freeze'}
                      </button>
                    </div>
                  </div>

                  <div className="rv-tx-card">
                    <div className="rv-tx-filters">
                      <strong style={{ fontSize: 14, fontWeight: 500 }}>Transactions</strong>
                      <div className="rv-tx-pills">
                        {['All', 'Income', 'Spend'].map((f) => (
                          <button
                            key={f}
                            type="button"
                            className={txFilter === f ? 'active' : ''}
                            onClick={() => setTxFilter(f)}
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      {visibleTx.map((tx) => (
                        <div className="rv-tx-row" key={tx.id}>
                          <div className="rv-tx-icon">
                            <span
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: 9999,
                                background: tx.dot,
                              }}
                            />
                          </div>
                          <div>
                            <div style={{ fontSize: 13.5, fontWeight: 500, color: '#191C1F' }}>{tx.merchant}</div>
                            <div style={{ fontSize: 11.5, color: '#6E7178' }}>
                              {tx.category} · {tx.time}
                            </div>
                          </div>
                          <div
                            className="rv-mono"
                            style={{
                              fontSize: 13.5,
                              fontWeight: 500,
                              color:
                                tx.kind === 'credit'
                                  ? '#00C46A'
                                  : tx.kind === 'alert'
                                    ? '#FF5050'
                                    : '#191C1F',
                            }}
                          >
                            {tx.amount.startsWith('+') ? `+${pocket.symbol}${tx.amount.slice(1)}` : `-${pocket.symbol}${tx.amount.slice(1)}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FULL COLOR SYSTEM (11/11 TOKENS) */}
        <section className="rv-section alt" data-design-system="colors">
          <div className="rv-container">
            <div className="rv-sec-head">
              <h2>Color Palette</h2>
              <span className="rv-mono">11 tokens · High-contrast dark hero + calm app surfaces</span>
            </div>
            <div className="rv-swatch-grid">
              <Swatch data-design-system="colors.primary" name="primary" hex="#0666EB" role="Revolut blue · in-app actions" />
              <Swatch data-design-system="colors.accent" name="accent" hex="#0666EB" role="Unified active blue" />
              <Swatch data-design-system="colors.brandBlack" name="brandBlack" hex="#000000" role="Glossy black hero bands" />
              <Swatch data-design-system="colors.secondary" name="secondary" hex="#191C1F" role="Near-black metal & pills" />
              <Swatch data-design-system="colors.text" name="text" hex="#191C1F" role="Primary light-mode ink" />
              <Swatch data-design-system="colors.background" name="background" hex="#FFFFFF" role="Card & light band base" />
              <Swatch data-design-system="colors.surface" name="surface" hex="#F5F6F8" role="Pale gray app canvas" />
              <Swatch data-design-system="colors.muted" name="muted" hex="#6E7178" role="Secondary timestamps" />
              <Swatch data-design-system="colors.border" name="border" hex="#E4E6EA" role="Subtle list hairlines" />
              <Swatch data-design-system="colors.successGreen" name="successGreen" hex="#00C46A" role="Incoming credits" />
              <Swatch data-design-system="colors.errorRed" name="errorRed" hex="#FF5050" role="Frozen & security alerts" />
            </div>
          </div>
        </section>

        {/* TYPOGRAPHY (3/3 TOKENS) */}
        <section className="rv-section" data-design-system="typography">
          <div className="rv-container">
            <div className="rv-sec-head">
              <h2>Typography</h2>
              <span className="rv-mono">3 roles · Aeonik 500 display · -0.025em tracking</span>
            </div>
            <div className="rv-type-grid">
              <div className="rv-type-card" data-design-system="typography.display">
                <div
                  style={{
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 500,
                    lineHeight: 1.05,
                    letterSpacing: '-0.025em',
                    fontSize: '42px',
                    color: '#191C1F',
                  }}
                >
                  One app, all things money.
                </div>
                <div className="rv-type-meta">
                  <strong style={{ color: '#191C1F' }}>typography.display</strong>
                  <span className="rv-mono">Aeonik, Inter, system-ui, sans-serif</span>
                  <span className="rv-mono">weight 500 · lh 1.05 · ls -0.025em</span>
                </div>
              </div>

              <div className="rv-type-card" data-design-system="typography.body">
                <div
                  style={{
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: 400,
                    lineHeight: 1.5,
                    letterSpacing: '0em',
                    fontSize: '16px',
                    color: '#6E7178',
                  }}
                >
                  Spend abroad in over 150 currencies with real-time notifications, instant card controls, and clean mobile-first list rows.
                </div>
                <div className="rv-type-meta">
                  <strong style={{ color: '#191C1F' }}>typography.body</strong>
                  <span className="rv-mono">Aeonik, Inter, system-ui, sans-serif</span>
                  <span className="rv-mono">weight 400 · lh 1.5 · ls 0em</span>
                </div>
              </div>

              <div className="rv-type-card" data-design-system="typography.mono">
                <div
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontWeight: 400,
                    fontSize: '15px',
                    color: '#191C1F',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  £12,480.50 · €14,652.10 · IBAN GB29 REVO 0099 7012 3456 78
                </div>
                <div className="rv-type-meta">
                  <strong style={{ color: '#191C1F' }}>typography.mono</strong>
                  <span className="rv-mono">JetBrains Mono, ui-monospace</span>
                  <span className="rv-mono">weight 400 · tabular balances</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RADII (6/6) & SPACING (10/10) */}
        <section className="rv-section alt">
          <div className="rv-container rv-two-col">
            <div data-design-system="rounded">
              <div className="rv-sec-head">
                <h2>Corner Radii</h2>
                <span className="rv-mono">6 tokens · Generously rounded</span>
              </div>
              <div className="rv-radii-grid">
                <RadiusTile data-design-system="rounded.none" name="none" value="0px" note="Full-bleed bands" />
                <RadiusTile data-design-system="rounded.sm" name="sm" value="8px" note="Compact chips" />
                <RadiusTile data-design-system="rounded.md" name="md" value="16px" note="App cards" />
                <RadiusTile data-design-system="rounded.lg" name="lg" value="24px" note="Metal & modals" />
                <RadiusTile data-design-system="rounded.xl" name="xl" value="32px" note="Phone frames" />
                <RadiusTile data-design-system="rounded.full" name="full" value="9999px" note="Pill CTAs" />
              </div>
            </div>

            <div data-design-system="spacing">
              <div className="rv-sec-head">
                <h2>Spacing Scale</h2>
                <span className="rv-mono">10 tokens · 4px grid</span>
              </div>
              <div className="rv-spacing-box">
                <SpacingRow data-design-system="spacing.unit" name="unit" value="4" px={4} />
                <SpacingRow data-design-system="spacing.xs" name="xs" value="4px" px={4} />
                <SpacingRow data-design-system="spacing.sm" name="sm" value="8px" px={8} />
                <SpacingRow data-design-system="spacing.md" name="md" value="12px" px={12} />
                <SpacingRow data-design-system="spacing.lg" name="lg" value="16px" px={16} />
                <SpacingRow data-design-system="spacing.xl" name="xl" value="24px" px={24} />
                <SpacingRow data-design-system="spacing.2xl" name="2xl" value="32px" px={32} />
                <SpacingRow data-design-system="spacing.3xl" name="3xl" value="48px" px={48} />
                <SpacingRow data-design-system="spacing.4xl" name="4xl" value="64px" px={64} />
                <SpacingRow data-design-system="spacing.5xl" name="5xl" value="96px" px={96} />
              </div>
            </div>
          </div>
        </section>

        {/* COMPONENTS (2/2 FRONTMATTER) */}
        <section className="rv-section" data-design-system="components">
          <div className="rv-container">
            <div className="rv-sec-head">
              <h2>Component Primitives</h2>
              <span className="rv-mono">Resolved DESIGN.md component tokens</span>
            </div>
            <div className="rv-comp-grid">
              <div className="rv-comp-card" data-design-system="components.button-primary">
                <strong style={{ fontWeight: 500 }}>components.button-primary</strong>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setTopUpCount((n) => n + 1)}
                    style={{
                      background: '#0666EB',
                      color: '#FFFFFF',
                      fontFamily: TOKENS.typography.body.fontFamily,
                      fontSize: '15px',
                      fontWeight: 500,
                      borderRadius: '9999px',
                      padding: '12px 26px',
                      border: 0,
                      cursor: 'pointer',
                    }}
                  >
                    Open free account
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardFrozen((f) => !f)}
                    style={{
                      background: '#191C1F',
                      color: '#FFFFFF',
                      borderRadius: '9999px',
                      padding: '12px 22px',
                      border: 0,
                      fontSize: '14px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Marketing black pill
                  </button>
                </div>
                <div className="rv-pills">
                  <span className="rv-pill">bg: #0666EB</span>
                  <span className="rv-pill">text: #FFFFFF</span>
                  <span className="rv-pill">rounded: 9999px</span>
                  <span className="rv-pill">padding: 12px</span>
                </div>
              </div>

              <div className="rv-comp-card" data-design-system="components.card">
                <strong style={{ fontWeight: 500 }}>components.card</strong>
                <div
                  style={{
                    background: '#F5F6F8',
                    color: '#191C1F',
                    borderRadius: '16px',
                    padding: '12px 16px',
                    display: 'grid',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontWeight: 500, fontSize: 14 }}>Savings Vault · 4.75% AER</strong>
                    <span className="rv-mono" style={{ fontSize: 12, color: '#00C46A' }}>Daily interest</span>
                  </div>
                  <div style={{ fontSize: 13, color: '#6E7178' }}>
                    Spare change rounds up automatically into your chosen currency pocket.
                  </div>
                </div>
                <div className="rv-pills">
                  <span className="rv-pill">bg: #F5F6F8</span>
                  <span className="rv-pill">text: #191C1F</span>
                  <span className="rv-pill">rounded: 16px</span>
                  <span className="rv-pill">padding: 12px</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="rv-footer">
          <span>Revolut Design Reference · Inspired by public brand materials · Not affiliated</span>
          <span className="rv-mono">32 tokens · 1280px offline specimen</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
