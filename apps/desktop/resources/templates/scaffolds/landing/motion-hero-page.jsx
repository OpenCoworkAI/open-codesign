const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "bg": "#0b0d12",
  "surface": "#131722",
  "ink": "#f3f5f8",
  "muted": "#9aa4b2",
  "accent": "#38bdf8",
  "brand": "Meridian Flow",
  "headline": "Ship deterministic releases without blind deploys.",
  "subcopy": "Trace every schema check, preview build, and canary gate in one live workspace before traffic shifts.",
  "primaryCta": "Start Free Workspace",
  "secondaryCta": "Inspect Architecture"
}/*EDITMODE-END*/;

function WorkflowDemoStage({ accent, surface, ink, muted }) {
  const frame = useFrame();
  const { fps } = useVideoConfig();

  const stages = [
    { label: 'Schema Diff', latency: '42ms', start: 0 },
    { label: 'Preview Build', latency: '1.8s', start: 42 },
    { label: 'Canary Gate', latency: '99.98%', start: 92 },
  ];

  const cursorX = interpolate(frame, [0, 50, 105, 160], [28, 180, 340, 470], { easing: Easing.easeInOut });
  const throughput = Math.round(interpolate(frame, [15, 130], [140, 980], { easing: Easing.cubicOut }));

  return (
    <div style={{ width: '100%', height: '100%', backgroundColor: surface, padding: 24, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', color: ink, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: muted }}>
        <span>PIPELINE // MAIN-RELEASE-24</span>
        <span style={{ color: accent }}>● LIVE TRACE</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {stages.map((item, idx) => {
          const progress = spring({ frame, fps, delay: item.start, from: 0, to: 1, config: { damping: 18, stiffness: 130 } });
          const done = frame >= item.start + 24;
          return (
            <div
              key={item.label}
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                backgroundColor: 'rgba(255,255,255,0.03)',
                border: `1px solid ${done ? 'rgba(56, 189, 248, 0.45)' : 'rgba(255,255,255,0.08)'}`,
                opacity: interpolate(progress, [0, 1], [0.25, 1]),
                transform: `translateY(${interpolate(progress, [0, 1], [10, 0])}px)`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: done ? accent : '#475569' }} />
                <span style={{ fontSize: 13, fontWeight: 600, color: ink }}>0{idx + 1} · {item.label}</span>
              </div>
              <span style={{ fontSize: 12, color: done ? accent : muted }}>{done ? item.latency : 'queued'}</span>
            </div>
          );
        })}
      </div>

      <Sequence from={30} durationInFrames={150} name="Telemetry Strip">
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 10, color: muted }}>VERIFIED CHECKS / MIN</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: ink }}>{throughput}</div>
          </div>
          <svg width="220" height="36" viewBox="0 0 220 36" aria-hidden="true">
            <line x1="0" y1="18" x2="220" y2="18" stroke="rgba(255,255,255,0.12)" strokeWidth="2" />
            <line x1="0" y1="18" x2={Math.min(220, cursorX * 0.45)} y2="18" stroke={accent} strokeWidth="2.5" />
            <circle cx={Math.min(212, Math.max(8, cursorX * 0.45))} cy="18" r="5" fill={accent} />
          </svg>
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
    <div style={{ minHeight: '100vh', backgroundColor: tweaks.bg, color: tweaks.ink, fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif' }}>
      <header style={{ maxWidth: 1120, margin: '0 auto', padding: '24px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <strong style={{ fontSize: 16, letterSpacing: '-0.02em' }}>{tweaks.brand}</strong>
        <nav style={{ display: 'flex', gap: 24, fontSize: 14, color: tweaks.muted }}>
          <a href="#features" style={{ color: 'inherit', textDecoration: 'none' }}>Workflow</a>
          <a href="#metrics" style={{ color: 'inherit', textDecoration: 'none' }}>Verification</a>
        </nav>
      </header>

      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '56px 32px 72px' }}>
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 40, alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <h1 style={{ margin: 0, fontSize: 48, lineHeight: 1.05, letterSpacing: '-0.03em', fontWeight: 700 }}>
              {tweaks.headline}
            </h1>
            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6, color: tweaks.muted }}>
              {tweaks.subcopy}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, paddingTop: 4 }}>
              <a href="#features" style={{ backgroundColor: tweaks.accent, color: '#07131d', padding: '12px 22px', borderRadius: 10, fontSize: 14, fontWeight: 700, textDecoration: 'none' }}>
                {tweaks.primaryCta}
              </a>
              <a href="#metrics" style={{ border: '1px solid rgba(255,255,255,0.16)', color: tweaks.ink, padding: '12px 22px', borderRadius: 10, fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>
                {tweaks.secondaryCta}
              </a>
            </div>
          </div>

          <MotionStage
            id="hero-demo"
            name="Release Pipeline"
            width={520}
            height={360}
            fps={30}
            durationInFrames={180}
            posterFrame={120}
            loop
            scenes={[
              { name: 'Schema Check', from: 0, durationInFrames: 50 },
              { name: 'Build & Canary', from: 50, durationInFrames: 80 },
              { name: 'Verified State', from: 130, durationInFrames: 50 },
            ]}
            style={{ width: '100%', height: 360, borderRadius: 16, border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 24px 60px rgba(0,0,0,0.45)' }}
          >
            <WorkflowDemoStage accent={tweaks.accent} surface={tweaks.surface} ink={tweaks.ink} muted={tweaks.muted} />
          </MotionStage>
        </section>

        <section id="features" style={{ marginTop: 64, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 20 }}>
          {[
            { title: 'Deterministic Previews', body: 'Every pull request renders with identical fixtures and zero flaky timing drift.' },
            { title: 'Zero-Downtime Gates', body: 'Automated rollback triggers protect checkout and API routes before full cutover.' },
            { title: 'Audit-Ready Receipts', body: 'Export verifiable deployment summaries directly from your release timeline.' },
          ].map((card) => (
            <div key={card.title} id={card.title === 'Audit-Ready Receipts' ? 'metrics' : undefined} style={{ padding: 24, borderRadius: 14, backgroundColor: tweaks.surface, border: '1px solid rgba(255,255,255,0.08)' }}>
              <h2 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 600 }}>{card.title}</h2>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: tweaks.muted }}>{card.body}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
