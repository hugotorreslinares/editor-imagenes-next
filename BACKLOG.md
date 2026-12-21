# Kwikedit — Backlog (ideas para retomar después)

Ideas diferidas el 21 dic 2026. Retomar cuando haya tiempo o usuarios que las pidan.

## 1. Quitar fondo con IA local (cualquier foto)

- Hoy: quitar fondo por color uniforme detectado en las esquinas.
- Idea: segmentación en el navegador (modelo WASM estilo MediaPipe Selfie Segmentation o background-removal fijado por versión), sin subir la foto a ningún servidor.
- Coste: modelo de decenas de MB la primera vez (queda en caché del SW), tiempo de proceso en equipos lentos, calidad variable en pelo y manos.
- Alternativa intermedia barata: umbral ajustable en el quitar fondo actual + borde suave más amplio.

## 7. Macros (grabadora de acciones para lotes)

- Hoy: el lote aplica tamaño y fondo fijos.
- Idea: grabar una secuencia (recortar 1:1, filtro sepia, texto abajo, exportar) y reproducirla sobre una carpeta de fotos.
- Coste: hoy las acciones son imperativas mezcladas con la UI; requiere capa de comandos serializables. Proyecto grande: hacerlo solo si hay uso repetido de lote en más de una persona.

## 10. PDF multipágina / hoja de contacto

- Hoy: Mis diseños se exportan uno a uno (PNG/JPG, pack ZIP).
- Idea: PDF con una página por diseño guardado (catálogo para WhatsApp) y/o hoja de contacto en grilla con nombres.
- Coste: M. Opciones: librería jsPDF (CSS de fuentes no incluida) o PDF mínimo manual con JPEG embebido (sin librería, ~150 líneas). La manual alcanza para fotos.

## Extra: GIF animado con capas como frames

- Idea: alternar visibilidad de capas como frames, previsualizar la animación y exportar GIF (stickers de WhatsApp).
- Coste: L. Encoder GIF propio o librería con worker; definir fps, bucle y paleta.

## Criterio para retomar

- IA de fondo: cuando alguien lo pida con una foto de fondo no uniforme.
- Macros: cuando haya uso repetido de lote en más de 2 personas.
- PDF/GIF: si aparecen pedidos de catálogos o stickers animados.
