# Kwikedit — Editor de imágenes (Next.js)

Editor de imágenes en el navegador construido con Next.js 15 + React. Sin backend: todo corre en el cliente.

**En vivo:** https://editor-imagenes-next.vercel.app (deploy automático en cada push a `main` vía GitHub).

Es una **PWA instalable**: el botón **«Instalar app»** de la cabecera (o el icono en la barra de direcciones en Chrome/Edge) la instala como aplicación de escritorio, y funciona sin conexión tras la primera visita. Archivos: `public/manifest.webmanifest`, iconos en `public/icons/`, service worker en `public/sw.js` (registrado solo en producción por `components/RegisterSW.tsx`).

## Desarrollo

```bash
bun install
bun run dev
bun run check   # tipos
bun lint        # revisar el código
bun fmt         # formato
```

> `bun run build` corre `next build` con Node (como en Vercel). Con Bun 1.2.7 forzar el runtime de Bun (`--bun`) hacía fallar «Collecting page data»; `lanzar.sh` sigue usando npm en la Mac.

Abrir http://localhost:3000

## Lanzamiento rápido (macOS)

Doble clic en **Editor de Imágenes.app** del Escritorio (o arrástrala al Dock): inicia el servidor en segundo plano si no corre, compila la primera vez y abre el navegador. Si el puerto 3000 está ocupado usa el 3100.

- `lanzar.sh` — mismo lanzamiento desde terminal: `./lanzar.sh`
- `detener.sh` — detiene el servidor: `./detener.sh`
- Log del servidor: `/tmp/editor-imagenes-next.log`

## Qué puede hacer

- **Lienzo**: tamaños predefinidos o personalizado, fondo de color o transparente.
- **Subir imágenes**: botón Imagen, arrastrar archivos al lienzo o pegar con Ctrl+V.
- **Mover / redimensionar / girar**: arrastrar, esquinas (Mayús = proporcional), círculo superior para rotar. Valores exactos en Propiedades.
- **Cortar**: seleccionar imagen → Cortar (o doble clic) → Aplicar corte.
- **Capas**: reordenar arrastrando, subir/bajar, duplicar, eliminar, ocultar, bloquear, renombrar.
- **Texto**: contenido, tamaño, fuente, color, negrita, cursiva y alineación.
- **Formas**: rectángulo, círculo, triángulo, línea y estrella.
- **Historial**: deshacer/rehacer (Ctrl+Z / Ctrl+Y), autoguardado local, proyecto JSON.
- **Exportar**: PNG (con transparencia) y JPG.

La versión vanilla original quedó en la carpeta `editor-imagenes` del workspace; esta es la misma app portada a Next.
