import "./globals.css";

export const metadata = { title: "Póker local", description: "Texas Hold'em en tu red local" };
export const viewport = { width: "device-width", initialScale: 1, maximumScale: 1, themeColor: "#0b3d2e" };

export default function RootLayout({ children }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
