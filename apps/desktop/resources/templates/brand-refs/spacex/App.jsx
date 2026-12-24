const TOKENS = {
  colors: {
    primary: '#FFFFFF',
    secondary: '#005288',
    background: '#000000',
    surface: '#0A0A0A',
    text: '#FFFFFF',
    muted: '#A7A7A7',
    border: '#1A1A1A',
    accent: '#005288',
  },
  typography: {
    display: {
      fontFamily:
        'D-DIN Condensed, D-DIN, DIN Condensed, Helvetica Neue Condensed, Inter, system-ui, sans-serif',
      fontWeight: 700,
      lineHeight: 1,
      letterSpacing: '0.02em',
    },
    body: {
      fontFamily: 'D-DIN, Helvetica Neue, Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: '0.005em',
    },
    mono: {
      fontFamily: 'ui-monospace, SFMono-Regular, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '0px',
    md: '0px',
    lg: '0px',
    full: '0px',
  },
  spacing: {
    unit: 4,
    xs: '4px',
    sm: '8px',
    md: '16px',
    lg: '24px',
    xl: '32px',
    '2xl': '48px',
    '3xl': '64px',
    '4xl': '96px',
    '5xl': '128px',
    '6xl': '192px',
  },
  components: {
    'button-primary': {
      backgroundColor: '#FFFFFF',
      textColor: '#000000',
      typography: 'typography.body',
      rounded: '0px',
      padding: '16px',
    },
    card: {
      backgroundColor: '#0A0A0A',
      textColor: '#FFFFFF',
      rounded: '0px',
      padding: '16px',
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

const VEHICLES = [
  {
    id: 'starship',
    name: 'STARSHIP',
    mission: 'STARSHIP FLIGHT TEST 9',
    eyebrow: 'UPCOMING LAUNCH · STARBASE, TEXAS',
    altitude: 'ORBITAL · 240 KM',
    stages: '2 REUSABLE STAGES',
    specs: [
      { label: 'HEIGHT', metric: '121 m', imperial: '397 ft' },
      { label: 'DIAMETER', metric: '9 m', imperial: '29.5 ft' },
      { label: 'PAYLOAD TO LEO', metric: '150 t', imperial: '330,000 lb' },
      { label: 'LIFTOFF THRUST', metric: '74.4 MN', imperial: '16.7 M lbf' },
    ],
  },
  {
    id: 'falcon-9',
    name: 'FALCON 9',
    mission: 'STARLINK GROUP 12-4',
    eyebrow: 'ORBITAL CLASS · CAPE CANAVERAL SLC-40',
    altitude: 'LEO · 550 KM',
    stages: '2 STAGES · BOOSTER B1078',
    specs: [
      { label: 'HEIGHT', metric: '70 m', imperial: '229.6 ft' },
      { label: 'DIAMETER', metric: '3.7 m', imperial: '12 ft' },
      { label: 'PAYLOAD TO LEO', metric: '22.8 t', imperial: '50,265 lb' },
      { label: 'LIFTOFF THRUST', metric: '7.6 MN', imperial: '1.71 M lbf' },
    ],
  },
  {
    id: 'falcon-heavy',
    name: 'FALCON HEAVY',
    mission: 'DEEP SPACE TELEMETRY RELAY',
    eyebrow: 'HEAVY LIFT · KENNEDY SPACE CENTER LC-39A',
    altitude: 'GTO · 35,786 KM',
    stages: '3 CORES · 27 MERLIN ENGINES',
    specs: [
      { label: 'HEIGHT', metric: '70 m', imperial: '229.6 ft' },
      { label: 'WIDTH', metric: '12.2 m', imperial: '39.9 ft' },
      { label: 'PAYLOAD TO LEO', metric: '63.8 t', imperial: '140,660 lb' },
      { label: 'LIFTOFF THRUST', metric: '22.8 MN', imperial: '5.13 M lbf' },
    ],
  },
];

const COLOR_GROUPS = [
  {
    label: 'Mission Canvas & Structural Dividers',
    keys: ['background', 'surface', 'border', 'muted'],
  },
  {
    label: 'Primary Contrast & Wordmark Identity',
    keys: ['primary', 'text', 'secondary', 'accent'],
  },
];

function SpaceXWordmark() {
  return (
    <svg width="136" height="18" viewBox="0 0 136 18" fill="none" aria-hidden="true">
      <text
        x="0"
        y="15"
        fill="#FFFFFF"
        fontFamily="D-DIN Condensed, Helvetica Neue Condensed, Inter, system-ui, sans-serif"
        fontWeight="700"
        fontSize="16"
        letterSpacing="4"
      >
        SPACE
      </text>
      {/* Stylized X trajectory sweep using #005288 exclusively on wordmark */}
      <path d="M84 16 L102 3 L107 3 L89 16 Z" fill="#FFFFFF" />
      <path d="M84 3 L94 16 L99 16 L89 3 Z" fill="#FFFFFF" />
      <path d="M98 11 Q114 2 135 1" stroke="#005288" strokeWidth="2.2" fill="none" />
    </svg>
  );
}

function LaunchVehicleSchematic({ vehicleId }) {
  return (
    <svg
      viewBox="0 0 560 320"
      width="100%"
      height="100%"
      style={{ display: 'block', backgroundColor: '#000000' }}
      aria-hidden="true"
    >
      <rect x="0" y="0" width="560" height="320" fill="#000000" />
      {/* Engineering elevation grid */}
      {[40, 80, 120, 160, 200, 240, 280].map((y) => (
        <line key={y} x1="0" y1={y} x2="560" y2={y} stroke="#1A1A1A" strokeWidth="1" />
      ))}
      {[80, 160, 240, 320, 400, 480].map((x) => (
        <line key={x} x1={x} y1="0" x2={x} y2="320" stroke="#1A1A1A" strokeWidth="1" />
      ))}

      {/* Orbital horizon curve */}
      <path d="M0 286 Q280 236 560 286" stroke="#A7A7A7" strokeWidth="1" fill="none" />

      {/* Trajectory parabola */}
      <path
        d="M148 272 Q256 72 528 42"
        stroke="#FFFFFF"
        strokeWidth="1"
        strokeDasharray="4 4"
        fill="none"
      />
      <rect x="524" y="38" width="8" height="8" fill="#FFFFFF" />

      {/* Vehicle technical elevation silhouette */}
      {vehicleId === 'starship' && (
        <g stroke="#FFFFFF" strokeWidth="1.5" fill="none">
          <path d="M138 78 L148 44 L158 78 Z" fill="#0A0A0A" />
          <rect x="138" y="78" width="20" height="88" fill="#0A0A0A" />
          <rect x="138" y="166" width="20" height="106" fill="#0A0A0A" />
          <polygon points="138,144 128,162 138,162" fill="#FFFFFF" />
          <polygon points="158,144 168,162 158,162" fill="#FFFFFF" />
          <polygon points="138,68 131,80 138,80" fill="#FFFFFF" />
          <polygon points="158,68 165,80 158,80" fill="#FFFFFF" />
          <line x1="126" y1="272" x2="170" y2="272" stroke="#A7A7A7" />
        </g>
      )}
      {vehicleId === 'falcon-9' && (
        <g stroke="#FFFFFF" strokeWidth="1.5" fill="none">
          <path d="M141 96 L148 68 L155 96 Z" fill="#0A0A0A" />
          <rect x="142" y="96" width="12" height="176" fill="#0A0A0A" />
          <line x1="142" y1="142" x2="154" y2="142" stroke="#A7A7A7" />
          <line x1="142" y1="272" x2="132" y2="254" stroke="#FFFFFF" />
          <line x1="154" y1="272" x2="164" y2="254" stroke="#FFFFFF" />
        </g>
      )}
      {vehicleId === 'falcon-heavy' && (
        <g stroke="#FFFFFF" strokeWidth="1.5" fill="none">
          <path d="M141 94 L148 68 L155 94 Z" fill="#0A0A0A" />
          <rect x="142" y="94" width="12" height="178" fill="#0A0A0A" />
          <path d="M126 154 L132 138 L138 154 Z" fill="#0A0A0A" />
          <rect x="126" y="154" width="12" height="118" fill="#0A0A0A" />
          <path d="M158 154 L164 138 L170 154 Z" fill="#0A0A0A" />
          <rect x="158" y="154" width="12" height="118" fill="#0A0A0A" />
        </g>
      )}

      {/* Telemetry callout markers */}
      <line x1="176" y1="78" x2="232" y2="78" stroke="#A7A7A7" strokeWidth="1" />
      <text
        x="240"
        y="82"
        fill="#A7A7A7"
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        fontSize="10"
      >
        STAGE 02 · ORBITAL PAYLOAD BAY
      </text>
      <line x1="176" y1="216" x2="232" y2="216" stroke="#A7A7A7" strokeWidth="1" />
      <text
        x="240"
        y="220"
        fill="#A7A7A7"
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        fontSize="10"
      >
        STAGE 01 · VERTICAL RECOVERY CORE
      </text>
    </svg>
  );
}

function App() {
  const [selectedVehicleId, setSelectedVehicleId] = React.useState('starship');
  const [unitSystem, setUnitSystem] = React.useState('METRIC');
  const [sequenceArmed, setSequenceArmed] = React.useState(false);
  const [telemetryFilter, setTelemetryFilter] = React.useState('');

  const activeVehicle = VEHICLES.find((v) => v.id === selectedVehicleId) || VEHICLES[0];
  const filteredSpecs = activeVehicle.specs.filter((row) =>
    row.label.toLowerCase().includes(telemetryFilter.trim().toLowerCase()),
  );

  const spacingEntries = Object.entries(TOKENS.spacing);
  const maxSpacingPx = 192;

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
        body { margin: 0; background: #000000; color: #FFFFFF; }
        button, input { font: inherit; border-radius: 0px; }
        button { cursor: pointer; }
        .sx-outline-btn:hover { background: #FFFFFF !important; color: #000000 !important; }
        .sx-btn:focus-visible, .sx-input:focus-visible { outline: 1px solid #FFFFFF; outline-offset: 2px; }
      `}</style>

      <div
        data-design-system-canvas
        style={{
          maxWidth: '1240px',
          margin: '0 auto',
          padding: '24px 32px 84px',
          display: 'grid',
          gap: '56px',
        }}
      >
        {/* Minimal Mission-Control Top Navigation */}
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
          <SpaceXWordmark />

          <nav style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
            {VEHICLES.map((v) => {
              const active = v.id === selectedVehicleId;
              return (
                <button
                  key={v.id}
                  type="button"
                  className="sx-btn"
                  onClick={() => {
                    setSelectedVehicleId(v.id);
                    setSequenceArmed(false);
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    borderBottom: active
                      ? '1px solid ' + TOKENS.colors.primary
                      : '1px solid transparent',
                    padding: '6px 0',
                    color: active ? TOKENS.colors.primary : TOKENS.colors.muted,
                    fontSize: '12px',
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                  }}
                >
                  {v.name}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            className="sx-btn sx-outline-btn"
            onClick={() => setUnitSystem((u) => (u === 'METRIC' ? 'IMPERIAL' : 'METRIC'))}
            style={{
              height: '38px',
              padding: '0 16px',
              border: '1px solid ' + TOKENS.colors.primary,
              backgroundColor: 'transparent',
              color: TOKENS.colors.primary,
              fontFamily: TOKENS.typography.mono.fontFamily,
              fontSize: '11px',
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              borderRadius: TOKENS.rounded.none,
            }}
          >
            UNITS: {unitSystem}
          </button>
        </header>

        {/* Above-the-Fold Mission Hero + Engineering Telemetry Console */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1.15fr)',
            gap: '28px',
            alignItems: 'stretch',
          }}
        >
          {/* Left Hero Column */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '24px',
              padding: '28px',
              backgroundColor: TOKENS.colors.surface,
              border: '1px solid ' + TOKENS.colors.border,
              borderRadius: TOKENS.rounded.none,
            }}
          >
            <div style={{ display: 'grid', gap: '16px' }}>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: TOKENS.colors.muted,
                }}
              >
                {activeVehicle.eyebrow}
              </div>

              <h1
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  fontSize: '74px',
                  textTransform: 'uppercase',
                  color: TOKENS.colors.primary,
                }}
              >
                {activeVehicle.mission}
              </h1>

              <p
                style={{
                  margin: 0,
                  fontSize: '15px',
                  color: TOKENS.colors.muted,
                  maxWidth: '46ch',
                }}
              >
                Institutional aerospace clarity: rectilinear zero-radius instrumentation, tabular
                telemetry, and condensed uppercase hierarchy on pure black.
              </p>
            </div>

            <div style={{ display: 'grid', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="sx-btn"
                  data-design-system="components.button-primary"
                  data-design-system-role="primary-button"
                  onClick={() => setSequenceArmed((v) => !v)}
                  style={{
                    backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                    color: TOKENS.components['button-primary'].textColor,
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontSize: '13px',
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    border: '1px solid ' + TOKENS.colors.primary,
                    borderRadius: TOKENS.components['button-primary'].rounded,
                    padding: TOKENS.components['button-primary'].padding + ' 24px',
                  }}
                >
                  {sequenceArmed ? 'T-00:00:42 · ARMED' : 'WATCH MISSION'}
                </button>

                <button
                  type="button"
                  className="sx-btn sx-outline-btn"
                  onClick={() => setUnitSystem((u) => (u === 'METRIC' ? 'IMPERIAL' : 'METRIC'))}
                  style={{
                    height: '48px',
                    padding: '0 20px',
                    border: '1px solid ' + TOKENS.colors.primary,
                    backgroundColor: 'transparent',
                    color: TOKENS.colors.primary,
                    fontSize: '12px',
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    borderRadius: TOKENS.rounded.none,
                  }}
                >
                  SWITCH TO {unitSystem === 'METRIC' ? 'IMPERIAL' : 'METRIC'}
                </button>
              </div>

              <div
                role="status"
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  color: sequenceArmed ? TOKENS.colors.primary : TOKENS.colors.muted,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {sequenceArmed
                  ? 'AUTO SEQUENCE ACTIVE · ' + activeVehicle.name + ' · ' + activeVehicle.altitude
                  : activeVehicle.stages + ' · ' + activeVehicle.altitude}
              </div>
            </div>
          </div>

          {/* Right Iconic Mini UI Slice: Engineering Elevation + Tabular Specifications */}
          <div
            style={{
              display: 'grid',
              gridTemplateRows: 'auto 1fr',
              border: '1px solid ' + TOKENS.colors.border,
              backgroundColor: TOKENS.colors.surface,
              borderRadius: TOKENS.rounded.none,
            }}
          >
            <div style={{ borderBottom: '1px solid ' + TOKENS.colors.border, height: '240px' }}>
              <LaunchVehicleSchematic vehicleId={activeVehicle.id} />
            </div>

            <div style={{ padding: '18px 20px', display: 'grid', gap: '14px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                }}
              >
                <span
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    color: TOKENS.colors.muted,
                  }}
                >
                  VEHICLE SPECIFICATIONS · {unitSystem}
                </span>
                <input
                  type="text"
                  className="sx-input"
                  aria-label="Filter vehicle specifications"
                  placeholder="FILTER SPEC..."
                  value={telemetryFilter}
                  onChange={(e) => setTelemetryFilter(e.target.value)}
                  style={{
                    width: '170px',
                    height: '32px',
                    padding: '0 10px',
                    border: '1px solid ' + TOKENS.colors.primary,
                    backgroundColor: 'transparent',
                    color: TOKENS.colors.primary,
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    borderRadius: TOKENS.rounded.none,
                  }}
                />
              </div>

              <div style={{ display: 'grid' }}>
                {filteredSpecs.map((spec) => (
                  <div
                    key={spec.label}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      padding: '10px 0',
                      borderTop: '1px solid ' + TOKENS.colors.border,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '12px',
                        letterSpacing: '0.08em',
                        color: TOKENS.colors.muted,
                      }}
                    >
                      {spec.label}
                    </span>
                    <span
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '14px',
                        color: TOKENS.colors.primary,
                      }}
                    >
                      {unitSystem === 'METRIC' ? spec.metric : spec.imperial}
                    </span>
                  </div>
                ))}
                {filteredSpecs.length === 0 && (
                  <div
                    style={{
                      padding: '12px 0',
                      borderTop: '1px solid ' + TOKENS.colors.border,
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '12px',
                      color: TOKENS.colors.muted,
                    }}
                  >
                    NO SPECIFICATION MATCHING "{telemetryFilter.toUpperCase()}"
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Color Tokens (All 8 colors.*) */}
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
                fontWeight: 700,
                fontSize: '36px',
                letterSpacing: '0.02em',
                textTransform: 'uppercase',
              }}
            >
              COLOR SYSTEM
            </h2>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                letterSpacing: '0.08em',
                color: TOKENS.colors.muted,
              }}
            >
              8 TOKENS · ACHROMATIC UI + WORDMARK NAVY
            </span>
          </div>

          {COLOR_GROUPS.map((group) => (
            <div key={group.label} style={{ display: 'grid', gap: '12px' }}>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: TOKENS.colors.muted,
                }}
              >
                {group.label}
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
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
                        borderRadius: TOKENS.rounded.none,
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
                        <span
                          style={{
                            fontSize: '12px',
                            textTransform: 'uppercase',
                            letterSpacing: '0.06em',
                          }}
                        >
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

        {/* Typography + Rectilinear Geometry (all 5 rounded.*) + Components */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 0.95fr)',
            gap: '24px',
            borderTop: '1px solid ' + TOKENS.colors.border,
            paddingTop: '28px',
          }}
        >
          <div style={{ display: 'grid', gap: '16px', alignContent: 'start' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 700,
                  fontSize: '32px',
                  letterSpacing: '0.02em',
                  textTransform: 'uppercase',
                }}
              >
                TYPOGRAPHY
              </h2>
              <span
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  letterSpacing: '0.08em',
                  color: TOKENS.colors.muted,
                }}
              >
                D-DIN CONDENSED · D-DIN · MONO
              </span>
            </div>

            <div
              data-design-system="typography.display"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                padding: '18px',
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
                  fontSize: '46px',
                  textTransform: 'uppercase',
                }}
              >
                MAKING LIFE MULTIPLANETARY
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.display · D-DIN Condensed · 700 · lh 1 · ls 0.02em
              </div>
            </div>

            <div
              data-design-system="typography.body"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                padding: '18px',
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
                D-DIN regular carries mission briefings and vehicle specifications with technical
                directness inspired by industrial engineering drawings.
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.body · {TOKENS.typography.body.fontFamily} · 400 · lh 1.5 · ls 0.005em
              </div>
            </div>

            <div
              data-design-system="typography.mono"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                padding: '18px',
                display: 'grid',
                gap: '8px',
              }}
            >
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontWeight: TOKENS.typography.mono.fontWeight,
                  fontSize: '13px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                T+00:08:42 · VELOCITY 27,480 KM/H · ALTITUDE 240.2 KM · STAGE 2 SECO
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

          <div style={{ display: 'grid', gap: '20px', alignContent: 'start' }}>
            <div style={{ display: 'grid', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2
                  style={{
                    margin: 0,
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 700,
                    fontSize: '32px',
                    letterSpacing: '0.02em',
                    textTransform: 'uppercase',
                  }}
                >
                  RECTILINEAR RADII
                </h2>
                <span
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: TOKENS.colors.muted,
                  }}
                >
                  5 TOKENS · ALL 0PX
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
                      borderRadius: val,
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
                        backgroundColor: TOKENS.colors.background,
                        border: '1px solid ' + TOKENS.colors.primary,
                      }}
                    />
                    <div style={{ textAlign: 'center' }}>
                      <div
                        style={{
                          fontSize: '11px',
                          textTransform: 'uppercase',
                          letterSpacing: '0.06em',
                        }}
                      >
                        {key}
                      </div>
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

            <div style={{ display: 'grid', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2
                  style={{
                    margin: 0,
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 700,
                    fontSize: '32px',
                    letterSpacing: '0.02em',
                    textTransform: 'uppercase',
                  }}
                >
                  COMPONENTS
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
                  backgroundColor: TOKENS.colors.surface,
                  border: '1px solid ' + TOKENS.colors.border,
                  padding: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    button-primary
                  </div>
                  <div
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '11px',
                      color: TOKENS.colors.muted,
                    }}
                  >
                    #FFFFFF · #000000 · 0px · 16px
                  </div>
                </div>
                <button
                  type="button"
                  data-design-system="components.button-primary"
                  onClick={() => setSequenceArmed((v) => !v)}
                  style={{
                    backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                    color: TOKENS.components['button-primary'].textColor,
                    fontFamily: TOKENS.typography.body.fontFamily,
                    border: '1px solid ' + TOKENS.colors.primary,
                    borderRadius: TOKENS.components['button-primary'].rounded,
                    padding: TOKENS.components['button-primary'].padding + ' 20px',
                    fontSize: '12px',
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                  }}
                >
                  {sequenceArmed ? 'ARMED' : 'LEARN MORE'}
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
                  <span style={{ fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    card · Mission Band
                  </span>
                  <span
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '11px',
                      color: TOKENS.colors.muted,
                    }}
                  >
                    #0A0A0A · 0px · 16px
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                  Zero-radius flat mission panel bounded strictly by #1A1A1A hairline geometry.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Spacing Scale (All 11 spacing.* including unit, up to 192px) */}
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
                fontWeight: 700,
                fontSize: '32px',
                letterSpacing: '0.02em',
                textTransform: 'uppercase',
              }}
            >
              SPACING SCALE
            </h2>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '11px',
                letterSpacing: '0.08em',
                color: TOKENS.colors.muted,
              }}
            >
              UNIT 4PX · MAX 192PX · 11 TOKENS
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
              const pct = Math.max(2, Math.round((px / maxSpacingPx) * 100));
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
                  <span
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '12px',
                      textTransform: 'uppercase',
                    }}
                  >
                    {key}
                  </span>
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
                      borderRadius: TOKENS.rounded.none,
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
