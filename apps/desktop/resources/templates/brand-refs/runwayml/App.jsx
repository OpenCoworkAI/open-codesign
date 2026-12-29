const TOKENS = {
  colors: {
    primary: '#FFFFFF',
    secondary: '#000000',
    background: '#000000',
    surface: '#0E0E0E',
    surfaceRaised: '#1A1A1A',
    text: '#F5F5F5',
    muted: '#7A7A7A',
    border: '#222222',
    accent: '#FFFFFF',
  },
  typography: {
    display: {
      fontFamily: 'Söhne, GT America, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.05,
      letterSpacing: '-0.025em',
    },
    body: {
      fontFamily: 'Söhne, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '-0.005em',
    },
    mono: {
      fontFamily: 'Söhne Mono, JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '2px',
    md: '4px',
    lg: '8px',
    full: '9999px',
  },
  spacing: {
    unit: 4,
    xs: '4px',
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '24px',
    '2xl': '32px',
    '3xl': '48px',
    '4xl': '64px',
    '5xl': '96px',
    '6xl': '128px',
  },
  components: {
    'button-primary': {
      backgroundColor: '#FFFFFF',
      textColor: '#000000',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#0E0E0E',
      textColor: '#F5F5F5',
      rounded: '4px',
      padding: '12px',
    },
  },
};

function parseHex(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function luminance(hex) {
  const [r, g, b] = parseHex(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function contrastMeta(hex) {
  const vsBlack = contrastRatio(hex, '#000000');
  const vsWhite = contrastRatio(hex, '#FFFFFF');
  const ratio = hex === '#000000' ? vsWhite : vsBlack;
  const onColor = vsWhite >= vsBlack ? '#FFFFFF' : '#000000';
  const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA Large' : 'Surface';
  return { ratio: ratio.toFixed(1) + ':1', grade, onColor };
}

const REELS = [
  {
    id: 'solstice',
    index: '01',
    title: 'Solstice Study',
    model: 'Gen-3 Alpha Turbo',
    duration: '00:10:00',
    fps: '24 fps',
    aspect: '2.39:1',
    lens: '35mm Anamorphic',
    camera: 'Slow Dolly In',
    seed: '4829104',
    prompt: 'Architectural concrete atrium at dusk, low winter sun casting long diagonal geometry across wet stone floor.',
  },
  {
    id: 'monolith',
    index: '02',
    title: 'Monolith IV',
    model: 'Gen-3 Alpha',
    duration: '00:08:12',
    fps: '24 fps',
    aspect: '16:9',
    lens: '50mm Prime',
    camera: 'Tracking Pan Left',
    seed: '9103472',
    prompt: 'Mist rolling past dark basalt cliffs over still ocean water, monochrome silver-gelatin contrast.',
  },
  {
    id: 'drift',
    index: '03',
    title: 'Nocturne Drift',
    model: 'Act-One · Gen-3',
    duration: '00:12:04',
    fps: '30 fps',
    aspect: '1.85:1',
    lens: '28mm Wide',
    camera: 'Static Tripod',
    seed: '7741209',
    prompt: 'Minimalist glass studio suspended above fog, soft diffused skylight shifting through silent corridors.',
  },
];

const COLOR_GROUPS = [
  {
    label: 'Dark Canvas & Surface Hierarchy',
    keys: ['background', 'secondary', 'surface', 'surfaceRaised', 'border'],
  },
  {
    label: 'Monochrome Ink & Primary Contrast',
    keys: ['primary', 'accent', 'text', 'muted'],
  },
];

function CinemaFrameArt({ reelId, cameraMotion }) {
  return (
    <svg
      viewBox="0 0 720 340"
      width="100%"
      height="100%"
      style={{ display: 'block', backgroundColor: '#000000' }}
      aria-hidden="true"
    >
      {/* Subtle architectural film light beams — strictly monochrome */}
      <rect x="0" y="0" width="720" height="340" fill="#000000" />
      {reelId === 'solstice' && (
        <g>
          <polygon points="0,340 210,340 460,0 320,0" fill="#0E0E0E" />
          <polygon points="150,340 290,340 520,0 440,0" fill="#1A1A1A" />
          <polygon points="440,0 475,0 245,340 220,340" fill="#222222" />
          <line x1="0" y1="248" x2="720" y2="248" stroke="#222222" strokeWidth="1" />
          <circle cx="486" cy="112" r="46" fill="none" stroke="#7A7A7A" strokeWidth="1" />
          <circle cx="486" cy="112" r="16" fill="#F5F5F5" />
        </g>
      )}
      {reelId === 'monolith' && (
        <g>
          <rect x="92" y="42" width="110" height="248" fill="#0E0E0E" stroke="#222222" />
          <rect x="242" y="24" width="144" height="266" fill="#1A1A1A" stroke="#222222" />
          <rect x="426" y="76" width="190" height="214" fill="#0E0E0E" stroke="#222222" />
          <line x1="0" y1="290" x2="720" y2="290" stroke="#7A7A7A" strokeWidth="1" />
          <line x1="242" y1="24" x2="242" y2="290" stroke="#F5F5F5" strokeWidth="1.5" />
        </g>
      )}
      {reelId === 'drift' && (
        <g>
          <line x1="0" y1="170" x2="720" y2="170" stroke="#222222" strokeWidth="1" />
          <ellipse cx="360" cy="170" rx="250" ry="82" fill="none" stroke="#222222" strokeWidth="1" />
          <ellipse cx="360" cy="170" rx="164" ry="52" fill="#0E0E0E" stroke="#7A7A7A" strokeWidth="1" />
          <ellipse cx="360" cy="170" rx="76" ry="24" fill="#1A1A1A" stroke="#F5F5F5" strokeWidth="1" />
          <line x1="360" y1="36" x2="360" y2="304" stroke="#222222" strokeWidth="1" />
        </g>
      )}

      {/* Director viewfinder reticles */}
      <g stroke="#7A7A7A" strokeWidth="1">
        <path d="M24 38 V24 H38" fill="none" />
        <path d="M682 24 H696 V38" fill="none" />
        <path d="M24 302 V316 H38" fill="none" />
        <path d="M682 316 H696 V302" fill="none" />
      </g>
      <g stroke="#222222" strokeWidth="1">
        <line x1="352" y1="170" x2="368" y2="170" />
        <line x1="360" y1="162" x2="360" y2="178" />
      </g>

      {/* Camera motion indicator line */}
      <g>
        <line
          x1={cameraMotion === 'Pan Left' ? '440' : cameraMotion === 'Dolly In' ? '360' : '310'}
          y1={cameraMotion === 'Dolly In' ? '265' : '288'}
          x2={cameraMotion === 'Pan Left' ? '280' : cameraMotion === 'Dolly In' ? '360' : '410'}
          y2={cameraMotion === 'Dolly In' ? '195' : '288'}
          stroke="#FFFFFF"
          strokeWidth="1.5"
        />
        <circle
          cx={cameraMotion === 'Pan Left' ? '280' : cameraMotion === 'Dolly In' ? '360' : '410'}
          cy={cameraMotion === 'Dolly In' ? '195' : '288'}
          r="3.5"
          fill="#FFFFFF"
        />
      </g>
    </svg>
  );
}

function App() {
  const [selectedReelId, setSelectedReelId] = React.useState('solstice');
  const [cameraMotion, setCameraMotion] = React.useState('Dolly In');
  const [renderQueued, setRenderQueued] = React.useState(false);
  const [promptDraft, setPromptDraft] = React.useState(REELS[0].prompt);

  const activeReel = REELS.find((r) => r.id === selectedReelId) || REELS[0];

  const handleSelectReel = (reel) => {
    setSelectedReelId(reel.id);
    setPromptDraft(reel.prompt);
    setRenderQueued(false);
  };

  const spacingEntries = Object.entries(TOKENS.spacing);
  const maxSpacingPx = 128;

  return (
    <main
      style={{
        minHeight: '100vh',
        backgroundColor: TOKENS.colors.background,
        color: TOKENS.colors.text,
        fontFamily: TOKENS.typography.body.fontFamily,
        fontWeight: TOKENS.typography.body.fontWeight,
        lineHeight: TOKENS.typography.body.lineHeight,
        letterSpacing: TOKENS.typography.body.letterSpacing,
        overflowX: 'clip',
      }}
    >
      <style>{`
        *, *::before, *::after { box-sizing: border-box; }
        body { margin: 0; background: #000000; color: #F5F5F5; }
        button, input { font: inherit; }
        button { cursor: pointer; }
        .rw-input:focus { border-color: #FFFFFF !important; outline: none; }
        .rw-btn:focus-visible { outline: 1px solid #FFFFFF; outline-offset: 2px; }
      `}</style>

      <div
        data-design-system-canvas
        style={{
          maxWidth: '1240px',
          margin: '0 auto',
          padding: '24px 32px 80px',
          display: 'grid',
          gap: '56px',
        }}
      >
        {/* Minimal Art-House Top Bar */}
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '20px',
            paddingBottom: '18px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span
              style={{
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 500,
                fontSize: '20px',
                letterSpacing: '-0.025em',
                color: TOKENS.colors.primary,
              }}
            >
              runway
            </span>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.muted,
              }}
            >
              GEN-3 ALPHA · SYSTEM SPECIMEN
            </span>
          </div>

          <nav style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
            {REELS.map((reel) => {
              const active = reel.id === selectedReelId;
              return (
                <button
                  key={reel.id}
                  type="button"
                  className="rw-btn"
                  onClick={() => handleSelectReel(reel)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    borderBottom: active ? '1px solid ' + TOKENS.colors.primary : '1px solid transparent',
                    padding: '6px 0',
                    color: active ? TOKENS.colors.primary : TOKENS.colors.muted,
                    fontSize: '13px',
                    fontWeight: 400,
                  }}
                >
                  {reel.index} {reel.title}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            className="rw-btn"
            data-design-system="components.button-primary"
            data-design-system-role="primary-button"
            onClick={() => setRenderQueued((v) => !v)}
            style={{
              backgroundColor: TOKENS.components['button-primary'].backgroundColor,
              color: TOKENS.components['button-primary'].textColor,
              fontFamily: TOKENS.typography.body.fontFamily,
              fontWeight: 500,
              fontSize: '13px',
              lineHeight: 1,
              border: 'none',
              borderRadius: TOKENS.components['button-primary'].rounded,
              padding: TOKENS.components['button-primary'].padding + ' 22px',
            }}
          >
            {renderQueued ? 'Rendering · ' + activeReel.duration : 'Generate clip'}
          </button>
        </header>

        {/* Above-the-Fold Hero: Type-Driven Gallery Header + Full-Bleed Cinema Stage */}
        <section style={{ display: 'grid', gap: '28px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 0.65fr)',
              gap: '32px',
              alignItems: 'end',
            }}
          >
            <h1
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: TOKENS.typography.display.fontWeight,
                lineHeight: TOKENS.typography.display.lineHeight,
                letterSpacing: TOKENS.typography.display.letterSpacing,
                fontSize: '68px',
                color: TOKENS.colors.primary,
              }}
            >
              Advancing creativity
              <br />
              with artificial intelligence.
            </h1>

            <div style={{ display: 'grid', gap: '12px', paddingBottom: '6px' }}>
              <p style={{ margin: 0, fontSize: '15px', color: TOKENS.colors.muted }}>
                Pure black surfaces, quiet hairline divisions, and weight-500 typography that step
                aside so generated cinema holds the frame.
              </p>
              <div
                role="status"
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  color: renderQueued ? TOKENS.colors.primary : TOKENS.colors.muted,
                }}
              >
                {renderQueued
                  ? '● QUEUED · ' + activeReel.model + ' · ' + cameraMotion + ' · SEED ' + activeReel.seed
                  : activeReel.model + ' · ' + activeReel.aspect + ' · ' + activeReel.fps}
              </div>
            </div>
          </div>

          {/* Iconic Mini UI Slice: Art-House Cinema Viewport + Timeline / Director Controls */}
          <div
            style={{
              border: '1px solid ' + TOKENS.colors.border,
              borderRadius: TOKENS.rounded.md,
              backgroundColor: TOKENS.colors.surface,
              overflow: 'hidden',
            }}
          >
            {/* Stage Viewport + Right Inspector */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1.55fr) 310px',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  borderRight: '1px solid ' + TOKENS.colors.border,
                  backgroundColor: TOKENS.colors.background,
                  minHeight: '320px',
                }}
              >
                <CinemaFrameArt reelId={activeReel.id} cameraMotion={cameraMotion} />
                <div
                  style={{
                    position: 'absolute',
                    top: '14px',
                    left: '16px',
                    display: 'flex',
                    gap: '14px',
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: TOKENS.colors.text,
                  }}
                >
                  <span>REEL {activeReel.index}</span>
                  <span style={{ color: TOKENS.colors.muted }}>{activeReel.lens}</span>
                </div>
                <div
                  style={{
                    position: 'absolute',
                    bottom: '14px',
                    left: '16px',
                    right: '16px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: TOKENS.colors.muted,
                  }}
                >
                  <span>CAMERA · {cameraMotion.toUpperCase()}</span>
                  <span style={{ color: TOKENS.colors.primary }}>{activeReel.duration}</span>
                </div>
              </div>

              {/* Right Director Inspector */}
              <div
                style={{
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                  backgroundColor: TOKENS.colors.surface,
                }}
              >
                <div style={{ display: 'grid', gap: '14px' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderBottom: '1px solid ' + TOKENS.colors.border,
                      paddingBottom: '10px',
                    }}
                  >
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: TOKENS.colors.muted,
                      }}
                    >
                      INSPECTOR
                    </span>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: TOKENS.colors.primary,
                      }}
                    >
                      {activeReel.model}
                    </span>
                  </div>

                  <label style={{ display: 'grid', gap: '6px' }}>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: TOKENS.colors.muted,
                      }}
                    >
                      SCENE PROMPT
                    </span>
                    <input
                      type="text"
                      className="rw-input"
                      aria-label="Scene prompt"
                      value={promptDraft}
                      onChange={(e) => setPromptDraft(e.target.value)}
                      style={{
                        height: '36px',
                        padding: '0 10px',
                        borderRadius: TOKENS.rounded.sm,
                        border: '1px solid ' + TOKENS.colors.border,
                        backgroundColor: TOKENS.colors.background,
                        color: TOKENS.colors.text,
                        fontSize: '12px',
                      }}
                    />
                  </label>

                  <div style={{ display: 'grid', gap: '6px' }}>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: TOKENS.colors.muted,
                      }}
                    >
                      CAMERA MOTION
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                      {['Dolly In', 'Pan Left', 'Static'].map((motion) => {
                        const active = cameraMotion === motion;
                        return (
                          <button
                            key={motion}
                            type="button"
                            className="rw-btn"
                            onClick={() => setCameraMotion(motion)}
                            style={{
                              height: '32px',
                              borderRadius: TOKENS.rounded.md,
                              border:
                                '1px solid ' +
                                (active ? TOKENS.colors.primary : TOKENS.colors.border),
                              backgroundColor: active
                                ? TOKENS.colors.surfaceRaised
                                : TOKENS.colors.background,
                              color: active ? TOKENS.colors.primary : TOKENS.colors.muted,
                              fontSize: '12px',
                            }}
                          >
                            {motion}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '8px',
                      paddingTop: '4px',
                    }}
                  >
                    {[
                      { k: 'ASPECT', v: activeReel.aspect },
                      { k: 'FRAME RATE', v: activeReel.fps },
                      { k: 'SEED', v: activeReel.seed },
                      { k: 'STATE', v: renderQueued ? 'QUEUED' : 'STANDBY' },
                    ].map((item) => (
                      <div
                        key={item.k}
                        style={{
                          padding: '8px 10px',
                          backgroundColor: TOKENS.colors.surfaceRaised,
                          borderRadius: TOKENS.rounded.sm,
                          border: '1px solid ' + TOKENS.colors.border,
                        }}
                      >
                        <div
                          style={{
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '10px',
                            color: TOKENS.colors.muted,
                          }}
                        >
                          {item.k}
                        </div>
                        <div
                          style={{
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '12px',
                            color: TOKENS.colors.text,
                            marginTop: '2px',
                          }}
                        >
                          {item.v}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  className="rw-btn"
                  onClick={() => setRenderQueued((v) => !v)}
                  style={{
                    height: '38px',
                    borderRadius: TOKENS.rounded.md,
                    border: '1px solid ' + TOKENS.colors.primary,
                    backgroundColor: renderQueued ? 'transparent' : TOKENS.colors.primary,
                    color: renderQueued ? TOKENS.colors.primary : TOKENS.colors.background,
                    fontSize: '13px',
                    fontWeight: 500,
                  }}
                >
                  {renderQueued ? 'Cancel render queue' : 'Render 10s sequence'}
                </button>
              </div>
            </div>

            {/* Bottom Horizontal Timeline Strip */}
            <div
              style={{
                borderTop: '1px solid ' + TOKENS.colors.border,
                padding: '12px 16px',
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '10px',
                backgroundColor: TOKENS.colors.background,
              }}
            >
              {REELS.map((reel) => {
                const active = reel.id === selectedReelId;
                return (
                  <button
                    key={reel.id}
                    type="button"
                    className="rw-btn"
                    onClick={() => handleSelectReel(reel)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: TOKENS.rounded.md,
                      border:
                        '1px solid ' + (active ? TOKENS.colors.primary : TOKENS.colors.border),
                      backgroundColor: active
                        ? TOKENS.colors.surfaceRaised
                        : TOKENS.colors.surface,
                      color: TOKENS.colors.text,
                      textAlign: 'left',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 500 }}>
                        {reel.index} · {reel.title}
                      </div>
                      <div
                        style={{
                          fontFamily: TOKENS.typography.mono.fontFamily,
                          fontSize: '11px',
                          color: TOKENS.colors.muted,
                        }}
                      >
                        {reel.model}
                      </div>
                    </div>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: active ? TOKENS.colors.primary : TOKENS.colors.muted,
                      }}
                    >
                      {reel.duration}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Monochrome Color Tokens (All 9 colors.*) */}
        <section
          style={{
            borderTop: '1px solid ' + TOKENS.colors.border,
            paddingTop: '28px',
            display: 'grid',
            gap: '24px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 500,
                letterSpacing: '-0.025em',
                fontSize: '32px',
                color: TOKENS.colors.primary,
              }}
            >
              Monochrome Palette
            </h2>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.muted,
              }}
            >
              9 TOKENS · ACHROMATIC STUDIO SURFACE
            </span>
          </div>

          {COLOR_GROUPS.map((group) => (
            <div key={group.label} style={{ display: 'grid', gap: '12px' }}>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: TOKENS.colors.muted,
                }}
              >
                {group.label}
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                  gap: '12px',
                }}
              >
                {group.keys.map((key) => {
                  const hex = TOKENS.colors[key];
                  const meta = contrastMeta(hex);
                  return (
                    <div
                      key={key}
                      data-design-system={'colors.' + key}
                      style={{
                        backgroundColor: TOKENS.colors.surface,
                        border: '1px solid ' + TOKENS.colors.border,
                        borderRadius: TOKENS.rounded.md,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '64px',
                          backgroundColor: hex,
                          borderBottom: '1px solid ' + TOKENS.colors.border,
                          padding: '8px 10px',
                          display: 'flex',
                          alignItems: 'flex-end',
                          justifyContent: 'space-between',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '10px',
                            color: meta.onColor,
                          }}
                        >
                          {meta.ratio}
                        </span>
                        <span
                          style={{
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '10px',
                            color: meta.onColor,
                          }}
                        >
                          {meta.grade}
                        </span>
                      </div>
                      <div style={{ padding: '10px', display: 'grid', gap: '2px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 500, color: TOKENS.colors.text }}>
                          {key}
                        </span>
                        <span
                          style={{
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '11px',
                            color: TOKENS.colors.muted,
                          }}
                        >
                          {hex}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

        {/* Typography & Radii / Components */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 0.95fr)',
            gap: '24px',
            borderTop: '1px solid ' + TOKENS.colors.border,
            paddingTop: '28px',
          }}
        >
          {/* Typography (display, body, mono) */}
          <div style={{ display: 'grid', gap: '16px', alignContent: 'start' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 500,
                  fontSize: '28px',
                  letterSpacing: '-0.025em',
                }}
              >
                Typography
              </h2>
              <span
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                WEIGHT 500 MAX · NO BOLDS
              </span>
            </div>

            <div
              data-design-system="typography.display"
              style={{
                padding: '18px',
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                display: 'grid',
                gap: '8px',
              }}
            >
              <div
                style={{
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  fontSize: '40px',
                  color: TOKENS.colors.primary,
                }}
              >
                Everything you can imagine.
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.display · {TOKENS.typography.display.fontFamily} · 500 · lh 1.05 · ls
                -0.025em
              </div>
            </div>

            <div
              data-design-system="typography.body"
              style={{
                padding: '18px',
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                display: 'grid',
                gap: '8px',
              }}
            >
              <div
                style={{
                  fontFamily: TOKENS.typography.body.fontFamily,
                  fontWeight: TOKENS.typography.body.fontWeight,
                  lineHeight: TOKENS.typography.body.lineHeight,
                  letterSpacing: TOKENS.typography.body.letterSpacing,
                  fontSize: '16px',
                  color: TOKENS.colors.text,
                }}
              >
                Neutral grotesk prose at weight 400 provides calm editorial pacing between
                full-bleed video bands and technical model specifications.
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.body · {TOKENS.typography.body.fontFamily} · 400 · lh 1.5 · ls -0.005em
              </div>
            </div>

            <div
              data-design-system="typography.mono"
              style={{
                padding: '18px',
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                display: 'grid',
                gap: '8px',
              }}
            >
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontWeight: TOKENS.typography.mono.fontWeight,
                  fontSize: '13px',
                  color: TOKENS.colors.text,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                GEN-3 ALPHA · 24 FPS · 2.39:1 · SEED 4829104 · 00:10:00
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.mono · {TOKENS.typography.mono.fontFamily} · 400
              </div>
            </div>
          </div>

          {/* Radii (all 5 rounded.*) + Components */}
          <div style={{ display: 'grid', gap: '20px', alignContent: 'start' }}>
            <div style={{ display: 'grid', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2
                  style={{
                    margin: 0,
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 500,
                    fontSize: '28px',
                    letterSpacing: '-0.025em',
                  }}
                >
                  Radii
                </h2>
                <span
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: TOKENS.colors.muted,
                  }}
                >
                  5 TOKENS · COMPACT CHROME
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                  gap: '8px',
                }}
              >
                {Object.entries(TOKENS.rounded).map(([key, val]) => (
                  <div
                    key={key}
                    data-design-system={'rounded.' + key}
                    style={{
                      backgroundColor: TOKENS.colors.surface,
                      border: '1px solid ' + TOKENS.colors.border,
                      borderRadius: TOKENS.rounded.md,
                      padding: '12px 8px',
                      display: 'grid',
                      justifyItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <div
                      style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: val,
                        backgroundColor: TOKENS.colors.surfaceRaised,
                        border: '1px solid ' + TOKENS.colors.primary,
                      }}
                    />
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: '12px', color: TOKENS.colors.text }}>{key}</div>
                      <div
                        style={{
                          fontFamily: TOKENS.typography.mono.fontFamily,
                          fontSize: '10px',
                          color: TOKENS.colors.muted,
                        }}
                      >
                        {val}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Components (components.button-primary, components.card) */}
            <div style={{ display: 'grid', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2
                  style={{
                    margin: 0,
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 500,
                    fontSize: '28px',
                    letterSpacing: '-0.025em',
                  }}
                >
                  Components
                </h2>
                <span
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: TOKENS.colors.muted,
                  }}
                >
                  2 CANONICAL SPECS
                </span>
              </div>

              <div
                style={{
                  padding: '14px',
                  border: '1px solid ' + TOKENS.colors.border,
                  borderRadius: TOKENS.rounded.md,
                  backgroundColor: TOKENS.colors.surface,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 500 }}>button-primary</div>
                  <div
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '11px',
                      color: TOKENS.colors.muted,
                    }}
                  >
                    #FFFFFF · #000000 · full · 12px
                  </div>
                </div>
                <button
                  type="button"
                  data-design-system="components.button-primary"
                  onClick={() => setRenderQueued((v) => !v)}
                  style={{
                    backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                    color: TOKENS.components['button-primary'].textColor,
                    fontFamily: TOKENS.typography.body.fontFamily,
                    border: 'none',
                    borderRadius: TOKENS.components['button-primary'].rounded,
                    padding: TOKENS.components['button-primary'].padding + ' 20px',
                    fontSize: '13px',
                    fontWeight: 500,
                  }}
                >
                  {renderQueued ? 'Queued' : 'Try Runway'}
                </button>
              </div>

              <div
                data-design-system="components.card"
                style={{
                  backgroundColor: TOKENS.components.card.backgroundColor,
                  color: TOKENS.components.card.textColor,
                  borderRadius: TOKENS.components.card.rounded,
                  padding: TOKENS.components.card.padding,
                  border: '1px solid ' + TOKENS.colors.border,
                  display: 'grid',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '14px', fontWeight: 500 }}>card · Editor Panel</span>
                  <span
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '11px',
                      color: TOKENS.colors.muted,
                    }}
                  >
                    #0E0E0E · 4px · 12px
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                  Flat dark panel anchored by 1 px #222222 hairlines without internal shadow.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Spacing Scale (All 11 spacing.* including unit) */}
        <section
          style={{
            borderTop: '1px solid ' + TOKENS.colors.border,
            paddingTop: '28px',
            display: 'grid',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 500,
                fontSize: '28px',
                letterSpacing: '-0.025em',
              }}
            >
              Spacing Scale
            </h2>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '11px',
                color: TOKENS.colors.muted,
              }}
            >
              UNIT 4PX · 11 TOKENS
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '10px 28px',
            }}
          >
            {spacingEntries.map(([key, rawVal]) => {
              const px = typeof rawVal === 'number' ? rawVal : parseInt(rawVal, 10) || 4;
              const label = typeof rawVal === 'number' ? rawVal + 'px (unit)' : rawVal;
              const pct = Math.max(3, Math.round((px / maxSpacingPx) * 100));
              return (
                <div
                  key={key}
                  data-design-system={'spacing.' + key}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '64px 86px minmax(0, 1fr)',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '6px 0',
                  }}
                >
                  <span style={{ fontSize: '12px', color: TOKENS.colors.text }}>{key}</span>
                  <span
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '11px',
                      color: TOKENS.colors.muted,
                    }}
                  >
                    {label}
                  </span>
                  <div
                    style={{
                      height: '10px',
                      backgroundColor: TOKENS.colors.surface,
                      border: '1px solid ' + TOKENS.colors.border,
                      borderRadius: TOKENS.rounded.sm,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: pct + '%',
                        height: '100%',
                        backgroundColor: TOKENS.colors.primary,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
