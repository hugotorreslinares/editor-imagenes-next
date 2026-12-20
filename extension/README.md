# Kwikedit para Chrome (extensión)

Extensión MV3 que abre el editor de Kwikedit en una pestaña completa, con dos atajos sobre lo que estás viendo:

- **Editar esta imagen**: clic derecho sobre cualquier imagen de una página y se abre en Kwikedit lista para retocar, sin descargarla.
- **Capturar esta pestaña y editar**: desde el popup del icono; captura la pestaña visible (PNG) y la abre en el editor, ideal para marcar capturas con flechas, texto o censura.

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

Sin cuentas, sin analytics, sin servidores: todo corre en tu navegador.

Nota: los diseños guardados dentro de la extensión viven en su propio almacenamiento local, separados de la versión web (kwikedit.vercel.app). Para mover un diseño entre ambos, usa Guardar/Abrir proyecto (.json), o el enlace «Compartir» dentro de la web.
