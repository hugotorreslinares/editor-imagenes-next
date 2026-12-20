chrome.runtime.onInstalled.addListener(function(){
  chrome.contextMenus.create({ id: "kwikedit-editar-imagen", title: "Editar esta imagen en Kwikedit", contexts: ["image"] });
});
chrome.contextMenus.onClicked.addListener(function(info){
  if(info.menuItemId==="kwikedit-editar-imagen" && info.srcUrl){
    chrome.tabs.create({ url: chrome.runtime.getURL("editor.html")+"?src="+encodeURIComponent(info.srcUrl) });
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
