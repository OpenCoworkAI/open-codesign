const { useState } = React;

const TOKENS = {
  name: 'Cursor',
  colors: {
    primary: '#FFFFFF',
    secondary: '#0A0A0A',
    background: '#000000',
    surface: '#0F0F0F',
    surfaceRaised: '#1A1A1A',
    text: '#F5F5F5',
    muted: '#888888',
    border: '#262626',
    accent: '#A6A6A6',
  },
  typography: {
    display: {
      fontFamily: 'GT America, Inter, system-ui, sans-serif',
      fontWeight: 500,
      lineHeight: 1.05,
      letterSpacing: '-0.03em',
      sampleSize: '52px',
      sample: 'The AI Code Editor.',
    },
    body: {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontWeight: 400,
      lineHeight: 1.55,
      letterSpacing: '-0.011em',
      sampleSize: '16px',
      sample:
        'Severe monochrome editorial surfaces where scale, weight, and inline code motion carry the entire interface without chromatic ornament.',
    },
    mono: {
      fontFamily: 'JetBrains Mono, SF Mono, ui-monospace, monospace',
      fontWeight: 400,
      lineHeight: 1.6,
      letterSpacing: '0em',
      sampleSize: '13px',
      sample: 'async function applyInlineEdit(buffer: TextRange, prompt: string): Promise<Patch>',
    },
  },
  rounded: [
    ['none', '0px'],
    ['sm', '4px'],
    ['md', '8px'],
    ['lg', '12px'],
    ['full', '9999px'],
  ],
  spacing: [
    ['unit', '4', 4],
    ['xs', '4px', 4],
    ['sm', '8px', 8],
    ['md', '12px', 12],
    ['lg', '16px', 16],
    ['xl', '24px', 24],
    ['2xl', '32px', 32],
    ['3xl', '48px', 48],
    ['4xl', '64px', 64],
    ['5xl', '96px', 96],
    ['6xl', '128px', 128],
  ],
  components: {
    'button-primary': {
      backgroundColor: '#FFFFFF',
      textColor: '#000000',
      typography: 'typography.body',
      rounded: '9999px',
      padding: '12px',
    },
    card: {
      backgroundColor: '#0F0F0F',
      textColor: '#F5F5F5',
      rounded: '8px',
      padding: '12px',
    },
  },
};

const COLOR_GROUPS = [
  {
    title: 'Monochrome Surfaces',
    items: [
      { key: 'background', role: 'Pure black marketing canvas' },
      { key: 'secondary', role: 'Deepest chrome recessed well' },
      { key: 'surface', role: 'Section bands & subtle pills' },
      { key: 'surfaceRaised', role: 'Cards & inline editor window chrome' },
    ],
  },
  {
    title: 'Ink, Hairline & Neutral Accent',
    items: [
      { key: 'primary', role: 'Solid white primary CTA & display ink' },
      { key: 'text', role: 'Primary body copy on dark' },
      { key: 'accent', role: 'Restrained silver metadata emphasis' },
      { key: 'muted', role: 'Secondary captions, footer & line numbers' },
      { key: 'border', role: 'Barely-visible 1px structural hairline' },
    ],
  },
];

const EDITOR_MODES = {
  diff: {
    file: 'src/runtime/scheduler.ts',
    badge: 'Cmd+K · Inline Diff',
    summary: 'Replace sequential await loop with bounded concurrency pool.',
    lines: [
      { no: 14, kind: 'ctx', code: 'export async function runTasks(tasks: Task[]) {' },
      { no: 15, kind: 'del', code: '  const results = [];' },
      { no: 16, kind: 'del', code: '  for (const task of tasks) results.push(await task.exec());' },
      { no: 17, kind: 'add', code: '  return mapWithLimit(tasks, 4, (task) => task.exec());' },
      { no: 18, kind: 'ctx', code: '}' },
    ],
    applied: [
      { no: 14, kind: 'ctx', code: 'export async function runTasks(tasks: Task[]) {' },
      { no: 15, kind: 'ctx', code: '  return mapWithLimit(tasks, 4, (task) => task.exec());' },
      { no: 16, kind: 'ctx', code: '}' },
    ],
  },
  tab: {
    file: 'src/editor/ghostText.ts',
    badge: 'Tab · Multi-line Prediction',
    summary: 'Predict next structural edit across cursor position.',
    lines: [
      { no: 41, kind: 'ctx', code: 'function formatAnchor(section: string, key: string) {' },
      { no: 42, kind: 'del', code: '  return section + key;' },
      { no: 43, kind: 'add', code: '  return `${section.trim()}.${key.trim()}`;' },
      { no: 44, kind: 'ctx', code: '}' },
    ],
    applied: [
      { no: 41, kind: 'ctx', code: 'function formatAnchor(section: string, key: string) {' },
      { no: 42, kind: 'ctx', code: '  return `${section.trim()}.${key.trim()}`;' },
      { no: 43, kind: 'ctx', code: '}' },
    ],
  },
  composer: {
    file: 'src/theme/tokens.ts',
    badge: 'Composer · 2 Files',
    summary: 'Normalize monochrome surface ramp to pure black canvas.',
    lines: [
      { no: 1, kind: 'ctx', code: 'export const surfaceRamp = {' },
      { no: 2, kind: 'del', code: '  canvas: "#0A0A0A", raised: "#262626",' },
      { no: 3, kind: 'add', code: '  canvas: "#000000", band: "#0F0F0F", raised: "#1A1A1A",' },
      { no: 4, kind: 'ctx', code: '} as const;' },
    ],
    applied: [
      { no: 1, kind: 'ctx', code: 'export const surfaceRamp = {' },
      { no: 2, kind: 'ctx', code: '  canvas: "#000000", band: "#0F0F0F", raised: "#1A1A1A",' },
      { no: 3, kind: 'ctx', code: '} as const;' },
    ],
  },
};

function parseHex(hex) {
  const c = hex.replace('#', '');
  return [
    parseInt(c.slice(0, 2), 16),
    parseInt(c.slice(2, 4), 16),
    parseInt(c.slice(4, 6), 16),
  ];
}

function luminance(rgb) {
  const lin = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastMeta(hex) {
  const l = luminance(parseHex(hex));
  const lBg = luminance(parseHex(TOKENS.colors.background));
  const lWhite = luminance(parseHex(TOKENS.colors.primary));
  const vsBg = (Math.max(l, lBg) + 0.05) / (Math.min(l, lBg) + 0.05);
  const vsWhite = (Math.max(l, lWhite) + 0.05) / (Math.min(l, lWhite) + 0.05);
  const useWhite = vsBg < 1.8;
  const ratio = useWhite ? vsWhite : vsBg;
  const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA+' : 'Low';
  const onColor = l > 0.35 ? '#000000' : '#F5F5F5';
  return { ratio: ratio.toFixed(1) + ':1', grade, onColor };
}

const STYLES = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #000000;
    color: #F5F5F5;
    font-family: Inter, system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  @keyframes cursorBlink {
    0%, 49% { opacity: 1; }
    50%, 100% { opacity: 0; }
  }
  .cu-page {
    min-height: 100vh;
    background: #000000;
    color: #F5F5F5;
  }
  .cu-canvas {
    width: 100%;
    max-width: 1080px;
    margin: 0 auto;
    padding: 0 32px 80px;
  }
  .cu-nav {
    height: 68px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid #262626;
  }
  .cu-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-family: GT America, Inter, system-ui, sans-serif;
    font-weight: 500;
    font-size: 16px;
    letter-spacing: -0.02em;
    color: #FFFFFF;
  }
  .cu-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    border-radius: 9999px;
    background: #0F0F0F;
    border: 1px solid #262626;
    font-size: 12px;
    color: #A6A6A6;
    font-family: JetBrains Mono, SF Mono, ui-monospace, monospace;
  }
  .cu-hero {
    padding: 64px 0 40px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .cu-hero-title {
    margin: 18px 0 0;
    font-family: GT America, Inter, system-ui, sans-serif;
    font-weight: 500;
    font-size: 76px;
    line-height: 1.05;
    letter-spacing: -0.03em;
    color: #FFFFFF;
  }
  .cu-hero-sub {
    margin: 20px 0 0;
    max-width: 560px;
    font-family: Inter, system-ui, sans-serif;
    font-weight: 400;
    font-size: 17px;
    line-height: 1.55;
    letter-spacing: -0.011em;
    color: #888888;
  }
  .cu-hero-actions {
    margin-top: 28px;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .cu-btn-white {
    height: 42px;
    padding: 0 22px;
    border-radius: 6px;
    border: none;
    background: #FFFFFF;
    color: #000000;
    font-family: Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: opacity 140ms ease;
  }
  .cu-btn-white:hover { opacity: 0.9; }
  .cu-btn-ghost {
    height: 42px;
    padding: 0 20px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.3);
    background: transparent;
    color: #FFFFFF;
    font-family: Inter, system-ui, sans-serif;
    font-size: 14px;
    font-weight: 400;
    cursor: pointer;
    transition: border-color 140ms ease, background-color 140ms ease;
  }
  .cu-btn-ghost:hover {
    border-color: #FFFFFF;
    background: #0F0F0F;
  }
  .cu-window {
    margin-top: 12px;
    background: #1A1A1A;
    border: 1px solid #262626;
    border-radius: 12px;
    overflow: hidden;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.72);
  }
  .cu-window-bar {
    height: 44px;
    padding: 0 16px;
    background: #0F0F0F;
    border-bottom: 1px solid #262626;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .cu-dots {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .cu-dot {
    width: 10px;
    height: 10px;
    border-radius: 9999px;
    background: #262626;
    border: 1px solid #888888;
    opacity: 0.55;
  }
  .cu-mode-tabs {
    display: flex;
    gap: 4px;
  }
  .cu-mode-tab {
    padding: 5px 12px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: #888888;
    font-family: JetBrains Mono, SF Mono, ui-monospace, monospace;
    font-size: 12px;
    cursor: pointer;
  }
  .cu-mode-tab[aria-selected="true"] {
    background: #1A1A1A;
    border-color: #262626;
    color: #FFFFFF;
  }
  .cu-editor-body {
    display: grid;
    grid-template-columns: 1.55fr 0.95fr;
  }
  .cu-code-pane {
    background: #0A0A0A;
    padding: 20px 0;
    border-right: 1px solid #262626;
    font-family: JetBrains Mono, SF Mono, ui-monospace, monospace;
    font-size: 13px;
    line-height: 1.7;
  }
  .cu-code-line {
    display: grid;
    grid-template-columns: 44px 22px 1fr;
    padding: 2px 18px 2px 14px;
    white-space: pre-wrap;
  }
  .cu-line-del {
    background: rgba(255, 255, 255, 0.04);
    color: #888888;
    text-decoration: line-through;
  }
  .cu-line-add {
    background: rgba(255, 255, 255, 0.11);
    color: #FFFFFF;
  }
  .cu-cursor-caret {
    display: inline-block;
    width: 7px;
    height: 14px;
    background: #FFFFFF;
    vertical-align: middle;
    margin-left: 4px;
    animation: cursorBlink 1.1s steps(1) infinite;
  }
  .cu-ai-pane {
    background: #0F0F0F;
    padding: 20px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 16px;
  }
  .cu-input {
    height: 40px;
    width: 100%;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid #262626;
    background: #0A0A0A;
    color: #F5F5F5;
    font-family: Inter, system-ui, sans-serif;
    font-size: 13px;
    outline: none;
    transition: border-color 140ms ease;
  }
  .cu-input:focus { border-color: #FFFFFF; }
  .cu-section {
    margin-top: 64px;
    padding-top: 32px;
    border-top: 1px solid #262626;
  }
  .cu-section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 24px;
  }
  .cu-section-title {
    margin: 0;
    font-family: GT America, Inter, system-ui, sans-serif;
    font-weight: 500;
    font-size: 28px;
    line-height: 1.1;
    letter-spacing: -0.03em;
    color: #FFFFFF;
  }
  .cu-mono {
    font-family: JetBrains Mono, SF Mono, ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
  }
  .cu-swatch-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 20px;
  }
  .cu-swatch {
    border: 1px solid #262626;
    border-radius: 8px;
    overflow: hidden;
    background: #0F0F0F;
  }
  .cu-swatch-top {
    height: 68px;
    padding: 10px;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    border-bottom: 1px solid #262626;
  }
  .cu-type-card {
    background: #0F0F0F;
    border: 1px solid #262626;
    border-radius: 12px;
    overflow: hidden;
  }
  .cu-type-row {
    padding: 24px 28px;
    border-bottom: 1px solid #262626;
    display: grid;
    grid-template-columns: 220px 1fr;
    gap: 24px;
    align-items: baseline;
  }
  .cu-type-row:last-child { border-bottom: none; }
  .cu-two-col {
    display: grid;
    grid-template-columns: 0.9fr 1.1fr;
    gap: 20px;
  }
  .cu-panel {
    background: #0F0F0F;
    border: 1px solid #262626;
    border-radius: 12px;
    padding: 24px;
  }
  .cu-radii-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .cu-radius-card {
    background: #1A1A1A;
    border: 1px solid #262626;
    padding: 16px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .cu-spacing-row {
    display: grid;
    grid-template-columns: 56px 56px 1fr;
    align-items: center;
    gap: 12px;
    font-size: 12px;
  }
  .cu-spacing-track {
    height: 8px;
    background: #0A0A0A;
    border: 1px solid #262626;
    border-radius: 4px;
    overflow: hidden;
  }
  .cu-spacing-bar {
    height: 100%;
    background: #FFFFFF;
  }
  .cu-comp-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
  }
  .cu-comp-card {
    background: #1A1A1A;
    border: 1px solid #262626;
    border-radius: 12px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .cu-footer {
    margin-top: 64px;
    padding-top: 20px;
    border-top: 1px solid #262626;
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: #888888;
  }
`;

function App() {
  const [mode, setMode] = useState('diff');
  const [diffApplied, setDiffApplied] = useState(false);
  const [promptInput, setPromptInput] = useState('Parallelize task execution with limit 4');
  const [compClicks, setCompClicks] = useState(0);

  const current = EDITOR_MODES[mode];
  const lines = diffApplied ? current.applied : current.lines;

  return (
    <main className="cu-page">
      <style>{STYLES}</style>
      <div className="cu-canvas" data-design-system-canvas>
        <header className="cu-nav">
          <div className="cu-brand">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" stroke="#FFFFFF" strokeWidth="1.5" fill="#0F0F0F" />
              <polygon points="12,2 21,7 12,12 3,7" fill="#FFFFFF" />
            </svg>
            <span>Cursor</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="cu-pill">MONOCHROME · ZERO CHROME</span>
            <span className="cu-pill">GT AMERICA 500</span>
          </div>
        </header>

        <section className="cu-hero">
          <span className="cu-pill">DESIGN SYSTEM SPECIMEN · PURE BLACK CANVAS</span>
          <h1 className="cu-hero-title">The AI Code Editor.</h1>
          <p className="cu-hero-sub">
            Built to make you extraordinarily productive. Pure black surface, crisp white display
            type, and focused inline diffs without visual noise.
          </p>
          <div className="cu-hero-actions">
            <button
              type="button"
              className="cu-btn-white"
              data-design-system-role="primary-button"
              onClick={() => setDiffApplied((v) => !v)}
            >
              {diffApplied ? 'Revert Inline Diff' : 'Accept Inline Diff'}
            </button>
            <button
              type="button"
              className="cu-btn-ghost"
              onClick={() => {
                const order = ['diff', 'tab', 'composer'];
                const next = order[(order.indexOf(mode) + 1) % order.length];
                setMode(next);
                setDiffApplied(false);
              }}
            >
              Cycle Editor Mode
            </button>
          </div>
        </section>

        <section className="cu-window" aria-label="Inline editor preview">
          <div className="cu-window-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div className="cu-dots" aria-hidden="true">
                <span className="cu-dot" />
                <span className="cu-dot" />
                <span className="cu-dot" />
              </div>
              <span className="cu-mono" style={{ fontSize: 12, color: '#A6A6A6' }}>
                {current.file}
              </span>
            </div>

            <div className="cu-mode-tabs" role="tablist" aria-label="Editor workflows">
              {[
                ['diff', 'Cmd+K Diff'],
                ['tab', 'Tab Predict'],
                ['composer', 'Composer'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mode === id}
                  className="cu-mode-tab"
                  onClick={() => {
                    setMode(id);
                    setDiffApplied(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="cu-editor-body">
            <div className="cu-code-pane">
              {lines.map((line, idx) => {
                const cls =
                  line.kind === 'del'
                    ? 'cu-code-line cu-line-del'
                    : line.kind === 'add'
                      ? 'cu-code-line cu-line-add'
                      : 'cu-code-line';
                const marker = line.kind === 'del' ? '-' : line.kind === 'add' ? '+' : ' ';
                return (
                  <div className={cls} key={line.no + '-' + idx}>
                    <span style={{ color: '#888888', userSelect: 'none' }}>{line.no}</span>
                    <span style={{ color: line.kind === 'add' ? '#FFFFFF' : '#888888' }}>{marker}</span>
                    <span>
                      {line.code}
                      {idx === lines.length - 2 && <span className="cu-cursor-caret" />}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="cu-ai-pane">
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="cu-mono" style={{ fontSize: 12, color: '#FFFFFF' }}>
                    {current.badge}
                  </span>
                  <span className="cu-pill" style={{ fontSize: 11 }}>
                    {diffApplied ? 'APPLIED' : 'STAGED'}
                  </span>
                </div>
                <p style={{ margin: '10px 0 0', fontSize: 13, lineHeight: 1.55, color: '#A6A6A6' }}>
                  {current.summary}
                </p>
                <div
                  className="cu-mono"
                  style={{
                    marginTop: 12,
                    padding: '10px 12px',
                    background: '#0A0A0A',
                    border: '1px solid #262626',
                    borderRadius: '6px',
                    fontSize: 11,
                    color: '#F5F5F5',
                  }}
                >
                  Prompt: {promptInput || 'Awaiting instruction...'}
                </div>
              </div>

              <div>
                <label
                  htmlFor="cu-prompt-input"
                  className="cu-mono"
                  style={{ display: 'block', fontSize: 11, color: '#888888', marginBottom: 6 }}
                >
                  INLINE INSTRUCTION (CMD+K)
                </label>
                <input
                  id="cu-prompt-input"
                  type="text"
                  className="cu-input"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder="Describe an edit..."
                />
              </div>
            </div>
          </div>
        </section>

        <section className="cu-section" data-design-system="colors">
          <div className="cu-section-head">
            <h2 className="cu-section-title">Monochrome Palette</h2>
            <span className="cu-mono" style={{ fontSize: 12, color: '#888888' }}>
              9 tokens · Pure black to crisp white
            </span>
          </div>

          {COLOR_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="cu-mono" style={{ fontSize: 11, color: '#888888', marginBottom: 10, textTransform: 'uppercase' }}>
                {group.title}
              </div>
              <div className="cu-swatch-grid">
                {group.items.map((item) => {
                  const hex = TOKENS.colors[item.key];
                  const c = contrastMeta(hex);
                  return (
                    <div
                      key={item.key}
                      className="cu-swatch"
                      data-design-system={'colors.' + item.key}
                    >
                      <div className="cu-swatch-top" style={{ background: hex, color: c.onColor }}>
                        <span className="cu-mono" style={{ fontSize: 11, fontWeight: 500 }}>
                          {hex}
                        </span>
                        <span
                          className="cu-mono"
                          style={{
                            fontSize: 10,
                            padding: '2px 6px',
                            borderRadius: '9999px',
                            border: '1px solid ' + c.onColor,
                          }}
                        >
                          {c.grade} {c.ratio}
                        </span>
                      </div>
                      <div style={{ padding: '10px 12px' }}>
                        <div className="cu-mono" style={{ fontSize: 12, color: '#FFFFFF' }}>
                          {item.key}
                        </div>
                        <div style={{ fontSize: 11, color: '#888888', marginTop: 3, lineHeight: 1.4 }}>
                          {item.role}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

        <section className="cu-section" data-design-system="typography">
          <div className="cu-section-head">
            <h2 className="cu-section-title">Typography</h2>
            <span className="cu-mono" style={{ fontSize: 12, color: '#888888' }}>
              GT America · Inter · JetBrains Mono
            </span>
          </div>

          <div className="cu-type-card">
            {Object.entries(TOKENS.typography).map(([key, spec]) => (
              <div key={key} className="cu-type-row" data-design-system={'typography.' + key}>
                <div>
                  <div className="cu-mono" style={{ fontSize: 13, color: '#FFFFFF' }}>
                    typography.{key}
                  </div>
                  <div className="cu-mono" style={{ fontSize: 11, color: '#888888', marginTop: 6, lineHeight: 1.6 }}>
                    <div>{spec.fontFamily}</div>
                    <div>
                      weight {spec.fontWeight} · lh {spec.lineHeight} · ls {spec.letterSpacing}
                    </div>
                  </div>
                </div>
                <div
                  style={{
                    fontFamily: spec.fontFamily,
                    fontWeight: spec.fontWeight,
                    lineHeight: spec.lineHeight,
                    letterSpacing: spec.letterSpacing,
                    fontSize: spec.sampleSize,
                    color: key === 'display' ? '#FFFFFF' : '#F5F5F5',
                    background: key === 'mono' ? '#0A0A0A' : 'transparent',
                    padding: key === 'mono' ? '12px 14px' : 0,
                    border: key === 'mono' ? '1px solid #262626' : 'none',
                    borderRadius: key === 'mono' ? '8px' : 0,
                  }}
                >
                  {spec.sample}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="cu-section">
          <div className="cu-two-col">
            <div className="cu-panel" data-design-system="rounded">
              <div className="cu-section-head" style={{ marginBottom: 18 }}>
                <h2 className="cu-section-title" style={{ fontSize: 22 }}>Corner Radii</h2>
                <span className="cu-mono" style={{ fontSize: 12, color: '#888888' }}>5 tokens · ≤12px chrome</span>
              </div>
              <div className="cu-radii-grid">
                {TOKENS.rounded.map(([key, val]) => (
                  <div
                    key={key}
                    className="cu-radius-card"
                    style={{ borderRadius: val === '9999px' ? '12px' : val }}
                    data-design-system={'rounded.' + key}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        background: '#0A0A0A',
                        border: '1px solid #FFFFFF',
                        borderRadius: val,
                      }}
                    />
                    <div className="cu-mono" style={{ fontSize: 12, color: '#FFFFFF' }}>{key}</div>
                    <div className="cu-mono" style={{ fontSize: 11, color: '#888888' }}>{val}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="cu-panel" data-design-system="spacing">
              <div className="cu-section-head" style={{ marginBottom: 18 }}>
                <h2 className="cu-section-title" style={{ fontSize: 22 }}>Spacing Rhythm</h2>
                <span className="cu-mono" style={{ fontSize: 12, color: '#888888' }}>4px unit · 11 tokens</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {TOKENS.spacing.map(([key, label, px]) => (
                  <div key={key} className="cu-spacing-row" data-design-system={'spacing.' + key}>
                    <span className="cu-mono" style={{ color: '#FFFFFF' }}>{key}</span>
                    <span className="cu-mono" style={{ color: '#888888' }}>{label}</span>
                    <div className="cu-spacing-track">
                      <div
                        className="cu-spacing-bar"
                        style={{ width: Math.max(3, Math.round((px / 128) * 100)) + '%' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="cu-section" data-design-system="components">
          <div className="cu-section-head">
            <h2 className="cu-section-title">Components</h2>
            <span className="cu-mono" style={{ fontSize: 12, color: '#888888' }}>
              Monochrome primitives · zero glow
            </span>
          </div>

          <div className="cu-comp-grid">
            <div className="cu-comp-card" data-design-system="components.button-primary">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="cu-mono" style={{ fontSize: 13, color: '#FFFFFF' }}>
                  components.button-primary
                </span>
                <span className="cu-pill">solid white</span>
              </div>
              <div
                style={{
                  padding: '28px 20px',
                  background: '#0A0A0A',
                  border: '1px solid #262626',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  onClick={() => setCompClicks((n) => n + 1)}
                  style={{
                    backgroundColor: TOKENS.components['button-primary'].backgroundColor,
                    color: TOKENS.components['button-primary'].textColor,
                    fontFamily: TOKENS.typography.body.fontFamily,
                    fontWeight: 500,
                    lineHeight: 1.2,
                    letterSpacing: TOKENS.typography.body.letterSpacing,
                    borderRadius: TOKENS.components['button-primary'].rounded,
                    padding: TOKENS.components['button-primary'].padding + ' 20px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '14px',
                  }}
                >
                  {compClicks > 0 ? 'Downloaded (' + compClicks + ')' : 'Download for macOS'}
                </button>
                <span className="cu-mono" style={{ fontSize: 11, color: '#888888' }}>
                  bg #FFFFFF · fg #000000 · radius 9999px · pad 12px
                </span>
              </div>
            </div>

            <div className="cu-comp-card" data-design-system="components.card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="cu-mono" style={{ fontSize: 13, color: '#FFFFFF' }}>
                  components.card
                </span>
                <span className="cu-pill">surface #0F0F0F</span>
              </div>
              <div
                style={{
                  backgroundColor: TOKENS.components.card.backgroundColor,
                  color: TOKENS.components.card.textColor,
                  borderRadius: TOKENS.components.card.rounded,
                  padding: TOKENS.components.card.padding,
                  border: '1px solid #262626',
                }}
              >
                <div style={{ fontSize: 14, fontWeight: 500, color: '#FFFFFF' }}>
                  Codebase Indexing
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.55, color: '#888888' }}>
                  Flat dark surface bounded by a single 1px #262626 hairline with no drop shadow on
                  default state.
                </p>
                <div className="cu-mono" style={{ marginTop: 10, fontSize: 11, color: '#A6A6A6' }}>
                  bg #0F0F0F · fg #F5F5F5 · radius 8px · pad 12px
                </div>
              </div>
            </div>
          </div>
        </section>

        <footer className="cu-footer">
          <span>Cursor · Design System Specimen</span>
          <span className="cu-mono">Pure Black #000000 · Editorial Monochrome</span>
        </footer>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
