const TOKENS = {
  colors: {
    primary: '#000000',
    secondary: '#FFFFFF',
    background: '#FFFFFF',
    surface: '#F4F4F4',
    text: '#0A0A0A',
    muted: '#737373',
    border: '#E5E5E5',
    accent: '#000000',
  },
  typography: {
    display: {
      fontFamily: 'Söhne, Inter Display, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.05,
      letterSpacing: '-0.025em',
    },
    body: {
      fontFamily: 'Söhne, Inter, system-ui, sans-serif',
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
      backgroundColor: '#000000',
      textColor: '#FFFFFF',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#F4F4F4',
      textColor: '#0A0A0A',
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
  const vsWhite = contrastRatio(hex, '#FFFFFF');
  const vsBlack = contrastRatio(hex, '#000000');
  const ratio = hex === '#FFFFFF' ? vsBlack : vsWhite;
  const onColor = vsWhite >= vsBlack ? '#FFFFFF' : '#000000';
  const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA Large' : 'Surface';
  return { ratio: ratio.toFixed(1) + ':1', grade, onColor };
}

const VOICES = [
  {
    id: '9BWtsMINqrJLrRacOk9x',
    name: 'Aria',
    role: 'Editorial Narration',
    tags: ['EN-US', 'Warm', '44.1 kHz'],
    timecode: '00:08 / 00:24',
    sample: 'Every pause, inflection, and breath carries the cadence of natural human speech.',
    bars: [22, 38, 62, 46, 84, 52, 30, 74, 92, 64, 40, 26, 58, 86, 70, 44, 34, 78, 96, 60, 48, 32, 66, 82, 54, 36, 28, 72, 88, 62, 42, 30, 56, 76, 48, 34],
  },
  {
    id: '21m00Tcm4TlvDq8ikWAM',
    name: 'Marcus',
    role: 'Documentary Studio',
    tags: ['EN-GB', 'Measured', '48 kHz'],
    timecode: '00:11 / 00:31',
    sample: 'Monochrome precision removes every distraction until only the voice remains.',
    bars: [18, 28, 44, 72, 60, 48, 88, 76, 54, 36, 62, 94, 80, 52, 38, 24, 50, 68, 86, 72, 44, 30, 58, 90, 74, 46, 32, 64, 82, 56, 40, 26, 48, 66, 42, 28],
  },
  {
    id: 'EXAVITQu4vr4xnSDxMaL',
    name: 'Elena',
    role: 'Conversational AI',
    tags: ['Multilingual', 'Clear', 'Low Latency'],
    timecode: '00:05 / 00:18',
    sample: 'Low-latency synthesis streams natural dialogue across thirty-two languages in real time.',
    bars: [32, 56, 42, 78, 66, 38, 52, 84, 70, 46, 34, 68, 92, 58, 44, 62, 80, 50, 36, 74, 88, 60, 42, 28, 64, 82, 54, 38, 70, 86, 52, 40, 60, 76, 44, 30],
  },
  {
    id: 'TxGEqnHWrfWFTfGW9XjX',
    name: 'Kenji',
    role: 'Audio Magazine',
    tags: ['JA / EN', 'Crisp', 'Studio'],
    timecode: '00:14 / 00:29',
    sample: 'Balanced room tone and studio clarity turn written essays into living audio editions.',
    bars: [24, 40, 54, 36, 68, 86, 58, 42, 76, 94, 66, 48, 32, 60, 78, 50, 38, 72, 88, 64, 46, 30, 56, 84, 68, 44, 34, 62, 90, 58, 42, 28, 52, 70, 46, 26],
  },
];

const COLOR_GROUPS = [
  {
    label: 'Canvas & Surface Bands',
    keys: ['background', 'secondary', 'surface', 'border'],
  },
  {
    label: 'Monochrome Ink & Actions',
    keys: ['primary', 'accent', 'text', 'muted'],
  },
];

function ElevenMark() {
  return (
    <svg width="20" height="22" viewBox="0 0 20 22" fill="none" aria-hidden="true">
      <rect x="2" y="1" width="5" height="20" fill="#000000" />
      <rect x="12" y="1" width="5" height="20" fill="#000000" />
    </svg>
  );
}

function App() {
  const [selectedVoiceId, setSelectedVoiceId] = React.useState(VOICES[0].id);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [modelMode, setModelMode] = React.useState('Multilingual v2');
  const [scriptText, setScriptText] = React.useState(VOICES[0].sample);
  const [synthesized, setSynthesized] = React.useState(false);

  const activeVoice = VOICES.find((v) => v.id === selectedVoiceId) || VOICES[0];

  const handleSelectVoice = (voice) => {
    setSelectedVoiceId(voice.id);
    setScriptText(voice.sample);
    setSynthesized(false);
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
        body { margin: 0; background: #FFFFFF; color: #0A0A0A; }
        button, input { font: inherit; }
        button { cursor: pointer; }
        .el-input:focus { border-color: #000000 !important; outline: none; }
        .el-btn:focus-visible { outline: 2px solid #000000; outline-offset: 2px; }
        .el-voice-card { transition: transform 0.15s ease, border-color 0.15s ease; }
        .el-voice-card:hover { transform: translateY(-2px); border-color: #000000 !important; }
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
        {/* Minimal Monochrome Masthead */}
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
            <ElevenMark />
            <span
              style={{
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 500,
                fontSize: '20px',
                letterSpacing: '-0.025em',
                color: TOKENS.colors.primary,
              }}
            >
              ElevenLabs
            </span>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '11px',
                color: TOKENS.colors.muted,
                marginLeft: '6px',
              }}
            >
              AUDIO EDITORIAL SPECIMEN
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {['Multilingual v2', 'Flash v2.5'].map((mode) => {
              const active = modelMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  className="el-btn"
                  onClick={() => setModelMode(mode)}
                  style={{
                    height: '36px',
                    padding: '0 14px',
                    borderRadius: TOKENS.rounded.md,
                    border:
                      '1px solid ' + (active ? TOKENS.colors.primary : TOKENS.colors.border),
                    backgroundColor: TOKENS.colors.background,
                    color: active ? TOKENS.colors.primary : TOKENS.colors.muted,
                    fontSize: '13px',
                  }}
                >
                  {mode}
                </button>
              );
            })}
            <button
              type="button"
              className="el-btn"
              data-design-system="components.button-primary"
              data-design-system-role="primary-button"
              onClick={() => {
                setSynthesized(true);
                setIsPlaying(true);
              }}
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
              {synthesized ? 'Synthesized · 240 ms' : 'Synthesize speech'}
            </button>
          </div>
        </header>

        {/* Above-the-Fold Hero: Oversized Monochrome Headline + Inline Pill Audio Player */}
        <section style={{ display: 'grid', gap: '28px' }}>
          <div style={{ display: 'grid', gap: '14px', maxWidth: '920px' }}>
            <div
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.muted,
              }}
            >
              VOICE SYNTHESIS · {modelMode.toUpperCase()} · {activeVoice.name.toUpperCase()} ({activeVoice.id.slice(0, 8)})
            </div>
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
              The most realistic voice
              <br />
              AI platform.
            </h1>
          </div>

          {/* Signature Pill-Shaped Inline Audio Player */}
          <div
            style={{
              backgroundColor: TOKENS.colors.surface,
              border: '1px solid ' + TOKENS.colors.border,
              borderRadius: TOKENS.rounded.full,
              padding: '12px 22px 12px 12px',
              display: 'grid',
              gridTemplateColumns: 'auto minmax(0, 1fr) auto',
              alignItems: 'center',
              gap: '20px',
            }}
          >
            <button
              type="button"
              className="el-btn"
              aria-label={isPlaying ? 'Pause voice preview' : 'Play voice preview'}
              onClick={() => setIsPlaying((v) => !v)}
              style={{
                width: '48px',
                height: '48px',
                borderRadius: TOKENS.rounded.full,
                border: 'none',
                backgroundColor: TOKENS.colors.primary,
                color: TOKENS.colors.background,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {isPlaying ? (
                <svg width="14" height="16" viewBox="0 0 14 16" fill="none" aria-hidden="true">
                  <rect x="1" y="1" width="4" height="14" fill="#FFFFFF" />
                  <rect x="9" y="1" width="4" height="14" fill="#FFFFFF" />
                </svg>
              ) : (
                <svg width="14" height="16" viewBox="0 0 14 16" fill="none" aria-hidden="true">
                  <polygon points="2,1 14,8 2,15" fill="#FFFFFF" />
                </svg>
              )}
            </button>

            {/* Monochrome Waveform Bars */}
            <div
              style={{
                height: '44px',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                overflow: 'hidden',
              }}
              aria-label="Audio waveform"
            >
              {activeVoice.bars.map((bar, idx) => {
                const played = isPlaying ? idx < 22 : idx < 11;
                const modHeight = isPlaying
                  ? Math.max(16, Math.min(100, bar + ((idx % 3) - 1) * 14))
                  : bar;
                return (
                  <span
                    key={idx}
                    style={{
                      flex: 1,
                      height: modHeight + '%',
                      borderRadius: TOKENS.rounded.full,
                      backgroundColor: played ? TOKENS.colors.text : TOKENS.colors.muted,
                      opacity: played ? 1 : 0.45,
                      transition: 'height 0.25s ease, background-color 0.2s ease',
                    }}
                  />
                );
              })}
            </div>

            <div
              style={{
                textAlign: 'right',
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '12px',
                color: TOKENS.colors.muted,
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
              }}
            >
              <div style={{ color: TOKENS.colors.text }}>
                {isPlaying ? 'PLAYING · ' + activeVoice.timecode : activeVoice.timecode}
              </div>
              <div style={{ fontSize: '11px' }}>{activeVoice.name} · {modelMode}</div>
            </div>
          </div>

          {/* Interactive Voice Library + Synthesis Prompt Strip */}
          <div
            style={{
              backgroundColor: TOKENS.colors.surface,
              border: '1px solid ' + TOKENS.colors.border,
              borderRadius: TOKENS.rounded.lg,
              padding: '20px',
              display: 'grid',
              gap: '16px',
            }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) auto',
                gap: '12px',
                alignItems: 'center',
              }}
            >
              <input
                type="text"
                className="el-input"
                aria-label="Voice synthesis script"
                value={scriptText}
                onChange={(e) => {
                  setScriptText(e.target.value);
                  setSynthesized(false);
                }}
                style={{
                  height: '40px',
                  padding: '0 14px',
                  borderRadius: TOKENS.rounded.md,
                  border: '1px solid ' + TOKENS.colors.border,
                  backgroundColor: TOKENS.colors.background,
                  color: TOKENS.colors.text,
                  fontSize: '14px',
                }}
              />
              <button
                type="button"
                className="el-btn"
                onClick={() => setIsPlaying((v) => !v)}
                style={{
                  height: '40px',
                  padding: '0 18px',
                  borderRadius: TOKENS.rounded.md,
                  border: '1px solid ' + TOKENS.colors.primary,
                  backgroundColor: TOKENS.colors.background,
                  color: TOKENS.colors.primary,
                  fontSize: '13px',
                  fontWeight: 500,
                }}
              >
                {isPlaying ? 'Pause sample' : 'Preview voice'}
              </button>
            </div>

            {/* 4-Up Voice Card Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: '12px',
              }}
            >
              {VOICES.map((voice) => {
                const active = voice.id === selectedVoiceId;
                return (
                  <button
                    key={voice.id}
                    type="button"
                    className="el-voice-card el-btn"
                    onClick={() => handleSelectVoice(voice)}
                    style={{
                      textAlign: 'left',
                      backgroundColor: TOKENS.colors.background,
                      border:
                        '1px solid ' + (active ? TOKENS.colors.primary : TOKENS.colors.border),
                      borderRadius: TOKENS.rounded.md,
                      padding: '14px',
                      display: 'grid',
                      gap: '10px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <span style={{ fontSize: '15px', fontWeight: 500, color: TOKENS.colors.text }}>
                        {voice.name}
                      </span>
                      <span
                        style={{
                          fontFamily: TOKENS.typography.mono.fontFamily,
                          fontSize: '10px',
                          color: active ? TOKENS.colors.primary : TOKENS.colors.muted,
                        }}
                      >
                        {active ? 'ACTIVE' : 'SELECT'}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: TOKENS.colors.muted }}>{voice.role}</div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {voice.tags.map((tag) => (
                        <span
                          key={tag}
                          style={{
                            fontSize: '11px',
                            padding: '2px 8px',
                            borderRadius: TOKENS.rounded.full,
                            backgroundColor: TOKENS.colors.surface,
                            color: TOKENS.colors.muted,
                          }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Monochrome Color Tokens (All 8 colors.*) */}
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
                letterSpacing: '-0.025em',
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
              8 TOKENS · ZERO CHROMATIC ACCENTS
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
                        backgroundColor: TOKENS.colors.background,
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
                        <span style={{ fontSize: '13px', fontWeight: 500 }}>{key}</span>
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
                SÖHNE · INTER · JETBRAINS MONO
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
                  fontSize: '40px',
                }}
              >
                Bring content to life.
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
                Editorial voice-magazine cadence set at weight 400 and 1.55 line height lets
                monochrome typography and audio waveforms carry the entire page.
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
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                voice_id: 9BWtsMINqrJLrRacOk9x · 44.1 kHz · 00:08 / 00:24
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
                    #000000 · #FFFFFF · full · 12px
                  </div>
                </div>
                <button
                  type="button"
                  data-design-system="components.button-primary"
                  onClick={() => setIsPlaying((v) => !v)}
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
                  {isPlaying ? 'Pause audio' : 'Play sample'}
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
                  <span style={{ fontSize: '14px', fontWeight: 500 }}>card · Audio Surface</span>
                  <span
                    style={{
                      fontFamily: TOKENS.typography.mono.fontFamily,
                      fontSize: '11px',
                      color: TOKENS.colors.muted,
                    }}
                  >
                    #F4F4F4 · 8px · 12px
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                  Pale gray #F4F4F4 enclosure for inline players and voice metadata with quiet
                  #E5E5E5 hairline borders.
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
