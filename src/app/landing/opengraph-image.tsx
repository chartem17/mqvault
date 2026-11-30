import { ImageResponse } from "next/og";

export const alt = "Trade Vault — a trading journal that keeps you to your rules";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Equity line of the share card: the same weeks by the rules (up) and on impulse (down).
const RULES = [0, 2.4, 1.4, 3.3, 2.3, 5.4, 5.45, 4.45, 6.65, 5.65, 8.25];
const IMPULSE = [0, -1, -2.3, -1.7, -2.7, -4.3, -5.3, -4.9, -6.1, -7.1, -6.6];
const line = (values: number[]) => values.map((v, i) => `${i ? "L" : "M"}${40 + i * 44},${200 - v * 17}`).join(" ");

/** The picture Telegram, Instagram and others show for a link to the site. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", background: "linear-gradient(135deg, #0b1416 0%, #0e1a1c 55%, #10202a 100%)", color: "#e6eeee", padding: 64, fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 620 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 30, fontWeight: 700 }}>
          <div style={{ width: 52, height: 52, borderRadius: 14, background: "rgba(63,207,189,0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#3fcfbd", fontSize: 30 }}>↗</div>
          Trade Vault
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 40, color: "#7d8b8c", textDecoration: "line-through", textDecorationColor: "#f06a78" }}>Just one more trade.</div>
          <div style={{ fontSize: 72, fontWeight: 800, lineHeight: 1.02, letterSpacing: -2 }}>Trade by your rules.</div>
          <div style={{ marginTop: 24, fontSize: 28, color: "#9fb0b1", lineHeight: 1.35 }}>Checklist before every entry, stats in R, prop limits on the firm&apos;s clock.</div>
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#3fcfbd" }}>30 days of Pro free</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", marginLeft: 24, padding: 28, width: 470, borderRadius: 28, background: "rgba(255,255,255,0.03)", border: "2px solid rgba(255,255,255,0.08)" }}>
        <svg width="410" height="320" viewBox="0 0 520 320">
          <line x1="40" x2="480" y1="200" y2="200" stroke="rgba(255,255,255,0.15)" strokeWidth="2" strokeDasharray="6 8" />
          <path d={line(RULES)} fill="none" stroke="#5fd068" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
          <path d={line(IMPULSE)} fill="none" stroke="#f06a78" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 24, marginTop: 8 }}>
          <span style={{ color: "#5fd068" }}>by the rules +8.3R</span>
          <span style={{ color: "#f06a78" }}>on impulse −6.6R</span>
        </div>
      </div>
    </div>,
    size,
  );
}
