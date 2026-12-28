var kwikeditLastPoint = null;
var kwikeditLastSrc = null;
function kwikeditFindImageAt(x, y) {
  try {
    var stack = document.elementsFromPoint(x, y) || [];
    for (var i = 0; i < stack.length; i++) {
      var el = stack[i];
      if (el && el.tagName === "IMG" && (el.currentSrc || el.src)) return el.currentSrc || el.src;
    }
  } catch (e) {}
  var top = null;
  try {
    top = document.elementFromPoint(x, y);
  } catch (e) {}
  if (!top) return null;
  if (top.tagName === "IMG") return top.currentSrc || top.src || null;
  var node = top;
  for (var depth = 0; depth < 8 && node; depth++) {
    if (node.querySelectorAll) {
      var imgs = node.querySelectorAll("img");
      for (var j = 0; j < imgs.length; j++) {
        var im = imgs[j];
        var r = im.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && (im.currentSrc || im.src))
          return im.currentSrc || im.src;
      }
    }
    node = node.parentElement;
  }
  return null;
}
function kwikeditViewportFallback() {
  var best = null,
    bestArea = 0;
  var imgs = document.querySelectorAll("img");
  for (var i = 0; i < imgs.length; i++) {
    var im = imgs[i];
    var r = im.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) continue;
    var ix = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
    var iy = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
    var area = ix * iy;
    if (area > bestArea) {
      bestArea = area;
      best = im;
    }
  }
  return best ? best.currentSrc || best.src || null : null;
}
function kwikeditToDataUrl(url) {
  return fetch(url, { credentials: "include" })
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
    .catch(function () {
      return null;
    });
}
document.addEventListener(
  "contextmenu",
  function (e) {
    kwikeditLastPoint = { x: e.clientX, y: e.clientY };
    kwikeditLastSrc = kwikeditFindImageAt(e.clientX, e.clientY);
  },
  true,
);
if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (msg && msg.type === "kwikedit-image-at-point") {
      var src = kwikeditLastSrc;
      if (kwikeditLastPoint) {
        var fresh = kwikeditFindImageAt(kwikeditLastPoint.x, kwikeditLastPoint.y);
        if (fresh) src = fresh;
      }
      if (!src) src = kwikeditViewportFallback();
      if (!src) {
        sendResponse({ src: null });
        return false;
      }
      if (src.indexOf("data:") === 0) {
        sendResponse({ src: src });
        return false;
      }
      kwikeditToDataUrl(src).then(function (du) {
        sendResponse({ src: du || src });
      });
      return true;
    }
    return false;
  });
}
