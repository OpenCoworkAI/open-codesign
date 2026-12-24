const { useState } = React;

const TOKENS = {
  colors: {
    primary: '#FF385C',
    secondary: '#222222',
    background: '#FFFFFF',
    surface: '#F7F7F7',
    text: '#222222',
    muted: '#717171',
    border: '#DDDDDD',
    accent: '#FF385C',
    gradientFrom: '#E61E4D',
    gradientTo: '#BD1E59',
    superhostRed: '#E31C5F',
  },
  typography: {
    display: {
      fontFamily: 'Cereal, Circular, Inter, system-ui, sans-serif',
      fontWeight: 700,
      lineHeight: 1.15,
      letterSpacing: '-0.02em',
    },
    body: {
      fontFamily: 'Cereal, Circular, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0em',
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
  const vsInk = (l + 0.05) / (luminance('#222222') + 0.05);
  const light = vsWhite >= vsInk;
  const ratio = light ? vsWhite : vsInk;
  return {
    fg: light ? '#FFFFFF' : '#222222',
    label: `${ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'AA Lg'} ${ratio.toFixed(1)}:1`,
  };
}

const CATEGORIES = ['All stays', 'Design', 'Cabins', 'Beachfront'];

const LISTINGS = [
  {
    id: 'kyoto-pavilion',
    title: 'Kyoto, Japan',
    subtitle: 'Cedar courtyard house · Hosted by Kenji',
    dates: 'Nov 12 – 17',
    nightly: 285,
    rating: '4.96',
    reviews: 128,
    category: 'Design',
    badge: 'Superhost',
    scene: 'courtyard',
  },
  {
    id: 'big-sur-cabin',
    title: 'Big Sur, California',
    subtitle: 'Redwood cliffside cabin · Ocean view',
    dates: 'Dec 3 – 8',
    nightly: 410,
    rating: '4.92',
    reviews: 84,
    category: 'Cabins',
    badge: 'Guest favorite',
    scene: 'cabin',
  },
  {
    id: 'amalfi-terrace',
    title: 'Positano, Italy',
    subtitle: 'Sunlit limestone terrace · Sea steps',
    dates: 'Oct 18 – 23',
    nightly: 340,
    rating: '4.98',
    reviews: 214,
    category: 'Beachfront',
    badge: 'Superhost',
    scene: 'coast',
  },
  {
    id: 'nordic-loft',
    title: 'Copenhagen, Denmark',
    subtitle: 'Minimalist canal loft · Architect home',
    dates: 'Nov 4 – 9',
    nightly: 230,
    rating: '4.89',
    reviews: 67,
    category: 'Design',
    badge: 'Guest favorite',
    scene: 'loft',
  },
];

function ArchitecturalScene({ scene }) {
  return (
    <svg width="100%" height="100%" viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="320" height="240" fill="#F7F7F7" />
      {scene === 'courtyard' && (
        <g>
          <rect x="0" y="0" width="320" height="145" fill="#DDDDDD" opacity="0.35" />
          <circle cx="256" cy="54" r="24" fill="#FF385C" opacity="0.22" />
          <path d="M40 120 L160 66 L280 120 Z" fill="#222222" />
          <rect x="64" y="120" width="192" height="84" fill="#FFFFFF" stroke="#DDDDDD" strokeWidth="2" />
          <rect x="92" y="142" width="46" height="62" fill="#F7F7F7" stroke="#222222" strokeWidth="2" />
          <rect x="164" y="142" width="66" height="42" fill="#F7F7F7" stroke="#222222" strokeWidth="2" />
          <line x1="197" y1="142" x2="197" y2="184" stroke="#222222" strokeWidth="1.5" />
          <rect x="0" y="204" width="320" height="36" fill="#DDDDDD" />
        </g>
      )}
      {scene === 'cabin' && (
        <g>
          <path d="M0 170 Q90 105 180 155 T320 130 L320 240 L0 240 Z" fill="#DDDDDD" />
          <path d="M96 196 L160 68 L224 196 Z" fill="#222222" />
          <path d="M126 196 L160 122 L194 196 Z" fill="#FFFFFF" />
          <line x1="160" y1="122" x2="160" y2="196" stroke="#222222" strokeWidth="2" />
          <circle cx="72" cy="56" r="18" fill="#E31C5F" opacity="0.2" />
          <rect x="0" y="196" width="320" height="44" fill="#717171" opacity="0.25" />
        </g>
      )}
      {scene === 'coast' && (
        <g>
          <rect x="0" y="158" width="320" height="82" fill="#DDDDDD" />
          <path d="M0 176 Q80 162 160 176 T320 176" fill="none" stroke="#FFFFFF" strokeWidth="3" />
          <path d="M0 198 Q80 184 160 198 T320 198" fill="none" stroke="#FFFFFF" strokeWidth="2.5" />
          <rect x="52" y="88" width="120" height="72" rx="8" fill="#FFFFFF" stroke="#222222" strokeWidth="2" />
          <path d="M84 160 v-30 a28 28 0 0 1 56 0 v30" fill="#F7F7F7" stroke="#222222" strokeWidth="2" />
          <circle cx="242" cy="68" r="26" fill="#FF385C" opacity="0.26" />
        </g>
      )}
      {scene === 'loft' && (
        <g>
          <rect x="44" y="44" width="232" height="156" rx="12" fill="#FFFFFF" stroke="#DDDDDD" strokeWidth="2" />
          <rect x="66" y="66" width="106" height="112" rx="6" fill="#F7F7F7" stroke="#222222" strokeWidth="2" />
          <line x1="119" y1="66" x2="119" y2="178" stroke="#222222" strokeWidth="1.5" />
          <line x1="66" y1="122" x2="172" y2="122" stroke="#222222" strokeWidth="1.5" />
          <rect x="192" y="114" width="62" height="64" rx="8" fill="#222222" />
          <circle cx="223" cy="84" r="14" fill="#FF385C" opacity="0.32" />
        </g>
      )}
    </svg>
  );
}

function Swatch({ name, hex, role, ...rest }) {
  const c = contrastInfo(hex);
  const lightBorder = hex === '#FFFFFF' || hex === '#F7F7F7' || hex === '#DDDDDD';
  return (
    <div className="ab-swatch" {...rest}>
      <div
        className="ab-swatch-chip"
        style={{ background: hex, color: c.fg, borderBottom: lightBorder ? '1px solid #DDDDDD' : 'none' }}
      >
        <span className="ab-wcag">{c.label}</span>
      </div>
      <div className="ab-swatch-meta">
        <div className="ab-swatch-top">
          <strong>{name}</strong>
          <span className="ab-mono">{hex}</span>
        </div>
        <div className="ab-swatch-role">{role}</div>
      </div>
    </div>
  );
}

function RadiusTile({ name, value, note, ...rest }) {
  return (
    <div className="ab-radius-tile" {...rest}>
      <div className="ab-radius-box" style={{ borderRadius: value }} />
      <div className="ab-radius-meta">
        <strong>{name}</strong>
        <span className="ab-mono">{value}</span>
      </div>
      <span className="ab-radius-note">{note}</span>
    </div>
  );
}

function SpacingRow({ name, value, px, ...rest }) {
  const pct = Math.min(100, Math.max(4, Math.round((px / 96) * 100)));
  return (
    <div className="ab-spacing-row" {...rest}>
      <span className="ab-mono" style={{ fontWeight: 600, color: '#222222' }}>{name}</span>
      <span className="ab-mono" style={{ color: '#717171' }}>{value}</span>
      <div className="ab-spacing-track">
        <div className="ab-spacing-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function App() {
  const [category, setCategory] = useState('All stays');
  const [savedIds, setSavedIds] = useState(['kyoto-pavilion']);
  const [showTotal, setShowTotal] = useState(false);
  const [searchClicks, setSearchClicks] = useState(0);

  const visibleListings = LISTINGS.filter(
    (item) => category === 'All stays' || item.category === category,
  );

  function toggleWishlist(id) {
    setSavedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #FFFFFF; color: #222222; }
    .ab-page {
      min-height: 100vh;
      background: #FFFFFF;
      color: #222222;
      font-family: Cereal, Circular, Inter, system-ui, sans-serif;
      font-weight: 400;
      line-height: 1.5;
      overflow-x: hidden;
    }
    .ab-canvas {
      width: 100%;
      max-width: 1280px;
      margin: 0 auto;
      background: #FFFFFF;
      overflow-x: hidden;
    }
    .ab-mono {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }
    .ab-num { font-variant-numeric: tabular-nums; }

    /* Iconic Pill Search Header */
    .ab-header {
      padding: 18px 48px;
      border-bottom: 1px solid #DDDDDD;
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: 24px;
      background: #FFFFFF;
    }
    .ab-brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: #FF385C;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.025em;
    }
    .ab-search-pill {
      margin: 0 auto;
      width: 100%;
      max-width: 640px;
      background: #FFFFFF;
      border: 1px solid #DDDDDD;
      border-radius: 9999px;
      padding: 6px 6px 6px 22px;
      display: grid;
      grid-template-columns: 1.2fr 0.9fr 0.9fr 0.8fr auto;
      align-items: center;
      box-shadow: 0 3px 12px rgba(34, 34, 34, 0.08);
    }
    .ab-search-seg {
      padding-right: 12px;
      border-right: 1px solid #DDDDDD;
      margin-right: 12px;
      min-width: 0;
    }
    .ab-search-seg.last {
      border-right: 0;
      margin-right: 8px;
    }
    .ab-search-lbl {
      font-size: 11px;
      font-weight: 700;
      color: #222222;
      line-height: 1.2;
    }
    .ab-search-val {
      font-size: 12.5px;
      color: #717171;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ab-search-cta {
      height: 44px;
      padding: 0 18px;
      border: 0;
      border-radius: 9999px;
      background: linear-gradient(90deg, #E61E4D 0%, #BD1E59 100%);
      color: #FFFFFF;
      font-family: Cereal, Circular, Inter, system-ui, sans-serif;
      font-size: 14px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
    }
    .ab-wishlist-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border: 1px solid #DDDDDD;
      border-radius: 9999px;
      background: #FFFFFF;
      font-size: 13px;
      font-weight: 600;
      color: #222222;
    }

    /* Category Filter Bar + Total Toggle */
    .ab-catbar {
      padding: 16px 48px 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      border-bottom: 1px solid #F7F7F7;
    }
    .ab-nav {
      display: inline-flex;
      gap: 24px;
      align-items: center;
    }
    .ab-nav button {
      border: 0;
      border-bottom: 2px solid transparent;
      background: transparent;
      color: #717171;
      font-family: Cereal, Circular, Inter, system-ui, sans-serif;
      font-size: 13.5px;
      font-weight: 600;
      padding: 8px 2px 10px;
      cursor: pointer;
    }
    .ab-nav button[aria-selected="true"] {
      color: #222222;
      border-bottom-color: #222222;
    }
    .ab-toggle-chip {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 12px;
      border: 1px solid #DDDDDD;
      background: #FFFFFF;
      font-size: 13px;
      color: #222222;
      cursor: pointer;
    }
    .ab-switch {
      width: 34px;
      height: 20px;
      border-radius: 9999px;
      background: #DDDDDD;
      padding: 2px;
      display: inline-flex;
      align-items: center;
      transition: background 140ms ease;
    }
    .ab-switch.on {
      background: #222222;
      justify-content: flex-end;
    }
    .ab-switch-knob {
      width: 16px;
      height: 16px;
      border-radius: 9999px;
      background: #FFFFFF;
    }

    /* Above-the-Fold 4-Up Borderless Listing Grid */
    .ab-hero-section {
      padding: 24px 48px 44px;
      border-bottom: 1px solid #DDDDDD;
    }
    .ab-hero-intro {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 20px;
      margin-bottom: 24px;
    }
    .ab-hero-h1 {
      margin: 0;
      font-size: 40px;
      font-weight: 700;
      line-height: 1.15;
      letter-spacing: -0.02em;
      color: #222222;
    }
    .ab-listing-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 24px;
    }
    .ab-listing-card {
      border: 0;
      background: transparent;
      display: grid;
      gap: 10px;
    }
    .ab-listing-media {
      position: relative;
      aspect-ratio: 4 / 3;
      border-radius: 16px;
      overflow: hidden;
      background: #F7F7F7;
      transition: box-shadow 160ms ease, transform 160ms ease;
    }
    .ab-listing-card:hover .ab-listing-media {
      box-shadow: 0 10px 24px rgba(34, 34, 34, 0.12);
      transform: translateY(-2px);
    }
    .ab-host-badge {
      position: absolute;
      top: 12px;
      left: 12px;
      background: #FFFFFF;
      color: #222222;
      font-size: 11.5px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 9999px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 2px 6px rgba(34, 34, 34, 0.14);
    }
    .ab-heart-btn {
      position: absolute;
      top: 10px;
      right: 10px;
      width: 34px;
      height: 34px;
      border-radius: 9999px;
      border: 0;
      background: rgba(255, 255, 255, 0.88);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .ab-listing-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      font-size: 15px;
    }
    .ab-rating {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 13.5px;
      color: #222222;
    }

    /* Token Sections */
    .ab-section {
      padding: 44px 48px;
      background: #FFFFFF;
      border-bottom: 1px solid #DDDDDD;
    }
    .ab-section.surface {
      background: #F7F7F7;
    }
    .ab-container {
      max-width: 1184px;
      margin: 0 auto;
    }
    .ab-sec-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 20px;
    }
    .ab-sec-head h2 {
      margin: 0;
      font-size: 26px;
      font-weight: 700;
      line-height: 1.15;
      letter-spacing: -0.02em;
      color: #222222;
    }
    .ab-sec-head span { font-size: 13px; color: #717171; }

    .ab-swatch-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 16px;
    }
    .ab-swatch {
      background: #FFFFFF;
      border: 1px solid #DDDDDD;
      border-radius: 12px;
      overflow: hidden;
    }
    .ab-swatch-chip {
      height: 76px;
      padding: 10px;
      display: flex;
      align-items: flex-end;
      justify-content: flex-end;
    }
    .ab-wcag {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 10.5px;
      padding: 2px 6px;
      border-radius: 6px;
      background: rgba(34, 34, 34, 0.16);
    }
    .ab-swatch-meta { padding: 12px; }
    .ab-swatch-top {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
    }
    .ab-swatch-top strong { font-weight: 700; }
    .ab-swatch-top .ab-mono { font-size: 11.5px; color: #717171; }
    .ab-swatch-role { font-size: 12px; color: #717171; margin-top: 3px; }

    .ab-type-grid { display: grid; gap: 14px; }
    .ab-type-card {
      background: #FFFFFF;
      border: 1px solid #DDDDDD;
      border-radius: 12px;
      padding: 22px 24px;
      display: grid;
      grid-template-columns: minmax(0, 1.5fr) minmax(240px, 0.7fr);
      gap: 20px;
      align-items: center;
    }
    .ab-type-meta {
      border-left: 1px solid #DDDDDD;
      padding-left: 18px;
      display: grid;
      gap: 4px;
      font-size: 12px;
      color: #717171;
    }

    .ab-two-col {
      display: grid;
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      gap: 24px;
      align-items: start;
    }
    .ab-radii-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .ab-radius-tile {
      background: #FFFFFF;
      border: 1px solid #DDDDDD;
      border-radius: 12px;
      padding: 14px;
      display: grid;
      gap: 8px;
    }
    .ab-radius-box {
      height: 50px;
      background: #F7F7F7;
      border: 2px solid #FF385C;
    }
    .ab-radius-meta {
      display: flex;
      justify-content: space-between;
      font-size: 12.5px;
    }
    .ab-radius-note { font-size: 11.5px; color: #717171; }

    .ab-spacing-box {
      background: #FFFFFF;
      border: 1px solid #DDDDDD;
      border-radius: 12px;
      padding: 16px 18px;
      display: grid;
      gap: 10px;
    }
    .ab-spacing-row {
      display: grid;
      grid-template-columns: 50px 50px minmax(0, 1fr);
      gap: 12px;
      align-items: center;
      font-size: 12px;
    }
    .ab-spacing-track {
      height: 10px;
      background: #F7F7F7;
      border: 1px solid #DDDDDD;
      border-radius: 9999px;
      overflow: hidden;
    }
    .ab-spacing-fill {
      height: 100%;
      background: #FF385C;
      border-radius: 9999px;
    }

    .ab-comp-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
    }
    .ab-comp-card {
      background: #FFFFFF;
      border: 1px solid #DDDDDD;
      border-radius: 16px;
      padding: 20px;
      display: grid;
      gap: 14px;
    }
    .ab-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .ab-pill {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 9999px;
      background: #F7F7F7;
      border: 1px solid #DDDDDD;
      color: #717171;
    }
    .ab-footer {
      background: #F7F7F7;
      color: #717171;
      padding: 24px 48px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
    }
  `;

  return (
    <main className="ab-page">
      <style>{css}</style>
      <div className="ab-canvas" data-design-system-canvas>
        {/* ICONIC PILL SEARCH HEADER */}
        <header className="ab-header">
          <div className="ab-brand">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <path
                d="M14 4.2c-2.6 0-5.4 6.5-7.4 11.4-1.3 3.2.6 6.8 3.9 6.8 1.9 0 3.1-1.1 3.5-2.1.4 1 1.6 2.1 3.5 2.1 3.3 0 5.2-3.6 3.9-6.8C19.4 10.7 16.6 4.2 14 4.2Z"
                stroke="#FF385C"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <circle cx="14" cy="14.6" r="2.2" stroke="#FF385C" strokeWidth="2" />
            </svg>
            <span>airbnb</span>
          </div>

          <div className="ab-search-pill">
            <div className="ab-search-seg">
              <div className="ab-search-lbl">Where</div>
              <div className="ab-search-val">{category === 'All stays' ? 'Anywhere' : category}</div>
            </div>
            <div className="ab-search-seg">
              <div className="ab-search-lbl">Check in</div>
              <div className="ab-search-val">Nov 12</div>
            </div>
            <div className="ab-search-seg">
              <div className="ab-search-lbl">Check out</div>
              <div className="ab-search-val">Nov 17</div>
            </div>
            <div className="ab-search-seg last">
              <div className="ab-search-lbl">Who</div>
              <div className="ab-search-val">2 guests</div>
            </div>
            <button
              type="button"
              className="ab-search-cta"
              data-design-system="components.button-primary"
              data-design-system-role="primary-button"
              onClick={() => setSearchClicks((n) => n + 1)}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="7" cy="7" r="5" stroke="#FFFFFF" strokeWidth="2" />
                <path d="M11 11l3.5 3.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <span>{searchClicks > 0 ? `${visibleListings.length} stays` : 'Search'}</span>
            </button>
          </div>

          <div className="ab-wishlist-pill" role="status">
            <svg width="15" height="15" viewBox="0 0 20 20" fill="#FF385C" aria-hidden="true">
              <path d="M10 17.4 8.7 16.2C4.2 12.1 1.5 9.6 1.5 6.5 1.5 4 3.4 2 5.9 2c1.4 0 2.8.7 3.6 1.7h1c.8-1 2.2-1.7 3.6-1.7 2.5 0 4.4 2 4.4 4.5 0 3.1-2.7 5.6-7.2 9.7L10 17.4Z" />
            </svg>
            <span className="ab-num">{savedIds.length} saved</span>
          </div>
        </header>

        {/* CATEGORY STRIP + TOTAL PRICE SWITCH */}
        <div className="ab-catbar">
          <nav
            className="ab-nav"
            data-design-system="components.navigation"
            role="tablist"
            aria-label="Stay categories"
          >
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={category === cat}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </nav>

          <button
            type="button"
            className="ab-toggle-chip"
            onClick={() => setShowTotal((v) => !v)}
          >
            <span>Display total for 5 nights</span>
            <span className={`ab-switch ${showTotal ? 'on' : ''}`}>
              <span className="ab-switch-knob" />
            </span>
          </button>
        </div>

        {/* BORDERLESS 4-UP LISTING GRID */}
        <section className="ab-hero-section">
          <div className="ab-container">
            <div className="ab-hero-intro">
              <div>
                <h1 className="ab-hero-h1">Warm spaces, crafted for belonging.</h1>
                <div style={{ fontSize: 15, color: '#717171', marginTop: 4 }}>
                  Cereal humanist display, rounded 4:3 cards, black star ratings, and Rausch coral reserved for decisive actions and wishlists.
                </div>
              </div>
              <div className="ab-mono" style={{ fontSize: 12.5, color: '#717171' }}>
                {visibleListings.length} homes · {searchClicks > 0 ? `Search #${searchClicks}` : 'Live specimen'}
              </div>
            </div>

            <div className="ab-listing-grid">
              {visibleListings.map((item) => {
                const isSaved = savedIds.includes(item.id);
                const priceVal = showTotal ? item.nightly * 5 : item.nightly;
                return (
                  <article className="ab-listing-card" key={item.id}>
                    <div className="ab-listing-media">
                      <ArchitecturalScene scene={item.scene} />
                      <span className="ab-host-badge">
                        {item.badge === 'Superhost' && (
                          <span style={{ width: 7, height: 7, borderRadius: 9999, background: '#E31C5F' }} />
                        )}
                        {item.badge}
                      </span>
                      <button
                        type="button"
                        className="ab-heart-btn"
                        aria-label={isSaved ? `Remove ${item.title} from wishlist` : `Save ${item.title} to wishlist`}
                        onClick={() => toggleWishlist(item.id)}
                      >
                        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
                          <path
                            d="M10 17.2 8.7 16C4.4 12.1 1.8 9.7 1.8 6.7 1.8 4.3 3.7 2.4 6.1 2.4c1.4 0 2.7.7 3.5 1.7h.8c.8-1 2.1-1.7 3.5-1.7 2.4 0 4.3 1.9 4.3 4.3 0 3-2.6 5.4-6.9 9.3L10 17.2Z"
                            fill={isSaved ? '#FF385C' : 'none'}
                            stroke={isSaved ? '#FF385C' : '#222222'}
                            strokeWidth="1.8"
                          />
                        </svg>
                      </button>
                    </div>

                    <div>
                      <div className="ab-listing-top">
                        <strong style={{ fontWeight: 700, color: '#222222' }}>{item.title}</strong>
                        <span className="ab-rating ab-num">
                          <svg width="12" height="12" viewBox="0 0 16 16" fill="#222222" aria-hidden="true">
                            <path d="M8 1.2l2.1 4.3 4.7.7-3.4 3.3.8 4.7L8 12l-4.2 2.2.8-4.7-3.4-3.3 4.7-.7L8 1.2Z" />
                          </svg>
                          <span>{item.rating}</span>
                          <span style={{ color: '#717171' }}>({item.reviews})</span>
                        </span>
                      </div>
                      <div style={{ fontSize: 13.5, color: '#717171' }}>{item.subtitle}</div>
                      <div style={{ fontSize: 13, color: '#717171' }}>{item.dates}</div>
                      <div style={{ marginTop: 4, fontSize: 14.5 }}>
                        <strong className="ab-num" style={{ fontWeight: 700 }}>
                          ${priceVal.toLocaleString('en-US')}
                        </strong>{' '}
                        <span style={{ color: '#717171' }}>
                          {showTotal ? 'total before taxes' : 'night'}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* FULL COLOR SYSTEM (11/11 TOKENS) */}
        <section className="ab-section surface" data-design-system="colors">
          <div className="ab-container">
            <div className="ab-sec-head">
              <h2>Color Palette</h2>
              <span className="ab-mono">11 tokens · Rausch coral + warm neutral foundations</span>
            </div>
            <div className="ab-swatch-grid">
              <Swatch data-design-system="colors.primary" name="primary" hex="#FF385C" role="Rausch coral · hearts & CTAs" />
              <Swatch data-design-system="colors.accent" name="accent" hex="#FF385C" role="Sole brand accent color" />
              <Swatch data-design-system="colors.gradientFrom" name="gradientFrom" hex="#E61E4D" role="Hero CTA gradient start" />
              <Swatch data-design-system="colors.gradientTo" name="gradientTo" hex="#BD1E59" role="Hero CTA gradient end" />
              <Swatch data-design-system="colors.superhostRed" name="superhostRed" hex="#E31C5F" role="Superhost distinction" />
              <Swatch data-design-system="colors.secondary" name="secondary" hex="#222222" role="Warm near-black chrome" />
              <Swatch data-design-system="colors.text" name="text" hex="#222222" role="Primary copy & stars" />
              <Swatch data-design-system="colors.background" name="background" hex="#FFFFFF" role="Pure light canvas" />
              <Swatch data-design-system="colors.surface" name="surface" hex="#F7F7F7" role="Section bands & skeletons" />
              <Swatch data-design-system="colors.muted" name="muted" hex="#717171" role="Dates, meta & captions" />
              <Swatch data-design-system="colors.border" name="border" hex="#DDDDDD" role="Search bar & hairlines" />
            </div>
          </div>
        </section>

        {/* TYPOGRAPHY (3/3 TOKENS) */}
        <section className="ab-section" data-design-system="typography">
          <div className="ab-container">
            <div className="ab-sec-head">
              <h2>Typography</h2>
              <span className="ab-mono">3 roles · Cereal 700 humanist headings · Tabular pricing</span>
            </div>
            <div className="ab-type-grid">
              <div className="ab-type-card" data-design-system="typography.display">
                <div
                  style={{
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 700,
                    lineHeight: 1.15,
                    letterSpacing: '-0.02em',
                    fontSize: '38px',
                    color: '#222222',
                  }}
                >
                  Belong anywhere, feel at home everywhere.
                </div>
                <div className="ab-type-meta">
                  <strong style={{ color: '#222222' }}>typography.display</strong>
                  <span className="ab-mono">Cereal, Circular, Inter, system-ui</span>
                  <span className="ab-mono">weight 700 · lh 1.15 · ls -0.02em</span>
                </div>
              </div>

              <div className="ab-type-card" data-design-system="typography.body">
                <div
                  style={{
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: 400,
                    lineHeight: 1.5,
                    letterSpacing: '0em',
                    fontSize: '16px',
                    color: '#717171',
                  }}
                >
                  Rounded humanist letterforms pair cleanly with warm photography grids, generous whitespace, and clear scannable stay details.
                </div>
                <div className="ab-type-meta">
                  <strong style={{ color: '#222222' }}>typography.body</strong>
                  <span className="ab-mono">Cereal, Circular, Inter, system-ui</span>
                  <span className="ab-mono">weight 400 · lh 1.5 · ls 0em</span>
                </div>
              </div>

              <div className="ab-type-card" data-design-system="typography.mono">
                <div
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontWeight: 400,
                    fontSize: '14.5px',
                    color: '#222222',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  $285 / night · 5 nights $1,425 · ★ 4.96 (128) · RES-HM94K2
                </div>
                <div className="ab-type-meta">
                  <strong style={{ color: '#222222' }}>typography.mono</strong>
                  <span className="ab-mono">ui-monospace, SFMono-Regular</span>
                  <span className="ab-mono">weight 400 · tabular pricing</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RADII (6/6) & SPACING (10/10) */}
        <section className="ab-section surface">
          <div className="ab-container ab-two-col">
            <div data-design-system="rounded">
              <div className="ab-sec-head">
                <h2>Corner Radii</h2>
                <span className="ab-mono">6 tokens · Soft rounded geometry</span>
              </div>
              <div className="ab-radii-grid">
                <RadiusTile data-design-system="rounded.none" name="none" value="0px" note="Hairlines" />
                <RadiusTile data-design-system="rounded.sm" name="sm" value="4px" note="Micro tags" />
                <RadiusTile data-design-system="rounded.md" name="md" value="8px" note="Inline buttons" />
                <RadiusTile data-design-system="rounded.lg" name="lg" value="12px" note="Filter chips" />
                <RadiusTile data-design-system="rounded.xl" name="xl" value="16px" note="Listing photos" />
                <RadiusTile data-design-system="rounded.full" name="full" value="9999px" note="Search bar pill" />
              </div>
            </div>

            <div data-design-system="spacing">
              <div className="ab-sec-head">
                <h2>Spacing Scale</h2>
                <span className="ab-mono">10 tokens · 4px grid</span>
              </div>
              <div className="ab-spacing-box">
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
        <section className="ab-section" data-design-system="components">
          <div className="ab-container">
            <div className="ab-sec-head">
              <h2>Component Primitives</h2>
              <span className="ab-mono">Resolved DESIGN.md component tokens</span>
            </div>
            <div className="ab-comp-grid">
              <div className="ab-comp-card" data-design-system="components.button-primary">
                <strong style={{ fontWeight: 700 }}>components.button-primary</strong>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setSearchClicks((n) => n + 1)}
                    style={{
                      background: '#FF385C',
                      color: '#FFFFFF',
                      fontFamily: TOKENS.typography.body.fontFamily,
                      fontSize: '15px',
                      fontWeight: 700,
                      borderRadius: '9999px',
                      padding: '12px 24px',
                      border: 0,
                      cursor: 'pointer',
                    }}
                  >
                    Reserve stay
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTotal((v) => !v)}
                    style={{
                      background: '#FFFFFF',
                      color: '#222222',
                      border: '1px solid #222222',
                      borderRadius: '8px',
                      padding: '11px 18px',
                      fontSize: '14px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Show all 24 photos
                  </button>
                </div>
                <div className="ab-pills">
                  <span className="ab-pill">bg: #FF385C</span>
                  <span className="ab-pill">text: #FFFFFF</span>
                  <span className="ab-pill">rounded: 9999px</span>
                  <span className="ab-pill">padding: 12px</span>
                </div>
              </div>

              <div className="ab-comp-card" data-design-system="components.card">
                <strong style={{ fontWeight: 700 }}>components.card</strong>
                <div
                  style={{
                    background: '#F7F7F7',
                    color: '#222222',
                    borderRadius: '8px',
                    padding: '12px 16px',
                    display: 'grid',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontWeight: 700, fontSize: 14 }}>Free cancellation before Nov 7</strong>
                    <span className="ab-mono" style={{ fontSize: 12, color: '#717171' }}>Flexible</span>
                  </div>
                  <div style={{ fontSize: 13, color: '#717171' }}>
                    Get a full refund if your travel dates change within the host window.
                  </div>
                </div>
                <div className="ab-pills">
                  <span className="ab-pill">bg: #F7F7F7</span>
                  <span className="ab-pill">text: #222222</span>
                  <span className="ab-pill">rounded: 8px</span>
                  <span className="ab-pill">padding: 12px</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="ab-footer">
          <span>Airbnb Design Reference · Inspired by public brand materials · Not affiliated</span>
          <span className="ab-mono">32 tokens · 1280px offline specimen</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
