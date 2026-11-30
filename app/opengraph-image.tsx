import { ImageResponse } from "next/og";

export const alt = "Rohan Nagpure, engineer at Sawa Predictions building Vouch";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// The link-preview card for every page that doesn't set its own: Chrome Noir colours, name, and what I'm on now.
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 96px",
          backgroundColor: "#080807",
          backgroundImage:
            "radial-gradient(ellipse 70% 60% at 30% 35%, rgba(217,119,87,.22) 0%, rgba(8,8,7,0) 60%)",
          color: "#faf9f5",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            fontSize: 26,
            letterSpacing: 6,
            textTransform: "uppercase",
            color: "#d97757",
            marginBottom: 28,
          }}
        >
          Computer Science · Business · Fintech
        </div>
        <div style={{ fontSize: 96, fontWeight: 700, letterSpacing: -2, marginBottom: 24 }}>
          Rohan Nagpure
        </div>
        <div style={{ fontSize: 36, color: "#b0aea5", lineHeight: 1.4 }}>
          Engineer at Sawa Predictions, building Vouch.
        </div>
        <div style={{ display: "flex", marginTop: 56, width: 120, height: 4, background: "#d97757" }} />
      </div>
    ),
    size,
  );
}
