const TOKENS = {
  colors: {
    primary: '#0D99FF',
    secondary: '#1E1E1E',
    background: '#FFFFFF',
    surface: '#F5F5F5',
    text: '#1E1E1E',
    muted: '#757575',
    border: '#E5E5E5',
    accent: '#A259FF',
    brandRed: '#F24E1E',
    brandOrange: '#FF7262',
    brandGreen: '#0FA958',
    brandPurple: '#A259FF',
  },
  editorCanvas: '#2C2C2C',
  typography: {
    display: {
      fontFamily: 'Whyte, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.05,
      letterSpacing: '-0.025em',
    },
    body: {
      fontFamily: 'Whyte, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '-0.005em',
    },
    mono: {
      fontFamily: 'Whyte Mono, JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '2px',
    md: '6px',
    lg: '12px',
    xl: '20px',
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
    '3xl': '40px',
    '4xl': '64px',
    '5xl': '96px',
    '6xl': '128px',
  },
  components: {
    'button-primary': {
      backgroundColor: '#0D99FF',
      textColor: '#FFFFFF',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#F5F5F5',
      textColor: '#1E1E1E',
      rounded: '6px',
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
  const vsWhite = contrastRatio(hex, '#FFFFFF');
  const vsInk = contrastRatio(hex, '#1E1E1E');
  const ratio = hex === '#FFFFFF' ? vsInk : vsWhite;
  const onColor = vsWhite >= vsInk ? '#FFFFFF' : '#1E1E1E';
  const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA Large' : 'Deco';
  return { ratio: ratio.toFixed(1) + ':1', grade, onColor };
}

const LAYERS = [
  {
    id: 'hero-frame',
    name: 'Hero / Frame 01',
    kind: 'Frame',
    x: 48,
    y: 36,
    w: 224,
    h: 132,
    radius: '12px',
    fill: '#FFFFFF',
    token: 'colors.background',
  },
  {
    id: 'cta-pill',
    name: 'Primary CTA Pill',
    kind: 'Component',
    x: 68,
    y: 120,
    w: 132,
    h: 32,
    radius: '9999px',
    fill: '#0D99FF',
    token: 'colors.primary',
  },
  {
    id: 'token-card',
    name: 'Surface / Card',
    kind: 'Instance',
    x: 294,
    y: 52,
    w: 156,
    h: 116,
    radius: '6px',
    fill: '#F5F5F5',
    token: 'colors.surface',
  },
];

const COLOR_GROUPS = [
  {
    label: 'Surfaces & Neutrals',
    keys: ['background', 'surface', 'border', 'muted', 'text', 'secondary'],
  },
  {
    label: 'Selection & Brand Pentachord',
    keys: ['primary', 'accent', 'brandRed', 'brandOrange', 'brandGreen', 'brandPurple'],
  },
];

function FigmaMark() {
  return (
    <svg width="22" height="32" viewBox="0 0 22 32" fill="none" aria-hidden="true">
      <path d="M5.5 10.67A5.33 5.33 0 0 1 5.5 0H11v10.67H5.5Z" fill="#F24E1E" />
      <path d="M11 0h5.5a5.33 5.33 0 0 1 0 10.67H11V0Z" fill="#FF7262" />
      <path d="M11 16a5.33 5.33 0 1 1 10.67 0A5.33 5.33 0 0 1 11 16Z" fill="#0D99FF" />
      <path d="M5.5 21.33A5.33 5.33 0 0 1 5.5 10.67H11v10.66H5.5Z" fill="#A259FF" />
      <path d="M5.5 32A5.33 5.33 0 0 1 5.5 21.33H11v5.34A5.33 5.33 0 0 1 5.5 32Z" fill="#0FA958" />
    </svg>
  );
}

function App() {
  const [selectedLayerId, setSelectedLayerId] = React.useState('hero-frame');
  const [activeTool, setActiveTool] = React.useState('Move');
  const [showGrid, setShowGrid] = React.useState(true);
  const [published, setPublished] = React.useState(false);
  const [inspectRadius, setInspectRadius] = React.useState('12px');

  const activeLayer = LAYERS.find((l) => l.id === selectedLayerId) || LAYERS[0];

  const handleSelectLayer = (layer) => {
    setSelectedLayerId(layer.id);
    setInspectRadius(layer.radius);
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
        body { margin: 0; background: #FFFFFF; color: #1E1E1E; }
        button, input { font: inherit; }
        button { cursor: pointer; }
        .fg-ed-btn:hover { background: rgba(255,255,255,0.08) !important; }
        .fg-ed-input:hover, .fg-ed-input:focus { border-color: #0D99FF !important; outline: none; }
        .fg-mkt-btn:focus-visible, .fg-ed-btn:focus-visible { outline: 2px solid #0D99FF; outline-offset: 2px; }
      `}</style>

      <div
        data-design-system-canvas
        style={{
          maxWidth: '1240px',
          margin: '0 auto',
          padding: '28px 32px 72px',
          display: 'grid',
          gap: '48px',
        }}
      >
        {/* Top Marketing Navigation */}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <FigmaMark />
            <div>
              <div
                style={{
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  fontSize: '20px',
                  lineHeight: 1.05,
                }}
              >
                Figma
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                DESIGN SYSTEM SPECIMEN · DUAL SURFACE GRAMMAR
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '11px',
                color: TOKENS.colors.muted,
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.full,
                padding: '5px 12px',
              }}
            >
              12 Colors · 3 Type · 6 Radii · 11 Spacing
            </span>
            <button
              type="button"
              className="fg-mkt-btn"
              onClick={() => setShowGrid((v) => !v)}
              style={{
                height: '38px',
                padding: '0 16px',
                borderRadius: TOKENS.rounded.md,
                border: '1px solid ' + TOKENS.colors.border,
                backgroundColor: TOKENS.colors.background,
                color: TOKENS.colors.text,
                fontSize: '13px',
                fontWeight: 500,
              }}
            >
              Grid: {showGrid ? 'Visible' : 'Hidden'}
            </button>
            <button
              type="button"
              className="fg-mkt-btn"
              data-design-system="components.button-primary"
              data-design-system-role="primary-button"
              onClick={() => setPublished((v) => !v)}
              style={{
                backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                color: TOKENS.components['button-primary'].textColor,
                fontFamily: TOKENS.typography.body.fontFamily,
                fontWeight: 500,
                fontSize: '14px',
                lineHeight: 1,
                border: 'none',
                borderRadius: TOKENS.components['button-primary'].rounded,
                padding: TOKENS.components['button-primary'].padding + ' 22px',
              }}
            >
              {published ? 'Library Published · v2.4' : 'Publish Library'}
            </button>
          </div>
        </header>

        {/* Above-the-fold Hero: Playful Marketing Surface Framing Dense Dark Editor */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 0.92fr) minmax(0, 1.38fr)',
            gap: '32px',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'grid', gap: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {['#F24E1E', '#FF7262', '#0FA958', '#A259FF', '#0D99FF'].map((dot) => (
                <span
                  key={dot}
                  style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: TOKENS.rounded.full,
                    backgroundColor: dot,
                    display: 'inline-block',
                  }}
                />
              ))}
              <span
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                  marginLeft: '4px',
                }}
              >
                MARKETING + EDITOR
              </span>
            </div>

            <h1
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: TOKENS.typography.display.fontWeight,
                lineHeight: TOKENS.typography.display.lineHeight,
                letterSpacing: TOKENS.typography.display.letterSpacing,
                fontSize: '64px',
                color: TOKENS.colors.text,
              }}
            >
              Think bigger.
              <br />
              Build together.
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: '16px',
                lineHeight: TOKENS.typography.body.lineHeight,
                color: TOKENS.colors.muted,
                maxWidth: '40ch',
              }}
            >
              Expressive five-color geometry frames the story outside, while the editor inside
              recedes to near-monochrome precision with a single blue selection accent.
            </p>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="fg-mkt-btn"
                onClick={() => setPublished((v) => !v)}
                style={{
                  height: '44px',
                  padding: '0 22px',
                  borderRadius: TOKENS.rounded.md,
                  border: 'none',
                  backgroundColor: TOKENS.colors.secondary,
                  color: TOKENS.colors.background,
                  fontSize: '14px',
                  fontWeight: 500,
                }}
              >
                {published ? 'Synced to 14 files' : 'Start designing'}
              </button>
              <span
                role="status"
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  color: published ? TOKENS.colors.brandGreen : TOKENS.colors.muted,
                }}
              >
                {published
                  ? '● Published: 34 tokens live'
                  : 'Tool: ' + activeTool + ' · Selected: ' + activeLayer.name}
              </span>
            </div>

            {/* Multiplayer Collaborator Avatars */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingTop: '4px' }}>
              <div style={{ display: 'flex' }}>
                {[
                  { init: 'AL', bg: TOKENS.colors.brandRed },
                  { init: 'MK', bg: TOKENS.colors.brandPurple },
                  { init: 'SR', bg: TOKENS.colors.brandGreen },
                  { init: 'JD', bg: TOKENS.colors.primary },
                ].map((user, idx) => (
                  <span
                    key={user.init}
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: TOKENS.rounded.full,
                      backgroundColor: user.bg,
                      color: TOKENS.colors.background,
                      border: '2px solid ' + TOKENS.colors.background,
                      marginLeft: idx === 0 ? 0 : '-6px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '10px',
                      fontWeight: 500,
                    }}
                  >
                    {user.init}
                  </span>
                ))}
              </div>
              <span style={{ fontSize: '12px', color: TOKENS.colors.muted }}>
                4 designers active on Design System v2
              </span>
            </div>
          </div>

          {/* Iconic Mini UI Slice: Marketing Pentachord Shapes Framing Dense Dark Editor */}
          <div
            style={{
              position: 'relative',
              padding: '22px',
              borderRadius: TOKENS.rounded.xl,
              backgroundColor: TOKENS.colors.surface,
              border: '1px solid ' + TOKENS.colors.border,
              overflow: 'hidden',
            }}
          >
            {/* Playful geometric pentachord framing shapes strictly outside editor chrome */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: '-22px',
                left: '-18px',
                width: '120px',
                height: '120px',
                borderRadius: TOKENS.rounded.full,
                backgroundColor: TOKENS.colors.brandOrange,
              }}
            />
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: '14px',
                right: '-24px',
                width: '112px',
                height: '112px',
                borderRadius: TOKENS.rounded.xl,
                backgroundColor: TOKENS.colors.brandPurple,
                transform: 'rotate(12deg)',
              }}
            />
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                bottom: '-28px',
                left: '28%',
                width: '140px',
                height: '72px',
                borderRadius: TOKENS.rounded.full,
                backgroundColor: TOKENS.colors.brandGreen,
              }}
            />
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                bottom: '-14px',
                right: '16px',
                width: '84px',
                height: '84px',
                borderRadius: TOKENS.rounded.lg,
                backgroundColor: TOKENS.colors.brandRed,
              }}
            />

            {/* Dense Dark Editor Window (Flat 1px Hairlines, 11-12px UI Text, 24px Controls, Only #0D99FF Selection Blue) */}
            <div
              style={{
                position: 'relative',
                zIndex: 1,
                backgroundColor: TOKENS.colors.secondary,
                color: TOKENS.colors.background,
                borderRadius: TOKENS.rounded.lg,
                border: '1px solid rgba(255, 255, 255, 0.14)',
                overflow: 'hidden',
                boxShadow: '0 20px 44px -22px rgba(30, 30, 30, 0.45)',
                fontSize: '11px',
                lineHeight: 1.3,
              }}
            >
              {/* 40px Compact Editor Toolbar */}
              <div
                style={{
                  height: '40px',
                  backgroundColor: TOKENS.colors.secondary,
                  borderBottom: '1px solid rgba(255, 255, 255, 0.14)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 10px',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  {['Move', 'Frame', 'Text'].map((tool) => {
                    const active = activeTool === tool;
                    return (
                      <button
                        key={tool}
                        type="button"
                        className="fg-ed-btn"
                        onClick={() => setActiveTool(tool)}
                        style={{
                          height: '24px',
                          padding: '0 8px',
                          borderRadius: TOKENS.rounded.sm,
                          border: 'none',
                          backgroundColor: active ? TOKENS.colors.primary : 'transparent',
                          color: TOKENS.colors.background,
                          fontSize: '11px',
                          fontWeight: 500,
                        }}
                      >
                        {tool}
                      </button>
                    );
                  })}
                </div>
                <div
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: 'rgba(255, 255, 255, 0.72)',
                  }}
                >
                  Design System / Components
                </div>
                <button
                  type="button"
                  onClick={() => setShowGrid((v) => !v)}
                  style={{
                    height: '24px',
                    padding: '0 8px',
                    borderRadius: TOKENS.rounded.sm,
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    backgroundColor: showGrid ? TOKENS.colors.primary : 'transparent',
                    color: TOKENS.colors.background,
                    fontSize: '11px',
                  }}
                >
                  {showGrid ? '4px Grid On' : 'Grid Off'}
                </button>
              </div>

              {/* 3-Pane Editor Layout: Left Layers | Center #2C2C2C Canvas | Right Inspector */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '148px minmax(0, 1fr) 174px',
                  minHeight: '306px',
                }}
              >
                {/* Left Layers Panel */}
                <div
                  style={{
                    backgroundColor: TOKENS.colors.secondary,
                    borderRight: '1px solid rgba(255, 255, 255, 0.14)',
                    padding: '10px 6px',
                    display: 'grid',
                    alignContent: 'start',
                    gap: '4px',
                  }}
                >
                  <div
                    style={{
                      padding: '2px 6px 6px',
                      fontSize: '10px',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                      color: 'rgba(255, 255, 255, 0.56)',
                    }}
                  >
                    Layers
                  </div>
                  {LAYERS.map((layer) => {
                    const selected = layer.id === selectedLayerId;
                    return (
                      <button
                        key={layer.id}
                        type="button"
                        onClick={() => handleSelectLayer(layer)}
                        style={{
                          height: '26px',
                          padding: '0 8px',
                          borderRadius: TOKENS.rounded.sm,
                          border: 'none',
                          backgroundColor: selected ? TOKENS.colors.primary : 'transparent',
                          color: TOKENS.colors.background,
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: '11px',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {layer.name}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Center Infinite Canvas (#2C2C2C) */}
                <div
                  style={{
                    position: 'relative',
                    backgroundColor: TOKENS.editorCanvas,
                    backgroundImage: showGrid
                      ? 'radial-gradient(rgba(255, 255, 255, 0.16) 1px, transparent 1px)'
                      : 'none',
                    backgroundSize: '16px 16px',
                    padding: '20px',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '10px',
                      color: 'rgba(255, 255, 255, 0.56)',
                      marginBottom: '12px',
                    }}
                  >
                    Artboard · 1280 × 960 · Tool: {activeTool}
                  </div>

                  {/* Interactive Canvas Artboard */}
                  <div
                    onClick={() => handleSelectLayer(LAYERS[0])}
                    style={{
                      position: 'relative',
                      backgroundColor: TOKENS.colors.background,
                      color: TOKENS.colors.text,
                      borderRadius:
                        selectedLayerId === 'hero-frame' ? inspectRadius : LAYERS[0].radius,
                      padding: '16px',
                      border:
                        selectedLayerId === 'hero-frame'
                          ? '1px solid ' + TOKENS.colors.primary
                          : '1px solid ' + TOKENS.colors.border,
                      cursor: 'pointer',
                      display: 'grid',
                      gap: '10px',
                    }}
                  >
                    {selectedLayerId === 'hero-frame' && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '-18px',
                          left: '0',
                          fontSize: '10px',
                          fontFamily: TOKENS.typography.mono.fontFamily,
                          color: TOKENS.colors.primary,
                        }}
                      >
                        Hero / Frame 01 · {LAYERS[0].w} × {LAYERS[0].h}
                      </span>
                    )}
                    <div
                      style={{
                        fontFamily: TOKENS.typography.display.fontFamily,
                        fontWeight: 500,
                        fontSize: '18px',
                        letterSpacing: '-0.025em',
                        lineHeight: 1.1,
                      }}
                    >
                      Design Tokens v2
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectLayer(LAYERS[1]);
                        }}
                        style={{
                          position: 'relative',
                          backgroundColor: TOKENS.colors.primary,
                          color: TOKENS.colors.background,
                          borderRadius:
                            selectedLayerId === 'cta-pill' ? inspectRadius : LAYERS[1].radius,
                          padding: '6px 12px',
                          fontSize: '11px',
                          fontWeight: 500,
                          outline:
                            selectedLayerId === 'cta-pill'
                              ? '1px solid ' + TOKENS.colors.primary
                              : 'none',
                          outlineOffset: '3px',
                        }}
                      >
                        Primary CTA
                      </div>
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectLayer(LAYERS[2]);
                        }}
                        style={{
                          backgroundColor: TOKENS.colors.surface,
                          color: TOKENS.colors.text,
                          borderRadius:
                            selectedLayerId === 'token-card' ? inspectRadius : LAYERS[2].radius,
                          padding: '6px 10px',
                          fontSize: '11px',
                          border:
                            selectedLayerId === 'token-card'
                              ? '1px solid ' + TOKENS.colors.primary
                              : '1px solid ' + TOKENS.colors.border,
                        }}
                      >
                        Card Surface
                      </div>
                    </div>
                  </div>

                  {/* Selection Dimensions Pill (#0D99FF only) */}
                  <div
                    style={{
                      marginTop: '14px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      backgroundColor: TOKENS.colors.primary,
                      color: TOKENS.colors.background,
                      borderRadius: TOKENS.rounded.sm,
                      padding: '2px 7px',
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '10px',
                    }}
                  >
                    <span>{activeLayer.w} × {activeLayer.h}</span>
                    <span>·</span>
                    <span>R {inspectRadius}</span>
                  </div>
                </div>

                {/* Right Properties Inspector (24px compact controls, 2px radius) */}
                <div
                  style={{
                    backgroundColor: TOKENS.colors.secondary,
                    borderLeft: '1px solid rgba(255, 255, 255, 0.14)',
                    padding: '10px',
                    display: 'grid',
                    alignContent: 'start',
                    gap: '10px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                      color: 'rgba(255, 255, 255, 0.56)',
                    }}
                  >
                    Design · {activeLayer.kind}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    {[
                      { label: 'X', val: activeLayer.x },
                      { label: 'Y', val: activeLayer.y },
                      { label: 'W', val: activeLayer.w },
                      { label: 'H', val: activeLayer.h },
                    ].map((field) => (
                      <div
                        key={field.label}
                        className="fg-ed-input"
                        style={{
                          height: '24px',
                          padding: '0 6px',
                          borderRadius: TOKENS.rounded.sm,
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontFamily: TOKENS.typography.mono.fontFamily,
                          fontSize: '11px',
                        }}
                      >
                        <span style={{ color: 'rgba(255, 255, 255, 0.52)' }}>{field.label}</span>
                        <span>{field.val}</span>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'grid', gap: '5px' }}>
                    <span style={{ color: 'rgba(255, 255, 255, 0.56)', fontSize: '10px' }}>CORNER RADIUS</span>
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      {['2px', '6px', '12px', '9999px'].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setInspectRadius(r)}
                          style={{
                            height: '24px',
                            padding: '0 6px',
                            borderRadius: TOKENS.rounded.sm,
                            border:
                              inspectRadius === r
                                ? '1px solid ' + TOKENS.colors.primary
                                : '1px solid rgba(255, 255, 255, 0.14)',
                            backgroundColor:
                              inspectRadius === r ? TOKENS.colors.primary : 'transparent',
                            color: TOKENS.colors.background,
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '10px',
                          }}
                        >
                          {r === '9999px' ? 'Full' : r}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: '5px' }}>
                    <span style={{ color: 'rgba(255, 255, 255, 0.56)', fontSize: '10px' }}>FILL TOKEN</span>
                    <div
                      style={{
                        height: '24px',
                        padding: '0 6px',
                        borderRadius: TOKENS.rounded.sm,
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '10px',
                      }}
                    >
                      <span
                        style={{
                          width: '12px',
                          height: '12px',
                          borderRadius: TOKENS.rounded.sm,
                          backgroundColor: activeLayer.fill,
                          border: '1px solid rgba(255, 255, 255, 0.28)',
                          flexShrink: 0,
                        }}
                      />
                      <span>{activeLayer.fill}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Color Palette Band (All 12 colors.*) */}
        <section
          style={{
            backgroundColor: TOKENS.colors.surface,
            borderRadius: TOKENS.rounded.lg,
            border: '1px solid ' + TOKENS.colors.border,
            padding: '28px',
            display: 'grid',
            gap: '24px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              borderBottom: '1px solid ' + TOKENS.colors.border,
              paddingBottom: '12px',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: TOKENS.typography.display.fontWeight,
                letterSpacing: TOKENS.typography.display.letterSpacing,
                fontSize: '28px',
              }}
            >
              Color Foundations
            </h2>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.muted,
              }}
            >
              12 TOKENS · SELECTION BLUE + BRAND PENTACHORD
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
                  gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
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
                        backgroundColor: TOKENS.colors.background,
                        border: '1px solid ' + TOKENS.colors.border,
                        borderRadius: TOKENS.rounded.md,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '62px',
                          backgroundColor: hex,
                          borderBottom: '1px solid ' + TOKENS.colors.border,
                          padding: '8px',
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
                        <strong style={{ fontSize: '13px', fontWeight: 500 }}>{key}</strong>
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

        {/* Typography & Radii Two-Column Band */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 0.9fr)',
            gap: '24px',
            alignItems: 'start',
          }}
        >
          {/* Typography (display, body, mono) */}
          <div
            style={{
              backgroundColor: TOKENS.colors.background,
              border: '1px solid ' + TOKENS.colors.border,
              borderRadius: TOKENS.rounded.lg,
              padding: '24px',
              display: 'grid',
              gap: '18px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                borderBottom: '1px solid ' + TOKENS.colors.border,
                paddingBottom: '10px',
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 500,
                  fontSize: '24px',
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
                WHYTE / INTER / WHYTE MONO
              </span>
            </div>

            <div
              data-design-system="typography.display"
              style={{
                padding: '16px',
                borderRadius: TOKENS.rounded.md,
                backgroundColor: TOKENS.colors.surface,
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
                  fontSize: '42px',
                }}
              >
                Where teams design.
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.display · {TOKENS.typography.display.fontFamily} · weight 500 · lh 1.05 ·
                ls -0.025em
              </div>
            </div>

            <div
              data-design-system="typography.body"
              style={{
                padding: '16px',
                borderRadius: TOKENS.rounded.md,
                backgroundColor: TOKENS.colors.surface,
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
                }}
              >
                Marketing editorial copy balances generous legibility with clean humanist geometry,
                while compact 11-12 px labels anchor the multiplayer design editor.
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.body · {TOKENS.typography.body.fontFamily} · weight 400 · lh 1.5 · ls
                -0.005em
              </div>
            </div>

            <div
              data-design-system="typography.mono"
              style={{
                padding: '16px',
                borderRadius: TOKENS.rounded.md,
                backgroundColor: TOKENS.colors.surface,
                display: 'grid',
                gap: '8px',
              }}
            >
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontWeight: TOKENS.typography.mono.fontWeight,
                  fontSize: '14px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                X: 48  Y: 36  W: 1280  H: 960  #0D99FF  radius: 6px
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.mono · {TOKENS.typography.mono.fontFamily} · weight 400
              </div>
            </div>
          </div>

          {/* Corner Radii (all 6 rounded.*) + Components */}
          <div style={{ display: 'grid', gap: '24px' }}>
            <div
              style={{
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '24px',
                display: 'grid',
                gap: '16px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  borderBottom: '1px solid ' + TOKENS.colors.border,
                  paddingBottom: '10px',
                }}
              >
                <h2
                  style={{
                    margin: 0,
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 500,
                    fontSize: '24px',
                    letterSpacing: '-0.025em',
                  }}
                >
                  Corner Radii
                </h2>
                <span
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: TOKENS.colors.muted,
                  }}
                >
                  6 STEPS
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: '10px',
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
                      padding: '12px',
                      display: 'grid',
                      justifyItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <div
                      style={{
                        width: '44px',
                        height: '44px',
                        borderRadius: val,
                        backgroundColor: TOKENS.colors.background,
                        border: '2px solid ' + TOKENS.colors.primary,
                      }}
                    />
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: '12px', fontWeight: 500 }}>{key}</div>
                      <div
                        style={{
                          fontFamily: TOKENS.typography.mono.fontFamily,
                          fontSize: '11px',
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

            {/* Component Specimens (components.button-primary, components.card) */}
            <div
              style={{
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '24px',
                display: 'grid',
                gap: '16px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  borderBottom: '1px solid ' + TOKENS.colors.border,
                  paddingBottom: '10px',
                }}
              >
                <h2
                  style={{
                    margin: 0,
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 500,
                    fontSize: '24px',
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

              <div style={{ display: 'grid', gap: '12px' }}>
                <div
                  style={{
                    padding: '14px',
                    borderRadius: TOKENS.rounded.md,
                    border: '1px solid ' + TOKENS.colors.border,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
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
                      #0D99FF · #FFFFFF · full · 12px
                    </div>
                  </div>
                  <button
                    type="button"
                    data-design-system="components.button-primary"
                    onClick={() => setPublished((v) => !v)}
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
                    {published ? 'Published ✓' : 'Share prototype'}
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
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <strong style={{ fontSize: '14px', fontWeight: 500 }}>card · Surface Container</strong>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '11px',
                        color: TOKENS.colors.muted,
                      }}
                    >
                      #F5F5F5 · 6px · 12px
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                    Clean pale gray card surface framed by hairline borders for modular specs and
                    component documentation.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Spacing Scale Band (All 11 spacing.* including unit) */}
        <section
          style={{
            backgroundColor: TOKENS.colors.background,
            border: '1px solid ' + TOKENS.colors.border,
            borderRadius: TOKENS.rounded.lg,
            padding: '24px',
            display: 'grid',
            gap: '16px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              borderBottom: '1px solid ' + TOKENS.colors.border,
              paddingBottom: '10px',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 500,
                fontSize: '24px',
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
              BASE UNIT 4PX · 11 TOKENS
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
              const label = typeof rawVal === 'number' ? rawVal + 'px (base)' : rawVal;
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
                  <span style={{ fontSize: '12px', fontWeight: 500 }}>{key}</span>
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
                      height: '12px',
                      backgroundColor: TOKENS.colors.surface,
                      borderRadius: TOKENS.rounded.sm,
                      overflow: 'hidden',
                      border: '1px solid ' + TOKENS.colors.border,
                    }}
                  >
                    <div
                      style={{
                        width: pct + '%',
                        height: '100%',
                        backgroundColor:
                          key === 'unit' ? TOKENS.colors.accent : TOKENS.colors.primary,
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
