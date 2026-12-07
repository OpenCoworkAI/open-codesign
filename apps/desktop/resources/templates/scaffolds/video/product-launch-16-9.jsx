const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "accent": "#38bdf8",
  "background": "#090d16",
  "eyebrow": "OPEN CODESIGN · RELEASE REEL",
  "headline": "Ship interactive prototypes and launch videos from one workspace",
  "subcopy": "Frame-accurate motion driven by DESIGN.md tokens, live tweaks, and zero external runtimes.",
  "metricOneValue": "60 fps",
  "metricOneLabel": "Deterministic frame clock",
  "metricTwoValue": "100%",
  "metricTwoLabel": "Self-contained HTML playback",
  "metricThreeValue": "0 MB",
  "metricThreeLabel": "Bundled binary bloat",
  "ctaTitle": "Design once. Preview and play anywhere.",
  "ctaBadge": "github.com/OpenCoworkAI/open-codesign"
}/*EDITMODE-END*/;

const VIDEO_CONFIG = {
  width: 1280,
  height: 720,
  fps: 30,
  durationInFrames: 360,
  loop: true,
  scenes: [
    { name: 'Opening Hook', from: 0, durationInFrames: 120 },
    { name: 'System Metrics', from: 120, durationInFrames: 135 },
    { name: 'Closing Callout', from: 255, durationInFrames: 105 },
  ],
};

function AmbientBackdrop() {
  const frame = useGlobalFrame();
  const { width, height } = useVideoConfig();
  const driftX = Math.sin(frame / 45) * 90;
  const driftY = Math.cos(frame / 55) * 60;

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        background: TWEAK_DEFAULTS.background,
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
          opacity: 0.55,
        }}
      />
      <div
        style={{
          position: 'absolute',
          width: width * 0.52,
          height: width * 0.52,
          left: width * 0.24 + driftX,
          top: -height * 0.18 + driftY,
          borderRadius: '50%',
          background: TWEAK_DEFAULTS.accent,
          filter: 'blur(120px)',
          opacity: 0.2,
        }}
      />
    </div>
  );
}

function OpeningScene() {
  const frame = useFrame();
  const { durationInFrames } = useVideoConfig();
  const enter = spring({ frame, fps: 30, config: { damping: 16, stiffness: 130 } });
  const subEnter = spring({ frame, fps: 30, delay: 10, config: { damping: 16, stiffness: 120 } });
  const exitOpacity = interpolate(frame, [durationInFrames - 18, durationInFrames], [1, 0], {
    easing: Easing.cubicIn,
  });

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '72px 110px',
        opacity: exitOpacity,
      }}
    >
      <div
        style={{
          alignSelf: 'flex-start',
          padding: '8px 16px',
          borderRadius: 999,
          border: `1px solid ${TWEAK_DEFAULTS.accent}`,
          background: 'rgba(255,255,255,0.04)',
          color: TWEAK_DEFAULTS.accent,
          fontSize: 13,
          fontWeight: 600,
          letterSpacing: '0.08em',
          marginBottom: 26,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 18}px)`,
        }}
      >
        {TWEAK_DEFAULTS.eyebrow}
      </div>
      <h1
        style={{
          fontSize: 64,
          lineHeight: 1.06,
          fontWeight: 750,
          letterSpacing: '-0.03em',
          color: '#f8fafc',
          maxWidth: 980,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 28}px)`,
        }}
      >
        {TWEAK_DEFAULTS.headline}
      </h1>
      <p
        style={{
          marginTop: 24,
          fontSize: 22,
          lineHeight: 1.5,
          color: 'rgba(226,232,240,0.78)',
          maxWidth: 780,
          opacity: subEnter,
          transform: `translateY(${(1 - subEnter) * 20}px)`,
        }}
      >
        {TWEAK_DEFAULTS.subcopy}
      </p>
    </div>
  );
}

function MetricsScene() {
  const frame = useFrame();
  const { durationInFrames } = useVideoConfig();
  const exitOpacity = interpolate(frame, [durationInFrames - 16, durationInFrames], [1, 0]);
  const cards = [
    { value: TWEAK_DEFAULTS.metricOneValue, label: TWEAK_DEFAULTS.metricOneLabel },
    { value: TWEAK_DEFAULTS.metricTwoValue, label: TWEAK_DEFAULTS.metricTwoLabel },
    { value: TWEAK_DEFAULTS.metricThreeValue, label: TWEAK_DEFAULTS.metricThreeLabel },
  ];
  const lineProgress = interpolate(frame, [12, 68], [0, 1], { easing: Easing.cubicOut });

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '64px 104px',
        opacity: exitOpacity,
      }}
    >
      <div
        style={{
          fontSize: 14,
          fontWeight: 600,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: TWEAK_DEFAULTS.accent,
          marginBottom: 14,
        }}
      >
        Deterministic Motion Architecture
      </div>
      <h2
        style={{
          fontSize: 42,
          fontWeight: 700,
          letterSpacing: '-0.025em',
          color: '#f8fafc',
          marginBottom: 36,
        }}
      >
        Every frame renders from pure state — crisp at any resolution
      </h2>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 24,
        }}
      >
        {cards.map((card, index) => {
          const pop = spring({
            frame,
            fps: 30,
            delay: index * 8,
            config: { damping: 15, stiffness: 140 },
          });
          return (
            <div
              key={card.label}
              style={{
                padding: '32px 28px',
                borderRadius: 18,
                background: 'rgba(255,255,255,0.05)',
                border:
                  index === 0
                    ? `1.5px solid ${TWEAK_DEFAULTS.accent}`
                    : '1px solid rgba(255,255,255,0.12)',
                opacity: pop,
                transform: `translateY(${(1 - pop) * 32}px) scale(${0.96 + 0.04 * pop})`,
              }}
            >
              <div
                style={{
                  fontSize: 52,
                  fontWeight: 750,
                  letterSpacing: '-0.03em',
                  color: index === 0 ? TWEAK_DEFAULTS.accent : '#f8fafc',
                }}
              >
                {card.value}
              </div>
              <div
                style={{
                  marginTop: 10,
                  fontSize: 17,
                  color: 'rgba(226,232,240,0.75)',
                }}
              >
                {card.label}
              </div>
            </div>
          );
        })}
      </div>
      <svg
        width="1072"
        height="64"
        viewBox="0 0 1072 64"
        style={{ marginTop: 32, overflow: 'visible' }}
        aria-hidden="true"
      >
        <path
          d="M 0 52 C 180 48, 280 18, 460 26 C 640 34, 780 8, 1072 10"
          fill="none"
          stroke={TWEAK_DEFAULTS.accent}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="1200"
          strokeDashoffset={1200 * (1 - lineProgress)}
        />
      </svg>
    </div>
  );
}

function ClosingScene() {
  const frame = useFrame();
  const scaleIn = spring({ frame, fps: 30, config: { damping: 14, stiffness: 120 } });
  const badgeIn = spring({ frame, fps: 30, delay: 10, config: { damping: 16, stiffness: 130 } });

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '64px 96px',
      }}
    >
      <h2
        style={{
          fontSize: 58,
          lineHeight: 1.08,
          fontWeight: 750,
          letterSpacing: '-0.03em',
          color: '#f8fafc',
          maxWidth: 860,
          opacity: scaleIn,
          transform: `scale(${0.92 + 0.08 * scaleIn})`,
        }}
      >
        {TWEAK_DEFAULTS.ctaTitle}
      </h2>
      <div
        style={{
          marginTop: 34,
          padding: '16px 32px',
          borderRadius: 999,
          background: TWEAK_DEFAULTS.accent,
          color: '#06131f',
          fontSize: 19,
          fontWeight: 700,
          letterSpacing: '-0.01em',
          opacity: badgeIn,
          transform: `translateY(${(1 - badgeIn) * 20}px)`,
          boxShadow: '0 18px 44px rgba(0,0,0,0.35)',
        }}
      >
        {TWEAK_DEFAULTS.ctaBadge}
      </div>
    </div>
  );
}

function App() {
  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
        color: '#f8fafc',
        overflow: 'hidden',
      }}
    >
      <AmbientBackdrop />
      <Sequence from={0} durationInFrames={120} name="Opening Hook">
        <OpeningScene />
      </Sequence>
      <Sequence from={120} durationInFrames={135} name="System Metrics">
        <MetricsScene />
      </Sequence>
      <Sequence from={255} durationInFrames={105} name="Closing Callout">
        <ClosingScene />
      </Sequence>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
