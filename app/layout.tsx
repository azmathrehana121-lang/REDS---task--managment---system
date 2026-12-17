import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./workspace.css";
import "./glass-theme.css";

export const metadata: Metadata = {
  title: "REDS Project Workspace",
  description: "REDS project workspace: task board, backlog and team administration",
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#05070d",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
