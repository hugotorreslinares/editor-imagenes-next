import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Editor de Imágenes — Lienzo por capas", description: "Editor de imágenes en el navegador: lienzo, capas, recorte, textos y formas." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="es"><body>{children}</body></html>);
}
