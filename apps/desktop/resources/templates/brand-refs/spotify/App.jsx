const { useState } = React;

function App() {
  const [playlistIdx, setPlaylistIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [activeTrackIdx, setActiveTrackIdx] = useState(0);
  const [likedIds, setLikedIds] = useState({ t1: true, t3: true });
  const [following, setFollowing] = useState(false);

  const playlists = [
    {
      id: 'midnight',
      title: 'MIDNIGHT SYNTH',
      subtitle: 'Analog arpeggios and late-night studio pulse for focused craft.',
      tintTop: 'rgba(29, 185, 84, 0.36)',
      artAccent: '#1ED760',
      artRing: '#1DB954',
      listeners: '2,418,900 saves · 48 songs, 3 hr 12 min',
      tracks: [
        { id: 't1', num: '01', title: 'Neon Horizon (Extended)', artist: 'Kairo & The Grid', album: 'Signal 84', duration: '4:18' },
        { id: 't2', num: '02', title: 'Sub-Zero Telemetry', artist: 'Maren Sol', album: 'Low Latency', duration: '3:42' },
        { id: 't3', num: '03', title: 'Dark Mode Meridian', artist: 'Vesper Circuit', album: 'After Hours', duration: '5:04' },
        { id: 't4', num: '04', title: 'Phosphor Drift', artist: 'Tidal Tape', album: 'Monolith', duration: '3:56' },
      ],
    },
    {
      id: 'acoustic',
      title: 'DEEP FOCUS',
      subtitle: 'Minimal piano motifs and warm tape acoustics in near-black calm.',
      tintTop: 'rgba(30, 215, 96, 0.24)',
      artAccent: '#1DB954',
      artRing: '#B3B3B3',
      listeners: '4,912,440 saves · 62 songs, 4 hr 05 min',
      tracks: [
        { id: 'a1', num: '01', title: 'Stillness in Minor', artist: 'Nora Lind', album: 'Felt Keys', duration: '3:29' },
        { id: 'a2', num: '02', title: 'Rain on Glass', artist: 'Oslo Chamber', album: 'Winter Tape', duration: '4:11' },
        { id: 'a3', num: '03', title: 'Quiet Architecture', artist: 'Soren Bell', album: 'Drafts', duration: '3:50' },
        { id: 'a4', num: '04', title: 'Warm Cedar', artist: 'Hana Kei', album: 'Room Tone', duration: '4:37' },
      ],
    },
    {
      id: 'bass',
      title: 'VELOCITY LAB',
      subtitle: 'High-tempo breakbeats and crisp percussive cuts for build sprints.',
      tintTop: '#2A2A2A',
      artAccent: '#1ED760',
      artRing: '#FFFFFF',
      listeners: '1,304,110 saves · 35 songs, 2 hr 18 min',
      tracks: [
        { id: 'b1', num: '01', title: 'Kinetic Frame', artist: 'Rift Audio', album: 'Overdrive', duration: '3:15' },
        { id: 'b2', num: '02', title: 'Pulse Vector', artist: 'Dune & Co', album: 'Zero Drop', duration: '2:58' },
        { id: 'b3', num: '03', title: 'Carbon Groove', artist: 'Lumen 9', album: 'Velocity', duration: '3:44' },
        { id: 'b4', num: '04', title: 'Afterburner', artist: 'Static North', album: 'Sprint', duration: '4:02' },
      ],
    },
  ];

  const activePlaylist = playlists[playlistIdx];
  const currentTrack = activePlaylist.tracks[activeTrackIdx] || activePlaylist.tracks[0];

  const fontDisplay = 'Spotify Circular, Circular, Inter, system-ui, sans-serif';
  const fontBody = 'Spotify Circular, Circular, Inter, system-ui, sans-serif';
  const fontMono = 'ui-monospace, SFMono-Regular, monospace';

  const toggleLike = (id) => {
    setLikedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #000000; color: #FFFFFF; -webkit-font-smoothing: antialiased; }
    .sp-play-btn {
      width: 56px;
      height: 56px;
      border-radius: 9999px;
      border: none;
      background: #1DB954;
      color: #121212;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: transform 0.16s ease, background 0.16s ease;
    }
    .sp-play-btn:hover { background: #1ED760; transform: scale(1.05); }
    .sp-track-row {
      height: 56px;
      display: grid;
      grid-template-columns: 44px 1.6fr 1fr 72px 64px;
      align-items: center;
      padding: 0 16px;
      border-radius: 4px;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    .sp-track-row:hover { background: #282828; }
    .sp-card {
      background: #181818;
      border-radius: 8px;
      padding: 16px;
      transition: background 0.18s ease;
    }
    .sp-card:hover { background: #282828; }
    .sp-sidebar-item {
      height: 40px;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 0 12px;
      border-radius: 4px;
      border: none;
      background: transparent;
      width: 100%;
      text-align: left;
      cursor: pointer;
      font-size: 14px;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .sp-sidebar-item:hover { background: #282828; color: #FFFFFF; }
  `;

  return (
    <div style={{ minHeight: '100vh', background: '#000000', color: '#FFFFFF', fontFamily: fontBody }}>
      <style>{css}</style>
      <div
        data-design-system-canvas=""
        style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', overflowX: 'hidden', background: '#000000', padding: '8px' }}
      >
        {/* Authentic Three-Pane Desktop Layout Frame */}
        <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: '8px', alignItems: 'start' }}>
          {/* Left 240px Library Sidebar */}
          <aside style={{ background: '#121212', borderRadius: '8px', padding: '16px 12px', position: 'sticky', top: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '4px 12px 18px' }}>
              <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
                <circle cx="13" cy="13" r="13" fill="#1DB954" />
                <path d="M7.5 10.4c3.6-1 7.6-.8 10.9.9" fill="none" stroke="#121212" strokeWidth="2.1" strokeLinecap="round" />
                <path d="M8.4 13.9c3-.8 6.4-.6 9.1.8" fill="none" stroke="#121212" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M9.3 17.2c2.3-.6 5-.4 7.2.6" fill="none" stroke="#121212" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              <span style={{ fontFamily: fontDisplay, fontSize: '16px', fontWeight: 900, letterSpacing: '-0.025em', color: '#FFFFFF' }}>
                Spotify System
              </span>
            </div>

            <div style={{ marginBottom: '16px', padding: '0 8px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {['Playlists', 'Tokens', 'Dark UI'].map((chip, i) => (
                <span
                  key={chip}
                  style={{
                    background: i === 0 ? '#282828' : '#181818',
                    color: i === 0 ? '#FFFFFF' : '#B3B3B3',
                    borderRadius: '9999px',
                    padding: '5px 12px',
                    fontSize: '12px',
                  }}
                >
                  {chip}
                </span>
              ))}
            </div>

            <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#B3B3B3', padding: '8px 12px 6px' }}>
              YOUR LIBRARY
            </div>

            <nav data-design-system="components.navigation" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }} aria-label="Playlist library">
              {playlists.map((pl, idx) => {
                const active = idx === playlistIdx;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    className="sp-sidebar-item"
                    onClick={() => {
                      setPlaylistIdx(idx);
                      setActiveTrackIdx(0);
                    }}
                    style={{
                      color: active ? '#FFFFFF' : '#B3B3B3',
                      fontWeight: active ? 700 : 400,
                      background: active ? '#181818' : 'transparent',
                      borderLeft: active ? '3px solid #1DB954' : '3px solid transparent',
                    }}
                  >
                    <span
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '4px',
                        background: pl.tintTop,
                        border: '1px solid #2A2A2A',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '10px',
                        color: '#1ED760',
                        fontFamily: fontMono,
                      }}
                    >
                      {idx + 1}
                    </span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pl.title}</span>
                  </button>
                );
              })}
            </nav>

            <div style={{ marginTop: '20px', padding: '14px', background: '#181818', borderRadius: '8px', border: '1px solid #2A2A2A' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#FFFFFF', marginBottom: '4px' }}>Now Playing</div>
              <div style={{ fontSize: '13px', color: '#1ED760', fontWeight: 700 }}>{currentTrack.title}</div>
              <div style={{ fontSize: '12px', color: '#B3B3B3', marginTop: '2px' }}>{currentTrack.artist}</div>
              <div style={{ marginTop: '10px', height: '4px', background: '#2A2A2A', borderRadius: '9999px', overflow: 'hidden' }}>
                <div style={{ width: isPlaying ? '64%' : '28%', height: '100%', background: '#1ED760', transition: 'width 0.3s ease' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontFamily: fontMono, fontSize: '11px', color: '#B3B3B3' }}>
                <span>{isPlaying ? '2:41' : '1:10'}</span>
                <span>{currentTrack.duration}</span>
              </div>
            </div>
          </aside>

          {/* Main Fluid Scrollable Dark Canvas (#121212) */}
          <main style={{ background: '#121212', borderRadius: '8px', overflow: 'hidden' }}>
            {/* Signature Cover-Art Extracted Top-Down Gradient Playlist Hero */}
            <section
              style={{
                background: `linear-gradient(180deg, ${activePlaylist.tintTop} 0%, #121212 100%)`,
                padding: '36px 32px 24px',
              }}
            >
              <div style={{ display: 'flex', gap: '28px', alignItems: 'flex-end', marginBottom: '28px' }}>
                {/* Geometric Album Cover Art */}
                <div
                  style={{
                    width: '196px',
                    height: '196px',
                    flexShrink: 0,
                    borderRadius: '4px',
                    background: '#181818',
                    boxShadow: '0 16px 40px rgba(0, 0, 0, 0.55)',
                    overflow: 'hidden',
                  }}
                >
                  <svg viewBox="0 0 200 200" width="196" height="196" role="img" aria-label="Playlist cover artwork">
                    <rect width="200" height="200" fill="#181818" />
                    <rect x="0" y="0" width="200" height="200" fill={activePlaylist.tintTop} fillOpacity="0.6" />
                    <circle cx="100" cy="100" r="72" fill="none" stroke={activePlaylist.artRing} strokeWidth="2" />
                    <circle cx="100" cy="100" r="46" fill={activePlaylist.artAccent} fillOpacity="0.22" />
                    <polygon points="84,72 138,100 84,128" fill={activePlaylist.artAccent} />
                    <text x="16" y="184" fill="#FFFFFF" fontSize="11" fontFamily="ui-monospace, monospace" letterSpacing="1">
                      SPOTIFY · 2026
                    </text>
                  </svg>
                </div>

                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#FFFFFF', marginBottom: '8px' }}>
                    PUBLIC PLAYLIST · DESIGN SPECIMEN
                  </div>
                  <h1
                    style={{
                      fontFamily: fontDisplay,
                      fontSize: '76px',
                      fontWeight: 900,
                      lineHeight: 1.05,
                      letterSpacing: '-0.025em',
                      margin: '0 0 12px',
                      color: '#FFFFFF',
                    }}
                  >
                    {activePlaylist.title}
                  </h1>
                  <p style={{ fontSize: '15px', color: '#B3B3B3', margin: '0 0 10px', lineHeight: 1.5 }}>
                    {activePlaylist.subtitle}
                  </p>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>
                    {activePlaylist.listeners}
                  </div>
                </div>
              </div>

              {/* Action Controls Bar */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '20px', marginBottom: '20px' }}>
                <button
                  type="button"
                  className="sp-play-btn"
                  data-design-system="components.button-primary"
                  data-design-system-role="primary-button"
                  aria-label={isPlaying ? 'Pause playlist' : 'Play playlist'}
                  onClick={() => setIsPlaying((p) => !p)}
                >
                  {isPlaying ? (
                    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                      <rect x="5" y="4" width="4" height="14" rx="1" fill="#121212" />
                      <rect x="13" y="4" width="4" height="14" rx="1" fill="#121212" />
                    </svg>
                  ) : (
                    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                      <polygon points="6,4 19,11 6,18" fill="#121212" />
                    </svg>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setFollowing((f) => !f)}
                  style={{
                    background: 'transparent',
                    color: following ? '#1ED760' : '#FFFFFF',
                    border: following ? '1px solid #1ED760' : '1px solid #B3B3B3',
                    borderRadius: '9999px',
                    padding: '8px 20px',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {following ? 'Following' : 'Follow'}
                </button>

                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#1ED760' }}>
                  {isPlaying ? `● PLAYING · ${currentTrack.title}` : `❚❚ PAUSED · ${currentTrack.title}`}
                </span>
              </div>

              {/* Interactive Tracklist Table (56px rows, tabular durations, hover #282828) */}
              <div style={{ borderTop: '1px solid #2A2A2A', paddingTop: '8px' }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '44px 1.6fr 1fr 72px 64px',
                    padding: '6px 16px 10px',
                    fontSize: '12px',
                    color: '#B3B3B3',
                    borderBottom: '1px solid #2A2A2A',
                    marginBottom: '6px',
                  }}
                >
                  <span>#</span>
                  <span>TITLE</span>
                  <span>ALBUM</span>
                  <span style={{ textAlign: 'center' }}>SAVE</span>
                  <span style={{ textAlign: 'right' }}>TIME</span>
                </div>

                {activePlaylist.tracks.map((track, idx) => {
                  const selected = idx === activeTrackIdx;
                  const liked = Boolean(likedIds[track.id]);
                  return (
                    <div
                      key={track.id}
                      className="sp-track-row"
                      onClick={() => {
                        setActiveTrackIdx(idx);
                        setIsPlaying(true);
                      }}
                      style={{ background: selected ? '#282828' : undefined }}
                    >
                      <span style={{ fontFamily: fontMono, fontSize: '13px', color: selected ? '#1ED760' : '#B3B3B3', fontVariantNumeric: 'tabular-nums' }}>
                        {selected && isPlaying ? '▶' : track.num}
                      </span>
                      <div>
                        <div style={{ fontSize: '15px', fontWeight: 700, color: selected ? '#1ED760' : '#FFFFFF' }}>{track.title}</div>
                        <div style={{ fontSize: '13px', color: '#B3B3B3' }}>{track.artist}</div>
                      </div>
                      <span style={{ fontSize: '13px', color: '#B3B3B3' }}>{track.album}</span>
                      <div style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleLike(track.id);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: liked ? '#1ED760' : '#B3B3B3',
                            fontSize: '15px',
                            cursor: 'pointer',
                          }}
                          aria-label={liked ? 'Remove from liked songs' : 'Save to liked songs'}
                        >
                          {liked ? '♥' : '♡'}
                        </button>
                      </div>
                      <span style={{ fontFamily: fontMono, fontSize: '13px', color: '#B3B3B3', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {track.duration}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Color System Carousel Grid (All 10 tokens) */}
            <section style={{ padding: '40px 32px', borderTop: '1px solid #2A2A2A' }} data-design-system="colors">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '20px' }}>
                <h2 style={{ fontFamily: fontDisplay, fontSize: '28px', fontWeight: 900, letterSpacing: '-0.025em', margin: 0 }}>
                  Dark Surface & Brand Palette
                </h2>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>10 static tokens</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '12px' }}>
                <div className="sp-card" data-design-system="colors.primary">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#1DB954', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#121212', fontWeight: 700 }}>AAA 7.64:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>primary</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#1DB954</div>
                </div>

                <div className="sp-card" data-design-system="colors.secondary">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#1ED760', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#121212', fontWeight: 700 }}>AAA 10.1:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>secondary</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#1ED760</div>
                </div>

                <div className="sp-card" data-design-system="colors.accent">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#1ED760', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#121212', fontWeight: 700 }}>AAA 10.1:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>accent</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#1ED760</div>
                </div>

                <div className="sp-card" data-design-system="colors.background">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#121212', border: '1px solid #2A2A2A', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 18.7:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>background</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#121212</div>
                </div>

                <div className="sp-card" data-design-system="colors.surface">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#181818', border: '1px solid #2A2A2A', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 17.9:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>surface</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#181818</div>
                </div>

                <div className="sp-card" data-design-system="colors.surfaceRaised">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#282828', border: '1px solid #2A2A2A', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 14.8:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>surfaceRaised</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#282828</div>
                </div>

                <div className="sp-card" data-design-system="colors.text">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#FFFFFF', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#121212', fontWeight: 700 }}>AAA 18.7:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>text</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#FFFFFF</div>
                </div>

                <div className="sp-card" data-design-system="colors.muted">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#B3B3B3', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#121212', fontWeight: 700 }}>AAA 8.98:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>muted</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#B3B3B3</div>
                </div>

                <div className="sp-card" data-design-system="colors.border">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#2A2A2A', border: '1px solid rgba(255, 255, 255, 0.14)', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 14.4:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>border</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#2A2A2A</div>
                </div>

                <div className="sp-card" data-design-system="colors.black">
                  <div style={{ height: '72px', borderRadius: '4px', background: '#000000', border: '1px solid #2A2A2A', marginBottom: '12px', padding: '8px', display: 'flex', alignItems: 'flex-end' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 21.0:1</span>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>black</div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>#000000</div>
                </div>
              </div>
            </section>

            {/* Typography Specimens (All 3 tokens) */}
            <section style={{ padding: '32px', borderTop: '1px solid #2A2A2A' }} data-design-system="typography">
              <h2 style={{ fontFamily: fontDisplay, fontSize: '28px', fontWeight: 900, letterSpacing: '-0.025em', margin: '0 0 20px' }}>
                Typography
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px' }}>
                <div className="sp-card" data-design-system="typography.display">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontFamily: fontMono, fontSize: '12px', color: '#1ED760' }}>
                    <span>typography.display</span>
                    <span style={{ color: '#B3B3B3' }}>Spotify Circular · weight 900 · lineHeight 1.05 · tracking -0.025em</span>
                  </div>
                  <div style={{ fontFamily: fontDisplay, fontSize: '56px', fontWeight: 900, lineHeight: 1.05, letterSpacing: '-0.025em' }}>
                    Loud, heavy, unmistakable.
                  </div>
                </div>

                <div className="sp-card" data-design-system="typography.body">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontFamily: fontMono, fontSize: '12px', color: '#1ED760' }}>
                    <span>typography.body</span>
                    <span style={{ color: '#B3B3B3' }}>Spotify Circular · weight 400 · lineHeight 1.5 · tracking 0em</span>
                  </div>
                  <p style={{ fontFamily: fontBody, fontSize: '16px', fontWeight: 400, lineHeight: 1.5, letterSpacing: '0em', color: '#B3B3B3', margin: 0 }}>
                    Clean, neutral 14–16 px body copy sits quietly beneath monumental 900-weight playlist headers, letting artwork tints and crisp track metadata lead every view.
                  </p>
                </div>

                <div className="sp-card" data-design-system="typography.mono">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontFamily: fontMono, fontSize: '12px', color: '#1ED760' }}>
                    <span>typography.mono</span>
                    <span style={{ color: '#B3B3B3' }}>ui-monospace, SFMono-Regular · weight 400 · tabular numerals</span>
                  </div>
                  <div style={{ fontFamily: fontMono, fontSize: '14px', fontWeight: 400, color: '#FFFFFF', fontVariantNumeric: 'tabular-nums' }}>
                    01 · 03:42 · 320 kbps · 44.1 kHz · LOSSLESS STREAM
                  </div>
                </div>
              </div>
            </section>

            {/* Radii (5 tokens) & Spacing (11 tokens) */}
            <section style={{ padding: '32px', borderTop: '1px solid #2A2A2A', display: 'grid', gridTemplateColumns: '0.9fr 1.1fr', gap: '28px' }}>
              <div data-design-system="rounded">
                <h2 style={{ fontFamily: fontDisplay, fontSize: '24px', fontWeight: 900, letterSpacing: '-0.025em', margin: '0 0 16px' }}>
                  Corner Radii
                </h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                  <div className="sp-card" data-design-system="rounded.none" style={{ textAlign: 'center' }}>
                    <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#282828', border: '2px solid #1DB954', borderRadius: '0px' }} />
                    <div style={{ fontSize: '13px', fontWeight: 700 }}>none</div>
                    <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#B3B3B3' }}>0px</div>
                  </div>
                  <div className="sp-card" data-design-system="rounded.sm" style={{ textAlign: 'center' }}>
                    <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#282828', border: '2px solid #1DB954', borderRadius: '4px' }} />
                    <div style={{ fontSize: '13px', fontWeight: 700 }}>sm</div>
                    <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#B3B3B3' }}>4px</div>
                  </div>
                  <div className="sp-card" data-design-system="rounded.md" style={{ textAlign: 'center' }}>
                    <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#282828', border: '2px solid #1DB954', borderRadius: '8px' }} />
                    <div style={{ fontSize: '13px', fontWeight: 700 }}>md</div>
                    <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#B3B3B3' }}>8px</div>
                  </div>
                  <div className="sp-card" data-design-system="rounded.lg" style={{ textAlign: 'center' }}>
                    <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#282828', border: '2px solid #1DB954', borderRadius: '16px' }} />
                    <div style={{ fontSize: '13px', fontWeight: 700 }}>lg</div>
                    <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#B3B3B3' }}>16px</div>
                  </div>
                  <div className="sp-card" data-design-system="rounded.full" style={{ textAlign: 'center', gridColumn: 'span 2' }}>
                    <div style={{ width: '96px', height: '48px', margin: '0 auto 10px', background: '#1ED760', borderRadius: '9999px' }} />
                    <div style={{ fontSize: '13px', fontWeight: 700 }}>full · Play Pill</div>
                    <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#B3B3B3' }}>9999px</div>
                  </div>
                </div>
              </div>

              <div data-design-system="spacing">
                <h2 style={{ fontFamily: fontDisplay, fontSize: '24px', fontWeight: 900, letterSpacing: '-0.025em', margin: '0 0 16px' }}>
                  Spacing Scale
                </h2>
                <div style={{ background: '#181818', borderRadius: '8px', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
                  <div data-design-system="spacing.unit" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>unit</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>4</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '5%', height: '100%', background: '#1DB954', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.xs" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>xs</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>4px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '5%', height: '100%', background: '#1DB954', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.sm" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>sm</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>8px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '9%', height: '100%', background: '#1DB954', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.md" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>md</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>12px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '13%', height: '100%', background: '#1DB954', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.lg" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>lg</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>16px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '17%', height: '100%', background: '#1DB954', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>xl</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>24px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '25%', height: '100%', background: '#1DB954', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.2xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>2xl</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>32px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '34%', height: '100%', background: '#1ED760', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.3xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>3xl</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>48px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '50%', height: '100%', background: '#1ED760', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.4xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>4xl</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>64px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '67%', height: '100%', background: '#1ED760', borderRadius: '9999px' }} /></div>
                  </div>
                  <div data-design-system="spacing.5xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontFamily: fontMono, fontSize: '12px' }}>5xl</span>
                    <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>96px</span>
                    <div style={{ height: '8px', background: '#2A2A2A', borderRadius: '9999px' }}><div style={{ width: '100%', height: '100%', background: '#1ED760', borderRadius: '9999px' }} /></div>
                  </div>
                </div>
              </div>
            </section>

            {/* Components Section */}
            <section style={{ padding: '32px', borderTop: '1px solid #2A2A2A' }} data-design-system="components">
              <h2 style={{ fontFamily: fontDisplay, fontSize: '24px', fontWeight: 900, letterSpacing: '-0.025em', margin: '0 0 18px' }}>
                Components
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div style={{ background: '#181818', borderRadius: '8px', padding: '20px', border: '1px solid #2A2A2A' }}>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3', marginBottom: '16px' }}>components.button-primary</div>
                  <button
                    type="button"
                    data-design-system="components.button-primary"
                    onClick={() => setIsPlaying((p) => !p)}
                    style={{
                      backgroundColor: '#1DB954',
                      color: '#121212',
                      fontFamily: fontBody,
                      fontWeight: 700,
                      fontSize: '15px',
                      lineHeight: 1.5,
                      borderRadius: '9999px',
                      padding: '12px 28px',
                      border: 'none',
                      cursor: 'pointer',
                      marginBottom: '16px',
                    }}
                  >
                    {isPlaying ? 'Pause Playback' : 'Play Playlist'}
                  </button>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>
                    bg: #1DB954 · text: #121212 · rounded: 9999px · padding: 12px
                  </div>
                </div>

                <div style={{ background: '#121212', borderRadius: '8px', padding: '20px', border: '1px solid #2A2A2A' }}>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3', marginBottom: '16px' }}>components.card</div>
                  <div
                    data-design-system="components.card"
                    style={{
                      backgroundColor: '#181818',
                      color: '#FFFFFF',
                      borderRadius: '8px',
                      padding: '12px 16px',
                      marginBottom: '14px',
                    }}
                  >
                    <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '4px' }}>Discover Weekly</div>
                    <div style={{ fontSize: '13px', color: '#B3B3B3' }}>
                      Surface #181818 lifts to #282828 on hover · 8px radius
                    </div>
                  </div>
                  <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>
                    bg: #181818 · text: #FFFFFF · rounded: 8px · padding: 12px
                  </div>
                </div>
              </div>
            </section>
          </main>
        </div>

        {/* Bottom Floating Now-Playing Bar */}
        <footer
          style={{
            marginTop: '8px',
            background: '#181818',
            borderTop: '1px solid #2A2A2A',
            borderRadius: '8px',
            padding: '14px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            boxShadow: '0 -8px 24px rgba(0, 0, 0, 0.5)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '4px', background: activePlaylist.tintTop, border: '1px solid #2A2A2A' }} />
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>{currentTrack.title}</div>
              <div style={{ fontSize: '12px', color: '#B3B3B3' }}>{currentTrack.artist} · {activePlaylist.title}</div>
            </div>
          </div>
          <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#B3B3B3' }}>
            Spotify Design Reference · 10 colors · 3 type · 5 radii · 10 spacing · 2 components
          </div>
        </footer>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
