// when_to_use: Pure-code deterministic motion components for use INSIDE a
// <MotionStage> or VIDEO_CONFIG subtree. Includes kinetic headline reveal,
// orbital SVG geometry, spring metric pulse, and staggered pipeline rows.
// Always render these inside a child component beneath <MotionStage>.

function KineticHeadline({ lines = ['DESIGN IN MOTION'], accent = '#d94e2a', color = '#141413' }) {
  const frame = useFrame();
  const { fps } = useVideoConfig();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {lines.map((line, index) => {
        const progress = spring({
          frame,
          fps,
          delay: index * 8,
          from: 0,
          to: 1,
          config: { damping: 18, stiffness: 130 },
        });
        const y = interpolate(progress, [0, 1], [24, 0]);
        return (
          <div key={line} style={{ overflow: 'hidden' }}>
            <div
              style={{
                color: index === lines.length - 1 ? accent : color,
                opacity: interpolate(progress, [0, 1], [0, 1]),
                transform: `translateY(${y}px)`,
                fontWeight: 800,
                letterSpacing: '-0.03em',
                lineHeight: 1.02,
              }}
            >
              {line}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function OrbitalGeometry({ accent = '#38bdf8', stroke = '#e2e8f0', count = 6 }) {
  const frame = useFrame();
  const { durationInFrames } = useVideoConfig();
  const angle = interpolate(frame, [0, Math.max(1, durationInFrames)], [0, 360], {
    extrapolateRight: 'extend',
  });
  const nodes = Array.from({ length: count }, (_, idx) => {
    const theta = ((idx * (360 / count) + angle) * Math.PI) / 180;
    const r = 74 + (idx % 2 === 0 ? 18 : -10);
    return { cx: 140 + Math.cos(theta) * r, cy: 140 + Math.sin(theta) * r, r: idx % 2 === 0 ? 7 : 4 };
  });

  return (
    <svg viewBox="0 0 280 280" style={{ width: '100%', height: '100%' }} aria-hidden="true">
      <circle cx="140" cy="140" r="88" fill="none" stroke={stroke} strokeOpacity="0.24" strokeDasharray="4 6" />
      <circle cx="140" cy="140" r="52" fill="none" stroke={accent} strokeOpacity="0.55" />
      {nodes.map((node, i) => (
        <g key={i}>
          <line x1="140" y1="140" x2={node.cx} y2={node.cy} stroke={stroke} strokeOpacity="0.18" />
          <circle cx={node.cx} cy={node.cy} r={node.r} fill={i % 2 === 0 ? accent : stroke} />
        </g>
      ))}
      <circle cx="140" cy="140" r="14" fill={accent} />
    </svg>
  );
}

function MetricPulse({ label = 'Throughput', from = 120, to = 980, suffix = '/s', accent = '#38bdf8' }) {
  const frame = useFrame();
  const value = Math.round(interpolate(frame, [10, 85], [from, to], { easing: Easing.cubicOut }));
  const barWidth = interpolate(frame, [10, 85], [14, 100], { easing: Easing.cubicOut });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 11, letterSpacing: '0.1em', opacity: 0.7 }}>{label}</span>
      <strong style={{ fontSize: 28, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
        {value}
        {suffix}
      </strong>
      <div style={{ height: 4, borderRadius: 999, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
        <div style={{ width: `${barWidth}%`, height: '100%', background: accent }} />
      </div>
    </div>
  );
}
