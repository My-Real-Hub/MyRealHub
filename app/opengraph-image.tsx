import { ImageResponse } from "next/og";

export const alt = "MyRealHub — real estate services in Canada";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function SocialImage() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center",
      background: "#064e3b", color: "#ffffff", padding: "80px" }}>
      <div style={{ display: "flex", fontSize: 76, fontWeight: 700 }}>MyRealHub</div>
      <div style={{ display: "flex", marginTop: 30, fontSize: 38, maxWidth: 1000 }}>Find the right help for your property.</div>
      <div style={{ display: "flex", marginTop: 55, fontSize: 26, color: "#a7f3d0" }}>Real estate services in Canada</div>
      <div style={{ display: "flex", marginTop: 16, fontSize: 24, color: "#d1fae5" }}>myrealhub.ca</div>
    </div>, size,
  );
}
