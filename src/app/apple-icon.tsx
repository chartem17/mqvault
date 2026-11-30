import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon on iPhone (the site icon on a solid background). */
export default function AppleIcon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0d1517" }}>
      <svg width="120" height="120" viewBox="0 0 64 64"><path d="M14 42 L26 30 L34 37 L50 21" fill="none" stroke="#3fcfbd" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" /><path d="M40 21 H50 V31" fill="none" stroke="#3fcfbd" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </div>,
    size,
  );
}
