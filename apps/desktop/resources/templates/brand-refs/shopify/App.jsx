const { useState } = React;

const TOKENS = {
  colors: {
    primary: '#008060',
    secondary: '#1A1A1A',
    background: '#FFFFFF',
    surface: '#F6F6F7',
    text: '#1A1A1A',
    muted: '#6D7175',
    border: '#E1E3E5',
    accent: '#008060',
    marketingGreen: '#004C3F',
    warning: '#FFD79D',
    critical: '#FED3D1',
    highlight: '#FFEA8A',
  },
  typography: {
    display: {
      fontFamily: 'ABC Diatype, Inter Display, Inter, system-ui, sans-serif',
      fontWeight: 600,
      lineHeight: 1.05,
      letterSpacing: '-0.022em',
    },
    body: {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '-0.005em',
    },
    mono: {
      fontFamily: 'ui-monospace, SFMono-Regular, monospace',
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
  const vsInk = (l + 0.05) / (luminance('#1A1A1A') + 0.05);
  const light = vsWhite >= vsInk;
  const ratio = light ? vsWhite : vsInk;
  return {
    fg: light ? '#FFFFFF' : '#1A1A1A',
    label: `${ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'AA Lg'} ${ratio.toFixed(1)}:1`,
  };
}

const INITIAL_ORDERS = [
  { id: '#1048', sku: 'SKU-CER-01', customer: 'Hannah Sato', items: 3, total: 184.0, status: 'Unfulfilled', tone: 'warning' },
  { id: '#1047', sku: 'SKU-LIN-14', customer: 'Marcus Weber', items: 1, total: 96.0, status: 'Unfulfilled', tone: 'warning' },
  { id: '#1046', sku: 'SKU-BRS-09', customer: 'Claire Bennett', items: 4, total: 312.5, status: 'Fulfilled', tone: 'ok' },
  { id: '#1045', sku: 'SKU-WOO-22', customer: 'Devon Okafor', items: 2, total: 148.0, status: 'Attention', tone: 'critical' },
];

const BANNERS = [
  {
    key: 'warning',
    bg: '#FFD79D',
    title: '2 orders ready for same-day dispatch',
    body: 'Print shipping labels before 16:00 local cutoff to keep merchant SLA at 99.4%.',
  },
  {
    key: 'critical',
    bg: '#FED3D1',
    title: 'Address verification needed on order #1045',
    body: 'Postal code mismatch flagged by carrier before label purchase.',
  },
  {
    key: 'highlight',
    bg: '#FFEA8A',
    title: 'Low stock highlight: Ceramic Pour-Over (SKU-CER-01)',
    body: 'Only 6 units remaining across your Portland and Toronto fulfillment locations.',
  },
];

const ADMIN_VIEWS = ['Orders', 'Products', 'Analytics'];

function Swatch({ name, hex, role, ...rest }) {
  const c = contrastInfo(hex);
  const lightBorder = hex === '#FFFFFF' || hex === '#F6F6F7' || hex === '#E1E3E5';
  return (
    <div className="sh-swatch" {...rest}>
      <div
        className="sh-swatch-chip"
        style={{ background: hex, color: c.fg, borderBottom: lightBorder ? '1px solid #E1E3E5' : 'none' }}
      >
        <span className="sh-wcag">{c.label}</span>
      </div>
      <div className="sh-swatch-meta">
        <div className="sh-swatch-top">
          <strong>{name}</strong>
          <span className="sh-mono">{hex}</span>
        </div>
        <div className="sh-swatch-role">{role}</div>
      </div>
    </div>
  );
}

function RadiusTile({ name, value, note, ...rest }) {
  return (
    <div className="sh-radius-tile" {...rest}>
      <div className="sh-radius-box" style={{ borderRadius: value }} />
      <div className="sh-radius-meta">
        <strong>{name}</strong>
        <span className="sh-mono">{value}</span>
      </div>
      <span className="sh-radius-note">{note}</span>
    </div>
  );
}

function SpacingRow({ name, value, px, ...rest }) {
  const pct = Math.min(100, Math.max(4, Math.round((px / 96) * 100)));
  return (
    <div className="sh-spacing-row" {...rest}>
      <span className="sh-mono" style={{ fontWeight: 600, color: '#1A1A1A' }}>{name}</span>
      <span className="sh-mono" style={{ color: '#6D7175' }}>{value}</span>
      <div className="sh-spacing-track">
        <div className="sh-spacing-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function App() {
  const [adminView, setAdminView] = useState('Orders');
  const [orders, setOrders] = useState(INITIAL_ORDERS);
  const [statusFilter, setStatusFilter] = useState('All');
  const [bannerIndex, setBannerIndex] = useState(0);

  const activeBanner = BANNERS[bannerIndex];
  const unfulfilledCount = orders.filter((o) => o.status === 'Unfulfilled').length;
  const fulfilledCount = orders.filter((o) => o.status === 'Fulfilled').length;
  const visibleOrders = orders.filter((o) => statusFilter === 'All' || o.status === statusFilter);

  function handleFulfillNext() {
    setOrders((prev) => {
      const idx = prev.findIndex((o) => o.status === 'Unfulfilled');
      if (idx === -1) return INITIAL_ORDERS;
      return prev.map((o, i) => (i === idx ? { ...o, status: 'Fulfilled', tone: 'ok' } : o));
    });
  }

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #F6F6F7; color: #1A1A1A; }
    .sh-page {
      min-height: 100vh;
      background: #F6F6F7;
      color: #1A1A1A;
      font-family: Inter, system-ui, sans-serif;
      font-weight: 400;
      line-height: 1.5;
      letter-spacing: -0.005em;
      overflow-x: hidden;
    }
    .sh-canvas {
      width: 100%;
      max-width: 1280px;
      margin: 0 auto;
      background: #F6F6F7;
      overflow-x: hidden;
    }
    .sh-mono {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }
    .sh-num { font-variant-numeric: tabular-nums; }

    /* Forest Green Marketing Header Band */
    .sh-hero-band {
      background: #004C3F;
      color: #FFFFFF;
      padding: 24px 48px 40px;
    }
    .sh-container {
      max-width: 1180px;
      margin: 0 auto;
    }
    .sh-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 28px;
    }
    .sh-brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font-family: ABC Diatype, Inter Display, Inter, system-ui, sans-serif;
      font-size: 21px;
      font-weight: 600;
      letter-spacing: -0.022em;
      color: #FFFFFF;
    }
    .sh-brand-badge {
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, monospace;
      padding: 3px 10px;
      border-radius: 9999px;
      background: rgba(255, 255, 255, 0.14);
      color: #FFFFFF;
    }
    .sh-nav {
      display: inline-flex;
      gap: 6px;
      background: rgba(26, 26, 26, 0.25);
      padding: 4px;
      border-radius: 9999px;
    }
    .sh-nav button {
      border: 0;
      background: transparent;
      color: rgba(255, 255, 255, 0.86);
      font-family: Inter, system-ui, sans-serif;
      font-size: 13px;
      font-weight: 500;
      padding: 7px 16px;
      border-radius: 9999px;
      cursor: pointer;
    }
    .sh-nav button[aria-selected="true"] {
      background: #FFFFFF;
      color: #004C3F;
      font-weight: 600;
    }

    .sh-hero-row {
      display: grid;
      grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.7fr);
      gap: 32px;
      align-items: end;
    }
    .sh-hero-h1 {
      margin: 0 0 10px;
      font-family: ABC Diatype, Inter Display, Inter, system-ui, sans-serif;
      font-size: 48px;
      font-weight: 600;
      line-height: 1.05;
      letter-spacing: -0.022em;
      color: #FFFFFF;
    }
    .sh-hero-sub {
      margin: 0;
      font-size: 15.5px;
      color: rgba(255, 255, 255, 0.84);
      max-width: 560px;
    }
    .sh-hero-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      flex-wrap: wrap;
    }
    .sh-btn-primary {
      height: 40px;
      padding: 0 18px;
      border: 0;
      border-radius: 8px;
      background: #008060;
      color: #FFFFFF;
      font-family: Inter, system-ui, sans-serif;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      box-shadow: 0 1px 0 rgba(26, 26, 26, 0.22), inset 0 -1px 0 rgba(26, 26, 26, 0.18);
    }
    .sh-btn-white {
      height: 40px;
      padding: 0 16px;
      border: 1px solid #E1E3E5;
      border-radius: 8px;
      background: #FFFFFF;
      color: #1A1A1A;
      font-family: Inter, system-ui, sans-serif;
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
      box-shadow: 0 1px 0 rgba(26, 26, 26, 0.06);
    }

    /* Polaris Admin Shell */
    .sh-admin-band {
      padding: 28px 48px 40px;
      background: #F6F6F7;
      border-bottom: 1px solid #E1E3E5;
    }
    .sh-admin-grid {
      display: grid;
      grid-template-columns: 205px minmax(0, 1fr) 280px;
      gap: 20px;
      align-items: start;
    }
    .sh-polaris-nav {
      display: grid;
      gap: 4px;
    }
    .sh-polaris-nav-btn {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 9px 12px;
      border-radius: 8px;
      border: 0;
      background: transparent;
      color: #6D7175;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
    }
    .sh-polaris-nav-btn.active {
      background: #FFFFFF;
      color: #1A1A1A;
      box-shadow: 0 1px 0 rgba(26, 26, 26, 0.08);
    }
    .sh-polaris-card {
      background: #FFFFFF;
      border: 1px solid #E1E3E5;
      border-radius: 12px;
      box-shadow: 0 1px 0 rgba(26, 26, 26, 0.06), 0 2px 6px rgba(26, 26, 26, 0.03);
      overflow: hidden;
    }
    .sh-card-head {
      padding: 14px 18px;
      border-bottom: 1px solid #E1E3E5;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .sh-banner {
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 16px;
      border: 1px solid rgba(26, 26, 26, 0.14);
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
    }
    .sh-filter-row {
      display: inline-flex;
      gap: 6px;
    }
    .sh-filter-btn {
      border: 1px solid #E1E3E5;
      background: #FFFFFF;
      color: #6D7175;
      font-size: 12.5px;
      padding: 5px 11px;
      border-radius: 6px;
      cursor: pointer;
    }
    .sh-filter-btn.active {
      background: #F6F6F7;
      border-color: #008060;
      color: #008060;
      font-weight: 600;
    }
    .sh-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13.5px;
    }
    .sh-table th {
      text-align: left;
      padding: 10px 14px;
      font-size: 12px;
      font-weight: 500;
      color: #6D7175;
      background: #F6F6F7;
      border-bottom: 1px solid #E1E3E5;
    }
    .sh-table td {
      padding: 11px 14px;
      border-bottom: 1px solid #E1E3E5;
      color: #1A1A1A;
    }
    .sh-table tr:last-child td { border-bottom: 0; }
    .sh-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 9px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 500;
      color: #1A1A1A;
    }
    .sh-input {
      width: 100%;
      height: 36px;
      border: 1px solid #E1E3E5;
      border-radius: 6px;
      padding: 0 10px;
      font-family: Inter, system-ui, sans-serif;
      font-size: 13.5px;
      color: #1A1A1A;
      outline: none;
    }
    .sh-input:focus {
      border-color: #008060;
      box-shadow: 0 0 0 2px rgba(0, 128, 96, 0.22);
    }

    /* Token Atlas Sections */
    .sh-section {
      padding: 44px 48px;
      background: #FFFFFF;
      border-bottom: 1px solid #E1E3E5;
    }
    .sh-section.surface {
      background: #F6F6F7;
    }
    .sh-sec-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 20px;
    }
    .sh-sec-head h2 {
      margin: 0;
      font-family: ABC Diatype, Inter Display, Inter, system-ui, sans-serif;
      font-size: 26px;
      font-weight: 600;
      letter-spacing: -0.022em;
      color: #1A1A1A;
    }
    .sh-sec-head span { font-size: 13px; color: #6D7175; }

    .sh-swatch-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
    }
    .sh-swatch {
      background: #FFFFFF;
      border: 1px solid #E1E3E5;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 1px 0 rgba(26, 26, 26, 0.05);
    }
    .sh-swatch-chip {
      height: 74px;
      padding: 10px;
      display: flex;
      align-items: flex-end;
      justify-content: flex-end;
    }
    .sh-wcag {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 10.5px;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(26, 26, 26, 0.14);
    }
    .sh-swatch-meta { padding: 11px 12px; }
    .sh-swatch-top {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
    }
    .sh-swatch-top strong { font-weight: 600; }
    .sh-swatch-top .sh-mono { font-size: 11.5px; color: #6D7175; }
    .sh-swatch-role { font-size: 12px; color: #6D7175; margin-top: 3px; }

    .sh-type-grid { display: grid; gap: 14px; }
    .sh-type-card {
      background: #FFFFFF;
      border: 1px solid #E1E3E5;
      border-radius: 12px;
      padding: 20px 24px;
      display: grid;
      grid-template-columns: minmax(0, 1.5fr) minmax(240px, 0.7fr);
      gap: 20px;
      align-items: center;
      box-shadow: 0 1px 0 rgba(26, 26, 26, 0.05);
    }
    .sh-type-meta {
      border-left: 1px solid #E1E3E5;
      padding-left: 18px;
      display: grid;
      gap: 4px;
      font-size: 12px;
      color: #6D7175;
    }

    .sh-two-col {
      display: grid;
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      gap: 24px;
      align-items: start;
    }
    .sh-radii-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .sh-radius-tile {
      background: #FFFFFF;
      border: 1px solid #E1E3E5;
      border-radius: 12px;
      padding: 14px;
      display: grid;
      gap: 8px;
    }
    .sh-radius-box {
      height: 50px;
      background: #F6F6F7;
      border: 2px solid #008060;
    }
    .sh-radius-meta {
      display: flex;
      justify-content: space-between;
      font-size: 12.5px;
    }
    .sh-radius-note { font-size: 11.5px; color: #6D7175; }

    .sh-spacing-box {
      background: #FFFFFF;
      border: 1px solid #E1E3E5;
      border-radius: 12px;
      padding: 16px 18px;
      display: grid;
      gap: 9px;
    }
    .sh-spacing-row {
      display: grid;
      grid-template-columns: 52px 52px minmax(0, 1fr);
      gap: 12px;
      align-items: center;
      font-size: 12px;
    }
    .sh-spacing-track {
      height: 10px;
      background: #F6F6F7;
      border: 1px solid #E1E3E5;
      border-radius: 9999px;
      overflow: hidden;
    }
    .sh-spacing-fill {
      height: 100%;
      background: #008060;
      border-radius: 9999px;
    }

    .sh-comp-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
    }
    .sh-comp-card {
      background: #FFFFFF;
      border: 1px solid #E1E3E5;
      border-radius: 12px;
      padding: 20px;
      display: grid;
      gap: 14px;
      box-shadow: 0 1px 0 rgba(26, 26, 26, 0.05);
    }
    .sh-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .sh-pill {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 6px;
      background: #F6F6F7;
      border: 1px solid #E1E3E5;
      color: #6D7175;
    }
    .sh-footer {
      background: #1A1A1A;
      color: rgba(255, 255, 255, 0.8);
      padding: 24px 48px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
    }
  `;

  return (
    <main className="sh-page">
      <style>{css}</style>
      <div className="sh-canvas" data-design-system-canvas>
        {/* FOREST GREEN MERCHANT MASTHEAD */}
        <section className="sh-hero-band">
          <div className="sh-container">
            <header className="sh-topbar">
              <div className="sh-brand">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M5 7.5 7 4h10l2 3.5V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7.5Z" fill="#008060" />
                  <path d="M9.5 7.5a2.5 2.5 0 0 1 5 0" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
                  <path d="M10.4 13.5c0-.7.7-1.1 1.7-1.1.9 0 1.6.3 2 .7m-3.7 3.4c.5.4 1.2.6 2 .6 1.1 0 1.8-.5 1.8-1.3 0-1.5-3.7-.9-3.7-2.3" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
                <span>shopify</span>
                <span className="sh-brand-badge">POLARIS + BRAND</span>
              </div>

              <nav
                className="sh-nav"
                data-design-system="components.navigation"
                role="tablist"
                aria-label="Merchant admin views"
              >
                {ADMIN_VIEWS.map((view) => (
                  <button
                    key={view}
                    type="button"
                    role="tab"
                    aria-selected={adminView === view}
                    onClick={() => setAdminView(view)}
                  >
                    {view}
                  </button>
                ))}
              </nav>

              <span className="sh-mono" style={{ fontSize: 12, color: 'rgba(255,255,255,0.84)' }}>
                Store: Alder & Clay Co.
              </span>
            </header>

            <div className="sh-hero-row">
              <div>
                <h1 className="sh-hero-h1">Commerce built for every merchant.</h1>
                <p className="sh-hero-sub">
                  Forest-green brand authority paired with calm, dense Polaris admin surfaces, rounded-lg cards, and peach/salmon/lemon status banners.
                </p>
              </div>
              <div className="sh-hero-actions">
                <button
                  type="button"
                  className="sh-btn-primary"
                  data-design-system="components.button-primary"
                  data-design-system-role="primary-button"
                  onClick={handleFulfillNext}
                >
                  {unfulfilledCount > 0 ? `Fulfill next order (${unfulfilledCount})` : 'Reset demo orders'}
                </button>
                <button
                  type="button"
                  className="sh-btn-white"
                  onClick={() => setBannerIndex((i) => (i + 1) % BANNERS.length)}
                >
                  Cycle status banner
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* POLARIS MERCHANT ADMIN WORKSPACE */}
        <section className="sh-admin-band">
          <div className="sh-container sh-admin-grid">
            <aside className="sh-polaris-nav">
              {ADMIN_VIEWS.map((view) => (
                <button
                  key={view}
                  type="button"
                  className={`sh-polaris-nav-btn ${adminView === view ? 'active' : ''}`}
                  onClick={() => setAdminView(view)}
                >
                  <span>{view}</span>
                  <span className="sh-mono" style={{ fontSize: 12, color: '#6D7175' }}>
                    {view === 'Orders' ? orders.length : view === 'Products' ? 42 : '3.8%'}
                  </span>
                </button>
              ))}
              <div style={{ marginTop: 12, padding: '12px', background: '#FFFFFF', borderRadius: 12, border: '1px solid #E1E3E5' }}>
                <div style={{ fontSize: 12, color: '#6D7175' }}>Fulfilled today</div>
                <div className="sh-num" style={{ fontSize: 22, fontWeight: 600, color: '#008060', marginTop: 2 }}>
                  {fulfilledCount} / {orders.length}
                </div>
              </div>
            </aside>

            <div>
              <div className="sh-banner" style={{ background: activeBanner.bg }} role="status">
                <div>
                  <strong style={{ display: 'block', fontSize: 14, fontWeight: 600, color: '#1A1A1A' }}>
                    {activeBanner.title}
                  </strong>
                  <span style={{ fontSize: 13, color: '#1A1A1A' }}>{activeBanner.body}</span>
                </div>
                <button
                  type="button"
                  className="sh-btn-white"
                  style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                  onClick={() => setBannerIndex((i) => (i + 1) % BANNERS.length)}
                >
                  Next ({activeBanner.key})
                </button>
              </div>

              <div className="sh-polaris-card">
                <div className="sh-card-head">
                  <div>
                    <strong style={{ fontSize: 15, fontWeight: 600 }}>
                      {adminView} · Merchant Queue
                    </strong>
                    <div style={{ fontSize: 12.5, color: '#6D7175' }}>
                      Tabular prices, mono SKUs, 1px hairline + subtle Polaris lift
                    </div>
                  </div>
                  <div className="sh-filter-row">
                    {['All', 'Unfulfilled', 'Fulfilled', 'Attention'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`sh-filter-btn ${statusFilter === st ? 'active' : ''}`}
                        onClick={() => setStatusFilter(st)}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                <table className="sh-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>SKU</th>
                      <th>Customer</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleOrders.map((o) => {
                      const badgeBg =
                        o.tone === 'warning'
                          ? '#FFD79D'
                          : o.tone === 'critical'
                            ? '#FED3D1'
                            : 'rgba(0, 128, 96, 0.14)';
                      return (
                        <tr key={o.id}>
                          <td className="sh-mono" style={{ fontWeight: 600 }}>{o.id}</td>
                          <td className="sh-mono" style={{ fontSize: 12, color: '#6D7175' }}>{o.sku}</td>
                          <td>
                            {o.customer}{' '}
                            <span className="sh-mono" style={{ fontSize: 11.5, color: '#6D7175' }}>
                              ({o.items})
                            </span>
                          </td>
                          <td>
                            <span className="sh-badge" style={{ background: badgeBg }}>
                              {o.status}
                            </span>
                          </td>
                          <td className="sh-mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                            ${o.total.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <aside style={{ display: 'grid', gap: 14 }}>
              <div className="sh-polaris-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
                <strong style={{ fontSize: 14, fontWeight: 600 }}>Store Snapshot</strong>
                <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#6D7175' }}>Gross sales</span>
                    <strong className="sh-mono">$18,420.00</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#6D7175' }}>Conversion</span>
                    <strong className="sh-mono" style={{ color: '#008060' }}>3.84%</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#6D7175' }}>Avg. order</span>
                    <strong className="sh-mono">$185.12</strong>
                  </div>
                </div>
                <input
                  className="sh-input"
                  aria-label="Quick SKU lookup"
                  defaultValue="SKU-CER-01"
                  readOnly
                />
              </div>

              <div
                style={{
                  background: '#FFEA8A',
                  border: '1px solid rgba(26, 26, 26, 0.14)',
                  borderRadius: 12,
                  padding: 14,
                  fontSize: 12.5,
                }}
              >
                <strong style={{ display: 'block', marginBottom: 4 }}>Highlight notice</strong>
                Inventory sync active across 2 retail POS terminals and online storefront.
              </div>
            </aside>
          </div>
        </section>

        {/* COLOR PALETTE (12/12 TOKENS) */}
        <section className="sh-section" data-design-system="colors">
          <div className="sh-container">
            <div className="sh-sec-head">
              <h2>Color System</h2>
              <span className="sh-mono">12 tokens · Brand greens + Polaris monochrome + status tones</span>
            </div>
            <div className="sh-swatch-grid">
              <Swatch data-design-system="colors.primary" name="primary" hex="#008060" role="Shopify green · primary CTAs" />
              <Swatch data-design-system="colors.accent" name="accent" hex="#008060" role="Single admin accent" />
              <Swatch data-design-system="colors.marketingGreen" name="marketingGreen" hex="#004C3F" role="Forest-green hero bands" />
              <Swatch data-design-system="colors.secondary" name="secondary" hex="#1A1A1A" role="Near-black brand chrome" />
              <Swatch data-design-system="colors.text" name="text" hex="#1A1A1A" role="Primary ink (never #000)" />
              <Swatch data-design-system="colors.background" name="background" hex="#FFFFFF" role="Polaris card surface" />
              <Swatch data-design-system="colors.surface" name="surface" hex="#F6F6F7" role="Admin canvas & rail" />
              <Swatch data-design-system="colors.muted" name="muted" hex="#6D7175" role="Secondary labels & meta" />
              <Swatch data-design-system="colors.border" name="border" hex="#E1E3E5" role="1px hairline dividers" />
              <Swatch data-design-system="colors.warning" name="warning" hex="#FFD79D" role="Peach warning banner" />
              <Swatch data-design-system="colors.critical" name="critical" hex="#FED3D1" role="Salmon critical banner" />
              <Swatch data-design-system="colors.highlight" name="highlight" hex="#FFEA8A" role="Lemon highlight notice" />
            </div>
          </div>
        </section>

        {/* TYPOGRAPHY (3/3 TOKENS) */}
        <section className="sh-section surface" data-design-system="typography">
          <div className="sh-container">
            <div className="sh-sec-head">
              <h2>Typography</h2>
              <span className="sh-mono">3 roles · ABC Diatype 600 display · Inter Polaris UI</span>
            </div>
            <div className="sh-type-grid">
              <div className="sh-type-card" data-design-system="typography.display">
                <div
                  style={{
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 600,
                    lineHeight: 1.05,
                    letterSpacing: '-0.022em',
                    fontSize: '38px',
                    color: '#1A1A1A',
                  }}
                >
                  Making commerce better for everyone.
                </div>
                <div className="sh-type-meta">
                  <strong style={{ color: '#1A1A1A' }}>typography.display</strong>
                  <span className="sh-mono">ABC Diatype, Inter Display, Inter</span>
                  <span className="sh-mono">weight 600 · lh 1.05 · ls -0.022em</span>
                </div>
              </div>

              <div className="sh-type-card" data-design-system="typography.body">
                <div
                  style={{
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: 400,
                    lineHeight: 1.5,
                    letterSpacing: '-0.005em',
                    fontSize: '15px',
                    color: '#6D7175',
                  }}
                >
                  Polaris balances high information density with calm visual rhythm so merchants can process orders, stock counts, and payouts without fatigue.
                </div>
                <div className="sh-type-meta">
                  <strong style={{ color: '#1A1A1A' }}>typography.body</strong>
                  <span className="sh-mono">Inter, system-ui, sans-serif</span>
                  <span className="sh-mono">weight 400 · lh 1.5 · ls -0.005em</span>
                </div>
              </div>

              <div className="sh-type-card" data-design-system="typography.mono">
                <div
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontWeight: 400,
                    fontSize: '14px',
                    color: '#1A1A1A',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  ORDER #1048 · SKU-CER-01 · QTY 03 · $184.00 USD · INV-2026-091
                </div>
                <div className="sh-type-meta">
                  <strong style={{ color: '#1A1A1A' }}>typography.mono</strong>
                  <span className="sh-mono">ui-monospace, SFMono-Regular</span>
                  <span className="sh-mono">weight 400 · SKUs & IDs</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RADII (6/6) & SPACING (11/11) */}
        <section className="sh-section">
          <div className="sh-container sh-two-col">
            <div data-design-system="rounded">
              <div className="sh-sec-head">
                <h2>Corner Radii</h2>
                <span className="sh-mono">6 tokens</span>
              </div>
              <div className="sh-radii-grid">
                <RadiusTile data-design-system="rounded.none" name="none" value="0px" note="Table lines" />
                <RadiusTile data-design-system="rounded.sm" name="sm" value="4px" note="Small tags" />
                <RadiusTile data-design-system="rounded.md" name="md" value="8px" note="Admin buttons" />
                <RadiusTile data-design-system="rounded.lg" name="lg" value="12px" note="Polaris cards" />
                <RadiusTile data-design-system="rounded.xl" name="xl" value="16px" note="Marketing tiles" />
                <RadiusTile data-design-system="rounded.full" name="full" value="9999px" note="Pills & badges" />
              </div>
            </div>

            <div data-design-system="spacing">
              <div className="sh-sec-head">
                <h2>Spacing Scale</h2>
                <span className="sh-mono">11 tokens · 4px grid</span>
              </div>
              <div className="sh-spacing-box">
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

        {/* COMPONENTS (2/2 FRONTMATTER) */}
        <section className="sh-section surface" data-design-system="components">
          <div className="sh-container">
            <div className="sh-sec-head">
              <h2>Component Primitives</h2>
              <span className="sh-mono">Resolved DESIGN.md component tokens</span>
            </div>
            <div className="sh-comp-grid">
              <div className="sh-comp-card" data-design-system="components.button-primary">
                <strong style={{ fontWeight: 600 }}>components.button-primary</strong>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={handleFulfillNext}
                    style={{
                      background: '#008060',
                      color: '#FFFFFF',
                      fontFamily: TOKENS.typography.body.fontFamily,
                      fontSize: '14px',
                      fontWeight: 500,
                      borderRadius: '9999px',
                      padding: '12px 22px',
                      border: 0,
                      cursor: 'pointer',
                    }}
                  >
                    Start free trial
                  </button>
                  <button type="button" className="sh-btn-primary" onClick={handleFulfillNext}>
                    Polaris save
                  </button>
                </div>
                <div className="sh-pills">
                  <span className="sh-pill">bg: #008060</span>
                  <span className="sh-pill">text: #FFFFFF</span>
                  <span className="sh-pill">rounded: 9999px</span>
                  <span className="sh-pill">padding: 12px</span>
                </div>
              </div>

              <div className="sh-comp-card" data-design-system="components.card">
                <strong style={{ fontWeight: 600 }}>components.card</strong>
                <div
                  style={{
                    background: '#F6F6F7',
                    color: '#1A1A1A',
                    borderRadius: '8px',
                    padding: '12px 16px',
                    border: '1px solid #E1E3E5',
                    display: 'grid',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong style={{ fontWeight: 600, fontSize: 14 }}>Shipping Profile</strong>
                    <span className="sh-mono" style={{ fontSize: 12, color: '#008060' }}>Active</span>
                  </div>
                  <div style={{ fontSize: 13, color: '#6D7175' }}>
                    Calculated carrier rates enabled for domestic and cross-border parcels.
                  </div>
                </div>
                <div className="sh-pills">
                  <span className="sh-pill">bg: #F6F6F7</span>
                  <span className="sh-pill">text: #1A1A1A</span>
                  <span className="sh-pill">rounded: 8px</span>
                  <span className="sh-pill">padding: 12px</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="sh-footer">
          <span>Shopify Design Reference · Inspired by public brand materials · Not affiliated</span>
          <span className="sh-mono">34 tokens · 1280px offline specimen</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
