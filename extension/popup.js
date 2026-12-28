function aviso(txt) {
  document.getElementById("status").textContent = txt;
}
document.getElementById("openEditor").addEventListener("click", function () {
  chrome.tabs.create({ url: chrome.runtime.getURL("editor.html") });
  window.close();
});
document.getElementById("captureBtn").addEventListener("click", function () {
  aviso("Capturando…");
  chrome.runtime.sendMessage({ type: "capturar" }, function (res) {
    if (!res || !res.ok) {
      aviso((res && res.error) || "No se pudo capturar.");
      return;
    }
    window.close();
  });
});
document.getElementById("downloadBtn").addEventListener("click", function () {
  aviso("Buscando la foto bajo el cursor…");
  chrome.runtime.sendMessage({ type: "descargar-foto-cursor" }, function (res) {
    if (!res || !res.ok) {
      aviso((res && res.error) || "No se pudo descargar.");
      return;
    }
    window.close();
  });
});
