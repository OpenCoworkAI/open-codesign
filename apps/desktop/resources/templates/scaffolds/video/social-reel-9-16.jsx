const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "accent": "#a78bfa",
  "background": "#0b0914",
  "tag": "DESIGN SYSTEM IN MOTION",
  "title": "Turn static brand tokens into vertical social reels",
  "pillarOne": "Live timeline scrubbing in workspace",
  "pillarTwo": "Instant color & copy tweaks without re-rendering",
  "pillarThree": "One-file offline HTML player ready to share",
  "handle": "@open-codesign · MIT Open Source"
}/*EDITMODE-END*/;

const VIDEO_CONFIG = {
  width: 720,
  height: 1280,
  fps: 30,
  durationInFrames: 300,
  loop: true,
  scenes: [
    { name: 'Vertical Hook', from: 0, durationInFrames: 100 },
    { name: 'Key Pillars', from: 100, durationInFrames: 115 },
    { name: 'Brand Signoff', from: 215, durationInFrames: 85 },
  ],
};

function ReelBackdrop() {
  const frame = useGlobalFrame();
  const pulse = 0.22 + Math.sin(frame / 28) * 0.05;
  const dots = Array.from({ length: 14 }, (_, i) => ({
    id: i,
    x: seededRandom(`rx-${i}`) * 660 + 30,
    y: ((seededRandom(`ry-${i}`) * 1280 - frame * (0.8 + seededRandom(`rs-${i}`))) % 1280 + 1280) % 1280,
    size: 3 + seededRandom(`rz-${i}`) * 4,
  }));

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: TWEAK_DEFAULTS.background,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          width: 560,
          height: 560,
          left: 80,
          top: 160,
          borderRadius: '50%',
          background: TWEAK_DEFAULTS.accent,
          filter: 'blur(130px)',
          opacity: pulse,
        }}
      />
      {dots.map((dot) => (
        <div
          key={dot.id}
          style={{
            position: 'absolute',
            left: dot.x,
            top: dot.y,
            width: dot.size,
            height: dot.size,
            borderRadius: '50%',
            background: 'rgba(255,255,255,0.22)',
          }}
        />
      ))}
    </div>
  );
}

function VerticalHookScene() {
  const frame = useFrame();
  const { durationInFrames } = useVideoConfig();
  const rise = spring({ frame, fps: 30, config: { damping: 15, stiffness: 130 } });
  const fadeOut = interpolate(frame, [durationInFrames - 15, durationInFrames], [1, 0]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '96px 64px',
        opacity: fadeOut,
      }}
    >
      <div
        style={{
          alignSelf: 'flex-start',
          padding: '10px 18px',
          borderRadius: 999,
          background: 'rgba(255,255,255,0.07)',
          border: `1px solid ${TWEAK_DEFAULTS.accent}`,
          color: TWEAK_DEFAULTS.accent,
          fontSize: 15,
          fontWeight: 700,
          letterSpacing: '0.08em',
          marginBottom: 32,
          opacity: rise,
          transform: `translateY(${(1 - rise) * 20}px)`,
        }}
      >
        {TWEAK_DEFAULTS.tag}
      </div>
      <h1
        style={{
          fontSize: 66,
          lineHeight: 1.07,
          fontWeight: 800,
          letterSpacing: '-0.03em',
          color: '#f8fafc',
          opacity: rise,
          transform: `translateY(${(1 - rise) * 34}px)`,
        }}
      >
        {TWEAK_DEFAULTS.title}
      </h1>
    </div>
  );
}

function PillarsScene() {
  const frame = useFrame();
  const { durationInFrames } = useVideoConfig();
  const fadeOut = interpolate(frame, [durationInFrames - 15, durationInFrames], [1, 0]);
  const items = [
    TWEAK_DEFAULTS.pillarOne,
    TWEAK_DEFAULTS.pillarTwo,
    TWEAK_DEFAULTS.pillarThree,
  ];

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 24,
        padding: '96px 60px',
        opacity: fadeOut,
      }}
    >
      {items.map((label, index) => {
        const pop = spring({
          frame,
          fps: 30,
          delay: index * 10,
          config: { damping: 15, stiffness: 135 },
        });
        return (
          <div
            key={label}
            style={{
              padding: '34px 32px',
              borderRadius: 24,
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.14)',
              display: 'flex',
              alignItems: 'center',
              gap: 22,
              opacity: pop,
              transform: `translateX(${(1 - pop) * 42}px)`,
            }}
          >
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 14,
                background: TWEAK_DEFAULTS.accent,
                color: '#120b24',
                fontSize: 20,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {`0${index + 1}`}
            </div>
            <div style={{ fontSize: 26, lineHeight: 1.32, fontWeight: 650, color: '#f8fafc' }}>
              {label}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SignoffScene() {
  const frame = useFrame();
  const pop = spring({ frame, fps: 30, config: { damping: 14, stiffness: 120 } });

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
        padding: '96px 64px',
      }}
    >
      <div
        style={{
          width: 92,
          height: 92,
          borderRadius: 28,
          background: TWEAK_DEFAULTS.accent,
          marginBottom: 32,
          opacity: pop,
          transform: `scale(${0.7 + 0.3 * pop}) rotate(${(1 - pop) * -12}deg)`,
        }}
      />
      <div
        style={{
          fontSize: 50,
          lineHeight: 1.12,
          fontWeight: 800,
          letterSpacing: '-0.03em',
          color: '#f8fafc',
          opacity: pop,
        }}
      >
        Built locally on your laptop
      </div>
      <div
        style={{
          marginTop: 28,
          padding: '14px 28px',
          borderRadius: 999,
          border: `1.5px solid ${TWEAK_DEFAULTS.accent}`,
          color: TWEAK_DEFAULTS.accent,
          fontSize: 20,
          fontWeight: 650,
          opacity: pop,
        }}
      >
        {TWEAK_DEFAULTS.handle}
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
      <ReelBackdrop />
      <Sequence from={0} durationInFrames={100} name="Vertical Hook">
        <VerticalHookScene />
      </Sequence>
      <Sequence from={100} durationInFrames={115} name="Key Pillars">
        <PillarsScene />
      </Sequence>
      <Sequence from={215} durationInFrames={85} name="Brand Signoff">
        <SignoffScene />
      </Sequence>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
