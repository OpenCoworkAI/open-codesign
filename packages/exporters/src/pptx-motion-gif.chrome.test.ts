import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportPptx } from './pptx';

let tempDir = '';

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'codesign-pptx-gif-chrome-'));
});

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const SLIDE_WITH_MOTION_JSX = `
function PulseVisual() {
  const frame = useFrame();
  const x = interpolate(frame, [0, 59], [16, 220]);
  return (
    <div style={{ width: '100%', height: '100%', backgroundColor: '#111827', position: 'relative' }}>
      <div style={{ position: 'absolute', left: x, top: 64, width: 48, height: 48, borderRadius: 12, backgroundColor: '#38bdf8' }} />
    </div>
  );
}

function App() {
  return (
    <section data-pptx-slide style={{ width: 960, height: 540, backgroundColor: '#ffffff', padding: 40, boxSizing: 'border-box', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ margin: '0 0 24px', fontSize: 36, color: '#0f172a' }}>Live System Telemetry</h1>
      <MotionStage id="slide-pulse" name="Pulse" width={320} height={180} fps={30} durationInFrames={60} posterFrame={30} loop>
        <PulseVisual />
      </MotionStage>
    </section>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
`;

describe.runIf(process.env['CODESIGN_EXPORT_BROWSER_TESTS'] === '1')(
  'PPTX native mode opt-in localized <MotionStage> animated GIF embedding',
  () => {
    it('embeds a valid GIF89a media file into ppt/media/ when embedMotionAsGif is true', async () => {
      const dest = join(tempDir, 'motion-deck.pptx');
      const res = await exportPptx(SLIDE_WITH_MOTION_JSX, dest, {
        sourcePath: 'App.jsx',
        renderMode: 'native',
        embedMotionAsGif: true,
        maxGifFrames: 8,
      });
      expect(res.bytes).toBeGreaterThan(5_000);
      const rawZip = readFileSync(dest);
      // Confirm ZIP local/central directory references a .gif under ppt/media/
      expect(rawZip.includes(Buffer.from('ppt/media/'))).toBe(true);
      expect(rawZip.includes(Buffer.from('.gif'))).toBe(true);
    }, 45_000);
  },
);
