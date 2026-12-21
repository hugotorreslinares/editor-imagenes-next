function abrirEditorConSrc(src){
  var url=chrome.runtime.getURL("editor.html");
  if(src) url+="?src="+encodeURIComponent(src);
  chrome.tabs.create({ url: url });
}
chrome.runtime.onInstalled.addListener(function(){
  chrome.contextMenus.removeAll(function(){
    chrome.contextMenus.create({ id: "kwikedit-editar-imagen", title: "Editar esta imagen en Kwikedit", contexts: ["image"] });
    chrome.contextMenus.create({
      id: "kwikedit-instagram",
      title: "Buscar la foto bajo el cursor y editarla en Kwikedit",
      contexts: ["all"],
      documentUrlPatterns: ["*://*.instagram.com/*", "*://instagram.com/*"]
    });
  });
});
chrome.contextMenus.onClicked.addListener(function(info, tab){
  if(info.menuItemId==="kwikedit-editar-imagen" && info.srcUrl){
    abrirEditorConSrc(info.srcUrl);
  } else if(info.menuItemId==="kwikedit-instagram"){
    var tabId=(tab && tab.id!=null) ? tab.id : info.tabId;
    if(tabId==null){ abrirEditorConSrc(null); return; }
    chrome.tabs.sendMessage(tabId, {type:"kwikedit-image-at-point"})
      .then(function(res){ abrirEditorConSrc(res && res.src ? res.src : null); })
      .catch(function(){ abrirEditorConSrc(null); });
  }
});
chrome.runtime.onMessage.addListener(function(msg, sender, sendResponse){
  if(msg && msg.type==="capturar"){
    chrome.tabs.query({active:true, currentWindow:true}, function(tabs){
      var tab=tabs && tabs[0];
      if(!tab){ sendResponse({ok:false, error:"Sin pestaña activa."}); return; }
      chrome.tabs.captureVisibleTab(tab.windowId, {format:"png"}, function(dataUrl){
        if(chrome.runtime.lastError || !dataUrl){ sendResponse({ok:false, error:"No se pudo capturar esta página (Chrome no permite capturar páginas del sistema)."}); return; }
        chrome.storage.local.set({kwikeditCaptura:dataUrl}, function(){
          chrome.tabs.create({ url: chrome.runtime.getURL("editor.html") });
          sendResponse({ok:true});
        });
      });
    });
    return true;
  }
});
