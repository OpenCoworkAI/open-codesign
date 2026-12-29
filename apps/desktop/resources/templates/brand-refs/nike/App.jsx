const { useState } = React;

function App() {
  const [category, setCategory] = useState('All');
  const [selectedSize, setSelectedSize] = useState('US 10');
  const [selectedProductIdx, setSelectedProductIdx] = useState(0);
  const [bagItems, setBagItems] = useState([]);
  const [memberCode, setMemberCode] = useState('');

  const products = [
    {
      id: 'alphafly',
      name: 'Alphafly 3 Proto',
      category: 'Running',
      price: '$285',
      tag: 'LAUNCH',
      tagColor: '#FA5400',
      weight: '218 g · 8 mm drop',
      accent: '#FA5400',
    },
    {
      id: 'vapor',
      name: 'Zoom Court Vapor 12',
      category: 'Court',
      price: '$170',
      tag: 'HERITAGE',
      tagColor: '#CE0E2D',
      weight: '310 g · Carbon shank',
      accent: '#CE0E2D',
    },
    {
      id: 'pegasus',
      name: 'Pegasus Trail Gore-Tex',
      category: 'Trail',
      price: '$165',
      tag: 'CORE',
      tagColor: '#000000',
      weight: '295 g · ReactX foam',
      accent: '#111111',
    },
  ];

  const visibleProducts = category === 'All' ? products : products.filter((p) => p.category === category);
  const activeProduct = products[selectedProductIdx] || products[0];
  const sizes = ['US 8', 'US 8.5', 'US 9', 'US 9.5', 'US 10', 'US 10.5', 'US 11', 'US 12'];

  const fontDisplay = 'Nike Futura, Futura, Helvetica Neue, Inter, system-ui, sans-serif';
  const fontBody = 'Helvetica Neue, Inter, system-ui, sans-serif';
  const fontMono = 'ui-monospace, SFMono-Regular, monospace';

  const handleAddToBag = () => {
    setBagItems((prev) => [...prev, `${activeProduct.name} (${selectedSize})`]);
  };

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #FFFFFF; color: #111111; -webkit-font-smoothing: antialiased; }
    .nk-pill-cta {
      background: #000000;
      color: #FFFFFF;
      border: none;
      border-radius: 9999px;
      padding: 12px 28px;
      height: 48px;
      font-size: 15px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: opacity 0.15s ease;
    }
    .nk-pill-cta:hover { opacity: 0.84; }
    .nk-filter-btn {
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      padding: 10px 4px;
      font-size: 14px;
      color: #757575;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .nk-filter-btn.active { color: #000000; border-bottom-color: #000000; font-weight: 700; }
    .nk-size-cell {
      height: 44px;
      border-radius: 0px;
      background: #FFFFFF;
      border: 1px solid #E5E5E5;
      color: #111111;
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 13px;
      cursor: pointer;
    }
    .nk-size-cell.active { border: 1px solid #000000; background: #000000; color: #FFFFFF; font-weight: 700; }
  `;

  return (
    <div style={{ minHeight: '100vh', background: '#FFFFFF', color: '#111111', fontFamily: fontBody }}>
      <style>{css}</style>
      <div
        data-design-system-canvas=""
        style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', overflowX: 'hidden', background: '#FFFFFF' }}
      >
        {/* Minimal Monochrome Top Navigation */}
        <header
          style={{
            height: '60px',
            padding: '0 40px',
            borderBottom: '1px solid #E5E5E5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <svg width="46" height="18" viewBox="0 0 46 18" aria-hidden="true">
              <path d="M4 12.5C1.5 10.2 3.2 4.8 9.2 2C5.9 6.6 7.3 10.6 13.4 9.5L44 2.2L12.6 15.8C8.3 17.6 5.6 14 4 12.5Z" fill="#000000" />
            </svg>
            <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#111111' }}>
              NIKE EDITORIAL SYSTEM
            </span>
          </div>

          <nav data-design-system="components.navigation" style={{ display: 'flex', alignItems: 'center', gap: '24px' }} aria-label="Drop categories">
            {['All', 'Running', 'Court', 'Trail'].map((cat) => (
              <button
                key={cat}
                type="button"
                className={'nk-filter-btn' + (category === cat ? ' active' : '')}
                onClick={() => setCategory(cat)}
              >
                <span>{cat === 'All' ? 'All Drops' : cat}</span>
                <span style={{ fontSize: '10px' }}>▾</span>
              </button>
            ))}
          </nav>

          <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#111111', fontVariantNumeric: 'tabular-nums' }}>
            BAG ({bagItems.length})
          </div>
        </header>

        {/* Above-the-Fold Full-Bleed Editorial Magazine Hero (Square Corners Everywhere Except Pill CTA) */}
        <section style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', borderBottom: '1px solid #E5E5E5' }}>
          {/* Left Stark Editorial Copy Column */}
          <div style={{ padding: '56px 48px 48px 40px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#FFFFFF' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
                <span
                  style={{
                    background: '#FA5400',
                    color: '#FFFFFF',
                    padding: '4px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    borderRadius: '0px',
                  }}
                >
                  SEASONAL DROP
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#757575' }}>
                  {activeProduct.name} · {activeProduct.weight}
                </span>
              </div>

              <h1
                style={{
                  fontFamily: fontDisplay,
                  fontSize: '84px',
                  fontWeight: 800,
                  lineHeight: 1,
                  letterSpacing: '-0.01em',
                  textTransform: 'uppercase',
                  margin: '0 0 20px',
                  color: '#000000',
                }}
              >
                RUN PAST
                <br />
                THE NOISE.
              </h1>

              <p style={{ fontSize: '16px', lineHeight: 1.5, color: '#757575', maxWidth: '460px', margin: '0 0 28px' }}>
                Sharp 0px architecture, high-contrast black-on-white typography, and a single pill-shaped CTA engineered for decisive speed.
              </p>

              {/* Size Matrix + Square Input */}
              <div style={{ marginBottom: '24px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <span style={{ fontWeight: 700, color: '#111111' }}>Select Size</span>
                  <span style={{ fontFamily: fontMono, color: '#757575' }}>{selectedSize} · {activeProduct.price}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                  {sizes.map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={'nk-size-cell' + (selectedSize === size ? ' active' : '')}
                      onClick={() => setSelectedSize(size)}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>

              {/* 48px Square-Corner Input + Single Pill CTA */}
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <input
                  type="text"
                  value={memberCode}
                  onChange={(e) => setMemberCode(e.target.value)}
                  placeholder="Member access code (optional)"
                  aria-label="Member access code"
                  style={{
                    height: '48px',
                    flex: 1,
                    borderRadius: '0px',
                    border: '1px solid #000000',
                    padding: '0 14px',
                    fontSize: '14px',
                    fontFamily: fontBody,
                    color: '#111111',
                    background: '#FFFFFF',
                  }}
                />
                <button
                  type="button"
                  className="nk-pill-cta"
                  data-design-system="components.button-primary"
                  data-design-system-role="primary-button"
                  onClick={handleAddToBag}
                >
                  {bagItems.length > 0 ? `Add to Bag (${bagItems.length})` : `Add to Bag · ${activeProduct.price}`}
                </button>
              </div>
              {bagItems.length > 0 && (
                <div style={{ marginTop: '12px', fontFamily: fontMono, fontSize: '12px', color: '#111111' }}>
                  LATEST: {bagItems[bagItems.length - 1]} {memberCode ? `· CODE ${memberCode.toUpperCase()}` : ''}
                </div>
              )}
            </div>
          </div>

          {/* Right Square-Cropped Kinetic Product Hero Stage */}
          <div style={{ background: '#000000', color: '#FFFFFF', padding: '40px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: fontMono, fontSize: '12px', color: '#E5E5E5' }}>
              <span>AIR ZOOM / EDITION 03</span>
              <span style={{ color: activeProduct.accent === '#111111' ? '#FFFFFF' : activeProduct.accent }}>{activeProduct.tag}</span>
            </div>

            <svg viewBox="0 0 480 280" width="100%" height="260" role="img" aria-label="Kinetic performance footwear technical elevation">
              <rect x="0" y="0" width="480" height="280" fill="#000000" />
              {/* Editorial track measurement grid */}
              <line x1="20" y1="226" x2="460" y2="226" stroke="#757575" strokeWidth="1" />
              <line x1="20" y1="60" x2="460" y2="60" stroke="#111111" strokeWidth="1" />
              {/* Footwear geometric silhouette */}
              <path
                d="M66 190 L132 114 L186 128 L234 92 L292 152 L404 166 C424 170 426 196 402 204 L76 208 C56 208 54 198 66 190 Z"
                fill="#FFFFFF"
              />
              {/* Carbon midsole plate & air pod */}
              <path d="M68 206 L408 202 L414 216 L66 218 Z" fill={activeProduct.accent === '#111111' ? '#FA5400' : activeProduct.accent} />
              <rect x="292" y="198" width="54" height="16" fill="#000000" />
              <rect x="300" y="202" width="38" height="8" fill="#FFFFFF" />
              {/* Bold swoosh */}
              <path d="M168 176 C158 168 164 150 182 140 C172 155 176 168 196 165 L324 142 L192 186 C178 190 172 182 168 176 Z" fill="#000000" />
              {/* Spec callouts */}
              <text x="20" y="254" fill="#E5E5E5" fontSize="11" fontFamily="ui-monospace, monospace">
                {activeProduct.name.toUpperCase()} · {selectedSize}
              </text>
              <text x="460" y="254" textAnchor="end" fill="#FA5400" fontSize="11" fontFamily="ui-monospace, monospace">
                CARBON FLYPLATE
              </text>
            </svg>

            {/* 3-Up Borderless Product Switcher Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', borderTop: '1px solid #111111', paddingTop: '16px' }}>
              {visibleProducts.map((prod) => {
                const realIdx = products.findIndex((p) => p.id === prod.id);
                const isSelected = realIdx === selectedProductIdx;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => setSelectedProductIdx(realIdx)}
                    style={{
                      background: isSelected ? '#FFFFFF' : '#111111',
                      color: isSelected ? '#000000' : '#FFFFFF',
                      border: '1px solid #757575',
                      borderRadius: '0px',
                      padding: '10px 12px',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontSize: '12px', fontWeight: 700 }}>{prod.name}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', fontSize: '11px', color: isSelected ? '#757575' : '#E5E5E5' }}>
                      <span>{prod.category}</span>
                      <span style={{ fontFamily: fontMono }}>{prod.price}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Color Architecture (All 9 tokens) */}
        <section style={{ padding: '64px 40px', borderBottom: '1px solid #E5E5E5' }} data-design-system="colors">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '28px' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#757575', marginBottom: '6px' }}>
                COLOR PALETTE · MONOCHROME + LAUNCH ACCENTS
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '44px', fontWeight: 800, lineHeight: 1, letterSpacing: '-0.01em', textTransform: 'uppercase', margin: 0 }}>
                9 BRAND TOKENS
              </h2>
            </div>
            <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>0px SQUARE SWATCHES</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
            <div data-design-system="colors.primary" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#000000', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 21.0:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>primary</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#000000</span>
              </div>
            </div>

            <div data-design-system="colors.secondary" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#FFFFFF', borderBottom: '1px solid #E5E5E5', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#111111' }}>AAA 18.9:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>secondary</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#FFFFFF</span>
              </div>
            </div>

            <div data-design-system="colors.background" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#FFFFFF', borderBottom: '1px solid #E5E5E5', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#111111' }}>AAA 18.9:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>background</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#FFFFFF</span>
              </div>
            </div>

            <div data-design-system="colors.surface" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#F5F5F5', borderBottom: '1px solid #E5E5E5', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#111111' }}>AAA 17.4:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>surface</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#F5F5F5</span>
              </div>
            </div>

            <div data-design-system="colors.text" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#111111', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 18.9:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>text</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#111111</span>
              </div>
            </div>

            <div data-design-system="colors.muted" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#757575', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AA 4.61:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>muted</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#757575</span>
              </div>
            </div>

            <div data-design-system="colors.border" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#E5E5E5', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#111111' }}>AAA 15.1:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>border</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#E5E5E5</span>
              </div>
            </div>

            <div data-design-system="colors.accent" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#FA5400', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AA Large 3.24:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>accent</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#FA5400</span>
              </div>
            </div>

            <div data-design-system="colors.brandRed" style={{ border: '1px solid #E5E5E5', borderRadius: '0px' }}>
              <div style={{ height: '72px', background: '#CE0E2D', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AA 5.56:1</span>
              </div>
              <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px' }}>brandRed</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>#CE0E2D</span>
              </div>
            </div>
          </div>
        </section>

        {/* Typography Specimens (All 3 tokens) */}
        <section style={{ padding: '64px 40px', background: '#F5F5F5', borderBottom: '1px solid #E5E5E5' }} data-design-system="typography">
          <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#757575', marginBottom: '20px' }}>
            TYPOGRAPHY · EDITORIAL SPORTSWEAR SCALE
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div data-design-system="typography.display" style={{ background: '#FFFFFF', padding: '28px', border: '1px solid #E5E5E5' }}>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575', marginBottom: '12px' }}>
                typography.display · Nike Futura, Futura, Helvetica Neue · weight 800 · lineHeight 1 · tracking -0.01em
              </div>
              <div style={{ fontFamily: fontDisplay, fontSize: '60px', fontWeight: 800, lineHeight: 1, letterSpacing: '-0.01em', textTransform: 'uppercase', color: '#000000' }}>
                BUILT FOR EVERY STRIDE.
              </div>
            </div>

            <div data-design-system="typography.body" style={{ background: '#FFFFFF', padding: '28px', border: '1px solid #E5E5E5' }}>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575', marginBottom: '12px' }}>
                typography.body · Helvetica Neue, Inter · weight 400 · lineHeight 1.5 · tracking 0em
              </div>
              <p style={{ fontFamily: fontBody, fontSize: '16px', fontWeight: 400, lineHeight: 1.5, letterSpacing: '0em', color: '#111111', margin: 0, maxWidth: '720px' }}>
                Clean editorial body copy sits beneath stark Futura headlines without serif ornamentation. Three-line metadata blocks anchor every borderless product tile.
              </p>
            </div>

            <div data-design-system="typography.mono" style={{ background: '#FFFFFF', padding: '28px', border: '1px solid #E5E5E5' }}>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575', marginBottom: '12px' }}>
                typography.mono · ui-monospace, SFMono-Regular · weight 400 · tabular sizing
              </div>
              <div style={{ fontFamily: fontMono, fontSize: '14px', fontWeight: 400, color: '#111111', fontVariantNumeric: 'tabular-nums' }}>
                US 08.0 | US 09.5 | US 10.0 | US 11.5 | SKU FD8311-100 | $285.00
              </div>
            </div>
          </div>
        </section>

        {/* Radii (All 5 tokens) & Spacing (All 12 tokens) */}
        <section style={{ padding: '64px 40px', borderBottom: '1px solid #E5E5E5', display: 'grid', gridTemplateColumns: '0.85fr 1.15fr', gap: '40px' }}>
          <div data-design-system="rounded">
            <h2 style={{ fontFamily: fontDisplay, fontSize: '32px', fontWeight: 800, lineHeight: 1, textTransform: 'uppercase', margin: '0 0 20px' }}>
              SHARP BY DEFAULT
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
              <div data-design-system="rounded.none" style={{ border: '1px solid #E5E5E5', padding: '16px', textAlign: 'center' }}>
                <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#F5F5F5', border: '2px solid #000000', borderRadius: '0px' }} />
                <strong style={{ fontSize: '13px' }}>none</strong>
                <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#757575' }}>0px</div>
              </div>
              <div data-design-system="rounded.sm" style={{ border: '1px solid #E5E5E5', padding: '16px', textAlign: 'center' }}>
                <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#F5F5F5', border: '2px solid #000000', borderRadius: '0px' }} />
                <strong style={{ fontSize: '13px' }}>sm</strong>
                <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#757575' }}>0px</div>
              </div>
              <div data-design-system="rounded.md" style={{ border: '1px solid #E5E5E5', padding: '16px', textAlign: 'center' }}>
                <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#F5F5F5', border: '2px solid #000000', borderRadius: '0px' }} />
                <strong style={{ fontSize: '13px' }}>md</strong>
                <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#757575' }}>0px</div>
              </div>
              <div data-design-system="rounded.lg" style={{ border: '1px solid #E5E5E5', padding: '16px', textAlign: 'center' }}>
                <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#F5F5F5', border: '2px solid #000000', borderRadius: '0px' }} />
                <strong style={{ fontSize: '13px' }}>lg</strong>
                <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#757575' }}>0px</div>
              </div>
              <div data-design-system="rounded.full" style={{ border: '1px solid #000000', padding: '16px', textAlign: 'center', gridColumn: 'span 2' }}>
                <div style={{ width: '120px', height: '40px', margin: '0 auto 10px', background: '#000000', borderRadius: '9999px' }} />
                <strong style={{ fontSize: '13px' }}>full · Pill CTA Only</strong>
                <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#757575' }}>9999px</div>
              </div>
            </div>
          </div>

          <div data-design-system="spacing">
            <h2 style={{ fontFamily: fontDisplay, fontSize: '32px', fontWeight: 800, lineHeight: 1, textTransform: 'uppercase', margin: '0 0 20px' }}>
              SPACING TRACK · 12 STEPS
            </h2>
            <div style={{ border: '1px solid #E5E5E5', padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div data-design-system="spacing.unit" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>unit</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>4</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '4%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.xs" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>xs</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>4px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '4%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.sm" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>sm</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>8px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '7%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.md" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>md</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>12px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '10%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.lg" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>lg</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>16px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '13%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>xl</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>24px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '19%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.2xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>2xl</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>32px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '25%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.3xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>3xl</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>48px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '38%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.4xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>4xl</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>64px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '50%', height: '100%', background: '#000000' }} /></div>
              </div>
              <div data-design-system="spacing.5xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>5xl</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>96px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '75%', height: '100%', background: '#FA5400' }} /></div>
              </div>
              <div data-design-system="spacing.6xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>6xl</span>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>128px</span>
                <div style={{ height: '10px', background: '#F5F5F5' }}><div style={{ width: '100%', height: '100%', background: '#000000' }} /></div>
              </div>
            </div>
          </div>
        </section>

        {/* Components Section */}
        <section style={{ padding: '64px 40px', background: '#FFFFFF' }} data-design-system="components">
          <h2 style={{ fontFamily: fontDisplay, fontSize: '32px', fontWeight: 800, lineHeight: 1, textTransform: 'uppercase', margin: '0 0 24px' }}>
            COMPONENT SPECIMENS
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
            <div style={{ border: '1px solid #E5E5E5', padding: '28px' }}>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575', marginBottom: '18px' }}>components.button-primary</div>
              <button
                type="button"
                data-design-system="components.button-primary"
                onClick={handleAddToBag}
                style={{
                  backgroundColor: '#000000',
                  color: '#FFFFFF',
                  fontFamily: fontBody,
                  fontWeight: 400,
                  fontSize: '15px',
                  lineHeight: 1.5,
                  borderRadius: '9999px',
                  padding: '12px 28px',
                  border: 'none',
                  cursor: 'pointer',
                  marginBottom: '16px',
                }}
              >
                Shop New Arrivals
              </button>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>
                bg: #000000 · text: #FFFFFF · rounded: 9999px · padding: 12px
              </div>
            </div>

            <div style={{ border: '1px solid #E5E5E5', padding: '28px' }}>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575', marginBottom: '18px' }}>components.card</div>
              <div
                data-design-system="components.card"
                style={{
                  backgroundColor: '#F5F5F5',
                  color: '#111111',
                  borderRadius: '0px',
                  padding: '12px 16px',
                  marginBottom: '14px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <strong style={{ fontSize: '15px' }}>Alphafly 3 Proto</strong>
                  <span style={{ fontFamily: fontMono, fontSize: '14px' }}>$285</span>
                </div>
                <div style={{ fontSize: '13px', color: '#757575', marginTop: '4px' }}>
                  Men&apos;s Road Racing Shoes · 0px square crop
                </div>
              </div>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#757575' }}>
                bg: #F5F5F5 · text: #111111 · rounded: 0px · padding: 12px
              </div>
            </div>
          </div>
        </section>

        <footer style={{ background: '#000000', color: '#757575', padding: '28px 40px', display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
          <span style={{ color: '#FFFFFF', fontWeight: 700 }}>NIKE DESIGN REFERENCE</span>
          <span style={{ fontFamily: fontMono }}>9 colors · 3 type · 5 radii · 11 spacing · 2 components</span>
        </footer>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
