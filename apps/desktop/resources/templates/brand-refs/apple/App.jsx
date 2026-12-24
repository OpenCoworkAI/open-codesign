const { useState } = React;

function App() {
  const [navTab, setNavTab] = useState('Overview');
  const [finish, setFinish] = useState('silver');
  const [tierIndex, setTierIndex] = useState(1);
  const [bagCount, setBagCount] = useState(0);

  const isDarkStage = finish === 'space-black';
  const tiers = [
    { id: '16-512', label: '16GB · 512GB', price: '$1,999', ship: 'Ships in 1 business day', cores: '10-core CPU · 10-core GPU' },
    { id: '32-1tb', label: '32GB · 1TB', price: '$2,399', ship: 'In Stock · Free Delivery', cores: '12-core CPU · 18-core GPU' },
    { id: '64-2tb', label: '64GB · 2TB', price: '$2,999', ship: 'In Stock · Free Delivery', cores: '14-core CPU · 30-core GPU' },
  ];
  const activeTier = tiers[tierIndex];

  const fontDisplay = 'SF Pro Display, -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  const fontBody = 'SF Pro Text, -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  const fontMono = 'SF Mono, Menlo, ui-monospace, monospace';

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #FFFFFF; color: #1D1D1F; -webkit-font-smoothing: antialiased; }
    .ap-nav {
      position: sticky;
      top: 0;
      z-index: 20;
      height: 44px;
      padding: 0 32px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: rgba(255, 255, 255, 0.82);
      backdrop-filter: saturate(180%) blur(20px);
      -webkit-backdrop-filter: saturate(180%) blur(20px);
      border-bottom: 1px solid #D2D2D7;
    }
    .ap-nav-btn {
      background: transparent;
      border: none;
      padding: 6px 12px;
      font-size: 12px;
      color: #6E6E73;
      cursor: pointer;
      border-radius: 9999px;
      transition: color 0.2s ease;
    }
    .ap-nav-btn.active { color: #1D1D1F; font-weight: 600; }
    .ap-pill-primary {
      background: #0071E3;
      color: #FFFFFF;
      border: none;
      border-radius: 9999px;
      padding: 12px 24px;
      font-size: 17px;
      font-weight: 400;
      line-height: 1.47;
      letter-spacing: -0.016em;
      cursor: pointer;
      transition: opacity 0.2s ease;
    }
    .ap-pill-primary:hover { opacity: 0.9; }
    .ap-pill-secondary {
      background: transparent;
      color: #0071E3;
      border: 1px solid #0071E3;
      border-radius: 9999px;
      padding: 11px 22px;
      font-size: 17px;
      font-weight: 400;
      line-height: 1.47;
      letter-spacing: -0.016em;
      cursor: pointer;
      transition: background 0.2s ease, color 0.2s ease;
    }
    .ap-pill-secondary:hover { background: #0071E3; color: #FFFFFF; }
    .ap-tile {
      border-radius: 18px;
      transition: transform 0.25s ease;
    }
    .ap-tile:hover { transform: translateY(-2px); }
    .ap-tier-btn {
      cursor: pointer;
      border-radius: 12px;
      padding: 14px 16px;
      text-align: left;
      transition: border-color 0.2s ease, background 0.2s ease;
    }
  `;

  return (
    <div style={{ minHeight: '100vh', background: '#FFFFFF', color: '#1D1D1F', fontFamily: fontBody }}>
      <style>{css}</style>
      <div
        data-design-system-canvas=""
        style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', overflowX: 'hidden', background: '#FFFFFF' }}
      >
        {/* 44px Translucent Navigation Bar */}
        <header className="ap-nav">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="6.5" fill="none" stroke="#1D1D1F" strokeWidth="1.4" />
              <circle cx="8" cy="8" r="2.2" fill="#1D1D1F" />
            </svg>
            <span style={{ fontFamily: fontDisplay, fontSize: '14px', fontWeight: 600, letterSpacing: '-0.02em', color: '#1D1D1F' }}>
              Apple Design Language
            </span>
          </div>
          <nav data-design-system="components.navigation" style={{ display: 'flex', alignItems: 'center', gap: '8px' }} aria-label="Primary sections">
            {['Overview', 'Tech Specs', 'Compare'].map((tab) => (
              <button
                key={tab}
                type="button"
                className={'ap-nav-btn' + (navTab === tab ? ' active' : '')}
                style={{ fontFamily: fontBody }}
                onClick={() => setNavTab(tab)}
              >
                {tab}
              </button>
            ))}
          </nav>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>
              Bag ({bagCount})
            </span>
            <button
              type="button"
              onClick={() => setBagCount((c) => c + 1)}
              style={{
                background: '#0071E3',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '9999px',
                padding: '4px 14px',
                fontSize: '12px',
                fontFamily: fontBody,
                cursor: 'pointer',
              }}
            >
              Buy
            </button>
          </div>
        </header>

        {/* Above-the-Fold Full-Bleed Alternating Hero & Interactive Product Studio (1280x960 focal silhouette) */}
        <section
          style={{
            background: isDarkStage ? '#1D1D1F' : '#FFFFFF',
            color: isDarkStage ? '#FFFFFF' : '#1D1D1F',
            padding: '72px 64px 64px',
            transition: 'background 0.35s ease, color 0.35s ease',
            borderBottom: isDarkStage ? '1px solid rgba(210, 210, 215, 0.22)' : '1px solid #D2D2D7',
          }}
        >
          <div style={{ maxWidth: '1040px', margin: '0 auto', textAlign: 'center' }}>
            <div
              style={{
                fontFamily: fontBody,
                fontSize: '13px',
                fontWeight: 600,
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
                color: isDarkStage ? '#D2D2D7' : '#BF4800',
                marginBottom: '12px',
              }}
            >
              {navTab === 'Overview' && 'NEW · STUDIO DISPLAY PRO'}
              {navTab === 'Tech Specs' && 'OPTICAL PRECISION · 6K RETINA XDR'}
              {navTab === 'Compare' && 'APPLE SILICON · ANODIZED ARCHITECTURE'}
            </div>

            <h1
              style={{
                fontFamily: fontDisplay,
                fontSize: '84px',
                fontWeight: 600,
                lineHeight: 1.05,
                letterSpacing: '-0.025em',
                margin: '0 0 18px',
                color: isDarkStage ? '#FFFFFF' : '#1D1D1F',
              }}
            >
              Clarity. Engineered.
            </h1>

            <p
              style={{
                fontFamily: fontBody,
                fontSize: '21px',
                fontWeight: 400,
                lineHeight: 1.47,
                letterSpacing: '-0.016em',
                color: isDarkStage ? '#D2D2D7' : '#6E6E73',
                maxWidth: '640px',
                margin: '0 auto 28px',
              }}
            >
              {navTab === 'Overview' &&
                'Restrained chrome, generous vertical rhythm, and 17 px optical typography framed around pure hardware craft.'}
              {navTab === 'Tech Specs' &&
                `${activeTier.cores}. Reference-grade contrast calibrated across #FFFFFF light bands and #1D1D1F dark stages.`}
              {navTab === 'Compare' &&
                'Alternating light and dark editorial bands with zero decorative shadows and a single Apple-blue pill CTA.'}
            </p>

            {/* Primary Pill CTA */}
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '16px', marginBottom: '44px' }}>
              <button
                type="button"
                className="ap-pill-primary"
                data-design-system="components.button-primary"
                data-design-system-role="primary-button"
                onClick={() => setBagCount((c) => c + 1)}
                style={{ fontFamily: fontBody }}
              >
                {bagCount > 0 ? `Added to Bag (${bagCount}) · ${activeTier.price}` : `Order ${activeTier.price}`}
              </button>
              <button
                type="button"
                className="ap-pill-secondary"
                onClick={() => setFinish((f) => (f === 'silver' ? 'space-black' : 'silver'))}
                style={{
                  fontFamily: fontBody,
                  color: isDarkStage ? '#FFFFFF' : '#0071E3',
                  borderColor: isDarkStage ? '#D2D2D7' : '#0071E3',
                }}
              >
                {isDarkStage ? 'Switch to Light Stage' : 'Preview Dark Stage'}
              </button>
            </div>

            {/* Sculptural Hardware Render (Pure Inline SVG, zero remote assets) */}
            <div
              style={{
                position: 'relative',
                maxWidth: '880px',
                margin: '0 auto 36px',
                padding: '32px 32px 24px',
                borderRadius: '24px',
                background: isDarkStage ? 'rgba(255, 255, 255, 0.04)' : '#F5F5F7',
                border: isDarkStage ? '1px solid rgba(210, 210, 215, 0.18)' : '1px solid #D2D2D7',
              }}
            >
              <svg viewBox="0 0 820 300" width="100%" height="260" role="img" aria-label="Studio Display Pro industrial hardware silhouette">
                <defs>
                  <linearGradient id="apChassis" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor={isDarkStage ? '#6E6E73' : '#F5F5F7'} />
                    <stop offset="50%" stopColor={isDarkStage ? '#1D1D1F' : '#D2D2D7'} />
                    <stop offset="100%" stopColor={isDarkStage ? '#6E6E73' : '#F5F5F7'} />
                  </linearGradient>
                  <linearGradient id="apOled" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#1D1D1F" />
                    <stop offset="60%" stopColor="#1D1D1F" />
                    <stop offset="100%" stopColor="#0071E3" stopOpacity="0.45" />
                  </linearGradient>
                </defs>
                {/* Display bezel */}
                <rect x="145" y="14" width="530" height="222" rx="18" fill="url(#apChassis)" stroke={isDarkStage ? '#6E6E73' : '#D2D2D7'} strokeWidth="1.5" />
                {/* Glass display surface */}
                <rect x="157" y="26" width="506" height="198" rx="10" fill="url(#apOled)" />
                {/* Precision OLED geometry inside display */}
                <circle cx="410" cy="125" r="70" fill="none" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1" />
                <circle cx="410" cy="125" r="44" fill="none" stroke="#0071E3" strokeOpacity="0.7" strokeWidth="1.5" />
                <circle cx="410" cy="125" r="18" fill="#0071E3" fillOpacity="0.35" />
                <text x="410" y="120" textAnchor="middle" fill="#FFFFFF" fontSize="22" fontWeight="600" fontFamily="SF Pro Display, -apple-system, sans-serif" letterSpacing="-0.5">
                  Pro Display XDR
                </text>
                <text x="410" y="142" textAnchor="middle" fill="#D2D2D7" fontSize="11" fontFamily="SF Mono, Menlo, monospace">
                  {activeTier.label} · {finish === 'silver' ? 'ANODIZED SILVER' : 'SPACE BLACK'}
                </text>
                {/* Camera dot */}
                <circle cx="410" cy="20" r="2.2" fill="#6E6E73" />
                {/* Machined aluminum stand */}
                <rect x="378" y="236" width="64" height="44" rx="2" fill="url(#apChassis)" />
                <rect x="318" y="278" width="184" height="8" rx="4" fill="url(#apChassis)" />
              </svg>

              {/* Interactive Configurator Controls */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '220px 1fr 220px',
                  gap: '16px',
                  alignItems: 'center',
                  marginTop: '12px',
                  paddingTop: '16px',
                  borderTop: isDarkStage ? '1px solid rgba(210, 210, 215, 0.18)' : '1px solid #D2D2D7',
                  textAlign: 'left',
                }}
              >
                <div>
                  <div style={{ fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em', color: isDarkStage ? '#D2D2D7' : '#6E6E73', marginBottom: '8px' }}>
                    Finish
                  </div>
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                    <button
                      type="button"
                      onClick={() => setFinish('silver')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '6px 12px',
                        borderRadius: '9999px',
                        border: finish === 'silver' ? '2px solid #0071E3' : '1px solid #D2D2D7',
                        background: isDarkStage ? '#1D1D1F' : '#FFFFFF',
                        color: isDarkStage ? '#FFFFFF' : '#1D1D1F',
                        fontSize: '12px',
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ width: '12px', height: '12px', borderRadius: '9999px', background: '#D2D2D7', display: 'inline-block' }} />
                      Silver
                    </button>
                    <button
                      type="button"
                      onClick={() => setFinish('space-black')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '6px 12px',
                        borderRadius: '9999px',
                        border: finish === 'space-black' ? '2px solid #0071E3' : '1px solid #D2D2D7',
                        background: isDarkStage ? 'rgba(255, 255, 255, 0.08)' : '#FFFFFF',
                        color: isDarkStage ? '#FFFFFF' : '#1D1D1F',
                        fontSize: '12px',
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ width: '12px', height: '12px', borderRadius: '9999px', background: '#1D1D1F', border: '1px solid #6E6E73', display: 'inline-block' }} />
                      Space Black
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
                  {tiers.map((tier, idx) => {
                    const selected = idx === tierIndex;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        className="ap-tier-btn"
                        onClick={() => setTierIndex(idx)}
                        style={{
                          background: isDarkStage ? '#1D1D1F' : '#FFFFFF',
                          color: isDarkStage ? '#FFFFFF' : '#1D1D1F',
                          border: selected ? '2px solid #0071E3' : isDarkStage ? '1px solid #6E6E73' : '1px solid #D2D2D7',
                        }}
                      >
                        <div style={{ fontSize: '13px', fontWeight: 600 }}>{tier.label}</div>
                        <div style={{ fontFamily: fontMono, fontSize: '12px', color: isDarkStage ? '#D2D2D7' : '#6E6E73', marginTop: '2px' }}>
                          {tier.price}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#2D8A3E' }}>
                    ● {activeTier.ship}
                  </div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: isDarkStage ? '#D2D2D7' : '#6E6E73', marginTop: '4px' }}>
                    {activeTier.cores}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Band 2 (#F5F5F7 Surface): Complete Color System (all 10 tokens) */}
        <section style={{ background: '#F5F5F7', padding: '96px 64px', borderBottom: '1px solid #D2D2D7' }} data-design-system="colors">
          <div style={{ maxWidth: '1040px', margin: '0 auto' }}>
            <div style={{ marginBottom: '40px' }}>
              <div style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#6E6E73', marginBottom: '8px' }}>
                COLOR SYSTEM · 10 TOKENS
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '48px', fontWeight: 600, lineHeight: 1.05, letterSpacing: '-0.025em', margin: 0, color: '#1D1D1F' }}>
                Neutrals that step back. Blue that acts.
              </h2>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '16px' }}>
              {/* Surfaces */}
              <div className="ap-tile" data-design-system="colors.background" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#FFFFFF', borderBottom: '1px solid #D2D2D7', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#1D1D1F', background: '#F5F5F7', padding: '2px 8px', borderRadius: '9999px' }}>AAA 16.9:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>background</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#FFFFFF</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Surface · Light hero</div>
                </div>
              </div>

              <div className="ap-tile" data-design-system="colors.surface" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#F5F5F7', borderBottom: '1px solid #D2D2D7', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#1D1D1F', background: '#FFFFFF', padding: '2px 8px', borderRadius: '9999px' }}>AAA 15.6:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>surface</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#F5F5F7</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Surface · Editorial band</div>
                </div>
              </div>

              {/* Brand & Accents */}
              <div className="ap-tile" data-design-system="colors.primary" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#0071E3', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#FFFFFF', background: 'rgba(29,29,31,0.28)', padding: '2px 8px', borderRadius: '9999px' }}>AA 4.65:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>primary</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#0071E3</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Brand · Pill CTA</div>
                </div>
              </div>

              <div className="ap-tile" data-design-system="colors.accent" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#0071E3', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#FFFFFF', background: 'rgba(29,29,31,0.28)', padding: '2px 8px', borderRadius: '9999px' }}>AA 4.65:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>accent</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#0071E3</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Accent · Links & focus</div>
                </div>
              </div>

              <div className="ap-tile" data-design-system="colors.secondary" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#1D1D1F', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#FFFFFF', background: 'rgba(255,255,255,0.16)', padding: '2px 8px', borderRadius: '9999px' }}>AAA 16.9:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>secondary</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#1D1D1F</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Brand · Dark stage</div>
                </div>
              </div>

              {/* Text & Borders */}
              <div className="ap-tile" data-design-system="colors.text" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#1D1D1F', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#FFFFFF', background: 'rgba(255,255,255,0.16)', padding: '2px 8px', borderRadius: '9999px' }}>AAA 16.9:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>text</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#1D1D1F</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Text · Primary ink</div>
                </div>
              </div>

              <div className="ap-tile" data-design-system="colors.muted" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#6E6E73', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#FFFFFF', background: 'rgba(29,29,31,0.28)', padding: '2px 8px', borderRadius: '9999px' }}>AA 5.05:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>muted</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#6E6E73</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Text · Secondary copy</div>
                </div>
              </div>

              <div className="ap-tile" data-design-system="colors.border" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#D2D2D7', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#1D1D1F', background: '#FFFFFF', padding: '2px 8px', borderRadius: '9999px' }}>AAA 11.4:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>border</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#D2D2D7</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Border · Subtle hairline</div>
                </div>
              </div>

              {/* Semantic Status */}
              <div className="ap-tile" data-design-system="colors.successGreen" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#2D8A3E', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#FFFFFF', background: 'rgba(29,29,31,0.28)', padding: '2px 8px', borderRadius: '9999px' }}>AA 4.55:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>successGreen</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#2D8A3E</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Semantic · Availability</div>
                </div>
              </div>

              <div className="ap-tile" data-design-system="colors.alertRed" style={{ background: '#FFFFFF', border: '1px solid #D2D2D7', overflow: 'hidden' }}>
                <div style={{ height: '84px', background: '#BF4800', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: '11px', fontFamily: fontMono, color: '#FFFFFF', background: 'rgba(29,29,31,0.28)', padding: '2px 8px', borderRadius: '9999px' }}>AA 5.09:1</span>
                </div>
                <div style={{ padding: '14px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>alertRed</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginTop: '2px' }}>#BF4800</div>
                  <div style={{ fontSize: '11px', color: '#6E6E73', marginTop: '6px' }}>Semantic · New / Alert</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Band 3 (#FFFFFF Background): Typography Scale (all 3 tokens) */}
        <section style={{ background: '#FFFFFF', padding: '96px 64px', borderBottom: '1px solid #D2D2D7' }} data-design-system="typography">
          <div style={{ maxWidth: '1040px', margin: '0 auto' }}>
            <div style={{ marginBottom: '48px' }}>
              <div style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#6E6E73', marginBottom: '8px' }}>
                TYPOGRAPHY · OPTICAL SCALE
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '48px', fontWeight: 600, lineHeight: 1.05, letterSpacing: '-0.025em', margin: 0, color: '#1D1D1F' }}>
                Scale jumps carry the hierarchy.
              </h2>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
              <div
                data-design-system="typography.display"
                style={{ padding: '32px', background: '#F5F5F7', borderRadius: '18px' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#0071E3' }}>typography.display</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>
                    SF Pro Display · weight 600 · lineHeight 1.05 · tracking -0.025em
                  </span>
                </div>
                <div style={{ fontFamily: fontDisplay, fontSize: '64px', fontWeight: 600, lineHeight: 1.05, letterSpacing: '-0.025em', color: '#1D1D1F' }}>
                  Designed to disappear.
                </div>
              </div>

              <div
                data-design-system="typography.body"
                style={{ padding: '32px', background: '#F5F5F7', borderRadius: '18px' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#0071E3' }}>typography.body</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>
                    SF Pro Text · weight 400 · lineHeight 1.47 · tracking -0.016em · 17 px baseline
                  </span>
                </div>
                <p style={{ fontFamily: fontBody, fontSize: '17px', fontWeight: 400, lineHeight: 1.47, letterSpacing: '-0.016em', color: '#1D1D1F', margin: 0, maxWidth: '720px' }}>
                  The 17 px SF Pro Text baseline anchors every editorial description, specification paragraph, and action label. Optical kerning stays open enough for long-form reading while keeping tight visual cohesion under display headlines.
                </p>
              </div>

              <div
                data-design-system="typography.mono"
                style={{ padding: '32px', background: '#F5F5F7', borderRadius: '18px' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#0071E3' }}>typography.mono</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>
                    SF Mono, Menlo · weight 400 · tabular spec readouts
                  </span>
                </div>
                <div style={{ fontFamily: fontMono, fontSize: '15px', fontWeight: 400, color: '#1D1D1F' }}>
                  6016 × 3384 px · 218 ppi · 1,000,000:1 contrast · P3 wide color · 1600 nits peak
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Band 4 (#F5F5F7 Surface): Radii (6 tokens) & Spacing Rhythm (12 tokens) */}
        <section style={{ background: '#F5F5F7', padding: '96px 64px', borderBottom: '1px solid #D2D2D7' }}>
          <div style={{ maxWidth: '1040px', margin: '0 auto', display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: '48px', alignItems: 'start' }}>
            {/* Rounded */}
            <div data-design-system="rounded">
              <div style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#6E6E73', marginBottom: '8px' }}>
                CORNER RADII · 6 STEPS
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '36px', fontWeight: 600, lineHeight: 1.05, letterSpacing: '-0.025em', margin: '0 0 28px', color: '#1D1D1F' }}>
                Soft, machined geometry.
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
                <div data-design-system="rounded.none" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '18px', textAlign: 'center', border: '1px solid #D2D2D7' }}>
                  <div style={{ width: '56px', height: '56px', margin: '0 auto 12px', background: '#F5F5F7', border: '2px solid #1D1D1F', borderRadius: '0px' }} />
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>none</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>0px</div>
                </div>
                <div data-design-system="rounded.sm" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '18px', textAlign: 'center', border: '1px solid #D2D2D7' }}>
                  <div style={{ width: '56px', height: '56px', margin: '0 auto 12px', background: '#F5F5F7', border: '2px solid #1D1D1F', borderRadius: '6px' }} />
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>sm</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>6px</div>
                </div>
                <div data-design-system="rounded.md" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '18px', textAlign: 'center', border: '1px solid #D2D2D7' }}>
                  <div style={{ width: '56px', height: '56px', margin: '0 auto 12px', background: '#F5F5F7', border: '2px solid #1D1D1F', borderRadius: '12px' }} />
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>md</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>12px</div>
                </div>
                <div data-design-system="rounded.lg" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '18px', textAlign: 'center', border: '1px solid #D2D2D7' }}>
                  <div style={{ width: '56px', height: '56px', margin: '0 auto 12px', background: '#F5F5F7', border: '2px solid #1D1D1F', borderRadius: '18px' }} />
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>lg</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>18px</div>
                </div>
                <div data-design-system="rounded.xl" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '18px', textAlign: 'center', border: '1px solid #D2D2D7' }}>
                  <div style={{ width: '56px', height: '56px', margin: '0 auto 12px', background: '#F5F5F7', border: '2px solid #1D1D1F', borderRadius: '24px' }} />
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>xl</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>24px</div>
                </div>
                <div data-design-system="rounded.full" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '18px', textAlign: 'center', border: '1px solid #D2D2D7' }}>
                  <div style={{ width: '56px', height: '56px', margin: '0 auto 12px', background: '#0071E3', borderRadius: '9999px' }} />
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>full</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>9999px</div>
                </div>
              </div>
            </div>

            {/* Spacing */}
            <div data-design-system="spacing">
              <div style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#6E6E73', marginBottom: '8px' }}>
                SPACING SCALE · 12 STEPS
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '36px', fontWeight: 600, lineHeight: 1.05, letterSpacing: '-0.025em', margin: '0 0 28px', color: '#1D1D1F' }}>
                Generous vertical breathing room.
              </h2>
              <div style={{ background: '#FFFFFF', borderRadius: '18px', padding: '20px 24px', border: '1px solid #D2D2D7', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div data-design-system="spacing.unit" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>unit</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>4 (base)</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '3%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.xs" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>xs</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>4px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '3%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.sm" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>sm</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>8px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '5%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.md" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>md</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>12px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '7%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.lg" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>lg</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>16px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '9%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.xl" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>24px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '13%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.2xl" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>2xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>32px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '17%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.3xl" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>3xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>48px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '25%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.4xl" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>4xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>64px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '34%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.5xl" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>5xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>96px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '50%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.6xl" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>6xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>128px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '67%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.7xl" style={{ display: 'grid', gridTemplateColumns: '56px 68px 1fr', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>7xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73' }}>192px</span>
                  <div style={{ height: '10px', background: '#F5F5F7', borderRadius: '9999px', overflow: 'hidden' }}><div style={{ width: '100%', height: '100%', background: '#0071E3', borderRadius: '9999px' }} /></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Band 5 (#FFFFFF Background): Component Specimens */}
        <section style={{ background: '#FFFFFF', padding: '96px 64px' }} data-design-system="components">
          <div style={{ maxWidth: '1040px', margin: '0 auto' }}>
            <div style={{ marginBottom: '40px' }}>
              <div style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#6E6E73', marginBottom: '8px' }}>
                COMPONENTS · RESOLVED TOKENS
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '48px', fontWeight: 600, lineHeight: 1.05, letterSpacing: '-0.025em', margin: 0, color: '#1D1D1F' }}>
                Essential surfaces, zero ornament.
              </h2>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
              <div style={{ background: '#F5F5F7', borderRadius: '18px', padding: '32px', border: '1px solid #D2D2D7' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginBottom: '20px' }}>
                  components.button-primary
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '24px' }}>
                  <button
                    type="button"
                    data-design-system="components.button-primary"
                    onClick={() => setBagCount((c) => c + 1)}
                    style={{
                      backgroundColor: '#0071E3',
                      color: '#FFFFFF',
                      fontFamily: fontBody,
                      fontWeight: 400,
                      fontSize: '17px',
                      lineHeight: 1.47,
                      letterSpacing: '-0.016em',
                      borderRadius: '9999px',
                      padding: '12px 24px',
                      border: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    Buy Studio Display
                  </button>
                  <span style={{ fontSize: '13px', color: '#0071E3', cursor: 'pointer' }}>Learn more ›</span>
                </div>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', lineHeight: 1.7 }}>
                  bg: #0071E3 · text: #FFFFFF · rounded: 9999px · padding: 12px
                </div>
              </div>

              <div style={{ background: '#FFFFFF', borderRadius: '18px', padding: '32px', border: '1px solid #D2D2D7' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', marginBottom: '20px' }}>
                  components.card
                </div>
                <div
                  data-design-system="components.card"
                  style={{
                    backgroundColor: '#F5F5F7',
                    color: '#1D1D1F',
                    borderRadius: '12px',
                    padding: '12px 18px',
                    marginBottom: '20px',
                  }}
                >
                  <div style={{ fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#6E6E73', marginBottom: '4px' }}>
                    TRADE IN
                  </div>
                  <div style={{ fontFamily: fontDisplay, fontSize: '20px', fontWeight: 600, letterSpacing: '-0.02em', marginBottom: '4px' }}>
                    Get credit toward your next Studio Display.
                  </div>
                  <div style={{ fontSize: '14px', color: '#6E6E73' }}>
                    Surface gray #F5F5F7 · Near-black ink #1D1D1F · 12px radius
                  </div>
                </div>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E73', lineHeight: 1.7 }}>
                  bg: #F5F5F7 · text: #1D1D1F · rounded: 12px · padding: 12px
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Dense Multi-Column Apple Footer (#F5F5F7, 12px text) */}
        <footer style={{ background: '#F5F5F7', borderTop: '1px solid #D2D2D7', padding: '32px 64px', fontSize: '12px', color: '#6E6E73' }}>
          <div style={{ maxWidth: '1040px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <span>Apple Design Reference · Local offline specimen derived from DESIGN.md</span>
            <span style={{ fontFamily: fontMono }}>10 colors · 3 type styles · 6 radii · 12 spacing · 2 components</span>
          </div>
        </footer>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
