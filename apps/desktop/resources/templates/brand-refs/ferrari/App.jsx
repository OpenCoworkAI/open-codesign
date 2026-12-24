const { useState } = React;

function App() {
  const [modelIdx, setModelIdx] = useState(0);
  const [reserved, setReserved] = useState(false);
  const [atelierCity, setAtelierCity] = useState('Maranello');

  const models = [
    {
      id: 'coupe',
      name: '12CILINDRI COUPÉ',
      eyebrow: 'MARANELLO · V12 NATURALLY ASPIRATED',
      displacement: '6,496 cc',
      power: '830 cv @ 9,250 rpm',
      sprint: '2.9 s (0–100 km/h)',
      topSpeed: '> 340 km/h',
      weight: '1,560 kg dry',
      redline: '9,500 rpm',
      roofPath: 'M185 112 Q285 68 415 84 L518 118',
    },
    {
      id: 'spider',
      name: '12CILINDRI SPIDER',
      eyebrow: 'MARANELLO · RETRACTABLE HARD TOP',
      displacement: '6,496 cc',
      power: '830 cv @ 9,250 rpm',
      sprint: '2.95 s (0–100 km/h)',
      topSpeed: '> 340 km/h',
      weight: '1,620 kg dry',
      redline: '9,500 rpm',
      roofPath: 'M198 112 L252 84 L388 86 L496 118',
    },
    {
      id: 'pista',
      name: '296 SPECIALE PISTA',
      eyebrow: 'CORSE CLIENTI · TWIN-TURBO HYBRID',
      displacement: '2,992 cc',
      power: '880 cv combined',
      sprint: '2.8 s (0–100 km/h)',
      topSpeed: '> 335 km/h',
      weight: '1,410 kg dry',
      redline: '8,500 rpm',
      roofPath: 'M175 114 Q295 62 430 82 L532 114',
    },
  ];

  const activeModel = models[modelIdx];
  const fontDisplay = 'Ferrari Sans, Helvetica Neue, Inter, system-ui, sans-serif';
  const fontBody = 'Ferrari Sans, Helvetica Neue, Inter, system-ui, sans-serif';
  const fontMono = 'ui-monospace, SFMono-Regular, monospace';

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #000000; color: #FFFFFF; -webkit-font-smoothing: antialiased; }
    .fe-nav-btn {
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      color: #9A9A9A;
      font-size: 12px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      padding: 10px 4px;
      cursor: pointer;
      transition: color 0.2s ease, border-color 0.2s ease;
    }
    .fe-nav-btn.active { color: #FFFFFF; border-bottom-color: #DA291C; }
    .fe-square-btn {
      height: 44px;
      border-radius: 0px;
      border: 1px solid #FFFFFF;
      background: transparent;
      color: #FFFFFF;
      padding: 0 24px;
      font-size: 12px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      cursor: pointer;
      transition: background 0.2s ease, color 0.2s ease;
    }
    .fe-square-btn:hover { background: #FFFFFF; color: #000000; }
    .fe-spec-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 14px 0;
      border-bottom: 1px solid #1F1F1F;
    }
  `;

  return (
    <div style={{ minHeight: '100vh', background: '#000000', color: '#FFFFFF', fontFamily: fontBody }}>
      <style>{css}</style>
      <div
        data-design-system-canvas=""
        style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', overflowX: 'hidden', background: '#000000' }}
      >
        {/* Ceremonial Minimal Header */}
        <header
          style={{
            height: '68px',
            padding: '0 56px',
            borderBottom: '1px solid #1F1F1F',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#000000',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            {/* Scuderia Shield Emblem (yellowShield strictly for crest, never UI surface fill) */}
            <svg width="26" height="32" viewBox="0 0 26 32" aria-hidden="true">
              <path d="M2 2 H24 V18 C24 25 13 30 13 30 C13 30 2 25 2 18 Z" fill="#FFCC00" stroke="#1F1F1F" strokeWidth="1" />
              <rect x="2" y="2" width="22" height="4" fill="#DA291C" />
              <path d="M13 10 L17 18 L13 16 L9 18 Z" fill="#000000" />
            </svg>
            <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#FFFFFF' }}>
              FERRARI ATELIER SYSTEM
            </span>
          </div>

          <nav data-design-system="components.navigation" style={{ display: 'flex', alignItems: 'center', gap: '32px' }} aria-label="Model switcher">
            {models.map((m, idx) => (
              <button
                key={m.id}
                type="button"
                className={'fe-nav-btn' + (idx === modelIdx ? ' active' : '')}
                onClick={() => setModelIdx(idx)}
              >
                {m.name}
              </button>
            ))}
          </nav>

          <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>
            {atelierCity.toUpperCase()}
          </div>
        </header>

        {/* Above-the-Fold Full-Bleed Automotive Cinema Stage (Pure Black Canvas) */}
        <section style={{ background: '#000000', padding: '56px 56px 64px', borderBottom: '1px solid #1F1F1F' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: '56px', alignItems: 'end' }}>
            {/* Left Cinematic Visual & Restrained Headline */}
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A9A9A', marginBottom: '14px' }}>
                {activeModel.eyebrow}
              </div>
              <h1
                style={{
                  fontFamily: fontDisplay,
                  fontSize: '58px',
                  fontWeight: 700,
                  lineHeight: 1.05,
                  letterSpacing: '-0.01em',
                  margin: '0 0 18px',
                  color: '#FFFFFF',
                }}
              >
                {activeModel.name}
              </h1>
              <div style={{ width: '56px', height: '2px', background: '#DA291C', marginBottom: '24px' }} />

              {/* Aerodynamic Silhouette Cinema Frame */}
              <div style={{ background: '#0E0E0E', border: '1px solid #1F1F1F', padding: '28px 24px 20px', marginBottom: '24px' }}>
                <svg viewBox="0 0 680 210" width="100%" height="190" role="img" aria-label="Ferrari aerodynamic coupe profile blueprint">
                  <rect width="680" height="210" fill="#0E0E0E" />
                  {/* Horizon rule */}
                  <line x1="24" y1="168" x2="656" y2="168" stroke="#1F1F1F" strokeWidth="1" />
                  <line x1="24" y1="168" x2="156" y2="168" stroke="#DA291C" strokeWidth="2" />
                  {/* Sculpted bodyline */}
                  <path
                    d="M64 148 L128 118 L185 112 L518 118 L612 128 L624 148 L560 156 L124 156 Z"
                    fill="#000000"
                    stroke="#FFFFFF"
                    strokeWidth="1.4"
                  />
                  <path d={activeModel.roofPath} fill="none" stroke="#FFFFFF" strokeWidth="1.6" />
                  <line x1="230" y1="126" x2="480" y2="128" stroke="#9A9A9A" strokeWidth="1" />
                  {/* Front & Rear Wheels with Rosso Corsa Calipers */}
                  <circle cx="176" cy="154" r="24" fill="#000000" stroke="#FFFFFF" strokeWidth="1.8" />
                  <circle cx="176" cy="154" r="13" fill="none" stroke="#9A9A9A" strokeWidth="1" />
                  <path d="M164 146 A14 14 0 0 0 164 162" fill="none" stroke="#DA291C" strokeWidth="3.5" />
                  <circle cx="514" cy="154" r="24" fill="#000000" stroke="#FFFFFF" strokeWidth="1.8" />
                  <circle cx="514" cy="154" r="13" fill="none" stroke="#9A9A9A" strokeWidth="1" />
                  <path d="M526 146 A14 14 0 0 1 526 162" fill="none" stroke="#DA291C" strokeWidth="3.5" />
                  <text x="24" y="194" fill="#9A9A9A" fontSize="11" fontFamily="ui-monospace, monospace" letterSpacing="1">
                    {activeModel.name} · {activeModel.power.toUpperCase()}
                  </text>
                  <text x="656" y="194" textAnchor="end" fill="#DA291C" fontSize="11" fontFamily="ui-monospace, monospace">
                    ROSSO CORSA #DA291C
                  </text>
                </svg>
              </div>

              <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                <button
                  type="button"
                  data-design-system="components.button-primary"
                  data-design-system-role="primary-button"
                  onClick={() => setReserved((r) => !r)}
                  style={{
                    backgroundColor: '#DA291C',
                    color: '#000000',
                    fontFamily: fontBody,
                    fontSize: '14px',
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    borderRadius: '9999px',
                    padding: '16px 28px',
                    border: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {reserved ? 'Atelier Appointment Confirmed' : 'Configure & Reserve'}
                </button>
                <button
                  type="button"
                  className="fe-square-btn"
                  onClick={() => setModelIdx((i) => (i + 1) % models.length)}
                >
                  Next Chassis
                </button>
              </div>
            </div>

            {/* Right Technical Specification Table & Square Inquiry Input */}
            <div style={{ background: '#0E0E0E', border: '1px solid #1F1F1F', padding: '32px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#FFFFFF' }}>
                  TECHNICAL SPECIFICATIONS
                </span>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#DA291C' }}>
                  {reserved ? 'STATUS: RESERVED' : 'ATELIER READY'}
                </span>
              </div>

              <div className="fe-spec-row">
                <span style={{ fontSize: '12px', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A9A9A' }}>Displacement</span>
                <span style={{ fontFamily: fontMono, fontSize: '15px', color: '#FFFFFF', fontVariantNumeric: 'tabular-nums' }}>{activeModel.displacement}</span>
              </div>
              <div className="fe-spec-row">
                <span style={{ fontSize: '12px', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A9A9A' }}>Max Power</span>
                <span style={{ fontFamily: fontMono, fontSize: '15px', color: '#FFFFFF', fontVariantNumeric: 'tabular-nums' }}>{activeModel.power}</span>
              </div>
              <div className="fe-spec-row">
                <span style={{ fontSize: '12px', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A9A9A' }}>0–100 km/h</span>
                <span style={{ fontFamily: fontMono, fontSize: '15px', color: '#FFFFFF', fontVariantNumeric: 'tabular-nums' }}>{activeModel.sprint}</span>
              </div>
              <div className="fe-spec-row">
                <span style={{ fontSize: '12px', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A9A9A' }}>Top Speed</span>
                <span style={{ fontFamily: fontMono, fontSize: '15px', color: '#FFFFFF', fontVariantNumeric: 'tabular-nums' }}>{activeModel.topSpeed}</span>
              </div>
              <div className="fe-spec-row">
                <span style={{ fontSize: '12px', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A9A9A' }}>Dry Weight</span>
                <span style={{ fontFamily: fontMono, fontSize: '15px', color: '#FFFFFF', fontVariantNumeric: 'tabular-nums' }}>{activeModel.weight}</span>
              </div>
              <div className="fe-spec-row" style={{ borderBottom: 'none', marginBottom: '20px' }}>
                <span style={{ fontSize: '12px', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A9A9A' }}>Redline</span>
                <span style={{ fontFamily: fontMono, fontSize: '15px', color: '#DA291C', fontVariantNumeric: 'tabular-nums' }}>{activeModel.redline}</span>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A9A9A', marginBottom: '8px' }}>
                  PRIVATE ATELIER LOCATION
                </label>
                <input
                  type="text"
                  value={atelierCity}
                  onChange={(e) => setAtelierCity(e.target.value)}
                  style={{
                    width: '100%',
                    height: '44px',
                    borderRadius: '0px',
                    border: '1px solid #FFFFFF',
                    background: '#000000',
                    color: '#FFFFFF',
                    padding: '0 14px',
                    fontFamily: fontBody,
                    fontSize: '14px',
                  }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Color Discipline Band (#0E0E0E Surface, All 10 tokens) */}
        <section style={{ background: '#0E0E0E', padding: '72px 56px', borderBottom: '1px solid #1F1F1F' }} data-design-system="colors">
          <div style={{ maxWidth: '1168px', margin: '0 auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '32px' }}>
              <div>
                <div style={{ fontSize: '12px', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A9A9A', marginBottom: '8px' }}>
                  COLOR ARCHITECTURE · 10 TOKENS
                </div>
                <h2 style={{ fontFamily: fontDisplay, fontSize: '38px', fontWeight: 700, lineHeight: 1.05, letterSpacing: '-0.01em', margin: 0 }}>
                  Ceremonial dark canvas. Disciplined red.
                </h2>
              </div>
              <div style={{ width: '48px', height: '2px', background: '#DA291C' }} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '16px' }}>
              <div data-design-system="colors.primary" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#DA291C', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#000000', fontWeight: 700 }}>AA 4.66:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>primary</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#DA291C</div>
                </div>
              </div>

              <div data-design-system="colors.accent" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#DA291C', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#000000', fontWeight: 700 }}>AA 4.66:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>accent</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#DA291C</div>
                </div>
              </div>

              <div data-design-system="colors.yellowShield" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#FFCC00', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#000000', fontWeight: 700 }}>AAA 13.7:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>yellowShield</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#FFCC00 · Crest</div>
                </div>
              </div>

              <div data-design-system="colors.background" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#000000', borderBottom: '1px solid #1F1F1F', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 21.0:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>background</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#000000</div>
                </div>
              </div>

              <div data-design-system="colors.secondary" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#000000', borderBottom: '1px solid #1F1F1F', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 21.0:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>secondary</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#000000</div>
                </div>
              </div>

              <div data-design-system="colors.surface" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#0E0E0E', borderBottom: '1px solid #1F1F1F', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 19.3:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>surface</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#0E0E0E</div>
                </div>
              </div>

              <div data-design-system="colors.surfaceLight" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#FFFFFF', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#000000', fontWeight: 700 }}>AAA 21.0:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>surfaceLight</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#FFFFFF</div>
                </div>
              </div>

              <div data-design-system="colors.text" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#FFFFFF', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#000000', fontWeight: 700 }}>AAA 21.0:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>text</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#FFFFFF</div>
                </div>
              </div>

              <div data-design-system="colors.muted" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#9A9A9A', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#000000', fontWeight: 700 }}>AAA 7.45:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>muted</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#9A9A9A</div>
                </div>
              </div>

              <div data-design-system="colors.border" style={{ border: '1px solid #1F1F1F', background: '#000000' }}>
                <div style={{ height: '72px', background: '#1F1F1F', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 16.5:1</span>
                </div>
                <div style={{ padding: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>border</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>#1F1F1F</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Alternate Editorial Light Band (#FFFFFF surfaceLight) — Typography (All 3 tokens) */}
        <section style={{ background: '#FFFFFF', color: '#000000', padding: '80px 56px' }} data-design-system="typography">
          <div style={{ maxWidth: '960px', margin: '0 auto' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A9A9A', marginBottom: '12px' }}>
              EDITORIAL LIGHT BAND (#FFFFFF) · TYPOGRAPHY
            </div>
            <div style={{ width: '44px', height: '2px', background: '#DA291C', marginBottom: '36px' }} />

            <div style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
              <div data-design-system="typography.display" style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.14)', paddingBottom: '28px' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A', marginBottom: '12px' }}>
                  typography.display · Ferrari Sans, Helvetica Neue · weight 700 · lineHeight 1.05 · tracking -0.01em
                </div>
                <div style={{ fontFamily: fontDisplay, fontSize: '52px', fontWeight: 700, lineHeight: 1.05, letterSpacing: '-0.01em', color: '#000000' }}>
                  Form shaped by airflow alone.
                </div>
              </div>

              <div data-design-system="typography.body" style={{ borderBottom: '1px solid rgba(0, 0, 0, 0.14)', paddingBottom: '28px' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A', marginBottom: '12px' }}>
                  typography.body · Ferrari Sans, Helvetica Neue · weight 400 · lineHeight 1.5 · tracking 0em
                </div>
                <p style={{ fontFamily: fontBody, fontSize: '17px', fontWeight: 400, lineHeight: 1.5, letterSpacing: '0em', color: '#000000', margin: 0, maxWidth: '720px' }}>
                  Marketing pages alternate full-bleed dark cinema with constrained 960 px light editorial columns. Type remains composed and architectural rather than theatrical.
                </p>
              </div>

              <div data-design-system="typography.mono">
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A', marginBottom: '12px' }}>
                  typography.mono · ui-monospace, SFMono-Regular · weight 400 · telemetry numerals
                </div>
                <div style={{ fontFamily: fontMono, fontSize: '15px', fontWeight: 400, color: '#000000', fontVariantNumeric: 'tabular-nums' }}>
                  V12 65° · 6,496 CC · 830 CV · 678 NM · 1,560 KG · 9,500 RPM
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Radii (All 5 tokens) & Spacing (All 11 tokens) on Pure Black */}
        <section style={{ background: '#000000', padding: '80px 56px', borderTop: '1px solid #1F1F1F', borderBottom: '1px solid #1F1F1F' }}>
          <div style={{ maxWidth: '1168px', margin: '0 auto', display: 'grid', gridTemplateColumns: '0.85fr 1.15fr', gap: '48px' }}>
            <div data-design-system="rounded">
              <div style={{ fontSize: '12px', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A9A9A', marginBottom: '10px' }}>
                ANGULAR GEOMETRY
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '32px', fontWeight: 700, margin: '0 0 24px' }}>
                Corner Radii
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
                <div data-design-system="rounded.none" style={{ border: '1px solid #1F1F1F', background: '#0E0E0E', padding: '16px', textAlign: 'center' }}>
                  <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', border: '1px solid #FFFFFF', borderRadius: '0px' }} />
                  <strong style={{ fontSize: '13px' }}>none</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#9A9A9A' }}>0px</div>
                </div>
                <div data-design-system="rounded.sm" style={{ border: '1px solid #1F1F1F', background: '#0E0E0E', padding: '16px', textAlign: 'center' }}>
                  <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', border: '1px solid #FFFFFF', borderRadius: '0px' }} />
                  <strong style={{ fontSize: '13px' }}>sm</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#9A9A9A' }}>0px</div>
                </div>
                <div data-design-system="rounded.md" style={{ border: '1px solid #1F1F1F', background: '#0E0E0E', padding: '16px', textAlign: 'center' }}>
                  <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', border: '1px solid #FFFFFF', borderRadius: '0px' }} />
                  <strong style={{ fontSize: '13px' }}>md</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#9A9A9A' }}>0px</div>
                </div>
                <div data-design-system="rounded.lg" style={{ border: '1px solid #1F1F1F', background: '#0E0E0E', padding: '16px', textAlign: 'center' }}>
                  <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', border: '1px solid #FFFFFF', borderRadius: '2px' }} />
                  <strong style={{ fontSize: '13px' }}>lg</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#9A9A9A' }}>2px</div>
                </div>
                <div data-design-system="rounded.full" style={{ border: '1px solid #1F1F1F', background: '#0E0E0E', padding: '16px', textAlign: 'center', gridColumn: 'span 2' }}>
                  <div style={{ width: '108px', height: '38px', margin: '0 auto 10px', background: '#DA291C', borderRadius: '9999px' }} />
                  <strong style={{ fontSize: '13px' }}>full</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#9A9A9A' }}>9999px</div>
                </div>
              </div>
            </div>

            <div data-design-system="spacing">
              <div style={{ fontSize: '12px', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A9A9A', marginBottom: '10px' }}>
                SECTION BREATHING ROOM
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '32px', fontWeight: 700, margin: '0 0 24px' }}>
                Spacing Scale · 11 Steps
              </h2>
              <div style={{ background: '#0E0E0E', border: '1px solid #1F1F1F', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div data-design-system="spacing.unit" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>unit</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>4</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '3%', height: '100%', background: '#FFFFFF' }} /></div>
                </div>
                <div data-design-system="spacing.xs" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>xs</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>4px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '3%', height: '100%', background: '#FFFFFF' }} /></div>
                </div>
                <div data-design-system="spacing.sm" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>sm</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>8px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '5%', height: '100%', background: '#FFFFFF' }} /></div>
                </div>
                <div data-design-system="spacing.md" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>md</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>16px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '9%', height: '100%', background: '#FFFFFF' }} /></div>
                </div>
                <div data-design-system="spacing.lg" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>lg</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>24px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '13%', height: '100%', background: '#FFFFFF' }} /></div>
                </div>
                <div data-design-system="spacing.xl" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>32px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '17%', height: '100%', background: '#FFFFFF' }} /></div>
                </div>
                <div data-design-system="spacing.2xl" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>2xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>48px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '25%', height: '100%', background: '#FFFFFF' }} /></div>
                </div>
                <div data-design-system="spacing.3xl" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>3xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>64px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '34%', height: '100%', background: '#FFFFFF' }} /></div>
                </div>
                <div data-design-system="spacing.4xl" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>4xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>96px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '50%', height: '100%', background: '#DA291C' }} /></div>
                </div>
                <div data-design-system="spacing.5xl" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>5xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>128px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '67%', height: '100%', background: '#DA291C' }} /></div>
                </div>
                <div data-design-system="spacing.6xl" style={{ display: 'grid', gridTemplateColumns: '48px 58px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px' }}>6xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>192px</span>
                  <div style={{ height: '6px', background: '#1F1F1F' }}><div style={{ width: '100%', height: '100%', background: '#DA291C' }} /></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Components Band (#0E0E0E) */}
        <section style={{ background: '#0E0E0E', padding: '72px 56px' }} data-design-system="components">
          <div style={{ maxWidth: '1168px', margin: '0 auto' }}>
            <h2 style={{ fontFamily: fontDisplay, fontSize: '32px', fontWeight: 700, margin: '0 0 24px' }}>
              Component Specimens
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
              <div style={{ background: '#000000', border: '1px solid #1F1F1F', padding: '28px' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A', marginBottom: '20px' }}>components.button-primary</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '18px', marginBottom: '20px' }}>
                  <button
                    type="button"
                    data-design-system="components.button-primary"
                    onClick={() => setReserved((r) => !r)}
                    style={{
                      backgroundColor: '#DA291C',
                      color: '#000000',
                      fontFamily: fontBody,
                      fontWeight: 700,
                      fontSize: '14px',
                      lineHeight: 1.5,
                      borderRadius: '9999px',
                      padding: '16px 26px',
                      border: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    Discover Atelier
                  </button>
                  <span style={{ fontSize: '12px', letterSpacing: '0.1em', textTransform: 'uppercase', borderBottom: '2px solid #DA291C', paddingBottom: '4px' }}>
                    Editorial Link
                  </span>
                </div>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>
                  bg: #DA291C · text: #000000 · rounded: 9999px · padding: 16px
                </div>
              </div>

              <div style={{ background: '#000000', border: '1px solid #1F1F1F', padding: '28px' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A', marginBottom: '20px' }}>components.card</div>
                <div
                  data-design-system="components.card"
                  style={{
                    backgroundColor: '#0E0E0E',
                    color: '#FFFFFF',
                    borderRadius: '0px',
                    padding: '16px',
                    border: '1px solid #1F1F1F',
                    marginBottom: '16px',
                  }}
                >
                  <div style={{ fontSize: '11px', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A9A9A', marginBottom: '4px' }}>
                    TAILOR MADE · MARANELLO
                  </div>
                  <div style={{ fontFamily: fontDisplay, fontSize: '20px', fontWeight: 700 }}>
                    Bespoke Livery Specification
                  </div>
                </div>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#9A9A9A' }}>
                  bg: #0E0E0E · text: #FFFFFF · rounded: 0px · padding: 16px
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer style={{ background: '#000000', borderTop: '1px solid #1F1F1F', padding: '28px 56px', display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#9A9A9A' }}>
          <span>FERRARI DESIGN REFERENCE · MARANELLO SPECIMEN</span>
          <span style={{ fontFamily: fontMono }}>10 colors · 3 type · 5 radii · 11 spacing · 2 components</span>
        </footer>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
