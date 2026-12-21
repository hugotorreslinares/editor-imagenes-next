# Kwikedit para Chrome (extensión)

Extensión MV3 que abre el editor de Kwikedit en una pestaña completa, con dos atajos sobre lo que estás viendo:

- **Editar esta imagen**: clic derecho sobre cualquier imagen de una página y se abre en Kwikedit lista para retocar, sin descargarla.
- **Descargar esta imagen**: lo mismo, pero guarda el archivo en tu carpeta de descargas (con prefijo «kwikedit-») sin abrir el editor.
- **Capturar esta pestaña y editar**: desde el popup del icono; captura la pestaña visible (PNG) y la abre en el editor, ideal para marcar capturas con flechas, texto o censura.
- **Descargar foto bajo el cursor** (popup): baja la imagen visible de la pestaña actual; en Instagram usa la foto del último clic derecho.

El editor dentro de la extensión es la versión ligera (misma base vanilla del proyecto), 100% local: tus imágenes no salen de tu navegador.

## Instalación (modo desarrollador)

1. Abre «chrome://extensions» en Chrome
2. Activa «Modo de desarrollador» (esquina superior derecha)
3. Pulsa «Cargar descomprimida» y elige esta carpeta «extension/»
4. Fija el icono de Kwikedit en la barra de Chrome (icono de rompecabezas, luego pin)

## Permisos y por qué

- «activeTab» + captura: solo cuando tú pulsas «Capturar esta pestaña»
- «contextMenus»: la opción «Editar esta imagen» al hacer clic derecho
- «storage»: pasar la captura entre el popup y el editor
- «host_permissions» para todos los sitios: poder descargar la imagen sobre la que hiciste clic derecho, aunque esté en otro dominio. Sin esto, Chrome bloquea leer esas imágenes por CORS.
- «downloads»: guardar la imagen en tu carpeta de descargas cuando eliges «Descargar…» en el menú contextual.

Sin cuentas, sin analytics, sin servidores: todo corre en tu navegador.

## Instagram

En Instagram el clic derecho cae sobre un «div» encima de la foto, así que el menú normal de imagen no aparece. Para eso la extensión trae un script solo para instagram.com que, al hacer clic derecho en cualquier parte de una publicación, busca la etiqueta de imagen que hay debajo del cursor (en la pila de elementos de ese punto o dentro del artículo que la contiene) y abre esa foto en Kwikedit.

Uso: clic derecho sobre la foto o su marco → «Buscar la foto bajo el cursor y editarla en Kwikedit». Para solo guardarla sin abrir el editor, usa en su lugar «Descargar la foto bajo el cursor (Kwikedit)». Si no encuentra ninguna foto ahí, abre el editor vacío para trabajar manualmente.

Nota: los diseños guardados dentro de la extensión viven en su propio almacenamiento local, separados de la versión web (kwikedit.vercel.app). Para mover un diseño entre ambos, usa Guardar/Abrir proyecto (.json), o el enlace «Compartir» dentro de la web.
