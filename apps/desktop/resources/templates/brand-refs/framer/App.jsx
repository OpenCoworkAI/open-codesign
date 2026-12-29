const { useState } = React;

const TOKENS = {
  name: 'Framer',
  colors: {
    primary: '#0099FF',
    secondary: '#000000',
    background: '#FFFFFF',
    surface: '#F3F3F3',
    text: '#0F0F0F',
    muted: '#6B6B6B',
    border: '#E6E6E6',
    accent: '#0099FF',
    brandBlack: '#000000',
  },
  typography: {
    display: {
      fontFamily: 'Inter Display, Inter, system-ui, sans-serif',
      fontWeight: 700,
      lineHeight: 1,
      letterSpacing: '-0.04em',
      sampleSize: '64px',
      sample: 'Design sites that move.',
    },
    body: {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.4,
      letterSpacing: '-0.011em',
      sampleSize: '16px',
      sample:
        'Oversized geometric display typography, generous 20-32px radii, alternating light and dark bands, and kinetic spring physics anchored in bright Framer blue.',
    },
    mono: {
      fontFamily: 'JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0em',
      sampleSize: '13px',
      sample: 'transition={{ type: "spring", stiffness: 320, damping: 28, mass: 0.9 }}',
    },
  },
  rounded: [
    ['none', '0px'],
    ['sm', '6px'],
    ['md', '12px'],
    ['lg', '20px'],
    ['xl', '32px'],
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
    ['7xl', '192px', 192],
  ],
  components: {
    'button-primary': {
      backgroundColor: '#0099FF',
      textColor: '#FFFFFF',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#F3F3F3',
      textColor: '#0F0F0F',
      rounded: '12px',
      padding: '12px',
    },
  },
};

const COLOR_GROUPS = [
  {
    title: 'Light & Dark Band Surfaces',
    items: [
      { key: 'background', role: 'Bright white light-mode canvas' },
      { key: 'surface', role: 'Pale gray alternating section bands' },
      { key: 'brandBlack', role: 'High-contrast dark stage canvas' },
    ],
  },
  {
    title: 'Ink & Hairlines',
    items: [
      { key: 'text', role: 'Near-black geometric display & body ink' },
      { key: 'muted', role: 'All-caps tracked eyebrows & captions' },
      { key: 'border', role: 'Crisp 1px structural hairline' },
      { key: 'secondary', role: 'Secondary pill CTA & dark framing' },
    ],
  },
  {
    title: 'Framer Blue Accent',
    items: [
      { key: 'primary', role: 'Bright Framer blue primary pill CTA' },
      { key: 'accent', role: 'Active motion curves & link highlights' },
    ],
  },
];

const MOTION_PRESETS = {
  spring: {
    label: 'Spring',
    stiffness: 320,
    damping: 28,
    duration: '0.48s',
    curve: 'M 10 82 C 42 82, 48 12, 86 18 C 118 23, 140 20, 210 20',
    tilt: 'perspective(900px) rotateX(6deg) rotateY(-8deg) translateY(-4px)',
    headline: 'Spring Physics · 60fps',
    desc: 'Natural overshoot settles cleanly into generous 32px rounded frames.',
  },
  ease: {
    label: 'Ease Out',
    stiffness: 180,
    damping: 36,
    duration: '0.62s',
    curve: 'M 10 82 C 40 22, 92 20, 210 20',
    tilt: 'perspective(900px) rotateX(2deg) rotateY(4deg) translateY(-2px)',
    headline: 'Optical Deceleration',
    desc: 'Smooth editorial reveal paired with soft long shadows and tracked eyebrows.',
  },
  parallax: {
    label: 'Parallax 3D',
    stiffness: 260,
    damping: 24,
    duration: '0.80s',
    curve: 'M 10 82 C 65 78, 120 14, 210 16',
    tilt: 'perspective(900px) rotateX(10deg) rotateY(-12deg) translateY(-6px)',
    headline: 'Scroll Depth Layering',
    desc: 'Floating product mockups tilt in 3D between alternating white and black bands.',
  },
};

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
  const onColor = l > 0.36 ? '#0F0F0F' : '#FFFFFF';
  return { ratio: ratio.toFixed(1) + ':1', grade, onColor };
}

const STYLES = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #FFFFFF;
    color: #0F0F0F;
    font-family: Inter, system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  @keyframes framerFloat {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-7px); }
  }
  @keyframes framerReveal {
    0% { opacity: 0; transform: translateY(14px); }
    100% { opacity: 1; transform: translateY(0px); }
  }
  .fr-page {
    min-height: 100vh;
    background: #FFFFFF;
    color: #0F0F0F;
  }
  .fr-canvas {
    width: 100%;
    max-width: 1200px;
    margin: 0 auto;
    padding: 20px 32px 80px;
  }
  .fr-nav {
    height: 64px;
    padding: 0 22px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.88);
    border: 1px solid #E6E6E6;
    box-shadow: 0 10px 32px rgba(15, 15, 15, 0.06);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .fr-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-family: Inter Display, Inter, system-ui, sans-serif;
    font-weight: 700;
    font-size: 16px;
    letter-spacing: -0.02em;
    color: #0F0F0F;
  }
  .fr-eyebrow {
    font-family: Inter, system-ui, sans-serif;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: #6B6B6B;
  }
  .fr-pill-tabs {
    display: inline-flex;
    align-items: center;
    padding: 4px;
    border-radius: 9999px;
    background: #F3F3F3;
    border: 1px solid #E6E6E6;
    gap: 4px;
  }
  .fr-pill-tab {
    padding: 7px 16px;
    border-radius: 9999px;
    border: none;
    background: transparent;
    color: #6B6B6B;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
  }
  .fr-pill-tab[aria-selected="true"] {
    background: #FFFFFF;
    color: #0F0F0F;
    box-shadow: 0 4px 12px rgba(15, 15, 15, 0.08);
  }
  .fr-hero {
    padding: 56px 0 36px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .fr-hero-title {
    margin: 16px 0 0;
    font-family: Inter Display, Inter, system-ui, sans-serif;
    font-weight: 700;
    font-size: 104px;
    line-height: 1;
    letter-spacing: -0.04em;
    color: #0F0F0F;
    max-width: 980px;
    animation: framerReveal 420ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .fr-hero-sub {
    margin: 22px 0 0;
    max-width: 560px;
    font-family: Inter, system-ui, sans-serif;
    font-weight: 400;
    font-size: 18px;
    line-height: 1.4;
    letter-spacing: -0.011em;
    color: #6B6B6B;
  }
  .fr-cta-row {
    margin-top: 28px;
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .fr-btn-blue {
    height: 50px;
    padding: 0 28px;
    border-radius: 9999px;
    border: none;
    background: #0099FF;
    color: #FFFFFF;
    font-family: Inter, system-ui, sans-serif;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 12px 30px rgba(0, 153, 255, 0.28);
    transition: transform 180ms ease, box-shadow 180ms ease;
  }
  .fr-btn-blue:hover {
    transform: translateY(-2px);
    box-shadow: 0 18px 36px rgba(0, 153, 255, 0.36);
  }
  .fr-btn-black {
    height: 50px;
    padding: 0 24px;
    border-radius: 9999px;
    border: none;
    background: #000000;
    color: #FFFFFF;
    font-family: Inter, system-ui, sans-serif;
    font-size: 15px;
    font-weight: 500;
    cursor: pointer;
    transition: transform 180ms ease;
  }
  .fr-btn-black:hover { transform: translateY(-2px); }
  .fr-stage-band {
    margin-top: 12px;
    background: #000000;
    color: #FFFFFF;
    border-radius: 32px;
    padding: 32px;
    box-shadow: 0 28px 70px rgba(15, 15, 15, 0.16);
    position: relative;
    overflow: hidden;
  }
  .fr-stage-glow {
    position: absolute;
    top: -120px;
    right: -80px;
    width: 380px;
    height: 380px;
    border-radius: 9999px;
    background: radial-gradient(circle, rgba(0, 153, 255, 0.34) 0%, rgba(0, 153, 255, 0) 70%);
    pointer-events: none;
  }
  .fr-stage-grid {
    position: relative;
    display: grid;
    grid-template-columns: 1.05fr 0.95fr;
    gap: 28px;
    align-items: center;
  }
  .fr-float-card {
    background: #FFFFFF;
    color: #0F0F0F;
    border-radius: 24px;
    padding: 24px;
    box-shadow: 0 24px 56px rgba(0, 0, 0, 0.45);
    transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1);
    animation: framerFloat 5s ease-in-out infinite;
  }
  .fr-bp-btn {
    padding: 6px 12px;
    border-radius: 9999px;
    border: 1px solid rgba(255, 255, 255, 0.2);
    background: transparent;
    color: #FFFFFF;
    font-family: JetBrains Mono, ui-monospace, monospace;
    font-size: 11px;
    cursor: pointer;
  }
  .fr-bp-btn[data-active="true"] {
    background: #0099FF;
    border-color: #0099FF;
  }
  .fr-mono {
    font-family: JetBrains Mono, ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
  }
  .fr-section {
    margin-top: 64px;
  }
  .fr-section-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    margin-bottom: 24px;
  }
  .fr-section-title {
    margin: 6px 0 0;
    font-family: Inter Display, Inter, system-ui, sans-serif;
    font-weight: 700;
    font-size: 36px;
    line-height: 1.05;
    letter-spacing: -0.04em;
    color: #0F0F0F;
  }
  .fr-surface-band {
    background: #F3F3F3;
    border-radius: 32px;
    padding: 32px;
  }
  .fr-swatch-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 16px;
    margin-bottom: 22px;
  }
  .fr-swatch {
    background: #FFFFFF;
    border: 1px solid #E6E6E6;
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 12px 28px rgba(15, 15, 15, 0.05);
    transition: transform 180ms ease;
  }
  .fr-swatch:hover { transform: translateY(-3px); }
  .fr-swatch-chip {
    height: 76px;
    padding: 12px 14px;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    border-bottom: 1px solid #E6E6E6;
  }
  .fr-type-stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .fr-type-card {
    background: #FFFFFF;
    border: 1px solid #E6E6E6;
    border-radius: 24px;
    padding: 28px;
    box-shadow: 0 14px 36px rgba(15, 15, 15, 0.05);
    display: grid;
    grid-template-columns: 230px 1fr;
    gap: 24px;
    align-items: baseline;
  }
  .fr-two-col {
    display: grid;
    grid-template-columns: 0.92fr 1.08fr;
    gap: 24px;
  }
  .fr-card-soft {
    background: #FFFFFF;
    border: 1px solid #E6E6E6;
    border-radius: 24px;
    padding: 28px;
    box-shadow: 0 16px 40px rgba(15, 15, 15, 0.06);
  }
  .fr-radii-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
  .fr-radius-tile {
    background: #F3F3F3;
    border: 1px solid #E6E6E6;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .fr-spacing-row {
    display: grid;
    grid-template-columns: 56px 60px 1fr;
    align-items: center;
    gap: 12px;
    font-size: 12px;
  }
  .fr-spacing-track {
    height: 10px;
    background: #F3F3F3;
    border-radius: 9999px;
    overflow: hidden;
  }
  .fr-spacing-fill {
    height: 100%;
    border-radius: 9999px;
    background: #0099FF;
  }
  .fr-comp-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 24px;
  }
  .fr-input {
    height: 44px;
    width: 100%;
    padding: 0 14px;
    border-radius: 12px;
    border: 1px solid #E6E6E6;
    background: #FFFFFF;
    color: #0F0F0F;
    font-family: Inter, system-ui, sans-serif;
    font-size: 14px;
    outline: none;
    transition: border-color 140ms ease;
  }
  .fr-input:focus { border-color: #0099FF; }
  .fr-footer {
    margin-top: 64px;
    padding-top: 22px;
    border-top: 1px solid #E6E6E6;
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: #6B6B6B;
  }
`;

function App() {
  const [motionKey, setMotionKey] = useState('spring');
  const [published, setPublished] = useState(false);
  const [buildVersion, setBuildVersion] = useState(1);
  const [breakpoint, setBreakpoint] = useState('Desktop 1200');
  const [revealTick, setRevealTick] = useState(0);
  const [siteTitle, setSiteTitle] = useState('Kinetic Studio Portfolio');

  const preset = MOTION_PRESETS[motionKey];

  const handlePublish = () => {
    setPublished((v) => !v);
    setBuildVersion((n) => n + 1);
  };

  return (
    <main className="fr-page">
      <style>{STYLES}</style>
      <div className="fr-canvas" data-design-system-canvas>
        <header className="fr-nav">
          <div className="fr-brand">
            <svg width="18" height="22" viewBox="0 0 18 24" fill="none" aria-hidden="true">
              <path d="M0 0H18V8H9L0 0Z" fill="#0F0F0F" />
              <path d="M0 8H9L18 16H0V8Z" fill="#0099FF" />
              <path d="M0 16H9V24L0 16Z" fill="#0F0F0F" />
            </svg>
            <span>Framer</span>
          </div>

          <div className="fr-pill-tabs" role="tablist" aria-label="Motion presets">
            {Object.entries(MOTION_PRESETS).map(([id, item]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={motionKey === id}
                className="fr-pill-tab"
                onClick={() => setMotionKey(id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <span className="fr-eyebrow" style={{ color: published ? '#0099FF' : '#6B6B6B' }}>
            {published ? 'LIVE · V' + buildVersion : 'PROTOTYPE · V' + buildVersion}
          </span>
        </header>

        <section className="fr-hero">
          <span className="fr-eyebrow">MOTION-FIRST DESIGN SYSTEM · INTER DISPLAY 700</span>
          <h1 className="fr-hero-title" key={revealTick}>
            Design sites that move.
          </h1>
          <p className="fr-hero-sub">
            Massive geometric display type, generous 20–32px radii, alternating bright and dark
            bands, and tactile spring curves in bright Framer blue.
          </p>

          <div className="fr-cta-row">
            <button
              type="button"
              className="fr-btn-blue"
              data-design-system-role="primary-button"
              onClick={handlePublish}
            >
              {published ? 'Published v' + buildVersion + ' · Republish' : 'Publish Prototype'}
            </button>
            <button
              type="button"
              className="fr-btn-black"
              onClick={() => setRevealTick((t) => t + 1)}
            >
              Replay Kinetic Reveal ({revealTick})
            </button>
          </div>
        </section>

        <section className="fr-stage-band" aria-label="Interactive motion canvas">
          <div className="fr-stage-glow" />
          <div className="fr-stage-grid">
            <div>
              <span className="fr-eyebrow" style={{ color: '#0099FF' }}>
                DARK STAGE BAND · #000000 · {breakpoint}
              </span>
              <h2
                style={{
                  margin: '10px 0 0',
                  fontFamily: 'Inter Display, Inter, system-ui, sans-serif',
                  fontWeight: 700,
                  fontSize: 36,
                  lineHeight: 1.05,
                  letterSpacing: '-0.04em',
                  color: '#FFFFFF',
                }}
              >
                {preset.headline}
              </h2>
              <p style={{ margin: '12px 0 0', fontSize: 15, lineHeight: 1.45, color: '#E6E6E6', maxWidth: 460 }}>
                {preset.desc}
              </p>

              <div style={{ marginTop: 20, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {['Desktop 1200', 'Tablet 810', 'Mobile 390'].map((bp) => (
                  <button
                    key={bp}
                    type="button"
                    className="fr-bp-btn"
                    data-active={breakpoint === bp}
                    onClick={() => setBreakpoint(bp)}
                  >
                    {bp}
                  </button>
                ))}
              </div>

              <div
                style={{
                  marginTop: 22,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 12,
                }}
              >
                {[
                  ['STIFFNESS', String(preset.stiffness)],
                  ['DAMPING', String(preset.damping)],
                  ['DURATION', preset.duration],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '16px',
                      background: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                    }}
                  >
                    <div className="fr-mono" style={{ fontSize: 10, color: '#6B6B6B', letterSpacing: '0.05em' }}>
                      {k}
                    </div>
                    <div className="fr-mono" style={{ fontSize: 18, fontWeight: 700, color: '#FFFFFF', marginTop: 4 }}>
                      {v}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="fr-float-card" style={{ transform: preset.tilt }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="fr-eyebrow" style={{ color: '#0099FF' }}>
                  LIVE CURVE · {preset.label.toUpperCase()}
                </span>
                <span
                  className="fr-mono"
                  style={{
                    fontSize: 11,
                    padding: '3px 10px',
                    borderRadius: '9999px',
                    background: '#F3F3F3',
                    color: '#0F0F0F',
                  }}
                >
                  {published ? 'LIVE' : 'PREVIEW'}
                </span>
              </div>
              <div
                style={{
                  marginTop: 12,
                  fontFamily: 'Inter Display, Inter, system-ui, sans-serif',
                  fontWeight: 700,
                  fontSize: 22,
                  letterSpacing: '-0.03em',
                }}
              >
                {siteTitle || 'Untitled Framer Canvas'}
              </div>
              <svg width="100%" height="96" viewBox="0 0 220 96" fill="none" style={{ marginTop: 12 }}>
                <rect x="0" y="0" width="220" height="96" rx="16" fill="#F3F3F3" />
                <line x1="10" y1="82" x2="210" y2="82" stroke="#E6E6E6" strokeWidth="1" />
                <line x1="10" y1="20" x2="210" y2="20" stroke="#E6E6E6" strokeWidth="1" />
                <path d={preset.curve} stroke="#0099FF" strokeWidth="3" strokeLinecap="round" fill="none" />
                <circle cx="10" cy="82" r="4.5" fill="#0F0F0F" />
                <circle cx="210" cy="20" r="5" fill="#0099FF" />
              </svg>
              <div style={{ marginTop: 14 }}>
                <input
                  type="text"
                  className="fr-input"
                  value={siteTitle}
                  onChange={(e) => setSiteTitle(e.target.value)}
                  placeholder="Edit canvas title..."
                  aria-label="Edit canvas title"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="fr-section fr-surface-band" data-design-system="colors">
          <div className="fr-section-head">
            <div>
              <span className="fr-eyebrow">PALETTE ARCHITECTURE</span>
              <h2 className="fr-section-title">Color System</h2>
            </div>
            <span className="fr-mono" style={{ fontSize: 12, color: '#6B6B6B' }}>
              9 tokens · Restraint + Framer Blue #0099FF
            </span>
          </div>

          {COLOR_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="fr-eyebrow" style={{ marginBottom: 12 }}>{group.title}</div>
              <div className="fr-swatch-grid">
                {group.items.map((item) => {
                  const hex = TOKENS.colors[item.key];
                  const c = contrastInfo(hex);
                  return (
                    <div
                      key={item.key}
                      className="fr-swatch"
                      data-design-system={'colors.' + item.key}
                    >
                      <div className="fr-swatch-chip" style={{ background: hex, color: c.onColor }}>
                        <span className="fr-mono" style={{ fontSize: 12, fontWeight: 600 }}>
                          {hex}
                        </span>
                        <span
                          className="fr-mono"
                          style={{
                            fontSize: 10,
                            padding: '2px 7px',
                            borderRadius: '9999px',
                            border: '1px solid ' + c.onColor,
                          }}
                        >
                          {c.grade} {c.ratio}
                        </span>
                      </div>
                      <div style={{ padding: '12px 14px' }}>
                        <div className="fr-mono" style={{ fontSize: 12, fontWeight: 600, color: '#0F0F0F' }}>
                          {item.key}
                        </div>
                        <div style={{ fontSize: 12, color: '#6B6B6B', marginTop: 4, lineHeight: 1.4 }}>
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

        <section className="fr-section" data-design-system="typography">
          <div className="fr-section-head">
            <div>
              <span className="fr-eyebrow">GEOMETRIC DISPLAY &amp; BODY</span>
              <h2 className="fr-section-title">Typography</h2>
            </div>
            <span className="fr-mono" style={{ fontSize: 12, color: '#6B6B6B' }}>
              Inter Display · Inter · JetBrains Mono
            </span>
          </div>

          <div className="fr-type-stack">
            {Object.entries(TOKENS.typography).map(([key, spec]) => (
              <div key={key} className="fr-type-card" data-design-system={'typography.' + key}>
                <div>
                  <span className="fr-eyebrow" style={{ color: '#0099FF' }}>
                    typography.{key}
                  </span>
                  <div className="fr-mono" style={{ fontSize: 11, color: '#6B6B6B', marginTop: 8, lineHeight: 1.6 }}>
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
                    color: '#0F0F0F',
                    background: key === 'mono' ? '#F3F3F3' : 'transparent',
                    padding: key === 'mono' ? '14px 16px' : 0,
                    borderRadius: key === 'mono' ? '12px' : 0,
                  }}
                >
                  {spec.sample}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="fr-section">
          <div className="fr-two-col">
            <div className="fr-card-soft" data-design-system="rounded">
              <div className="fr-section-head" style={{ marginBottom: 18 }}>
                <div>
                  <span className="fr-eyebrow">GENEROUS GEOMETRY</span>
                  <h2 className="fr-section-title" style={{ fontSize: 26 }}>Corner Radii</h2>
                </div>
                <span className="fr-mono" style={{ fontSize: 12, color: '#6B6B6B' }}>6 tokens</span>
              </div>
              <div className="fr-radii-grid">
                {TOKENS.rounded.map(([key, val]) => (
                  <div
                    key={key}
                    className="fr-radius-tile"
                    style={{ borderRadius: val === '9999px' ? '24px' : val === '0px' ? '6px' : val }}
                    data-design-system={'rounded.' + key}
                  >
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        background: '#FFFFFF',
                        border: '2px solid #0099FF',
                        borderRadius: val,
                      }}
                    />
                    <div className="fr-mono" style={{ fontSize: 12, fontWeight: 600 }}>{key}</div>
                    <div className="fr-mono" style={{ fontSize: 11, color: '#6B6B6B' }}>{val}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="fr-card-soft" data-design-system="spacing">
              <div className="fr-section-head" style={{ marginBottom: 18 }}>
                <div>
                  <span className="fr-eyebrow">EXPANSIVE RHYTHM</span>
                  <h2 className="fr-section-title" style={{ fontSize: 26 }}>Spacing Scale</h2>
                </div>
                <span className="fr-mono" style={{ fontSize: 12, color: '#6B6B6B' }}>12 tokens · up to 192px</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {TOKENS.spacing.map(([key, label, px]) => (
                  <div key={key} className="fr-spacing-row" data-design-system={'spacing.' + key}>
                    <span className="fr-mono" style={{ fontWeight: 600 }}>{key}</span>
                    <span className="fr-mono" style={{ color: '#6B6B6B' }}>{label}</span>
                    <div className="fr-spacing-track">
                      <div
                        className="fr-spacing-fill"
                        style={{ width: Math.max(3, Math.round((px / 192) * 100)) + '%' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="fr-section" data-design-system="components">
          <div className="fr-section-head">
            <div>
              <span className="fr-eyebrow">INTERACTIVE PRIMITIVES</span>
              <h2 className="fr-section-title">Components</h2>
            </div>
            <span className="fr-mono" style={{ fontSize: 12, color: '#6B6B6B' }}>
              Pill CTAs · Soft Long Shadows
            </span>
          </div>

          <div className="fr-comp-grid">
            <div className="fr-card-soft" data-design-system="components.button-primary">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <span className="fr-mono" style={{ fontSize: 13, fontWeight: 600 }}>
                  components.button-primary
                </span>
                <span className="fr-eyebrow" style={{ color: '#0099FF' }}>PILL #0099FF</span>
              </div>
              <div
                style={{
                  padding: '28px 20px',
                  background: '#F3F3F3',
                  borderRadius: '20px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  onClick={handlePublish}
                  style={{
                    backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                    color: TOKENS.components['button-primary'].textColor,
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: 600,
                    lineHeight: 1.2,
                    letterSpacing: TOKENS.typography.body.letterSpacing,
                    borderRadius: TOKENS.components['button-primary'].rounded,
                    padding: TOKENS.components['button-primary'].padding + ' 24px',
                    border: 'none',
                    boxShadow: '0 10px 24px rgba(0, 153, 255, 0.28)',
                    cursor: 'pointer',
                    fontSize: '14px',
                  }}
                >
                  {published ? 'Live Site v' + buildVersion : 'Start for free'}
                </button>
                <span className="fr-mono" style={{ fontSize: 11, color: '#6B6B6B' }}>
                  bg #0099FF · fg #FFFFFF · radius 9999px · pad 12px
                </span>
              </div>
            </div>

            <div className="fr-card-soft" data-design-system="components.card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <span className="fr-mono" style={{ fontSize: 13, fontWeight: 600 }}>
                  components.card
                </span>
                <span className="fr-eyebrow">SURFACE #F3F3F3</span>
              </div>
              <div
                style={{
                  backgroundColor: TOKENS.components.card.backgroundColor,
                  color: TOKENS.components.card.textColor,
                  borderRadius: TOKENS.components.card.rounded,
                  padding: TOKENS.components.card.padding,
                  border: '1px solid #E6E6E6',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 15, letterSpacing: '-0.02em' }}>
                  Motion Component Slot
                </div>
                <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.4, color: '#6B6B6B' }}>
                  Generous rounded surfaces built to stage interactive prototypes and kinetic
                  scroll reveals.
                </p>
                <div className="fr-mono" style={{ marginTop: 10, fontSize: 11, color: '#0099FF' }}>
                  bg #F3F3F3 · fg #0F0F0F · radius 12px · pad 12px
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="fr-footer">
          <span>Framer · Design System Specimen</span>
          <span className="fr-mono">Inter Display 700 · #0099FF · Generous Radii &amp; Motion</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
