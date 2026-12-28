function abrirEditorConSrc(src) {
  if (src && src.indexOf("data:") === 0) {
    chrome.storage.local.set({ kwikeditImgData: src }, function () {
      chrome.tabs.create({ url: chrome.runtime.getURL("editor.html") });
    });
    return;
  }
  var url = chrome.runtime.getURL("editor.html");
  if (src) url += "?src=" + encodeURIComponent(src);
  chrome.tabs.create({ url: url });
}
function pedirImagenInstagram(tabId) {
  return chrome.tabs.sendMessage(tabId, { type: "kwikedit-image-at-point" }).then(function (res) {
    return res && res.src ? res.src : null;
  });
}
function pedirConInyeccion(tabId) {
  return pedirImagenInstagram(tabId).catch(function () {
    return chrome.scripting
      .executeScript({ target: { tabId: tabId }, files: ["content.js"] })
      .then(function () {
        return pedirImagenInstagram(tabId);
      });
  });
}
function nombreDesdeUrl(url, mime) {
  var base = "imagen";
  if (url && url.indexOf("data:") !== 0) {
    try {
      var u = new URL(url);
      var seg = u.pathname.split("/").filter(Boolean).pop() || "";
      var clean = decodeURIComponent(seg)
        .replace(/[^\w\-áéíóúñ.]+/gi, "-")
        .replace(/^-+|-+$/g, "");
      if (clean && clean.length > 3) base = clean;
    } catch (e) {}
  }
  var extMap = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/avif": ".avif",
  };
  var ext = extMap[mime] || ".jpg";
  if (/\.(jpe?g|png|webp|gif|avif)$/i.test(base))
    return "kwikedit-" + base.replace(/\.[^.]+$/, ext);
  return "kwikedit-" + base + ext;
}
function descargarDataUrl(du, nombre) {
  chrome.downloads.download({ url: du, filename: nombre });
}
function descargarDesdeUrl(srcUrl, tabId) {
  fetch(srcUrl)
    .then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.blob();
    })
    .then(function (b) {
      return new Promise(function (res) {
        var fr = new FileReader();
        fr.onload = function () {
          res(String(fr.result));
        };
        fr.onerror = function () {
          res(null);
        };
        fr.readAsDataURL(b);
      });
    })
    .then(function (du) {
      if (!du) throw new Error("sin datos");
      var mime = (du.match(/^data:([^;]+)/) || [])[1] || "image/jpeg";
      descargarDataUrl(du, nombreDesdeUrl(srcUrl, mime));
    })
    .catch(function () {
      pedirConInyeccion(tabId)
        .then(function (src) {
          if (src && src.indexOf("data:") === 0) {
            var mime2 = (src.match(/^data:([^;]+)/) || [])[1] || "image/jpeg";
            descargarDataUrl(src, nombreDesdeUrl(srcUrl, mime2));
          } else if (srcUrl) {
            abrirEditorConSrc(srcUrl);
          }
        })
        .catch(function () {
          if (srcUrl) abrirEditorConSrc(srcUrl);
        });
    });
}
chrome.runtime.onInstalled.addListener(function () {
  chrome.contextMenus.removeAll(function () {
    chrome.contextMenus.create({
      id: "kwikedit-editar-imagen",
      title: "Editar esta imagen en Kwikedit",
      contexts: ["image"],
    });
    chrome.contextMenus.create({
      id: "kwikedit-descargar-imagen",
      title: "Descargar esta imagen (Kwikedit)",
      contexts: ["image"],
    });
    chrome.contextMenus.create({
      id: "kwikedit-instagram",
      title: "Buscar la foto bajo el cursor y editarla en Kwikedit",
      contexts: ["all"],
      documentUrlPatterns: ["*://*.instagram.com/*", "*://instagram.com/*"],
    });
    chrome.contextMenus.create({
      id: "kwikedit-instagram-descargar",
      title: "Descargar la foto bajo el cursor (Kwikedit)",
      contexts: ["all"],
      documentUrlPatterns: ["*://*.instagram.com/*", "*://instagram.com/*"],
    });
  });
});
chrome.contextMenus.onClicked.addListener(function (info, tab) {
  var tabId = tab && tab.id != null ? tab.id : info.tabId;
  if (info.menuItemId === "kwikedit-editar-imagen" && info.srcUrl) {
    abrirEditorConSrc(info.srcUrl);
  } else if (info.menuItemId === "kwikedit-descargar-imagen" && info.srcUrl) {
    descargarDesdeUrl(info.srcUrl, tabId);
  } else if (info.menuItemId === "kwikedit-instagram") {
    if (tabId == null) {
      abrirEditorConSrc(null);
      return;
    }
    pedirConInyeccion(tabId)
      .then(function (src) {
        abrirEditorConSrc(src);
      })
      .catch(function () {
        abrirEditorConSrc(null);
      });
  } else if (info.menuItemId === "kwikedit-instagram-descargar") {
    if (tabId == null) return;
    pedirConInyeccion(tabId)
      .then(function (src) {
        if (src && src.indexOf("data:") === 0)
          descargarDataUrl(
            src,
            nombreDesdeUrl(src, (src.match(/^data:([^;]+)/) || [])[1] || "image/jpeg"),
          );
        else if (src) descargarDesdeUrl(src, tabId);
      })
      .catch(function () {});
  }
});
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg && msg.type === "descargar-foto-cursor") {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || tab.id == null) {
        sendResponse({ ok: false, error: "Sin pestaña activa." });
        return;
      }
      pedirConInyeccion(tab.id)
        .then(function (src) {
          if (src && src.indexOf("data:") === 0) {
            var mime = (src.match(/^data:([^;]+)/) || [])[1] || "image/jpeg";
            descargarDataUrl(src, nombreDesdeUrl(src, mime));
            sendResponse({ ok: true });
          } else if (src) {
            descargarDesdeUrl(src, tab.id);
            sendResponse({ ok: true });
          } else {
            sendResponse({
              ok: false,
              error:
                "No encontré una imagen ahí. En Instagram haz clic derecho sobre la foto primero; en otras páginas usa la opción del menú contextual.",
            });
          }
        })
        .catch(function () {
          sendResponse({ ok: false, error: "No se pudo obtener la imagen de esta pestaña." });
        });
    });
    return true;
  }
  if (msg && msg.type === "capturar") {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab) {
        sendResponse({ ok: false, error: "Sin pestaña activa." });
        return;
      }
      chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }, function (dataUrl) {
        if (chrome.runtime.lastError || !dataUrl) {
          sendResponse({
            ok: false,
            error:
              "No se pudo capturar esta página (Chrome no permite capturar páginas del sistema).",
          });
          return;
        }
        chrome.storage.local.set({ kwikeditCaptura: dataUrl }, function () {
          chrome.tabs.create({ url: chrome.runtime.getURL("editor.html") });
          sendResponse({ ok: true });
        });
      });
    });
    return true;
  }
});
