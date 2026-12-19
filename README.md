# Editor de Imágenes (Next.js)

Editor de imágenes en el navegador construido con Next.js 15 + React. Sin backend: todo corre en el cliente.

## Desarrollo

```bash
bun install   # o npm install
bun run dev   # o npm run dev
```

Abrir http://localhost:3000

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
