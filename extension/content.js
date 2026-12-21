var kwikeditLastPoint = null;
var kwikeditLastSrc = null;
function kwikeditFindImageAt(x, y){
  try{
    var stack = document.elementsFromPoint(x, y) || [];
    for(var i=0; i<stack.length; i++){
      var el = stack[i];
      if(el && el.tagName==="IMG" && (el.currentSrc || el.src)) return el.currentSrc || el.src;
    }
  }catch(e){}
  var top = null;
  try{ top = document.elementFromPoint(x, y); }catch(e){}
  if(!top) return null;
  if(top.tagName==="IMG") return top.currentSrc || top.src || null;
  var node = top;
  for(var depth=0; depth<8 && node; depth++){
    if(node.querySelectorAll){
      var imgs = node.querySelectorAll("img");
      for(var j=0; j<imgs.length; j++){
        var im = imgs[j];
        var r = im.getBoundingClientRect();
        if(x>=r.left && x<=r.right && y>=r.top && y<=r.bottom && (im.currentSrc || im.src)) return im.currentSrc || im.src;
      }
    }
    node = node.parentElement;
  }
  return null;
}
document.addEventListener("contextmenu", function(e){
  kwikeditLastPoint = {x: e.clientX, y: e.clientY};
  kwikeditLastSrc = kwikeditFindImageAt(e.clientX, e.clientY);
}, true);
if(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage){
  chrome.runtime.onMessage.addListener(function(msg, sender, sendResponse){
    if(msg && msg.type==="kwikedit-image-at-point"){
      var src = kwikeditLastSrc;
      if(kwikeditLastPoint){
        var fresh = kwikeditFindImageAt(kwikeditLastPoint.x, kwikeditLastPoint.y);
        if(fresh) src = fresh;
      }
      sendResponse({src: src || null});
    }
    return false;
  });
}
