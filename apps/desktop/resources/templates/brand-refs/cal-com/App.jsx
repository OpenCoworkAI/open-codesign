const { useState } = React;

const TOKENS = {
  colors: {
    primary: '#111827',
    secondary: '#0E1A35',
    background: '#FFFFFF',
    surface: '#F9FAFB',
    text: '#111827',
    muted: '#6B7280',
    border: '#E5E7EB',
    accent: '#292929',
    brandBlue: '#292929',
    successGreen: '#10B981',
    errorRed: '#EF4444',
  },
  typography: {
    display: {
      fontFamily: 'Cal Sans, Inter Display, Inter, system-ui, sans-serif',
      fontWeight: 600,
      lineHeight: 1.05,
      letterSpacing: '-0.025em',
    },
    body: {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.55,
      letterSpacing: '-0.011em',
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
    xl: '16px',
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
  },
  components: {
    'button-primary': {
      backgroundColor: '#111827',
      textColor: '#FFFFFF',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#F9FAFB',
      textColor: '#111827',
      rounded: '8px',
      padding: '12px',
    },
  },
};

function hexToLum(hex) {
  const clean = hex.replace('#', '');
  const nums = [0, 2, 4].map((i) => {
    const v = parseInt(clean.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * nums[0] + 0.7152 * nums[1] + 0.0722 * nums[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = hexToLum(hexA);
  const l2 = hexToLum(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const AVAILABLE_DAYS = [12, 13, 14, 15, 19, 20, 21, 22, 26, 27, 28];
const SLOTS_24H = ['09:00', '09:30', '10:30', '13:00', '14:30', '16:00'];
const SLOTS_12H = {
  '09:00': '9:00am',
  '09:30': '9:30am',
  '10:30': '10:30am',
  '13:00': '1:00pm',
  '14:30': '2:30pm',
  '16:00': '4:00pm',
};

const COLOR_GROUPS = [
  {
    title: 'Calm Monochrome Canvas & Ink',
    items: [
      { key: 'background', role: 'Pure white default surface' },
      { key: 'surface', role: 'Pale gray section band' },
      { key: 'border', role: 'Hairline widget frame' },
      { key: 'muted', role: 'Secondary copy & captions' },
      { key: 'text', role: 'Primary ink' },
      { key: 'primary', role: 'Near-black CTA & active day' },
    ],
  },
  {
    title: 'Charcoal & Deep Navy Secondary',
    items: [
      { key: 'accent', role: 'Hover & charcoal control' },
      { key: 'brandBlue', role: 'Monochrome brand token' },
      { key: 'secondary', role: 'Deep slate navy emphasis' },
    ],
  },
  {
    title: 'Booking Confirmation & Validation',
    items: [
      { key: 'successGreen', role: 'Confirmed booking state' },
      { key: 'errorRed', role: 'Conflict & validation error' },
    ],
  },
];

const CSS = `
  .cal-root, .cal-root * { box-sizing: border-box; }
  .cal-root {
    min-height: 100vh;
    background: #FFFFFF;
    color: #111827;
    font-family: Inter, system-ui, sans-serif;
    font-size: 14px;
    line-height: 1.55;
    letter-spacing: -0.011em;
    -webkit-font-smoothing: antialiased;
  }
  .cal-tab {
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    color: #6B7280;
    font-family: Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 500;
    padding: 18px 4px;
    cursor: pointer;
    transition: color 120ms ease, border-color 120ms ease;
  }
  .cal-tab:hover { color: #111827; }
  .cal-tab[aria-selected="true"] {
    color: #111827;
    border-bottom-color: #111827;
  }
  .cal-btn-primary {
    background: #111827;
    color: #FFFFFF;
    border: none;
    border-radius: 8px;
    height: 40px;
    padding: 0 18px;
    font-family: Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 500;
    letter-spacing: -0.011em;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    cursor: pointer;
    transition: background-color 120ms ease;
  }
  .cal-btn-primary:hover { background: #292929; }
  .cal-btn-secondary {
    background: #FFFFFF;
    color: #111827;
    border: 1px solid #E5E7EB;
    border-radius: 8px;
    height: 36px;
    padding: 0 12px;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: border-color 120ms ease, background-color 120ms ease;
  }
  .cal-btn-secondary:hover { background: #F9FAFB; border-color: #111827; }
  .cal-widget {
    background: #FFFFFF;
    border: 1px solid #E5E7EB;
    border-radius: 12px;
    box-shadow: 0 2px 10px rgba(17, 24, 39, 0.05);
    overflow: hidden;
  }
  .cal-day {
    height: 38px;
    border-radius: 8px;
    border: 1px solid transparent;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    font-weight: 500;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    background: #F9FAFB;
    color: #111827;
    transition: border-color 100ms ease, background-color 100ms ease;
  }
  .cal-day:hover { border-color: #111827; }
  .cal-day[data-selected="true"] {
    background: #111827;
    color: #FFFFFF;
    border-color: #111827;
  }
  .cal-day:disabled {
    background: transparent;
    color: #6B7280;
    opacity: 0.45;
    cursor: default;
  }
  .cal-day:disabled:hover { border-color: transparent; }
  .cal-slot {
    width: 100%;
    height: 36px;
    border-radius: 8px;
    border: 1px solid #E5E7EB;
    background: #FFFFFF;
    color: #111827;
    font-family: JetBrains Mono, ui-monospace, monospace;
    font-size: 12px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    transition: border-color 110ms ease, background-color 110ms ease;
  }
  .cal-slot:hover { border-color: #111827; background: #F9FAFB; }
  .cal-slot[data-selected="true"] {
    background: #111827;
    color: #FFFFFF;
    border-color: #111827;
  }
  .cal-input {
    height: 40px;
    width: 100%;
    border-radius: 8px;
    border: 1px solid #E5E7EB;
    background: #FFFFFF;
    color: #111827;
    padding: 0 12px;
    font-family: Inter, system-ui, sans-serif;
    font-size: 14px;
    outline: none;
    transition: border-color 120ms ease;
  }
  .cal-input:focus { border-color: #111827; }
`;

function App() {
  const [sectionTab, setSectionTab] = useState('Booking');
  const [selectedDay, setSelectedDay] = useState(14);
  const [selectedSlot, setSelectedSlot] = useState('10:30');
  const [duration, setDuration] = useState('30m');
  const [use24h, setUse24h] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [guestName, setGuestName] = useState('Maya Chen');

  const displaySlot = use24h ? selectedSlot : SLOTS_12H[selectedSlot];

  function handleSelectDay(day) {
    setSelectedDay(day);
    setConfirmed(false);
  }

  function handleSelectSlot(slot) {
    setSelectedSlot(slot);
    setConfirmed(false);
  }

  return (
    <main className="cal-root">
      <style>{CSS}</style>
      <div
        data-design-system-canvas
        style={{
          width: '100%',
          maxWidth: '1280px',
          margin: '0 auto',
          backgroundColor: TOKENS.colors.background,
        }}
      >
        {/* Minimal Monochrome Top Header with Underline Tabs */}
        <header
          style={{
            padding: '0 48px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '20px',
                letterSpacing: '-0.03em',
                color: TOKENS.colors.primary,
              }}
            >
              Cal.com
            </span>
            <span
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '11px',
                color: TOKENS.colors.muted,
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.full,
                padding: '2px 8px',
              }}
            >
              cal.com/maya/{duration}
            </span>
          </div>

          <nav
            data-design-system="components.navigation"
            role="tablist"
            aria-label="Cal.com sections"
            style={{ display: 'flex', alignItems: 'center', gap: '24px' }}
          >
            {['Booking', 'Availability', 'System Spec'].map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                className="cal-tab"
                aria-selected={sectionTab === tab}
                onClick={() => setSectionTab(tab)}
              >
                {tab}
              </button>
            ))}
          </nav>

          <button
            type="button"
            className="cal-btn-secondary"
            onClick={() => setUse24h((v) => !v)}
          >
            Format: {use24h ? '24h' : '12h'}
          </button>
        </header>

        {/* Hero Band Centered on Iconic Booking-Page Widget */}
        <section
          style={{
            backgroundColor: TOKENS.colors.surface,
            borderBottom: '1px solid ' + TOKENS.colors.border,
            padding: '36px 48px 48px 48px',
          }}
        >
          <div style={{ maxWidth: '720px', margin: '0 auto 28px auto', textAlign: 'center' }}>
            <div
              style={{
                fontFamily: TOKENS.typography.mono.fontFamily,
                fontSize: '11px',
                color: TOKENS.colors.muted,
                marginBottom: '10px',
              }}
            >
              {sectionTab.toUpperCase()} · OPEN SCHEDULING INFRASTRUCTURE
            </div>
            <h1
              style={{
                margin: 0,
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: TOKENS.typography.display.fontWeight,
                fontSize: '50px',
                lineHeight: TOKENS.typography.display.lineHeight,
                letterSpacing: TOKENS.typography.display.letterSpacing,
                color: TOKENS.colors.text,
              }}
            >
              Scheduling that respects your time.
            </h1>
            <p
              style={{
                margin: '12px 0 0 0',
                fontSize: '16px',
                color: TOKENS.colors.muted,
              }}
            >
              Calm monochrome clarity anchored by Cal Sans geometry, hairline borders, and tactile
              calendar slots.
            </p>
          </div>

          {/* 3-Pane Cal.com Booking Widget Card */}
          <div
            className="cal-widget"
            style={{
              maxWidth: '960px',
              margin: '0 auto',
              display: 'grid',
              gridTemplateColumns: '260px 1fr 230px',
            }}
          >
            {/* Left Pane: Host & Event Metadata */}
            <div
              style={{
                padding: '24px',
                borderRight: '1px solid ' + TOKENS.colors.border,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '20px',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: TOKENS.rounded.full,
                      backgroundColor: TOKENS.colors.secondary,
                      color: TOKENS.colors.background,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                  >
                    MC
                  </div>
                  <span style={{ fontSize: '13px', fontWeight: 500, color: TOKENS.colors.muted }}>
                    {guestName}
                  </span>
                </div>
                <div
                  style={{
                    fontFamily: TOKENS.typography.display.fontFamily,
                    fontWeight: 600,
                    fontSize: '20px',
                    lineHeight: 1.2,
                    letterSpacing: '-0.02em',
                    marginBottom: '8px',
                  }}
                >
                  Design Systems Review
                </div>
                <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: TOKENS.colors.muted }}>
                  Walk through spacing cadence, typography tokens, and booking flow ergonomics.
                </p>

                {/* Duration Picker */}
                <div style={{ display: 'flex', gap: '6px', marginBottom: '14px' }}>
                  {['15m', '30m', '60m'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setDuration(d);
                        setConfirmed(false);
                      }}
                      style={{
                        fontFamily: TOKENS.typography.mono.fontFamily,
                        fontSize: '12px',
                        padding: '4px 10px',
                        borderRadius: TOKENS.rounded.md,
                        border: '1px solid ' + (duration === d ? TOKENS.colors.primary : TOKENS.colors.border),
                        backgroundColor: duration === d ? TOKENS.colors.primary : TOKENS.colors.background,
                        color: duration === d ? TOKENS.colors.background : TOKENS.colors.text,
                        cursor: 'pointer',
                      }}
                    >
                      {d}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: TOKENS.colors.muted }}>
                  <div style={{ fontFamily: TOKENS.typography.mono.fontFamily }}>Cal Video · Instant link</div>
                  <div style={{ fontFamily: TOKENS.typography.mono.fontFamily }}>America/New_York (UTC-4)</div>
                </div>
              </div>

              <div
                role="status"
                style={{
                  padding: '10px 12px',
                  borderRadius: TOKENS.rounded.md,
                  backgroundColor: TOKENS.colors.surface,
                  border:
                    '1px solid ' +
                    (confirmed ? TOKENS.colors.successGreen : TOKENS.colors.border),
                  fontSize: '12px',
                }}
              >
                <div
                  style={{
                    fontWeight: 600,
                    color: confirmed ? TOKENS.colors.successGreen : TOKENS.colors.text,
                  }}
                >
                  {confirmed ? 'Confirmed · Invite Sent' : 'Selected Slot'}
                </div>
                <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, color: TOKENS.colors.muted, marginTop: '2px' }}>
                  May {selectedDay}, 2026 · {displaySlot} ({duration})
                </div>
              </div>
            </div>

            {/* Middle Pane: Calendar Grid */}
            <div style={{ padding: '24px', borderRight: '1px solid ' + TOKENS.colors.border }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '16px',
                }}
              >
                <span style={{ fontWeight: 600, fontSize: '15px' }}>
                  May <span style={{ color: TOKENS.colors.muted, fontWeight: 400 }}>2026</span>
                </span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  {AVAILABLE_DAYS.length} OPEN DAYS
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(7, 1fr)',
                  gap: '6px',
                  textAlign: 'center',
                  marginBottom: '8px',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: TOKENS.colors.muted,
                }}
              >
                {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '6px' }}>
                {[null, null, null, null, null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30].map(
                  (day, idx) => {
                    if (day === null) return <div key={'e-' + idx} />;
                    const open = AVAILABLE_DAYS.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        className="cal-day"
                        disabled={!open}
                        data-selected={day === selectedDay}
                        onClick={() => handleSelectDay(day)}
                      >
                        {day}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Right Pane: Time-Slot Chip Column + Single Primary CTA */}
            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '16px' }}>
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '12px',
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: '14px' }}>Thu {selectedDay}</span>
                  <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                    {use24h ? '24H' : '12H'}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {SLOTS_24H.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      className="cal-slot"
                      data-selected={slot === selectedSlot}
                      onClick={() => handleSelectSlot(slot)}
                    >
                      <span
                        style={{
                          width: '6px',
                          height: '6px',
                          borderRadius: TOKENS.rounded.full,
                          backgroundColor:
                            slot === selectedSlot ? TOKENS.colors.successGreen : TOKENS.colors.border,
                        }}
                      />
                      <span>{use24h ? slot : SLOTS_12H[slot]}</span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                className="cal-btn-primary"
                style={{ width: '100%' }}
                data-design-system="components.button-primary"
                data-design-system-role="primary-button"
                onClick={() => setConfirmed((c) => !c)}
              >
                {confirmed ? 'Confirmed · Change' : 'Confirm Booking'}
              </button>
            </div>
          </div>
        </section>

        {/* SECTION 1: Colors (All 11 keys) */}
        <section
          data-design-system="colors"
          style={{
            padding: '48px 48px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '24px' }}>
            <div>
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                01 / COLOR TOKENS
              </div>
              <h2
                style={{
                  margin: '4px 0 0 0',
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: 600,
                  fontSize: '30px',
                  lineHeight: 1.05,
                  letterSpacing: '-0.025em',
                }}
              >
                Monochrome Precision Palette
              </h2>
            </div>
            <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
              11 TOKENS · NO CHROMATIC ACCENT
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {COLOR_GROUPS.map((group) => (
              <div key={group.title}>
                <div style={{ fontSize: '12px', fontWeight: 500, color: TOKENS.colors.muted, marginBottom: '8px' }}>
                  {group.title}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: '10px' }}>
                  {group.items.map(({ key, role }) => {
                    const hex = TOKENS.colors[key];
                    const onWhite = contrastRatio(hex, '#FFFFFF');
                    const onDark = contrastRatio(hex, '#111827');
                    const ink = onDark >= onWhite ? '#111827' : '#FFFFFF';
                    const ratio = Math.max(onWhite, onDark).toFixed(1);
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
                            height: '56px',
                            backgroundColor: hex,
                            color: ink,
                            padding: '8px 12px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-end',
                            borderBottom: '1px solid ' + TOKENS.colors.border,
                            fontFamily: TOKENS.typography.mono.fontFamily,
                            fontSize: '11px',
                          }}
                        >
                          <span>{hex}</span>
                          <span>{ratio}:1</span>
                        </div>
                        <div style={{ padding: '10px 12px' }}>
                          <div style={{ fontWeight: 600, fontSize: '13px' }}>{key}</div>
                          <div style={{ fontSize: '12px', color: TOKENS.colors.muted }}>{role}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 2: Typography (All 3 keys) */}
        <section
          data-design-system="typography"
          style={{
            padding: '48px 48px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
            backgroundColor: TOKENS.colors.surface,
          }}
        >
          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
              02 / TYPOGRAPHY
            </div>
            <h2
              style={{
                margin: '4px 0 0 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '30px',
                lineHeight: 1.05,
                letterSpacing: '-0.025em',
              }}
            >
              Cal Sans Display & Inter Body
            </h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              data-design-system="typography.display"
              style={{
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '22px 24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text, fontWeight: 600 }}>typography.display</div>
                <div>Cal Sans / Inter Display · 600</div>
                <div>LH 1.05 · LS -0.025em</div>
              </div>
              <div
                style={{
                  fontFamily: TOKENS.typography.display.fontFamily,
                  fontWeight: TOKENS.typography.display.fontWeight,
                  lineHeight: TOKENS.typography.display.lineHeight,
                  letterSpacing: TOKENS.typography.display.letterSpacing,
                  fontSize: '36px',
                }}
              >
                Confident geometric headlines at 600.
              </div>
            </div>

            <div
              data-design-system="typography.body"
              style={{
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '22px 24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'baseline',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text, fontWeight: 600 }}>typography.body</div>
                <div>Inter · 400 · LH 1.55</div>
                <div>LS -0.011em</div>
              </div>
              <p
                style={{
                  margin: 0,
                  fontFamily: TOKENS.typography.body.fontFamily,
                  fontWeight: TOKENS.typography.body.fontWeight,
                  lineHeight: TOKENS.typography.body.lineHeight,
                  letterSpacing: TOKENS.typography.body.letterSpacing,
                  fontSize: '15px',
                  color: TOKENS.colors.muted,
                }}
              >
                Quiet, boutique SaaS legibility—generous whitespace paired with crisp #111827 ink
                and #6B7280 secondary descriptions.
              </p>
            </div>

            <div
              data-design-system="typography.mono"
              style={{
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '22px 24px',
                display: 'grid',
                gridTemplateColumns: '220px 1fr',
                gap: '20px',
                alignItems: 'center',
              }}
            >
              <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                <div style={{ color: TOKENS.colors.text, fontWeight: 600 }}>typography.mono</div>
                <div>JetBrains Mono · 400</div>
                <div>Time Codes & Durations</div>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '13px' }}>
                {['09:30 UTC-4', '30m', 'cal.com/team/sync', '2026-05-14'].map((chip) => (
                  <span
                    key={chip}
                    style={{
                      padding: '4px 10px',
                      borderRadius: TOKENS.rounded.md,
                      backgroundColor: TOKENS.colors.surface,
                      border: '1px solid ' + TOKENS.colors.border,
                    }}
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 & 4: Radii (6 keys) + Spacing (10 keys) */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: '5fr 7fr',
            gap: '28px',
            padding: '48px 48px',
            borderBottom: '1px solid ' + TOKENS.colors.border,
          }}
        >
          <div data-design-system="rounded">
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
              03 / RADII
            </div>
            <h2
              style={{
                margin: '4px 0 16px 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '22px',
                letterSpacing: '-0.025em',
              }}
            >
              Gentle Rounded Chrome
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
              {Object.entries(TOKENS.rounded).map(([key, val]) => (
                <div
                  key={key}
                  data-design-system={'rounded.' + key}
                  style={{
                    backgroundColor: TOKENS.colors.surface,
                    border: '1px solid ' + TOKENS.colors.border,
                    borderRadius: TOKENS.rounded.md,
                    padding: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: val,
                      backgroundColor: TOKENS.colors.background,
                      border: '1.5px solid ' + TOKENS.colors.primary,
                      flexShrink: 0,
                    }}
                  />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 500 }}>rounded.{key}</div>
                    <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                      {val}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div data-design-system="spacing">
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
              04 / SPACING
            </div>
            <h2
              style={{
                margin: '4px 0 16px 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '22px',
                letterSpacing: '-0.025em',
              }}
            >
              4px Modular Rhythm (unit–5xl)
            </h2>
            <div
              style={{
                backgroundColor: TOKENS.colors.surface,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '14px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '7px',
              }}
            >
              {Object.entries(TOKENS.spacing).map(([key, val]) => {
                const px = typeof val === 'number' ? val : parseInt(val, 10);
                return (
                  <div
                    key={key}
                    data-design-system={'spacing.' + key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '104px 64px 1fr',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px' }}>
                      spacing.{key}
                    </span>
                    <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                      {typeof val === 'number' ? val + 'px unit' : val}
                    </span>
                    <div style={{ height: '8px', backgroundColor: TOKENS.colors.background, borderRadius: '4px', border: '1px solid ' + TOKENS.colors.border }}>
                      <div
                        style={{
                          width: Math.min(px * 3.1, 320) + 'px',
                          maxWidth: '100%',
                          height: '6px',
                          borderRadius: '3px',
                          backgroundColor: key === 'unit' ? TOKENS.colors.secondary : TOKENS.colors.primary,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION 5: Components (button-primary, card) */}
        <section data-design-system="components" style={{ padding: '48px 48px', backgroundColor: TOKENS.colors.surface }}>
          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
              05 / COMPONENTS
            </div>
            <h2
              style={{
                margin: '4px 0 0 0',
                fontFamily: TOKENS.typography.display.fontFamily,
                fontWeight: 600,
                fontSize: '30px',
                lineHeight: 1.05,
                letterSpacing: '-0.025em',
              }}
            >
              Monochrome Booking Controls
            </h2>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div
              style={{
                backgroundColor: TOKENS.colors.background,
                border: '1px solid ' + TOKENS.colors.border,
                borderRadius: TOKENS.rounded.lg,
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '16px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 600 }}>components.button-primary</span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  #111827 / #FFFFFF
                </span>
              </div>
              <input
                type="text"
                className="cal-input"
                aria-label="Host display name"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="cal-btn-primary"
                  data-design-system="components.button-primary"
                  onClick={() => setConfirmed((c) => !c)}
                >
                  {confirmed ? 'Booking Saved ✓' : 'Schedule Meeting'}
                </button>
                <button
                  type="button"
                  className="cal-btn-secondary"
                  onClick={() => {
                    setSelectedDay(14);
                    setSelectedSlot('10:30');
                    setConfirmed(false);
                  }}
                >
                  Reset Slot
                </button>
              </div>
            </div>

            <div
              data-design-system="components.card"
              style={{
                backgroundColor: TOKENS.components.card.backgroundColor,
                color: TOKENS.components.card.textColor,
                borderRadius: TOKENS.components.card.rounded,
                padding: '24px',
                border: '1px solid ' + TOKENS.colors.border,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>components.card</span>
                <span style={{ fontFamily: TOKENS.typography.mono.fontFamily, fontSize: '11px', color: TOKENS.colors.muted }}>
                  #F9FAFB · 8px · 1px #E5E7EB
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: TOKENS.colors.muted }}>
                Pale gray resting card with crisp hairline boundary and generous interior spacing.
              </p>
              <div style={{ display: 'flex', gap: '10px', fontSize: '12px' }}>
                <span style={{ color: TOKENS.colors.successGreen, fontWeight: 500 }}>● Confirmed</span>
                <span style={{ color: TOKENS.colors.errorRed, fontWeight: 500 }}>● Conflict</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
