const TOKENS = {
  colors: {
    primary: '#FA520F',
    secondary: '#FFCD43',
    background: '#FAF7F2',
    surface: '#FFFFFF',
    text: '#0F0E0E',
    muted: '#5C5A55',
    border: '#E5E0D8',
    accent: '#FA520F',
    yellow: '#FFCD43',
    amber: '#FFA500',
    ember: '#E84A1A',
    flameRed: '#C8210C',
  },
  typography: {
    display: {
      fontFamily: 'GT America, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.1,
      letterSpacing: '-0.02em',
    },
    body: {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.55,
      letterSpacing: '-0.005em',
    },
    mono: {
      fontFamily: 'JetBrains Mono, ui-monospace, monospace',
      fontWeight: 400,
    },
  },
  rounded: {
    none: '0px',
    sm: '4px',
    md: '8px',
    lg: '12px',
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
      backgroundColor: '#FA520F',
      textColor: '#FAF7F2',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#FFFFFF',
      textColor: '#0F0E0E',
      rounded: '8px',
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
  const vsPaper = contrastRatio(hex, '#FAF7F2');
  const vsInk = contrastRatio(hex, '#0F0E0E');
  const ratio = hex === '#FAF7F2' || hex === '#FFFFFF' ? vsInk : vsPaper;
  const onColor = contrastRatio(hex, '#FAF7F2') >= vsInk ? '#FAF7F2' : '#0F0E0E';
  const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA Large' : 'Accent';
  return { ratio: ratio.toFixed(1) + ':1', grade, onColor };
}

const MODELS = [
  {
    id: 'mistral-large-latest',
    name: 'Mistral Large 2',
    context: '128k tokens',
    latency: '142 tok/s',
    weights: '123B Dense',
    summary: 'Flagship multilingual reasoning, structured tool calling, and long-document synthesis.',
    output: '{\n  "model": "mistral-large-latest",\n  "finish_reason": "stop",\n  "summary": "Warm paper surfaces paired with restrained flame accents."\n}',
  },
  {
    id: 'codestral-latest',
    name: 'Codestral',
    context: '256k tokens',
    latency: '198 tok/s',
    weights: '22B Code',
    summary: 'Low-latency fill-in-the-middle code generation across 80+ programming languages.',
    output: '{\n  "model": "codestral-latest",\n  "finish_reason": "stop",\n  "patch": "export const theme = { paper: \'#FAF7F2\', primary: \'#FA520F\' };"\n}',
  },
  {
    id: 'ministral-8b',
    name: 'Ministral 8B',
    context: '128k tokens',
    latency: '310 tok/s',
    weights: '8B Edge',
    summary: 'Fast on-device and edge-ready inference with sliding-window attention.',
    output: '{\n  "model": "ministral-8b-latest",\n  "finish_reason": "stop",\n  "classification": { "domain": "editorial-ai", "confidence": 0.99 }\n}',
  },
];

const COLOR_GROUPS = [
  {
    label: 'Warm Paper, Surface & Ink',
    keys: ['background', 'surface', 'border', 'muted', 'text'],
  },
  {
    label: 'Flame Spectrum & Brand Accents',
    keys: ['primary', 'accent', 'secondary', 'yellow', 'amber', 'ember', 'flameRed'],
  },
];

function MistralMark() {
  return (
    <svg width="34" height="24" viewBox="0 0 35 25" fill="none" aria-hidden="true">
      <rect x="0" y="0" width="5" height="5" fill="#FFCD43" />
      <rect x="30" y="0" width="5" height="5" fill="#FFCD43" />
      <rect x="0" y="5" width="10" height="5" fill="#FFA500" />
      <rect x="25" y="5" width="10" height="5" fill="#FFA500" />
      <rect x="0" y="10" width="35" height="5" fill="#FA520F" />
      <rect x="0" y="15" width="5" height="5" fill="#E84A1A" />
      <rect x="15" y="15" width="5" height="5" fill="#E84A1A" />
      <rect x="30" y="15" width="5" height="5" fill="#E84A1A" />
      <rect x="0" y="20" width="10" height="5" fill="#C8210C" />
      <rect x="25" y="20" width="10" height="5" fill="#C8210C" />
    </svg>
  );
}

function FlameHeroIllustration() {
  return (
    <svg
      viewBox="0 0 420 260"
      width="100%"
      height="100%"
      style={{ display: 'block' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="mistralFlame" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFCD43" />
          <stop offset="35%" stopColor="#FFA500" />
          <stop offset="70%" stopColor="#E84A1A" />
          <stop offset="100%" stopColor="#C8210C" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="420" height="260" fill="#FAF7F2" />
      {/* Editorial stepped wind strata — the single page hero flame figure */}
      <rect x="18" y="20" width="384" height="36" fill="#FFCD43" />
      <rect x="48" y="56" width="354" height="36" fill="#FFA500" />
      <rect x="18" y="92" width="340" height="38" fill="#FA520F" />
      <rect x="76" y="130" width="326" height="38" fill="#E84A1A" />
      <rect x="18" y="168" width="360" height="38" fill="#C8210C" />
      <rect x="128" y="206" width="274" height="34" fill="url(#mistralFlame)" />
      {/* Precision editorial registration marks */}
      <line x1="18" y1="12" x2="402" y2="12" stroke="#E5E0D8" strokeWidth="1" />
      <line x1="18" y1="248" x2="402" y2="248" stroke="#E5E0D8" strokeWidth="1" />
      <rect x="18" y="20" width="384" height="220" fill="none" stroke="#E5E0D8" strokeWidth="1" />
    </svg>
  );
}

function App() {
  const [selectedModelId, setSelectedModelId] = React.useState('mistral-large-latest');
  const [codeLang, setCodeLang] = React.useState('TypeScript');
  const [executed, setExecuted] = React.useState(false);
  const [temperature, setTemperature] = React.useState('0.2');

  const activeModel = MODELS.find((m) => m.id === selectedModelId) || MODELS[0];

  const handleModelChange = (id) => {
    setSelectedModelId(id);
    setExecuted(false);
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
        body { margin: 0; background: #FAF7F2; color: #0F0E0E; }
        button, input { font: inherit; }
        button { cursor: pointer; }
        .ms-card { transition: box-shadow 0.15s ease; }
        .ms-card:hover { box-shadow: 0 6px 18px -12px rgba(15, 14, 14, 0.22); }
        .ms-btn:focus-visible, .ms-input:focus-visible { outline: 2px solid #FA520F; outline-offset: 2px; }
      `}</style>

      <div
        data-design-system-canvas
        style={{
          maxWidth: '1220px',
          margin: '0 auto',
          padding: '28px 32px 76px',
          display: 'grid',
          gap: '48px',
        }}
      >
        {/* French Editorial Publication Masthead */}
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
            <MistralMark />
            <div>
              <div
                style={{
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 500,
                  fontSize: '20px',
                  letterSpacing: '-0.02em',
                  lineHeight: 1.1,
                }}
              >
                Mistral AI
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                PARIS · DESIGN SYSTEM MONOGRAPH · ALPHA
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {MODELS.map((m) => {
              const active = m.id === selectedModelId;
              return (
                <button
                  key={m.id}
                  type="button"
                  className="ms-btn"
                  onClick={() => handleModelChange(m.id)}
                  style={{
                    height: '34px',
                    padding: '0 14px',
                    borderRadius: TOKENS.rounded.full,
                    border:
                      '1px solid ' + (active ? TOKENS.colors.text : TOKENS.colors.border),
                    backgroundColor: active ? TOKENS.colors.surface : 'transparent',
                    color: active ? TOKENS.colors.text : TOKENS.colors.muted,
                    fontSize: '12px',
                    fontWeight: 400,
                  }}
                >
                  {m.name}
                </button>
              );
            })}
            <button
              type="button"
              className="ms-btn"
              data-design-system="components.button-primary"
              data-design-system-role="primary-button"
              onClick={() => setExecuted((v) => !v)}
              style={{
                backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                color: TOKENS.components['button-primary'].textColor,
                fontFamily: TOKENS.typography.body.fontFamily,
                fontWeight: 500,
                fontSize: '13px',
                lineHeight: 1,
                border: 'none',
                borderRadius: TOKENS.components['button-primary'].rounded,
                padding: TOKENS.components['button-primary'].padding + ' 20px',
              }}
            >
              {executed ? '200 OK · ' + activeModel.latency : 'Run inference'}
            </button>
          </div>
        </header>

        {/* Above-the-Fold Hero: Editorial Headline + Single Flame Wind Figure */}
        <section style={{ display: 'grid', gap: '28px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 0.85fr)',
              gap: '32px',
              alignItems: 'center',
            }}
          >
            <div style={{ display: 'grid', gap: '18px' }}>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  color: TOKENS.colors.ember,
                  letterSpacing: '0.04em',
                }}
              >
                FIG. 01 · OPEN & PORTABLE FRONTIER MODELS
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
                Frontier AI.
                <br />
                In your hands.
              </h1>
              <p
                style={{
                  margin: 0,
                  fontSize: '16px',
                  color: TOKENS.colors.muted,
                  maxWidth: '48ch',
                }}
              >
                Warm cream paper grounds long-form technical writing, while flame-orange focuses
                action and code blocks read as editorial figures.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="ms-btn"
                  onClick={() => setExecuted((v) => !v)}
                  style={{
                    height: '40px',
                    padding: '0 20px',
                    borderRadius: TOKENS.rounded.sm,
                    border: 'none',
                    backgroundColor: TOKENS.colors.primary,
                    color: TOKENS.colors.surface,
                    fontSize: '14px',
                    fontWeight: 500,
                  }}
                >
                  {executed ? 'Response received' : 'Test endpoint'}
                </button>
                <button
                  type="button"
                  className="ms-btn"
                  onClick={() => setTemperature((t) => (t === '0.2' ? '0.7' : '0.2'))}
                  style={{
                    height: '40px',
                    padding: '0 16px',
                    borderRadius: TOKENS.rounded.sm,
                    border: '1px solid ' + TOKENS.colors.border,
                    backgroundColor: 'transparent',
                    color: TOKENS.colors.text,
                    fontSize: '13px',
                  }}
                >
                  temperature: {temperature}
                </button>
                <span
                  role="status"
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '12px',
                    color: executed ? TOKENS.colors.flameRed : TOKENS.colors.muted,
                  }}
                >
                  {executed
                    ? '✓ ' + activeModel.id + ' · ' + activeModel.latency
                    : activeModel.context + ' · ' + activeModel.weights}
                </span>
              </div>
            </div>

            <div
              style={{
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                backgroundColor: TOKENS.colors.surface,
                padding: '12px',
              }}
            >
              <FlameHeroIllustration />
              <div
                style={{
                  marginTop: '8px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                <span>FLAME STRATA · HERO FIGURE</span>
                <span>#FFCD43 → #C8210C</span>
              </div>
            </div>
          </div>

          {/* Iconic Mini UI Slice: Editorial Model Spec + Flame-Highlighted Code Figure */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 0.85fr) minmax(0, 1.25fr)',
              gap: '20px',
              alignItems: 'stretch',
            }}
          >
            {/* Model Spec Sheet Card */}
            <div
              className="ms-card"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '16px',
              }}
            >
              <div style={{ display: 'grid', gap: '12px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    borderBottom: '1px solid ' + TOKENS.colors.border,
                    paddingBottom: '10px',
                  }}
                >
                  <span style={{ fontSize: '15px', fontWeight: 500 }}>{activeModel.name}</span>
                  <span
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '11px',
                      padding: '3px 9px',
                      borderRadius: TOKENS.rounded.full,
                      backgroundColor: TOKENS.colors.background,
                      border: '1px solid ' + TOKENS.colors.border,
                      color: TOKENS.colors.ember,
                    }}
                  >
                    {activeModel.weights}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '14px', color: TOKENS.colors.muted }}>
                  {activeModel.summary}
                </p>
                <div style={{ display: 'grid', gap: '8px' }}>
                  {[
                    { k: 'MODEL ID', v: activeModel.id },
                    { k: 'CONTEXT WINDOW', v: activeModel.context },
                    { k: 'THROUGHPUT', v: activeModel.latency },
                    { k: 'TEMPERATURE', v: temperature },
                  ].map((row) => (
                    <div
                      key={row.k}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        paddingTop: '6px',
                        borderTop: '1px solid ' + TOKENS.colors.border,
                        fontSize: '12px',
                      }}
                    >
                      <span
                        style={{
                          fontFamily: TOKENS.typography.mono.fontFamily,
                          color: TOKENS.colors.muted,
                        }}
                      >
                        {row.k}
                      </span>
                      <span style={{ fontFamily: TOKENS.typography.mono.fontFamily }}>
                        {row.v}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Editorial Code Figure with Flame Syntax Accents */}
            <div
              className="ms-card"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 16px',
                  borderBottom: '1px solid ' + TOKENS.colors.border,
                  backgroundColor: TOKENS.colors.background,
                }}
              >
                <div style={{ display: 'flex', gap: '6px' }}>
                  {['TypeScript', 'Python', 'JSON Output'].map((tab) => {
                    const active = codeLang === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        className="ms-btn"
                        onClick={() => setCodeLang(tab)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: TOKENS.rounded.sm,
                          border:
                            '1px solid ' + (active ? TOKENS.colors.border : 'transparent'),
                          backgroundColor: active ? TOKENS.colors.surface : 'transparent',
                          color: active ? TOKENS.colors.text : TOKENS.colors.muted,
                          fontFamily: TOKENS.typography.mono.fontFamily,
                          fontSize: '11px',
                        }}
                      >
                        {tab}
                      </button>
                    );
                  })}
                </div>
                <span
                  style={{
                    fontFamily: TOKENS.typography.mono.fontFamily,
                    fontSize: '11px',
                    color: TOKENS.colors.muted,
                  }}
                >
                  {executed ? 'LIVE RESPONSE' : 'EDITORIAL FIGURE 02'}
                </span>
              </div>

              <pre
                style={{
                  margin: 0,
                  padding: '18px',
                  backgroundColor: TOKENS.colors.background,
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '12px',
                  lineHeight: 1.65,
                  color: TOKENS.colors.text,
                  flex: 1,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {codeLang === 'JSON Output' || executed ? (
                  <span>
                    <span style={{ color: TOKENS.colors.muted }}>{'// ' + activeModel.id + ' · temp=' + temperature + '\n'}</span>
                    <span style={{ color: TOKENS.colors.flameRed }}>{activeModel.output}</span>
                  </span>
                ) : codeLang === 'Python' ? (
                  <span>
                    <span style={{ color: TOKENS.colors.flameRed }}>from</span> mistralai{' '}
                    <span style={{ color: TOKENS.colors.flameRed }}>import</span> Mistral{'\n'}
                    client = Mistral(api_key=env[<span style={{ color: TOKENS.colors.ember }}>"MISTRAL_API_KEY"</span>]){'\n'}
                    res = client.chat.complete({'\n'}
                    {'    '}model=<span style={{ color: TOKENS.colors.primary }}>"{activeModel.id}"</span>,{'\n'}
                    {'    '}temperature=<span style={{ color: TOKENS.colors.amber }}>{temperature}</span>,{'\n'}
                    {'    '}messages=[{'{'}<span style={{ color: TOKENS.colors.ember }}>"role"</span>: <span style={{ color: TOKENS.colors.ember }}>"user"</span>, <span style={{ color: TOKENS.colors.ember }}>"content"</span>: <span style={{ color: TOKENS.colors.ember }}>"Summarize token grammar"</span>{'}'}]{'\n'}
                    )
                  </span>
                ) : (
                  <span>
                    <span style={{ color: TOKENS.colors.flameRed }}>const</span> response ={' '}
                    <span style={{ color: TOKENS.colors.flameRed }}>await</span> client.chat.complete({'{\n'}
                    {'  '}model: <span style={{ color: TOKENS.colors.primary }}>'{activeModel.id}'</span>,{'\n'}
                    {'  '}temperature: <span style={{ color: TOKENS.colors.amber }}>{temperature}</span>,{'\n'}
                    {'  '}messages: [{'{'} role: <span style={{ color: TOKENS.colors.ember }}>'user'</span>, content: <span style={{ color: TOKENS.colors.ember }}>'Audit system tokens'</span> {'}'}],{'\n'}
                    {'}'});
                  </span>
                )}
              </pre>
            </div>
          </div>
        </section>

        {/* Color Foundations (All 12 colors.*) */}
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
                fontSize: '32px',
                letterSpacing: '-0.02em',
              }}
            >
              Color Tokens
            </h2>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.muted,
              }}
            >
              12 TOKENS · WARM PAPER + FLAME SPECTRUM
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
                  gridTemplateColumns:
                    group.keys.length === 5
                      ? 'repeat(5, minmax(0, 1fr))'
                      : 'repeat(7, minmax(0, 1fr))',
                  gap: '10px',
                }}
              >
                {group.keys.map((key) => {
                  const hex = TOKENS.colors[key];
                  const meta = contrastMeta(hex);
                  return (
                    <div
                      key={key}
                      data-design-system={'colors.' + key}
                      className="ms-card"
                      style={{
                        backgroundColor: TOKENS.colors.surface,
                        border: '1px solid ' + TOKENS.colors.border,
                        borderRadius: TOKENS.rounded.md,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '58px',
                          backgroundColor: hex,
                          borderBottom: '1px solid ' + TOKENS.colors.border,
                          padding: '7px 8px',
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
                      <div style={{ padding: '9px', display: 'grid', gap: '2px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 500 }}>{key}</span>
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

        {/* Typography + Radii + Components */}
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
                  fontWeight: 500,
                  fontSize: '28px',
                  letterSpacing: '-0.02em',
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
                GT AMERICA · INTER · JETBRAINS MONO
              </span>
            </div>

            <div
              data-design-system="typography.display"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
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
                  fontSize: '38px',
                }}
              >
                Open models built for scientific clarity.
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.display · {TOKENS.typography.display.fontFamily} · 500 · lh 1.1 · ls
                -0.02em
              </div>
            </div>

            <div
              data-design-system="typography.body"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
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
                Editorial body paragraphs run at comfortable 1.55 line height on warm cream paper
                so technical reports remain calm over long reading sessions.
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.mono.fontFamily,
                  fontSize: '11px',
                  color: TOKENS.colors.muted,
                }}
              >
                typography.body · {TOKENS.typography.body.fontFamily} · 400 · lh 1.55 · ls -0.005em
              </div>
            </div>

            <div
              data-design-system="typography.mono"
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.md,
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
                }}
              >
                mistral-large-latest · context: 128000 · temp: 0.2 · #FA520F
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
                    fontWeight: 500,
                    fontSize: '28px',
                    letterSpacing: '-0.02em',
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
                  5 TOKENS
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
                        backgroundColor: TOKENS.colors.background,
                        border: '2px solid ' + TOKENS.colors.primary,
                      }}
                    />
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: '12px', fontWeight: 500 }}>{key}</div>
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
                    fontWeight: 500,
                    fontSize: '28px',
                    letterSpacing: '-0.02em',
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
                  backgroundColor: TOKENS.colors.surface,
                  border: '1px solid ' + TOKENS.colors.border,
                  borderRadius: TOKENS.rounded.md,
                  padding: '14px',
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
                    #FA520F · #FAF7F2 · full · 12px
                  </div>
                </div>
                <button
                  type="button"
                  data-design-system="components.button-primary"
                  onClick={() => setExecuted((v) => !v)}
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
                  {executed ? 'Executed' : 'Deploy API'}
                </button>
              </div>

              <div
                data-design-system="components.card"
                className="ms-card"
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
                  <span style={{ fontSize: '14px', fontWeight: 500 }}>card · White on Cream</span>
                  <span
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '11px',
                      color: TOKENS.colors.muted,
                    }}
                  >
                    #FFFFFF · 8px · 12px
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                  Flat white container lifted only on hover against #FAF7F2 paper with a warm
                  #E5E0D8 hairline rule.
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
                letterSpacing: '-0.02em',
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
