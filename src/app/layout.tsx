import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Rubik MCP Studio — 3x3 Animation & Video Exporter",
  description:
    "Next.js + Three.js + Bun studio and MCP server for rendering deterministic 3x3 Rubik's Cube animations for Shorts/Reels and video editing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
