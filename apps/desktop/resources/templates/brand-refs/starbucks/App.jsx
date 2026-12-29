const { useState } = React;

function App() {
  const [drinkIdx, setDrinkIdx] = useState(0);
  const [size, setSize] = useState('Grande');
  const [stars, setStars] = useState(175);
  const [orderCount, setOrderCount] = useState(0);
  const [storeQuery, setStoreQuery] = useState('Pike Place · 4 min pickup');

  const drinks = [
    {
      id: 'cortado',
      name: 'Brown Sugar Oatmilk Cortado',
      note: 'Blonde Espresso · Velvet microfoam · Cinnamon',
      basePrice: 5.45,
      kcal: { Tall: 130, Grande: 170, Venti: 210 },
      cupFill: '#CBA258',
      swirl: '#F2F0EB',
      tier: 'Reserve Roastery',
    },
    {
      id: 'matcha',
      name: 'Iced Lavender Cream Matcha',
      note: 'Ceremonial matcha · Oatmilk · Soft botanical foam',
      basePrice: 5.95,
      kcal: { Tall: 160, Grande: 220, Venti: 280 },
      cupFill: '#00754A',
      swirl: '#D4E9E2',
      tier: 'Seasonal Handcrafted',
    },
    {
      id: 'coldbrew',
      name: 'Clover Reserve Cold Brew',
      note: 'Small-lot single origin · Dark cocoa finish',
      basePrice: 5.25,
      kcal: { Tall: 15, Grande: 25, Venti: 35 },
      cupFill: '#1E3932',
      swirl: '#CBA258',
      tier: 'Starbucks Reserve',
    },
  ];

  const activeDrink = drinks[drinkIdx];
  const sizeBump = size === 'Tall' ? -0.5 : size === 'Venti' ? 0.65 : 0;
  const displayPrice = `$${(activeDrink.basePrice + sizeBump).toFixed(2)}`;
  const starProgress = Math.min(100, Math.round((stars / 200) * 100));

  const fontDisplay = 'SoDo Sans, Lander, Helvetica Neue, Inter, system-ui, sans-serif';
  const fontBody = 'SoDo Sans, Helvetica Neue, Inter, system-ui, sans-serif';
  const fontMono = 'ui-monospace, SFMono-Regular, monospace';

  const handleOrder = () => {
    setOrderCount((c) => c + 1);
    setStars((s) => s + 25);
  };

  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; background: #FFFFFF; color: #1E3932; -webkit-font-smoothing: antialiased; }
    .sb-pill-primary {
      background: #006241;
      color: #FFFFFF;
      border: none;
      border-radius: 9999px;
      padding: 12px 26px;
      height: 46px;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background 0.16s ease;
    }
    .sb-pill-primary:hover { background: #00754A; }
    .sb-card-hover {
      border-radius: 16px;
      transition: transform 0.18s ease, box-shadow 0.18s ease;
    }
    .sb-card-hover:hover {
      transform: translateY(-2px);
      box-shadow: 0 6px 16px rgba(30, 57, 50, 0.08);
    }
    .sb-input {
      height: 46px;
      width: 100%;
      border-radius: 8px;
      border: 1px solid #D4D4D4;
      padding: 0 14px;
      font-size: 14px;
      color: #1E3932;
      background: #FFFFFF;
      outline: none;
      transition: border-color 0.15s ease;
    }
    .sb-input:focus { border-color: #006241; }
  `;

  return (
    <div style={{ minHeight: '100vh', background: '#FFFFFF', color: '#1E3932', fontFamily: fontBody }}>
      <style>{css}</style>
      <div
        data-design-system-canvas=""
        style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', overflowX: 'hidden', background: '#FFFFFF' }}
      >
        {/* Coffeehouse Top Bar (#FFFFFF with #D4D4D4 hairline) */}
        <header
          style={{
            height: '68px',
            padding: '0 40px',
            borderBottom: '1px solid #D4D4D4',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#FFFFFF',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="18" fill="#006241" />
              <circle cx="18" cy="18" r="12.5" fill="none" stroke="#FFFFFF" strokeWidth="1.4" />
              <polygon points="18,9 20.6,15 27,15.4 22,19.6 23.6,25.8 18,22.4 12.4,25.8 14,19.6 9,15.4 15.4,15" fill="#FFFFFF" />
            </svg>
            <div>
              <div style={{ fontFamily: fontDisplay, fontSize: '15px', fontWeight: 700, letterSpacing: '-0.01em', color: '#1E3932' }}>
                Starbucks Design System
              </div>
              <div style={{ fontSize: '12px', color: '#6E6E6E' }}>House Green · Warm Ivory · Rewards</div>
            </div>
          </div>

          <nav data-design-system="components.navigation" style={{ display: 'flex', alignItems: 'center', gap: '8px' }} aria-label="Beverage selection">
            {drinks.map((drink, idx) => (
              <button
                key={drink.id}
                type="button"
                onClick={() => setDrinkIdx(idx)}
                style={{
                  background: idx === drinkIdx ? '#D4E9E2' : 'transparent',
                  color: '#1E3932',
                  border: 'none',
                  borderRadius: '9999px',
                  padding: '6px 14px',
                  fontSize: '13px',
                  fontWeight: idx === drinkIdx ? 700 : 400,
                  cursor: 'pointer',
                }}
              >
                {drink.name.split(' ').slice(-1)[0]}
              </button>
            ))}
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{
                background: '#86072C',
                color: '#FFFFFF',
                borderRadius: '9999px',
                padding: '6px 14px',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              ★ {stars} Stars
            </span>
            <span
              style={{
                background: '#D4E9E2',
                color: '#1E3932',
                borderRadius: '9999px',
                padding: '6px 14px',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              Bag ({orderCount})
            </span>
          </div>
        </header>

        {/* Above-the-Fold Editorial Split Band (#1E3932 Deep Forest + #F2F0EB Warm Ivory Beverage Stage) */}
        <section style={{ display: 'grid', gridTemplateColumns: '1.05fr 0.95fr', borderBottom: '1px solid #D4D4D4' }}>
          {/* Left Deep Forest Green Editorial Hero */}
          <div style={{ background: '#1E3932', color: '#FFFFFF', padding: '56px 48px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: '#006241', color: '#FFFFFF', borderRadius: '9999px', padding: '5px 14px', fontSize: '12px', fontWeight: 700, marginBottom: '20px' }}>
                <span style={{ color: '#CBA258' }}>★</span> {activeDrink.tier}
              </div>

              <h1
                style={{
                  fontFamily: fontDisplay,
                  fontSize: '54px',
                  fontWeight: 700,
                  lineHeight: 1.1,
                  letterSpacing: '-0.01em',
                  margin: '0 0 18px',
                  color: '#FFFFFF',
                }}
              >
                Handcrafted for quiet mornings.
              </h1>

              <p style={{ fontSize: '17px', lineHeight: 1.55, color: '#D4E9E2', margin: '0 0 28px', maxWidth: '480px' }}>
                {activeDrink.name} — {activeDrink.note}. Built on warm ivory surfaces, deep forest ink, and rounded pill actions.
              </p>

              {/* Size Picker */}
              <div style={{ display: 'flex', gap: '10px', marginBottom: '24px' }}>
                {['Tall', 'Grande', 'Venti'].map((sz) => {
                  const active = size === sz;
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setSize(sz)}
                      style={{
                        padding: '8px 18px',
                        borderRadius: '9999px',
                        border: active ? '2px solid #CBA258' : '1px solid #D4E9E2',
                        background: active ? '#006241' : 'transparent',
                        color: '#FFFFFF',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {sz} · {activeDrink.kcal[sz]} cal
                    </button>
                  );
                })}
              </div>

              {/* Primary Solid House Green Pill CTA */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                <button
                  type="button"
                  className="sb-pill-primary"
                  data-design-system="components.button-primary"
                  data-design-system-role="primary-button"
                  onClick={handleOrder}
                >
                  {orderCount > 0 ? `Order Again · ${displayPrice} (+25 ★)` : `Order ${size} · ${displayPrice}`}
                </button>
                <span style={{ fontSize: '13px', color: '#D4E9E2' }}>
                  {orderCount > 0 ? `Added ${orderCount} drink${orderCount > 1 ? 's' : ''} · +${orderCount * 25} Stars earned` : 'Earn 25 Stars per order'}
                </span>
              </div>
            </div>

            {/* Physical Rewards Card (Authorized subtle depth & warm gold accent) */}
            <div
              style={{
                marginTop: '32px',
                background: 'linear-gradient(135deg, #006241 0%, #1E3932 100%)',
                border: '1px solid #CBA258',
                borderRadius: '16px',
                padding: '20px 22px',
                boxShadow: '0 14px 28px rgba(0, 0, 0, 0.28)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#CBA258' }}>
                  STARBUCKS® REWARDS · GOLD TIER
                </span>
                <span style={{ fontFamily: fontMono, fontSize: '13px', color: '#FFFFFF' }}>{stars} / 200 ★</span>
              </div>
              <div style={{ height: '8px', background: 'rgba(255,255,255,0.18)', borderRadius: '9999px', overflow: 'hidden', marginBottom: '10px' }}>
                <div style={{ width: `${starProgress}%`, height: '100%', background: '#CBA258', borderRadius: '9999px', transition: 'width 0.25s ease' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#D4E9E2' }}>
                <span>{stars >= 200 ? 'Free handcrafted drink unlocked!' : `${200 - stars} Stars until next free handcrafted drink`}</span>
                <span style={{ color: '#CBA258', fontWeight: 700 }}>Reserve Member</span>
              </div>
            </div>
          </div>

          {/* Right Warm Ivory (#F2F0EB) Top-Down Beverage Showcase & Drink Selector */}
          <div style={{ background: '#F2F0EB', padding: '44px 40px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            {/* Top-Down Beverage Craft Illustration */}
            <div style={{ textAlign: 'center', marginBottom: '20px' }}>
              <svg viewBox="0 0 320 230" width="320" height="220" role="img" aria-label="Top-down handcrafted beverage illustration">
                {/* Soft saucer */}
                <circle cx="160" cy="115" r="98" fill="#FFFFFF" stroke="#D4D4D4" strokeWidth="1.5" />
                {/* Subtle organic botanical accent sprigs */}
                <path d="M44 76 Q58 58 76 62" fill="none" stroke="#006241" strokeWidth="2" strokeLinecap="round" />
                <path d="M244 166 Q262 172 276 154" fill="none" stroke="#CBA258" strokeWidth="2" strokeLinecap="round" />
                {/* Cup rim */}
                <circle cx="160" cy="115" r="74" fill="#F2F0EB" stroke="#1E3932" strokeWidth="2" />
                {/* Beverage surface */}
                <circle cx="160" cy="115" r="64" fill={activeDrink.cupFill} />
                {/* Latte foam swirl */}
                <path d="M132 108 C142 84 178 84 188 108 C174 116 146 116 132 108 Z" fill={activeDrink.swirl} fillOpacity="0.88" />
                <path d="M144 128 C154 146 166 146 176 128" fill="none" stroke={activeDrink.swirl} strokeWidth="5" strokeLinecap="round" />
                {/* Cup handle */}
                <path d="M234 102 H250 C258 102 258 128 250 128 H234" fill="none" stroke="#1E3932" strokeWidth="5" strokeLinecap="round" />
              </svg>
              <div style={{ fontFamily: fontDisplay, fontSize: '22px', fontWeight: 700, color: '#1E3932' }}>{activeDrink.name}</div>
              <div style={{ fontSize: '13px', color: '#6E6E6E', marginTop: '4px' }}>{size} · {displayPrice} · {activeDrink.kcal[size]} cal</div>
            </div>

            {/* Interactive Drink Menu Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '18px' }}>
              {drinks.map((drink, idx) => {
                const selected = idx === drinkIdx;
                return (
                  <button
                    key={drink.id}
                    type="button"
                    className="sb-card-hover"
                    onClick={() => setDrinkIdx(idx)}
                    style={{
                      background: '#FFFFFF',
                      border: selected ? '2px solid #006241' : '1px solid #D4D4D4',
                      borderRadius: '12px',
                      padding: '12px',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ width: '24px', height: '24px', borderRadius: '9999px', background: drink.cupFill, marginBottom: '8px' }} />
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#1E3932', lineHeight: 1.3 }}>{drink.name}</div>
                    <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#6E6E6E', marginTop: '4px' }}>${drink.basePrice.toFixed(2)}</div>
                  </button>
                );
              })}
            </div>

            {/* Pickup Store Input (8px radius, 1px #D4D4D4 brightening on focus) */}
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#1E3932', marginBottom: '6px' }}>
                Pickup Store
              </label>
              <input
                type="text"
                className="sb-input"
                value={storeQuery}
                onChange={(e) => setStoreQuery(e.target.value)}
                aria-label="Pickup store"
              />
            </div>
          </div>
        </section>

        {/* Color Palette Band (#FFFFFF Background, All 12 tokens including exact housGreen) */}
        <section style={{ padding: '64px 40px', background: '#FFFFFF', borderBottom: '1px solid #D4D4D4' }} data-design-system="colors">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '28px' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#006241', marginBottom: '6px' }}>
                COLOR PALETTE · 12 TOKENS
              </div>
              <h2 style={{ fontFamily: fontDisplay, fontSize: '36px', fontWeight: 700, lineHeight: 1.1, letterSpacing: '-0.01em', margin: 0, color: '#1E3932' }}>
                House green, warm ivory, and heritage accents.
              </h2>
            </div>
            <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>Text ink: #1E3932</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}>
            <div className="sb-card-hover" data-design-system="colors.primary" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#006241', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 7.45:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>primary</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#006241</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.brandGreen" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#006241', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 7.45:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>brandGreen</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#006241</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.housGreen" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#00754A', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AA 5.71:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>housGreen</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#00754A</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.secondary" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#1E3932', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 12.3:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>secondary</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#1E3932</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.background" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#FFFFFF', borderBottom: '1px solid #D4D4D4', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#1E3932' }}>AAA 12.3:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>background</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#FFFFFF</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.surface" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#F2F0EB', borderBottom: '1px solid #D4D4D4', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#1E3932' }}>AAA 10.9:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>surface</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#F2F0EB</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.accent" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#D4E9E2', borderBottom: '1px solid #D4D4D4', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#1E3932' }}>AAA 9.75:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>accent</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#D4E9E2</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.text" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#1E3932', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 12.3:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>text</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#1E3932</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.muted" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#6E6E6E', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AA 5.14:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>muted</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#6E6E6E</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.border" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#D4D4D4', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#1E3932' }}>AAA 8.34:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>border</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#D4D4D4</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.warmGold" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#CBA258', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#1E3932', fontWeight: 700 }}>AA 5.21:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>warmGold</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#CBA258</span>
              </div>
            </div>

            <div className="sb-card-hover" data-design-system="colors.rewardsPurple" style={{ border: '1px solid #D4D4D4', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ height: '68px', background: '#86072C', padding: '10px', display: 'flex', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: fontMono, fontSize: '11px', color: '#FFFFFF' }}>AAA 9.15:1</span>
              </div>
              <div style={{ padding: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '13px' }}>rewardsPurple</strong>
                <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>#86072C</span>
              </div>
            </div>
          </div>
        </section>

        {/* Typography Band (#D4E9E2 Soft Mint Callout Band) */}
        <section style={{ background: '#D4E9E2', padding: '64px 40px', borderBottom: '1px solid #D4D4D4' }} data-design-system="typography">
          <div style={{ maxWidth: '1120px', margin: '0 auto' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#006241', marginBottom: '20px' }}>
              TYPOGRAPHY · FRIENDLY GEOMETRIC SANS
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px' }}>
              <div data-design-system="typography.display" style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E', marginBottom: '10px' }}>
                  typography.display · SoDo Sans, Lander, Helvetica Neue · weight 700 · lineHeight 1.1 · tracking -0.01em
                </div>
                <div style={{ fontFamily: fontDisplay, fontSize: '48px', fontWeight: 700, lineHeight: 1.1, letterSpacing: '-0.01em', color: '#1E3932' }}>
                  Warm hospitality in every cup.
                </div>
              </div>

              <div data-design-system="typography.body" style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E', marginBottom: '10px' }}>
                  typography.body · SoDo Sans, Helvetica Neue · weight 400 · lineHeight 1.55 · tracking 0em
                </div>
                <p style={{ fontFamily: fontBody, fontSize: '17px', fontWeight: 400, lineHeight: 1.55, letterSpacing: '0em', color: '#1E3932', margin: 0, maxWidth: '720px' }}>
                  Comfortable 16–18 px copy set in deep forest green (#1E3932) keeps tasting notes, store details, and rewards tiers legible and inviting across editorial and mobile order screens.
                </p>
              </div>

              <div data-design-system="typography.mono" style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px' }}>
                <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E', marginBottom: '10px' }}>
                  typography.mono · ui-monospace, SFMono-Regular · weight 400
                </div>
                <div style={{ fontFamily: fontMono, fontSize: '14px', fontWeight: 400, color: '#1E3932' }}>
                  ORDER NO. 4821 · GRANDE 16 FL OZ · 25 ★ EARNED · PICKUP 08:15 AM
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Radii (All 5 tokens) & Spacing (All 10 tokens) on Warm Ivory (#F2F0EB) */}
        <section style={{ background: '#F2F0EB', padding: '64px 40px', borderBottom: '1px solid #D4D4D4' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '0.85fr 1.15fr', gap: '36px' }}>
            <div data-design-system="rounded">
              <h2 style={{ fontFamily: fontDisplay, fontSize: '28px', fontWeight: 700, margin: '0 0 18px', color: '#1E3932' }}>
                Corner Radii
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                <div data-design-system="rounded.none" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '16px', textAlign: 'center', border: '1px solid #D4D4D4' }}>
                  <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#D4E9E2', border: '2px solid #006241', borderRadius: '0px' }} />
                  <strong style={{ fontSize: '13px' }}>none</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#6E6E6E' }}>0px</div>
                </div>
                <div data-design-system="rounded.sm" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '16px', textAlign: 'center', border: '1px solid #D4D4D4' }}>
                  <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#D4E9E2', border: '2px solid #006241', borderRadius: '4px' }} />
                  <strong style={{ fontSize: '13px' }}>sm</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#6E6E6E' }}>4px</div>
                </div>
                <div data-design-system="rounded.md" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '16px', textAlign: 'center', border: '1px solid #D4D4D4' }}>
                  <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#D4E9E2', border: '2px solid #006241', borderRadius: '8px' }} />
                  <strong style={{ fontSize: '13px' }}>md</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#6E6E6E' }}>8px</div>
                </div>
                <div data-design-system="rounded.lg" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '16px', textAlign: 'center', border: '1px solid #D4D4D4' }}>
                  <div style={{ width: '48px', height: '48px', margin: '0 auto 10px', background: '#D4E9E2', border: '2px solid #006241', borderRadius: '16px' }} />
                  <strong style={{ fontSize: '13px' }}>lg</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#6E6E6E' }}>16px</div>
                </div>
                <div data-design-system="rounded.full" style={{ background: '#FFFFFF', borderRadius: '12px', padding: '16px', textAlign: 'center', border: '1px solid #D4D4D4', gridColumn: 'span 2' }}>
                  <div style={{ width: '108px', height: '42px', margin: '0 auto 10px', background: '#006241', borderRadius: '9999px' }} />
                  <strong style={{ fontSize: '13px' }}>full · Pill CTA</strong>
                  <div style={{ fontFamily: fontMono, fontSize: '11px', color: '#6E6E6E' }}>9999px</div>
                </div>
              </div>
            </div>

            <div data-design-system="spacing">
              <h2 style={{ fontFamily: fontDisplay, fontSize: '28px', fontWeight: 700, margin: '0 0 18px', color: '#1E3932' }}>
                Spacing Scale · 10 Steps
              </h2>
              <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '20px 24px', border: '1px solid #D4D4D4', display: 'flex', flexDirection: 'column', gap: '9px' }}>
                <div data-design-system="spacing.unit" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>unit</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>4</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '5%', height: '100%', background: '#006241', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.xs" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>xs</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>4px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '5%', height: '100%', background: '#006241', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.sm" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>sm</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>8px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '9%', height: '100%', background: '#006241', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.md" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>md</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>12px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '13%', height: '100%', background: '#006241', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.lg" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>lg</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>16px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '17%', height: '100%', background: '#006241', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>24px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '25%', height: '100%', background: '#00754A', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.2xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>2xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>32px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '34%', height: '100%', background: '#00754A', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.3xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>3xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>48px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '50%', height: '100%', background: '#00754A', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.4xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>4xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>64px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '67%', height: '100%', background: '#CBA258', borderRadius: '9999px' }} /></div>
                </div>
                <div data-design-system="spacing.5xl" style={{ display: 'grid', gridTemplateColumns: '48px 54px 1fr', gap: '12px', alignItems: 'center' }}>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', fontWeight: 700 }}>5xl</span>
                  <span style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>96px</span>
                  <div style={{ height: '10px', background: '#F2F0EB', borderRadius: '9999px' }}><div style={{ width: '100%', height: '100%', background: '#006241', borderRadius: '9999px' }} /></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Components Band (#FFFFFF) */}
        <section style={{ padding: '64px 40px', background: '#FFFFFF' }} data-design-system="components">
          <h2 style={{ fontFamily: fontDisplay, fontSize: '28px', fontWeight: 700, margin: '0 0 22px', color: '#1E3932' }}>
            Component Specimens
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
            <div style={{ background: '#F2F0EB', borderRadius: '16px', padding: '28px', border: '1px solid #D4D4D4' }}>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E', marginBottom: '18px' }}>components.button-primary</div>
              <button
                type="button"
                data-design-system="components.button-primary"
                onClick={handleOrder}
                style={{
                  backgroundColor: '#006241',
                  color: '#FFFFFF',
                  fontFamily: fontBody,
                  fontWeight: 700,
                  fontSize: '15px',
                  lineHeight: 1.55,
                  borderRadius: '9999px',
                  padding: '12px 26px',
                  border: 'none',
                  cursor: 'pointer',
                  marginBottom: '16px',
                }}
              >
                Start an Order
              </button>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>
                bg: #006241 · text: #FFFFFF · rounded: 9999px · padding: 12px
              </div>
            </div>

            <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px', border: '1px solid #D4D4D4' }}>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E', marginBottom: '18px' }}>components.card</div>
              <div
                data-design-system="components.card"
                style={{
                  backgroundColor: '#F2F0EB',
                  color: '#1E3932',
                  borderRadius: '8px',
                  padding: '12px 16px',
                  marginBottom: '14px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '15px' }}>Oatmilk Cortado</strong>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#006241' }}>+25 ★</span>
                </div>
                <div style={{ fontSize: '13px', color: '#6E6E6E', marginTop: '4px' }}>
                  Warm ivory #F2F0EB surface · Deep forest #1E3932 copy · 8px radius
                </div>
              </div>
              <div style={{ fontFamily: fontMono, fontSize: '12px', color: '#6E6E6E' }}>
                bg: #F2F0EB · text: #1E3932 · rounded: 8px · padding: 12px
              </div>
            </div>
          </div>
        </section>

        <footer style={{ background: '#1E3932', color: '#D4E9E2', padding: '24px 40px', display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
          <span>Starbucks Design Reference · Warm Ivory & House Green Specimen</span>
          <span style={{ fontFamily: fontMono }}>12 colors · 3 type · 5 radii · 10 spacing · 2 components</span>
        </footer>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
