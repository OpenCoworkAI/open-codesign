const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "paper": "#f6f3ec",
  "ink": "#141413",
  "accent": "#d94e2a",
  "stageBg": "#111318",
  "kicker": "AUTUMN SYMPOSIUM · EDITION 09",
  "headline": "FORMS IN MOTION",
  "subtitle": "Computational typography, generative systems, and tactile kinetic posters.",
  "dateLabel": "OCT 18 – 20 · ZURICH KUNSTHALLE",
  "ctaLabel": "RESERVE GALLERY PASS"
}/*EDITMODE-END*/;

function PosterOrbitalStage({ accent, paper }) {
  const frame = useFrame();
  const { fps } = useVideoConfig();

  const ringProgress = spring({ frame, fps, delay: 8, from: 0, to: 1, config: { damping: 16, stiffness: 110 } });
  const angle = interpolate(frame, [0, 180], [0, 360], { extrapolateRight: 'extend' });
  const pulse = 1 + Math.sin((frame / 180) * Math.PI * 2) * 0.05;
  const barReveal = interpolate(frame, [20, 70], [0, 1], { easing: Easing.cubicOut });

  const nodes = [0, 1, 2, 3, 4, 5].map((idx) => {
    const theta = ((idx * 60 + angle) * Math.PI) / 180;
    const radius = 112 + (idx % 2 === 0 ? 22 : -14) * ringProgress;
    return {
      cx: 344 + Math.cos(theta) * radius,
      cy: 230 + Math.sin(theta) * radius,
      r: idx % 2 === 0 ? 9 : 5,
    };
  });

  const bars = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const base = 24 + Math.round(seededRandom(101 + i) * 64);
    const wave = Math.sin((frame / 30) * Math.PI + i * 0.7) * 14;
    return Math.max(12, Math.round((base + wave) * barReveal));
  });

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 28, boxSizing: 'border-box', color: paper }}>
      <svg viewBox="0 0 688 460" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true">
        <defs>
          <radialGradient id="posterGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={accent} stopOpacity="0.42" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="344" cy="230" r={180 * pulse} fill="url(#posterGlow)" />
        <circle cx="344" cy="230" r={118 * ringProgress} fill="none" stroke={paper} strokeOpacity="0.22" strokeWidth="1.5" strokeDasharray="4 6" />
        <circle cx="344" cy="230" r={168 * ringProgress} fill="none" stroke={accent} strokeOpacity="0.55" strokeWidth="1.5" />
        {nodes.map((n, i) => (
          <g key={i}>
            <line x1="344" y1="230" x2={n.cx} y2={n.cy} stroke={paper} strokeOpacity="0.18" strokeWidth="1" />
            <circle cx={n.cx} cy={n.cy} r={n.r} fill={i % 2 === 0 ? accent : paper} />
          </g>
        ))}
        <circle cx="344" cy="230" r={28 * pulse} fill={paper} />
        <circle cx="344" cy="230" r={12} fill={accent} />
      </svg>

      <div style={{ position: 'relative', zIndex: 2, display: 'flex', justifyContent: 'space-between', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, letterSpacing: '0.14em', opacity: 0.78 }}>
        <span>SYSTEM 01 // ORBITAL HARMONICS</span>
        <span>30 FPS · LOOP</span>
      </div>

      <Sequence from={15} durationInFrames={165} name="Kinetic Readout">
        <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 84 }}>
            {bars.map((h, i) => (
              <div
                key={i}
                style={{
                  width: 10,
                  height: h,
                  borderRadius: 2,
                  backgroundColor: i % 3 === 0 ? accent : 'rgba(246, 243, 236, 0.72)',
                }}
              />
            ))}
          </div>
          <div style={{ textAlign: 'right', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, letterSpacing: '0.08em', opacity: 0.85 }}>
            <div>PHASE {String(Math.round(angle) % 360).padStart(3, '0')}°</div>
            <div style={{ opacity: 0.6 }}>FRAME {String(frame).padStart(3, '0')} / 180</div>
          </div>
        </div>
      </Sequence>
    </div>
  );
}

function App() {
  const [tweaks, setTweaks] = React.useState(TWEAK_DEFAULTS);

  React.useEffect(() => {
    const onMsg = (e) => {
      if (e.data && e.data.type === 'codesign:tweaks:update' && e.data.values) {
        setTweaks((prev) => ({ ...prev, ...e.data.values }));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#e6e1d7', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 20px', boxSizing: 'border-box', fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif' }}>
      <article
        data-pptx-poster
        style={{
          width: 768,
          maxWidth: '100%',
          aspectRatio: '3 / 4',
          backgroundColor: tweaks.paper,
          color: tweaks.ink,
          padding: '36px 40px',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          boxShadow: '0 28px 80px rgba(20, 20, 19, 0.16)',
          border: '1px solid rgba(20, 20, 19, 0.1)',
        }}
      >
        <header style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1.5px solid #141413', paddingBottom: 10 }}>
            <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, letterSpacing: '0.16em', fontWeight: 600 }}>
              {tweaks.kicker}
            </span>
            <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: tweaks.accent, display: 'inline-block' }} />
          </div>
          <h1 style={{ margin: '6px 0 0', fontSize: 64, lineHeight: 0.94, letterSpacing: '-0.035em', fontWeight: 800 }}>
            {tweaks.headline}
          </h1>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, maxWidth: 520, color: 'rgba(20, 20, 19, 0.74)' }}>
            {tweaks.subtitle}
          </p>
        </header>

        <MotionStage
          id="poster-visual"
          name="Kinetic Centerpiece"
          width={688}
          height={460}
          fps={30}
          durationInFrames={180}
          posterFrame={90}
          loop
          scenes={[
            { name: 'Orbital Intro', from: 0, durationInFrames: 60 },
            { name: 'Harmonic Peak', from: 60, durationInFrames: 75 },
            { name: 'Cycle Resolve', from: 135, durationInFrames: 45 },
          ]}
          style={{ width: '100%', height: 460, borderRadius: 4, backgroundColor: tweaks.stageBg }}
        >
          <PosterOrbitalStage accent={tweaks.accent} paper={tweaks.paper} />
        </MotionStage>

        <footer style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1.5px solid #141413', paddingTop: 16, gap: 16 }}>
          <div style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, fontWeight: 600, letterSpacing: '0.1em' }}>
            {tweaks.dateLabel}
          </div>
          <span
            style={{
              backgroundColor: tweaks.accent,
              color: '#ffffff',
              padding: '10px 18px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: '0.08em',
            }}
          >
            {tweaks.ctaLabel}
          </span>
        </footer>
      </article>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
