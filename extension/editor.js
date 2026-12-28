"use strict";
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => "l" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ============ Estado ============ */
let canvasW = 1080,
  canvasH = 1080;
let bgColor = "#ffffff",
  bgTransparent = false;
let layers = []; // orden: primera = fondo, última = encima de todas
let selectedId = null;
let viewScale = 1,
  zoomVal = 1,
  fitMode = true;
let eraserActive = false,
  brushDiaPx = 48,
  hoverPos = null;
let cloneActive = false,
  cloneDiaPx = 48,
  cloneSource = null;
let compareMode = false,
  compareX = 0,
  compareSnapshot = null;
let crop = null; // {id, base:{sx,sy,sw,sh}, rect:{sx,sy,sw,sh}}
const imgCache = new Map(); // src -> HTMLImageElement

const mainCv = $("main"),
  ovCv = $("overlay"),
  mainCtx = mainCv.getContext("2d"),
  ovCtx = ovCv.getContext("2d");

/* ============ Imágenes ============ */
function ensureImg(layer) {
  if (!layer.src) return null;
  let img = imgCache.get(layer.src);
  if (!img) {
    img = new Image();
    img.onload = () => {
      drawCanvas();
    };
    img.src = layer.src;
    imgCache.set(layer.src, img);
  }
  return img;
}

/* ============ Texto: ajuste de líneas ============ */
const FONT_CHOICES = [
  "Arial",
  "Georgia",
  "Times New Roman",
  "Verdana",
  "Courier New",
  "Tahoma",
  "Trebuchet MS",
  "Impact",
  "Montserrat",
  "Poppins",
  "Roboto",
  "Open Sans",
  "Lato",
  "Playfair Display",
  "Bebas Neue",
  "Pacifico",
  "Oswald",
];
function fontStr(l) {
  return (
    (l.italic ? "italic " : "") +
    (l.bold ? "700 " : "") +
    (l.fontSize || 32) +
    "px " +
    (/ /.test(l.fontFamily || "Arial") ? '"' + l.fontFamily + '"' : l.fontFamily || "Arial")
  );
}
function wrapLines(text, font, maxW, ctx) {
  ctx.save();
  ctx.font = font;
  const out = [];
  String(text || "")
    .split("\n")
    .forEach((par) => {
      const words = par.split(/\s+/).filter(Boolean);
      if (!words.length) {
        out.push("");
        return;
      }
      let line = "";
      const pushWord = (w) => {
        let word = w;
        while (ctx.measureText(word).width > maxW && word.length > 1) {
          let cut = 1;
          while (cut < word.length && ctx.measureText(word.slice(0, cut + 1)).width <= maxW) cut++;
          out.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        line = word;
      };
      words.forEach((w) => {
        const test = line ? line + " " + w : w;
        if (ctx.measureText(test).width <= maxW || !line) line = test;
        else {
          out.push(line);
          pushWord(w);
        }
      });
      if (line) out.push(line);
    });
  ctx.restore();
  return out.length ? out : [""];
}
function textLines(l, ctx) {
  return wrapLines(l.text, fontStr(l), Math.max(10, l.w), ctx || mainCtx);
}
function refreshText(l) {
  l.h = textLines(l).length * (l.fontSize * 1.22);
}

/* ============ Dibujo del lienzo ============ */
function shapePath(ctx, l) {
  const x = -l.w / 2,
    y = -l.h / 2,
    w = l.w,
    h = l.h;
  ctx.beginPath();
  if (l.kind === "circle") {
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (l.kind === "triangle") {
    ctx.moveTo(0, y);
    ctx.lineTo(w / 2, h / 2);
    ctx.lineTo(x, h / 2);
    ctx.closePath();
  } else if (l.kind === "star") {
    const R = Math.min(w, h) / 2,
      r = R * 0.45;
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 ? r : R,
        a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = Math.cos(a) * rad,
        py = Math.sin(a) * rad;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
  } else ctx.rect(x, y, w, h);
}
function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "rgba(0,0,0," + a + ")";
  const n = parseInt(m[1], 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
}
function applyShadow(ctx, l) {
  if (!l.shadowOn) return;
  ctx.shadowColor = hexA(l.shadowColor || "#000000", l.shadowAlpha == null ? 0.35 : l.shadowAlpha);
  ctx.shadowOffsetX = l.shadowX || 0;
  ctx.shadowOffsetY = l.shadowY || 0;
  ctx.shadowBlur = l.shadowBlur || 0;
}
function clearShadow(ctx) {
  ctx.shadowColor = "transparent";
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.shadowBlur = 0;
}
function quadPoints(l) {
  const b = l.corners || {
    tl: { x: 0, y: 0 },
    tr: { x: 0, y: 0 },
    br: { x: 0, y: 0 },
    bl: { x: 0, y: 0 },
  };
  return {
    tl: { x: l.x + b.tl.x, y: l.y + b.tl.y },
    tr: { x: l.x + l.w + b.tr.x, y: l.y + b.tr.y },
    br: { x: l.x + l.w + b.br.x, y: l.y + l.h + b.br.y },
    bl: { x: l.x + b.bl.x, y: l.y + l.h + b.bl.y },
  };
}
function pointInQuad(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x,
      yi = pts[i].y,
      xj = pts[j].x,
      yj = pts[j].y;
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function triAffine(x0, y0, x1, y1, x2, y2, X0, Y0, X1, Y1, X2, Y2) {
  const dx1 = x1 - x0,
    dy1 = y1 - y0,
    dx2 = x2 - x0,
    dy2 = y2 - y0;
  const dX1 = X1 - X0,
    dY1 = Y1 - Y0,
    dX2 = X2 - X0,
    dY2 = Y2 - Y0;
  const den = dx1 * dy2 - dx2 * dy1;
  if (!den) return null;
  const a = (dX1 * dy2 - dX2 * dy1) / den,
    b = (dY1 * dy2 - dY2 * dy1) / den;
  const c = (dx1 * dX2 - dx2 * dX1) / den,
    d = (dx1 * dY2 - dx2 * dY1) / den;
  return [a, b, c, d, X0 - a * x0 - c * y0, Y0 - b * x0 - d * y0];
}
function drawWarped(ctx, l) {
  const img = ensureImg(l);
  if (!img || !img.complete || !img.naturalWidth) return;
  const s = l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH };
  const tw = Math.max(2, Math.round(l.w)),
    th = Math.max(2, Math.round(l.h));
  const tmp = document.createElement("canvas");
  tmp.width = tw;
  tmp.height = th;
  const tx = tmp.getContext("2d");
  const baseSrc =
    l._cloneCanvas && l._cloneCanvas.width === l.imgW
      ? l._cloneCanvas
      : l._eraseCanvas && l._eraseCanvas.width === l.imgW
        ? l._eraseCanvas
        : img;
  try {
    tx.drawImage(baseSrc, s.sx, s.sy, s.sw, s.sh, 0, 0, tw, th);
  } catch (e) {
    return;
  }
  const q = quadPoints(l);
  const N = 24;
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const base = ctx.getTransform();
  ctx.save();
  ctx.globalAlpha = clamp(l.opacity == null ? 1 : l.opacity, 0, 1);
  for (let i = 0; i < N; i++) {
    const t0 = i / N,
      t1 = (i + 1) / N;
    const topL = lerp(q.tl, q.tr, t0),
      topR = lerp(q.tl, q.tr, t1);
    const botL = lerp(q.bl, q.br, t0),
      botR = lerp(q.bl, q.br, t1);
    const x0 = t0 * tw,
      x1 = t1 * tw;
    const tris = [
      [x0, 0, x1, 0, x0, th, topL, topR, botL],
      [x1, 0, x1, th, x0, th, topR, botR, botL],
    ];
    for (const tr of tris) {
      const cent = { x: (tr[6].x + tr[7].x + tr[8].x) / 3, y: (tr[6].y + tr[7].y + tr[8].y) / 3 };
      const exp = tr.slice(6).map((pp) => {
        const dx = pp.x - cent.x,
          dy = pp.y - cent.y;
        const len = Math.hypot(dx, dy) || 1;
        return { x: pp.x + (dx / len) * 1.5, y: pp.y + (dy / len) * 1.5 };
      });
      const m = triAffine(
        tr[0],
        tr[1],
        tr[2],
        tr[3],
        tr[4],
        tr[5],
        exp[0].x,
        exp[0].y,
        exp[1].x,
        exp[1].y,
        exp[2].x,
        exp[2].y,
      );
      if (!m) continue;
      const a = base.a * m[0] + base.c * m[1],
        b = base.b * m[0] + base.d * m[1];
      const c2 = base.a * m[2] + base.c * m[3],
        d2 = base.b * m[2] + base.d * m[3];
      const e2 = base.a * m[4] + base.c * m[5] + base.e,
        f2 = base.b * m[4] + base.d * m[5] + base.f;
      ctx.save();
      ctx.setTransform(a, b, c2, d2, e2, f2);
      ctx.beginPath();
      ctx.moveTo(tr[0], tr[1]);
      ctx.lineTo(tr[2], tr[3]);
      ctx.lineTo(tr[4], tr[5]);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();
}
function drawLayer(ctx, l) {
  const cx = l.x + l.w / 2,
    cy = l.y + l.h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(((l.rot || 0) * Math.PI) / 180);
  ctx.globalAlpha = clamp(l.opacity == null ? 1 : l.opacity, 0, 1);
  if (l.type === "image") {
    const img = ensureImg(l);
    const drawSrc =
      l._cloneCanvas && l._cloneCanvas.width === l.imgW
        ? l._cloneCanvas
        : l._eraseCanvas && l._eraseCanvas.width === l.imgW
          ? l._eraseCanvas
          : img;
    if (drawSrc && (drawSrc === l._eraseCanvas || (drawSrc.complete && drawSrc.naturalWidth))) {
      const s = l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH };
      try {
        applyShadow(ctx, l);
        ctx.drawImage(drawSrc, s.sx, s.sy, s.sw, s.sh, -l.w / 2, -l.h / 2, l.w, l.h);
        clearShadow(ctx);
      } catch (e) {}
    } else {
      ctx.fillStyle = "#333";
      ctx.fillRect(-l.w / 2, -l.h / 2, l.w, l.h);
    }
  } else if (l.type === "text") {
    ctx.font = fontStr(l);
    ctx.fillStyle = l.color || "#000";
    ctx.textBaseline = "top";
    ctx.textAlign = l.align === "center" ? "center" : l.align === "right" ? "right" : "left";
    const tx = l.align === "center" ? 0 : l.align === "right" ? l.w / 2 : -l.w / 2;
    applyShadow(ctx, l);
    const tlines = textLines(l, ctx);
    if (l.outlineOn) {
      ctx.strokeStyle = l.outlineColor || "#000000";
      ctx.lineWidth = l.outlineWidth || 3;
      ctx.lineJoin = "round";
      tlines.forEach((ln, i) => ctx.strokeText(ln, tx, -l.h / 2 + i * l.fontSize * 1.22));
    }
    tlines.forEach((ln, i) => ctx.fillText(ln, tx, -l.h / 2 + i * l.fontSize * 1.22));
    clearShadow(ctx);
  } else if (l.type === "shape") {
    if (l.kind === "line") {
      ctx.beginPath();
      ctx.moveTo(-l.w / 2, 0);
      ctx.lineTo(l.w / 2, 0);
      ctx.strokeStyle = l.fill || "#000";
      ctx.lineWidth = Math.max(1, l.h);
      ctx.stroke();
    } else {
      shapePath(ctx, l);
      applyShadow(ctx, l);
      if (l.fill !== null && l.fill !== undefined) {
        ctx.fillStyle = l.fill;
        ctx.fill();
      }
      if ((l.strokeWidth || 0) > 0) {
        ctx.strokeStyle = l.stroke || "#000";
        ctx.lineWidth = l.strokeWidth;
        ctx.stroke();
      }
      clearShadow(ctx);
    }
  }
  ctx.restore();
}
function drawMainTo(ctx, W, H) {
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  if (!bgTransparent) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, W, H);
  }
  layers
    .filter((l) => l.visible)
    .forEach((l) => {
      if (l.type === "image" && l.corners) drawWarped(ctx, l);
      else drawLayer(ctx, l);
    });
  if (compareMode && compareSnapshot) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, compareX, H);
    ctx.clip();
    ctx.drawImage(compareSnapshot, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}
function drawCanvas() {
  drawMainTo(mainCtx, canvasW, canvasH);
  drawOverlay();
}

/* ============ Geometría / selección ============ */
const centerOf = (l) => ({ x: l.x + l.w / 2, y: l.y + l.h / 2 });
function toLocal(l, p) {
  const c = centerOf(l),
    a = (-(l.rot || 0) * Math.PI) / 180,
    dx = p.x - c.x,
    dy = p.y - c.y;
  return {
    x: dx * Math.cos(a) - dy * Math.sin(a) + l.w / 2,
    y: dx * Math.sin(a) + dy * Math.cos(a) + l.h / 2,
  };
}
function fromLocal(l, lx, ly) {
  const c = centerOf(l),
    a = ((l.rot || 0) * Math.PI) / 180;
  const dx = lx - l.w / 2,
    dy = ly - l.h / 2;
  return {
    x: c.x + dx * Math.cos(a) - dy * Math.sin(a),
    y: c.y + dx * Math.sin(a) + dy * Math.cos(a),
  };
}
function layerAt(p) {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (!l.visible) continue;
    if (l.corners) {
      const q = quadPoints(l);
      if (pointInQuad(p, [q.tl, q.tr, q.br, q.bl])) return l;
      continue;
    }
    const q = toLocal(l, p);
    const yPad = l.type === "shape" && l.kind === "line" ? Math.max(0, 8 / viewScale - l.h / 2) : 0;
    if (q.x >= -yPad * 0 && q.x <= l.w && q.y >= -yPad && q.y <= l.h + yPad) return l;
  }
  return null;
}
const HANDLE_R = () => 9 / viewScale;
function getHandle(l, p) {
  if (l.locked) return null;
  const q = toLocal(l, p),
    r = HANDLE_R(),
    off = 30 / viewScale;
  const pts = {
    rotate: { x: l.w / 2, y: -off },
    nw: { x: 0, y: 0 },
    ne: { x: l.w, y: 0 },
    sw: { x: 0, y: l.h },
    se: { x: l.w, y: l.h },
  };
  for (const k in pts) {
    const h = pts[k];
    if (Math.abs(q.x - h.x) <= r && Math.abs(q.y - h.y) <= r) return k;
  }
  return null;
}
function drawOverlay() {
  ovCtx.clearRect(0, 0, canvasW, canvasH);
  if (crop) {
    drawCropOverlay();
    return;
  }
  const l = layers.find((x) => x.id === selectedId);
  if ((eraserActive || cloneActive) && hoverPos) {
    const br = brushDiaPx / 2 / viewScale;
    ovCtx.save();
    ovCtx.beginPath();
    ovCtx.arc(hoverPos.x, hoverPos.y, br, 0, Math.PI * 2);
    ovCtx.fillStyle = "rgba(242,163,60,.14)";
    ovCtx.fill();
    ovCtx.strokeStyle = "rgba(17,24,39,.85)";
    ovCtx.lineWidth = 5 / viewScale;
    ovCtx.stroke();
    ovCtx.beginPath();
    ovCtx.arc(hoverPos.x, hoverPos.y, br, 0, Math.PI * 2);
    ovCtx.strokeStyle = "#f2a33c";
    ovCtx.lineWidth = 2.5 / viewScale;
    ovCtx.stroke();
    ovCtx.strokeStyle = "#f2a33c";
    ovCtx.lineWidth = 2 / viewScale;
    ovCtx.beginPath();
    ovCtx.moveTo(hoverPos.x - br - 10 / viewScale, hoverPos.y);
    ovCtx.lineTo(hoverPos.x - br - 3 / viewScale, hoverPos.y);
    ovCtx.moveTo(hoverPos.x + br + 3 / viewScale, hoverPos.y);
    ovCtx.lineTo(hoverPos.x + br + 10 / viewScale, hoverPos.y);
    ovCtx.moveTo(hoverPos.x, hoverPos.y - br - 10 / viewScale);
    ovCtx.lineTo(hoverPos.x, hoverPos.y - br - 3 / viewScale);
    ovCtx.moveTo(hoverPos.x, hoverPos.y + br + 3 / viewScale);
    ovCtx.lineTo(hoverPos.x, hoverPos.y + br + 10 / viewScale);
    ovCtx.stroke();
    ovCtx.beginPath();
    ovCtx.arc(hoverPos.x, hoverPos.y, Math.max(1.6, 2 / viewScale), 0, Math.PI * 2);
    ovCtx.fillStyle = "#f2a33c";
    ovCtx.fill();
    ovCtx.strokeStyle = "#ffffff";
    ovCtx.lineWidth = 1 / viewScale;
    ovCtx.stroke();
    if (cloneActive && cloneSource) {
      const cl = sel();
      if (cl && cl.type === "image") {
        const s = cl.srcR || { sx: 0, sy: 0, sw: cl.imgW, sh: cl.imgH };
        const lx = ((cloneSource.x - s.sx) / s.sw) * cl.w,
          ly = ((cloneSource.y - s.sy) / s.sh) * cl.h;
        const sp = fromLocal(cl, lx, ly);
        const sr2 = cloneDiaPx / 2 / viewScale;
        ovCtx.beginPath();
        ovCtx.arc(sp.x, sp.y, sr2, 0, Math.PI * 2);
        ovCtx.strokeStyle = "#2ea6a0";
        ovCtx.lineWidth = 2 / viewScale;
        ovCtx.stroke();
        ovCtx.beginPath();
        ovCtx.moveTo(sp.x - 5 / viewScale, sp.y);
        ovCtx.lineTo(sp.x + 5 / viewScale, sp.y);
        ovCtx.moveTo(sp.x, sp.y - 5 / viewScale);
        ovCtx.lineTo(sp.x, sp.y + 5 / viewScale);
        ovCtx.stroke();
      }
    }
    ovCtx.restore();
  }
  if (compareMode) {
    ovCtx.save();
    ovCtx.strokeStyle = "#f2a33c";
    ovCtx.lineWidth = 2 / viewScale;
    ovCtx.beginPath();
    ovCtx.moveTo(compareX, 0);
    ovCtx.lineTo(compareX, canvasH);
    ovCtx.stroke();
    ovCtx.beginPath();
    ovCtx.arc(compareX, canvasH / 2, 14 / viewScale, 0, Math.PI * 2);
    ovCtx.fillStyle = "#f2a33c";
    ovCtx.fill();
    ovCtx.strokeStyle = "#ffffff";
    ovCtx.lineWidth = 2 / viewScale;
    ovCtx.stroke();
    ovCtx.fillStyle = "#111827";
    ovCtx.font = "bold " + 13 / viewScale + "px system-ui";
    ovCtx.textAlign = "center";
    ovCtx.textBaseline = "middle";
    ovCtx.fillText("↔", compareX, canvasH / 2 + 1);
    ovCtx.restore();
  }
  if (!l || !l.visible) return;
  if (l.corners) {
    const q = quadPoints(l);
    const hsw = 12 / viewScale;
    ovCtx.save();
    ovCtx.beginPath();
    ovCtx.moveTo(q.tl.x, q.tl.y);
    ovCtx.lineTo(q.tr.x, q.tr.y);
    ovCtx.lineTo(q.br.x, q.br.y);
    ovCtx.lineTo(q.bl.x, q.bl.y);
    ovCtx.closePath();
    ovCtx.strokeStyle = "#f2a33c";
    ovCtx.lineWidth = 2 / viewScale;
    ovCtx.stroke();
    [q.tl, q.tr, q.br, q.bl].forEach((pt) => {
      ovCtx.fillStyle = "#ffffff";
      ovCtx.strokeStyle = "#f2a33c";
      ovCtx.lineWidth = 2 / viewScale;
      ovCtx.fillRect(pt.x - hsw / 2, pt.y - hsw / 2, hsw, hsw);
      ovCtx.strokeRect(pt.x - hsw / 2, pt.y - hsw / 2, hsw, hsw);
    });
    ovCtx.restore();
    return;
  }
  const c = centerOf(l),
    hs = 11 / viewScale,
    off = 30 / viewScale;
  ovCtx.save();
  ovCtx.translate(c.x, c.y);
  ovCtx.rotate(((l.rot || 0) * Math.PI) / 180);
  const visH = Math.max(l.h, 12 / viewScale);
  ovCtx.strokeStyle = l.locked ? "#9aa3b2" : "#2ea6a0";
  ovCtx.lineWidth = 2 / viewScale;
  ovCtx.setLineDash(l.locked ? [6 / viewScale, 5 / viewScale] : []);
  ovCtx.strokeRect(-l.w / 2, -visH / 2, l.w, visH);
  ovCtx.setLineDash([]);
  if (!l.locked) {
    // manija de rotación
    ovCtx.beginPath();
    ovCtx.moveTo(0, -visH / 2);
    ovCtx.lineTo(0, -off);
    ovCtx.strokeStyle = "#2ea6a0";
    ovCtx.stroke();
    ovCtx.beginPath();
    ovCtx.arc(0, -off, hs * 0.75, 0, Math.PI * 2);
    ovCtx.fillStyle = "#fff";
    ovCtx.fill();
    ovCtx.stroke();
    // esquinas
    [
      [-l.w / 2, -visH / 2],
      [l.w / 2, -visH / 2],
      [-l.w / 2, visH / 2],
      [l.w / 2, visH / 2],
    ].forEach(([hx, hy]) => {
      ovCtx.fillStyle = "#fff";
      ovCtx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
      ovCtx.strokeStyle = "#2ea6a0";
      ovCtx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
    });
  }
  ovCtx.restore();
}
function drawCropOverlay() {
  const l = layers.find((x) => x.id === crop.id);
  if (!l) return;
  const b = crop.base,
    r = crop.rect;
  const lx0 = ((r.sx - b.sx) / b.sw) * l.w,
    ly0 = ((r.sy - b.sy) / b.sh) * l.h;
  const lx1 = ((r.sx + r.sw - b.sx) / b.sw) * l.w,
    ly1 = ((r.sy + r.sh - b.sy) / b.sh) * l.h;
  const c = centerOf(l),
    hs = 11 / viewScale;
  ovCtx.save();
  ovCtx.translate(c.x, c.y);
  ovCtx.rotate(((l.rot || 0) * Math.PI) / 180);
  ovCtx.beginPath();
  ovCtx.rect(-l.w / 2, -l.h / 2, l.w, l.h);
  ovCtx.rect(-l.w / 2 + lx0, -l.h / 2 + ly0, lx1 - lx0, ly1 - ly0);
  ovCtx.fillStyle = "rgba(0,0,0,.5)";
  ovCtx.fill("evenodd");
  ovCtx.strokeStyle = "#f2a33c";
  ovCtx.lineWidth = 2 / viewScale;
  ovCtx.strokeRect(-l.w / 2 + lx0, -l.h / 2 + ly0, lx1 - lx0, ly1 - ly0);
  // tercios
  ovCtx.strokeStyle = "rgba(255,255,255,.35)";
  ovCtx.lineWidth = 1 / viewScale;
  for (let i = 1; i < 3; i++) {
    ovCtx.beginPath();
    ovCtx.moveTo(-l.w / 2 + lx0 + ((lx1 - lx0) * i) / 3, -l.h / 2 + ly0);
    ovCtx.lineTo(-l.w / 2 + lx0 + ((lx1 - lx0) * i) / 3, -l.h / 2 + ly1);
    ovCtx.stroke();
    ovCtx.beginPath();
    ovCtx.moveTo(-l.w / 2 + lx0, -l.h / 2 + ly0 + ((ly1 - ly0) * i) / 3);
    ovCtx.lineTo(-l.w / 2 + lx1, -l.h / 2 + ly0 + ((ly1 - ly0) * i) / 3);
    ovCtx.stroke();
  }
  const pts = [
    [lx0, ly0],
    [lx1, ly0],
    [lx0, ly1],
    [lx1, ly1],
    [(lx0 + lx1) / 2, ly0],
    [(lx0 + lx1) / 2, ly1],
    [lx0, (ly0 + ly1) / 2],
    [lx1, (ly0 + ly1) / 2],
  ];
  pts.forEach(([hx, hy]) => {
    ovCtx.fillStyle = "#f2a33c";
    ovCtx.fillRect(-l.w / 2 + hx - hs / 2, -l.h / 2 + hy - hs / 2, hs, hs);
  });
  ovCtx.restore();
}

/* ============ Historial (deshacer/rehacer) ============ */
function serialize() {
  const clean = layers.map((l) => {
    const copy = Object.assign({}, l);
    delete copy._eraseCanvas;
    delete copy._eraseDirty;
    delete copy._cloneCanvas;
    delete copy._cloneDirty;
    return copy;
  });
  return JSON.stringify({
    canvasW,
    canvasH,
    bgColor,
    bgTransparent,
    layers: clean,
    projectName: $("projectName").value,
  });
}
let history = [],
  hIndex = -1,
  saveTimer = null;
function commitHistory() {
  const s = serialize();
  history = history.slice(0, hIndex + 1);
  history.push(s);
  if (history.length > 60) history.shift();
  hIndex = history.length - 1;
  updateHistoryBtns();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem("editorImagenesV1", s);
    } catch (e) {}
  }, 400);
}
function restoreFrom(s) {
  const o = JSON.parse(s);
  canvasW = o.canvasW || 1080;
  canvasH = o.canvasH || 1080;
  bgColor = o.bgColor || "#ffffff";
  bgTransparent = !!o.bgTransparent;
  layers = Array.isArray(o.layers) ? o.layers : [];
  if (o.projectName) $("projectName").value = o.projectName;
  if (!layers.some((l) => l.id === selectedId)) selectedId = null;
  crop = null;
  $("cropBar").style.display = "none";
  syncCanvasInputs();
  layers.forEach((l) => {
    if (l.type === "image") ensureImg(l);
  });
  sizeCanvases();
  applyDisplay();
  renderAll();
}
function undo() {
  if (hIndex > 0) {
    hIndex--;
    restoreFrom(history[hIndex]);
    updateHistoryBtns();
  }
}
function redo() {
  if (hIndex < history.length - 1) {
    hIndex++;
    restoreFrom(history[hIndex]);
    updateHistoryBtns();
  }
}
function resetHistory() {
  history = [serialize()];
  hIndex = 0;
  updateHistoryBtns();
}
function updateHistoryBtns() {
  $("btnUndo").disabled = hIndex <= 0;
  $("btnRedo").disabled = hIndex >= history.length - 1;
}

/* ============ Tamaño / zoom de pantalla ============ */
function sizeCanvases() {
  [mainCv, ovCv].forEach((cv) => {
    cv.width = canvasW;
    cv.height = canvasH;
  });
}
function applyDisplay() {
  const ws = $("workspace");
  const fit = Math.min((ws.clientWidth - 56) / canvasW, (ws.clientHeight - 56) / canvasH);
  const eff = fitMode ? Math.max(0.02, fit) : zoomVal;
  viewScale = eff;
  const wrap = $("canvasWrap");
  wrap.style.width = Math.round(canvasW * eff) + "px";
  wrap.style.height = Math.round(canvasH * eff) + "px";
  $("zoomLabel").textContent = Math.round(eff * 100) + "%";
  drawOverlay();
}
function setZoom(z) {
  fitMode = false;
  zoomVal = clamp(z, 0.05, 4);
  applyDisplay();
}
function syncCanvasInputs() {
  $("canvasW").value = canvasW;
  $("canvasH").value = canvasH;
  $("bgColor").value = bgColor;
  $("bgTransparent").checked = bgTransparent;
  $("canvasPreset").value = [
    "1080x1080",
    "1920x1080",
    "1080x1920",
    "1080x1350",
    "800x800",
  ].includes(canvasW + "x" + canvasH)
    ? canvasW + "x" + canvasH
    : "custom";
}

/* ============ Paneles ============ */
const sel = () => layers.find((l) => l.id === selectedId) || null;
function renderAll() {
  drawCanvas();
  renderProps();
  renderLayers();
  updateStatus();
  $("emptyHint").style.display = layers.length ? "none" : "flex";
}

function updateStatus() {
  $("stSize").textContent = canvasW + " × " + canvasH + " px";
  const l = sel();
  $("stSel").innerHTML = l
    ? "Capa: <b>" +
      escapeHtml(l.name) +
      "</b> · " +
      Math.round(l.w) +
      "×" +
      Math.round(l.h) +
      " · " +
      Math.round(l.x) +
      "," +
      Math.round(l.y)
    : "";
}
function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

const EYE_ON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l18 18"/><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3 3.5M6 8.5A16.5 16.5 0 0 0 2 12s3.5 6 10 6c1 0 1.9-.2 2.7-.5"/></svg>';
const LOCK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const UNLOCK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>';

function thumbHtml(l) {
  if (l.type === "image")
    return imgCache.get(l.src) ? '<img src="' + l.src + '" alt="">' : "<span>IMG</span>";
  if (l.type === "text") return '<span style="color:' + (l.color || "#fff") + '">T</span>';
  const fill =
    l.kind === "line"
      ? l.fill || "#000"
      : l.fill !== null && l.fill !== undefined
        ? l.fill
        : "transparent";
  return '<span class="sw" style="background:' + fill + '"></span>';
}
function renderLayers() {
  const box = $("layerList");
  if (!layers.length) {
    box.innerHTML = '<p class="hint">Sin capas. Sube una imagen o agrega texto/forma.</p>';
    return;
  }
  box.innerHTML = "";
  [...layers].reverse().forEach((l) => {
    const d = document.createElement("div");
    d.className =
      "layerItem" + (l.id === selectedId ? " selected" : "") + (!l.visible ? " hiddenLayer" : "");
    d.draggable = true;
    d.dataset.id = l.id;
    d.innerHTML =
      '<span class="thumb">' +
      thumbHtml(l) +
      "</span>" +
      '<input class="name" value="' +
      escapeHtml(l.name) +
      '" title="Nombre de la capa">' +
      '<button class="iconBtn" data-act="vis" title="' +
      (l.visible ? "Ocultar" : "Mostrar") +
      '">' +
      (l.visible ? EYE_ON : EYE_OFF) +
      "</button>" +
      '<button class="iconBtn' +
      (l.locked ? " on" : "") +
      '" data-act="lock" title="' +
      (l.locked ? "Desbloquear" : "Bloquear") +
      '">' +
      (l.locked ? LOCK : UNLOCK) +
      "</button>";
    d.addEventListener("mousedown", () => {
      selectLayer(l.id);
    });
    d.querySelector("input.name").addEventListener("click", (e) => e.stopPropagation());
    d.querySelector("input.name").addEventListener("input", (e) => {
      l.name = e.target.value;
      updateStatus();
    });
    d.querySelector("input.name").addEventListener("change", (e) => {
      commitHistory();
    });
    d.querySelector('[data-act="vis"]').addEventListener("click", (e) => {
      e.stopPropagation();
      l.visible = !l.visible;
      commitHistory();
      renderAll();
    });
    d.querySelector('[data-act="lock"]').addEventListener("click", (e) => {
      e.stopPropagation();
      l.locked = !l.locked;
      commitHistory();
      renderAll();
    });
    // reordenar arrastrando
    d.addEventListener("dragstart", (e) => {
      d.classList.add("dragging");
      e.dataTransfer.setData("text/plain", l.id);
      e.dataTransfer.effectAllowed = "move";
    });
    d.addEventListener("dragend", () => {
      document
        .querySelectorAll(".layerItem")
        .forEach((x) => x.classList.remove("dragOver", "dragging"));
    });
    d.addEventListener("dragover", (e) => {
      e.preventDefault();
      d.classList.add("dragOver");
    });
    d.addEventListener("dragleave", () => d.classList.remove("dragOver"));
    d.addEventListener("drop", (e) => {
      e.preventDefault();
      const dragId = e.dataTransfer.getData("text/plain");
      if (!dragId || dragId === l.id) return;
      const disp = [...layers].reverse();
      const fromD = disp.findIndex((x) => x.id === dragId);
      let toD = disp.findIndex((x) => x.id === l.id);
      const [moved] = disp.splice(fromD, 1);
      if (fromD < toD) toD--;
      const rect = d.getBoundingClientRect();
      if (e.clientY > rect.top + rect.height / 2) toD++;
      disp.splice(clamp(toD, 0, disp.length), 0, moved);
      layers = disp.reverse();
      commitHistory();
      renderAll();
    });
    box.appendChild(d);
  });
}

function renderProps() {
  const box = $("props"),
    l = sel();
  toolButtonsState();
  if (!l) {
    box.innerHTML =
      '<p class="hint">Selecciona una capa del lienzo o de la lista de capas para editarla: posición, tamaño, rotación, texto, colores y recorte.</p>';
    return;
  }
  const dis = l.locked ? "disabled" : "";
  let h = "";
  // comunes
  h +=
    '<div class="row2">' +
    '<div class="field"><label>Posición X</label><input type="number" data-p="x" value="' +
    Math.round(l.x) +
    '" ' +
    dis +
    ' style="width:100%"></div>' +
    '<div class="field"><label>Posición Y</label><input type="number" data-p="y" value="' +
    Math.round(l.y) +
    '" ' +
    dis +
    ' style="width:100%"></div>' +
    '<div class="field"><label>Ancho</label><input type="number" data-p="w" value="' +
    Math.round(l.w) +
    '" min="4" ' +
    dis +
    ' style="width:100%"></div>' +
    '<div class="field"><label>Alto</label><input type="number" data-p="h" value="' +
    Math.round(l.h) +
    '" min="2" ' +
    dis +
    ' style="width:100%"></div></div>';
  h +=
    '<div class="field"><label>Rotación: <b style="color:var(--text)">' +
    Math.round(l.rot || 0) +
    "°</b></label>" +
    '<input type="range" data-p="rot" min="-180" max="180" value="' +
    Math.round(l.rot || 0) +
    '" ' +
    dis +
    ' style="width:100%"></div>';
  h +=
    '<div class="field"><label>Opacidad: <b style="color:var(--text)">' +
    Math.round((l.opacity == null ? 1 : l.opacity) * 100) +
    "%</b></label>" +
    '<input type="range" data-p="opacity" min="5" max="100" value="' +
    Math.round((l.opacity == null ? 1 : l.opacity) * 100) +
    '" ' +
    dis +
    ' style="width:100%"></div>';
  const shX = l.shadowX == null ? 6 : l.shadowX,
    shY = l.shadowY == null ? 6 : l.shadowY,
    shB = l.shadowBlur == null ? 12 : l.shadowBlur,
    shA = l.shadowAlpha == null ? 35 : Math.round(l.shadowAlpha * 100);
  h +=
    '<label class="chkRow" style="margin:6px 0 6px"><input type="checkbox" data-p="shadowOn" ' +
    (l.shadowOn ? "checked" : "") +
    " " +
    dis +
    "> Sombra</label>";
  if (l.shadowOn) {
    h +=
      '<div class="row2">' +
      '<div class="field"><label>Desplazar X</label><input type="number" data-p="shadowX" value="' +
      shX +
      '" min="-60" max="60" ' +
      dis +
      ' style="width:100%"></div>' +
      '<div class="field"><label>Desplazar Y</label><input type="number" data-p="shadowY" value="' +
      shY +
      '" min="-60" max="60" ' +
      dis +
      ' style="width:100%"></div>' +
      '<div class="field"><label>Difuminado</label><input type="number" data-p="shadowBlur" value="' +
      shB +
      '" min="0" max="80" ' +
      dis +
      ' style="width:100%"></div>' +
      '<div class="field"><label>Opacidad %</label><input type="number" data-p="shadowAlpha" value="' +
      shA +
      '" min="0" max="100" ' +
      dis +
      ' style="width:100%"></div></div>';
    h +=
      '<div class="field"><label>Color de sombra</label><input type="color" data-p="shadowColor" value="' +
      (l.shadowColor || "#000000") +
      '" ' +
      dis +
      ' style="width:100%"></div>';
  }
  if (l.type === "text") {
    h +=
      '<label class="chkRow" style="margin:6px 0 6px"><input type="checkbox" data-p="outlineOn" ' +
      (l.outlineOn ? "checked" : "") +
      " " +
      dis +
      "> Contorno del texto</label>";
    if (l.outlineOn) {
      h +=
        '<div class="row2"><div class="field"><label>Color</label><input type="color" data-p="outlineColor" value="' +
        (l.outlineColor || "#000000") +
        '" ' +
        dis +
        ' style="width:100%"></div>' +
        '<div class="field"><label>Grosor</label><input type="number" data-p="outlineWidth" value="' +
        Math.round(l.outlineWidth || 3) +
        '" min="1" max="24" ' +
        dis +
        ' style="width:100%"></div></div>';
    }
  }

  if (l.type === "image") {
    const s = l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH };
    h +=
      '<p class="hint" style="margin-bottom:8px">Imagen original: ' +
      l.imgW +
      "×" +
      l.imgH +
      " px" +
      (s.sw !== l.imgW || s.sy || s.sx
        ? " · recorte actual " + Math.round(s.sw) + "×" + Math.round(s.sh)
        : "") +
      "</p>";
    h +=
      '<div class="btnRow"><button id="pCrop" ' +
      dis +
      '>✂ Cortar imagen</button><button id="pReplace" ' +
      dis +
      ">Reemplazar</button></div>";
    h +=
      '<div class="btnRow"><button id="pPersp" ' +
      dis +
      ">" +
      (l.corners ? "Quitar perspectiva" : "Perspectiva (4 esquinas)") +
      "</button></div>";
    if (s.sw !== l.imgW || s.sx || s.sy)
      h += '<div class="btnRow"><button id="pResetCrop">Restablecer recorte</button></div>';
  }
  if (l.type === "text") {
    h +=
      '<div class="field"><label>Texto</label><textarea data-p="text" rows="3" style="width:100%;resize:vertical">' +
      escapeHtml(l.text) +
      "</textarea></div>";
    h +=
      '<div class="row2"><div class="field"><label>Tamaño de letra</label><input type="number" data-p="fontSize" value="' +
      Math.round(l.fontSize) +
      '" min="6" max="600" style="width:100%"></div>' +
      '<div class="field"><label>Color</label><input type="color" data-p="color" value="' +
      (l.color || "#000000") +
      '" style="width:100%"></div></div>';
    h +=
      '<div class="field"><label>Fuente</label><select data-p="fontFamily" style="width:100%">' +
      FONT_CHOICES.map(
        (f) => "<option " + (f === l.fontFamily ? "selected" : "") + ">" + f + "</option>",
      ).join("") +
      "</select></div>";
    h +=
      '<div class="btnRow"><button id="pBold" class="' +
      (l.bold ? "active" : "") +
      '"><b>N</b> Negrita</button>' +
      '<button id="pItalic" class="' +
      (l.italic ? "active" : "") +
      '"><i>N</i> Cursiva</button></div>';
    h +=
      '<div class="field" style="margin-top:9px"><label>Alineación</label><div class="btnRow" style="margin-top:0">' +
      ["left", "center", "right"]
        .map(
          (a) =>
            '<button data-align="' +
            a +
            '" class="' +
            (l.align === a ? "active" : "") +
            '">' +
            (a === "left" ? "Izquierda" : a === "center" ? "Centro" : "Derecha") +
            "</button>",
        )
        .join("") +
      "</div></div>";
  }
  if (l.type === "shape") {
    h +=
      '<div class="field"><label>Tipo de forma</label><select data-p="kind" style="width:100%">' +
      [
        ["rect", "Rectángulo"],
        ["circle", "Círculo / elipse"],
        ["triangle", "Triángulo"],
        ["line", "Línea"],
        ["star", "Estrella"],
      ]
        .map(
          ([v, t]) =>
            '<option value="' + v + '" ' + (l.kind === v ? "selected" : "") + ">" + t + "</option>",
        )
        .join("") +
      "</select></div>";
    if (l.kind !== "line") {
      h +=
        '<div class="row2"><div class="field"><label>Relleno</label><input type="color" data-p="fill" value="' +
        (l.fill || "#2563eb") +
        '" style="width:100%"></div>' +
        '<div class="field"><label>Borde</label><input type="color" data-p="stroke" value="' +
        (l.stroke || "#000000") +
        '" style="width:100%"></div></div>';
      h +=
        '<label class="chkRow" style="margin-bottom:9px"><input type="checkbox" data-p="noFill" ' +
        (l.fill === null ? "checked" : "") +
        "> Sin relleno</label>";
      h +=
        '<div class="field"><label>Grosor de borde: ' +
        Math.round(l.strokeWidth || 0) +
        ' px</label><input type="range" data-p="strokeWidth" min="0" max="40" value="' +
        Math.round(l.strokeWidth || 0) +
        '" style="width:100%"></div>';
    } else {
      h +=
        '<div class="row2"><div class="field"><label>Color</label><input type="color" data-p="fill" value="' +
        (l.fill || "#111827") +
        '" style="width:100%"></div>' +
        '<div class="field"><label>Grosor (px)</label><input type="number" data-p="h" value="' +
        Math.round(l.h) +
        '" min="1" max="200" style="width:100%"></div></div>';
    }
  }
  // acciones
  h +=
    '<div class="btnRow"><button id="pCenterH">Centrar horiz.</button><button id="pCenterV">Centrar vert.</button></div>';
  h +=
    '<div class="btnRow"><button id="pUp">Subir capa</button><button id="pDown">Bajar capa</button></div>';
  h +=
    '<div class="btnRow"><button id="pDup">Duplicar</button><button id="pDel" class="danger">Eliminar</button></div>';
  box.innerHTML = h;
  bindProps(l);
}
function bindProps(l) {
  const num = (el, fn) => {
    el.addEventListener("input", () => {
      fn(parseFloat(el.value));
      afterProp(l, false);
    });
    el.addEventListener("change", () => {
      afterProp(l, true);
    });
  };
  const afterProp = (layer, commit) => {
    if (layer.type === "text") refreshText(layer);
    drawCanvas();
    updateStatus();
    if (commit) {
      commitHistory();
      renderProps();
      renderLayers();
    }
  };
  document.querySelectorAll("#props [data-p]").forEach((el) => {
    const k = el.dataset.p;
    if (el.type === "range" || el.type === "number") {
      num(el, (v) => {
        if (isNaN(v)) return;
        const prop = k === "opacity" ? "opacity" : k;
        l[prop] = prop === "opacity" || prop === "shadowAlpha" ? v / 100 : v;
      });
    } else if (el.type === "color") {
      el.addEventListener("input", () => {
        l[k] = el.value;
        afterProp(l, false);
      });
      el.addEventListener("change", () => afterProp(l, true));
    } else if (k === "shadowOn" || k === "outlineOn") {
      el.addEventListener("change", () => {
        l[k] = el.checked;
        afterProp(l, true);
      });
    } else if (k === "noFill") {
      el.addEventListener("change", () => {
        l.fill = el.checked ? null : "#2563eb";
        afterProp(l, true);
      });
    } else if (el.tagName === "TEXTAREA") {
      el.addEventListener("input", () => {
        l.text = el.value;
        afterProp(l, false);
      });
      el.addEventListener("change", () => afterProp(l, true));
    } else if (el.tagName === "SELECT") {
      el.addEventListener("change", () => {
        l[k] = el.value;
        if (k === "kind" && l.kind === "line") l.h = Math.max(2, l.h);
        if (k === "fontFamily" && document.fonts && document.fonts.load) {
          const fam = l.fontFamily;
          document.fonts
            .load('32px "' + fam + '"')
            .then(() => drawCanvas())
            .catch(() => {});
        }
        afterProp(l, true);
      });
    }
  });
  const on = (id, fn) => {
    const b = $(id);
    if (b) b.addEventListener("click", fn);
  };
  on("pCrop", () => startCrop(l));
  on("pPersp", () => {
    if (l.corners) {
      delete l.corners;
    } else {
      l.corners = {
        tl: { x: 0, y: 0 },
        tr: { x: 0, y: 0 },
        br: { x: 0, y: 0 },
        bl: { x: 0, y: 0 },
      };
      l.rot = 0;
    }
    afterProp(l, true);
  });
  on("pReplace", () => {
    $("replaceInput").dataset.target = l.id;
    $("replaceInput").click();
  });
  on("pResetCrop", () => {
    const os = l.srcR || { sw: l.imgW, sh: l.imgH };
    l.w = (l.w * l.imgW) / os.sw;
    l.h = (l.h * l.imgH) / os.sh;
    l.srcR = { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH };
    commitHistory();
    renderAll();
  });
  on("pBold", () => {
    l.bold = !l.bold;
    afterProp(l, true);
  });
  on("pItalic", () => {
    l.italic = !l.italic;
    afterProp(l, true);
  });
  document.querySelectorAll("[data-align]").forEach((b) =>
    b.addEventListener("click", () => {
      l.align = b.dataset.align;
      afterProp(l, true);
    }),
  );
  on("pCenterH", () => {
    l.x = (canvasW - l.w) / 2;
    afterProp(l, true);
  });
  on("pCenterV", () => {
    l.y = (canvasH - l.h) / 2;
    afterProp(l, true);
  });
  on("pUp", () => moveLayer(l.id, 1));
  on("pDown", () => moveLayer(l.id, -1));
  on("pDup", () => duplicateLayer(l.id));
  on("pDel", () => deleteLayer(l.id));
}
function toolButtonsState() {
  $("toolCrop").classList.toggle("active", !!crop);
  $("toolSelect").classList.toggle("active", !crop && !eraserActive && !cloneActive);
  $("toolEraser").classList.toggle("active", eraserActive);
  $("toolClone").classList.toggle("active", cloneActive);
}

/* ============ Operaciones de capas ============ */
function selectLayer(id) {
  if (crop) return;
  selectedId = id;
  renderAll();
}
function addLayer(l) {
  layers.push(l);
  selectedId = l.id;
  commitHistory();
  renderAll();
  return l;
}
function deleteLayer(id) {
  layers = layers.filter((x) => x.id !== id);
  if (selectedId === id) selectedId = null;
  commitHistory();
  renderAll();
}
function duplicateLayer(id) {
  const src = layers.find((x) => x.id === id);
  if (!src) return;
  const c = clone(src);
  c.id = uid();
  c.name = src.name + " copia";
  c.x += 24;
  c.y += 24;
  if (c.type === "text") refreshText(c);
  layers.splice(layers.indexOf(src) + 1, 0, c);
  selectedId = c.id;
  commitHistory();
  renderAll();
}
function moveLayer(id, dir) {
  // dir +1 subir (hacia arriba en la lista), -1 bajar
  const i = layers.findIndex((x) => x.id === id),
    j = i + dir;
  if (i < 0 || j < 0 || j >= layers.length) return;
  const [m] = layers.splice(i, 1);
  layers.splice(j, 0, m);
  commitHistory();
  renderAll();
}
let nameCount = {};
function uniqueName(base) {
  nameCount[base] = (nameCount[base] || 0) + 1;
  return nameCount[base] > 1 ? base + " " + nameCount[base] : base;
}

/* ============ Crear capas ============ */
function addImageDataUrl(src, fileName, replaceId) {
  const img = new Image();
  img.onload = () => {
    const nw = img.naturalWidth,
      nh = img.naturalHeight;
    if (replaceId) {
      const l = layers.find((x) => x.id === replaceId);
      if (!l) return;
      l.src = src;
      l.imgW = nw;
      l.imgH = nh;
      l.srcR = { sx: 0, sy: 0, sw: nw, sh: nh };
      l.h = (l.w * nh) / nw;
      imgCache.delete(src);
      ensureImg(l);
      commitHistory();
      renderAll();
      return;
    }
    const maxW = canvasW * 0.6,
      maxH = canvasH * 0.6;
    const sc = Math.min(1, maxW / nw, maxH / nh);
    const w = Math.max(20, Math.round(nw * sc)),
      h = Math.max(20, Math.round(nh * sc));
    const off = (layers.length % 6) * 24;
    addLayer({
      id: uid(),
      type: "image",
      name: fileName || uniqueName("Imagen"),
      src,
      imgW: nw,
      imgH: nh,
      srcR: { sx: 0, sy: 0, sw: nw, sh: nh },
      x: Math.round((canvasW - w) / 2 + off),
      y: Math.round((canvasH - h) / 2 + off),
      w,
      h,
      rot: 0,
      opacity: 1,
      visible: true,
      locked: false,
    });
  };
  img.src = src;
  imgCache.set(src, img);
}
function addTextLayer() {
  const l = {
    id: uid(),
    type: "text",
    name: uniqueName("Texto"),
    text: "Texto",
    fontSize: 72,
    fontFamily: "Arial",
    color: "#111827",
    bold: true,
    italic: false,
    align: "center",
    visible: true,
    locked: false,
    rot: 0,
    opacity: 1,
  };
  l.w = 520;
  refreshText(l);
  l.x = Math.round((canvasW - l.w) / 2);
  l.y = Math.round((canvasH - l.h) / 2);
  addLayer(l);
}
const SHAPE_DEFS = {
  rect: { name: "Rectángulo", w: 360, h: 240, fill: "#2563eb" },
  circle: { name: "Círculo", w: 300, h: 300, fill: "#16a34a" },
  triangle: { name: "Triángulo", w: 320, h: 280, fill: "#dc2626" },
  line: { name: "Línea", w: 380, h: 8, fill: "#111827" },
  star: { name: "Estrella", w: 300, h: 300, fill: "#f59e0b" },
};
function addShapeLayer(kind) {
  const d = SHAPE_DEFS[kind];
  addLayer({
    id: uid(),
    type: "shape",
    kind,
    name: uniqueName(d.name),
    fill: d.fill,
    stroke: "#000000",
    strokeWidth: 0,
    x: Math.round((canvasW - d.w) / 2),
    y: Math.round((canvasH - d.h) / 2),
    w: d.w,
    h: d.h,
    rot: 0,
    opacity: 1,
    visible: true,
    locked: false,
  });
}
function readImageFile(file, replaceId) {
  if (!file || !file.type.startsWith("image/")) return;
  const r = new FileReader();
  r.onload = () =>
    addImageDataUrl(String(r.result), file.name.replace(/\.[^.]+$/, "") || "Imagen", replaceId);
  r.readAsDataURL(file);
}

/* ============ Recorte (crop) ============ */
function bakePerspective(l) {
  const q = quadPoints(l);
  const minX = Math.min(q.tl.x, q.tr.x, q.br.x, q.bl.x),
    maxX = Math.max(q.tl.x, q.tr.x, q.br.x, q.bl.x);
  const minY = Math.min(q.tl.y, q.tr.y, q.br.y, q.bl.y),
    maxY = Math.max(q.tl.y, q.tr.y, q.br.y, q.bl.y);
  const bw = Math.max(2, Math.round(maxX - minX)),
    bh = Math.max(2, Math.round(maxY - minY));
  const s = l.srcR || { sw: l.imgW, sh: l.imgH };
  const scaleF = clamp(s.sw / l.w || 1, 0.1, 4);
  const outW = clamp(Math.round(bw * scaleF), 2, 4000),
    outH = clamp(Math.round(bh * scaleF), 2, 4000);
  const cv = document.createElement("canvas");
  cv.width = outW;
  cv.height = outH;
  const x = cv.getContext("2d");
  x.translate(-minX * scaleF, -minY * scaleF);
  x.scale(scaleF, scaleF);
  const prevOp = l.opacity;
  l.opacity = 1;
  drawWarped(x, l);
  l.opacity = prevOp;
  l.src = cv.toDataURL("image/png");
  l.imgW = outW;
  l.imgH = outH;
  l.srcR = { sx: 0, sy: 0, sw: outW, sh: outH };
  l.x = Math.round(minX);
  l.y = Math.round(minY);
  l.w = bw;
  l.h = bh;
  delete l.corners;
  l.rot = 0;
  ensureImg(l);
}
function startCrop(l) {
  if (eraserActive) endEraser();
  if (cloneActive) endClone();
  if (!l || l.type !== "image") return;
  let preBake = null;
  if (l.corners) {
    preBake = {
      src: l.src,
      imgW: l.imgW,
      imgH: l.imgH,
      srcR: clone(l.srcR || null),
      x: l.x,
      y: l.y,
      w: l.w,
      h: l.h,
      corners: clone(l.corners),
      rot: l.rot || 0,
    };
    bakePerspective(l);
  }
  crop = {
    id: l.id,
    base: clone(l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH }),
    rect: clone(l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH }),
    preBake: preBake,
  };
  $("cropBar").style.display = "flex";
  selectedId = l.id;
  drawCanvas();
  renderLayers();
  toolButtonsState();
  $("stHint").textContent =
    "Recorte: arrastra esquinas/bordes o mueve el área · Enter = aplicar · Esc = cancelar";
}
function cropLocalToSrc(l, pt) {
  const b = crop.base;
  return { x: b.sx + (pt.x / l.w) * b.sw, y: b.sy + (pt.y / l.h) * b.sh };
}
function cropHandleAt(l, p) {
  const q = toLocal(l, p),
    b = crop.base,
    r = crop.rect,
    R = HANDLE_R() + 4 / viewScale;
  const x0 = ((r.sx - b.sx) / b.sw) * l.w,
    y0 = ((r.sy - b.sy) / b.sh) * l.h;
  const x1 = ((r.sx + r.sw - b.sx) / b.sw) * l.w,
    y1 = ((r.sy + r.sh - b.sy) / b.sh) * l.h;
  const pts = {
    nw: [x0, y0],
    ne: [x1, y0],
    sw: [x0, y1],
    se: [x1, y1],
    n: [(x0 + x1) / 2, y0],
    s: [(x0 + x1) / 2, y1],
    w: [x0, (y0 + y1) / 2],
    e: [x1, (y0 + y1) / 2],
  };
  for (const k in pts) {
    const [hx, hy] = pts[k];
    if (Math.abs(q.x - hx) <= R && Math.abs(q.y - hy) <= R) return k;
  }
  if (q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1) return "move";
  return null;
}
function applyCrop() {
  if (!crop) return;
  const l = layers.find((x) => x.id === crop.id);
  if (l) {
    const old = clone(l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH });
    l.w = Math.max(8, (l.w * crop.rect.sw) / old.sw);
    l.h = Math.max(8, (l.h * crop.rect.sh) / old.sh);
    l.srcR = clone(crop.rect);
  }
  endCrop();
  commitHistory();
  renderAll();
}
function cancelCrop() {
  if (crop && crop.preBake) {
    const l = layers.find((x) => x.id === crop.id);
    const pb = crop.preBake;
    if (l) {
      l.src = pb.src;
      l.imgW = pb.imgW;
      l.imgH = pb.imgH;
      l.srcR = pb.srcR;
      l.x = pb.x;
      l.y = pb.y;
      l.w = pb.w;
      l.h = pb.h;
      l.corners = pb.corners;
      l.rot = pb.rot;
      ensureImg(l);
    }
  }
  endCrop();
  renderAll();
}
function endCrop() {
  crop = null;
  $("cropBar").style.display = "none";
  $("stHint").textContent =
    "Arrastrar: mover · Esquinas: redimensionar · Círculo superior: girar · Supr: eliminar";
  toolButtonsState();
}

/* ============ Interacción con el lienzo ============ */
let drag = null; // {mode:'move'|'resize'|'rotate'|'crop...', id, handle, start:{x,y}, orig:{...}}
function ptrPos(e) {
  const r = ovCv.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / r.width) * canvasW,
    y: ((e.clientY - r.top) / r.height) * canvasH,
  };
}
ovCv.addEventListener("pointerdown", (e) => {
  ovCv.setPointerCapture(e.pointerId);
  const p = ptrPos(e);
  // --- Modo recorte ---
  if (crop) {
    const l = layers.find((x) => x.id === crop.id);
    if (!l) return;
    const h = cropHandleAt(l, p);
    if (h) {
      drag = {
        mode: "crop",
        handle: h,
        start: p,
        origRect: clone(crop.rect),
        layer: l,
        base: clone(crop.base),
      };
    }
    return;
  }
  if (compareMode && Math.abs(p.x - compareX) <= 14 / viewScale) {
    drag = { mode: "compare", id: null, start: p };
    return;
  }
  if (sel() && sel().corners) {
    const l = sel();
    const q = quadPoints(l);
    for (const kk of ["tl", "tr", "br", "bl"]) {
      const pt = q[kk];
      if (Math.hypot(p.x - pt.x, p.y - pt.y) <= 14 / viewScale) {
        drag = {
          mode: "warp",
          id: l.id,
          corner: kk,
          origCorners: clone(l.corners),
          origXY: { x: l.x, y: l.y },
        };
        return;
      }
    }
  }
  if (cloneActive) {
    const l = sel();
    if (l && l.type === "image" && !l.locked) {
      if (!l._cloneCanvas) {
        const img = ensureImg(l);
        if (img && img.complete && img.naturalWidth) {
          const c = document.createElement("canvas");
          c.width = l.imgW;
          c.height = l.imgH;
          c.getContext("2d").drawImage(img, 0, 0, l.imgW, l.imgH);
          l._cloneCanvas = c;
          l._cloneDirty = false;
        }
      }
      if (l._cloneCanvas) {
        const s = l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH };
        drag = {
          mode: "clone",
          id: l.id,
          cloneRadiusSrc: Math.max(1, (cloneDiaPx / 2 / viewScale) * (s.sw / l.w)),
          cloneCtx: l._cloneCanvas.getContext("2d"),
        };
        const dest = displayToSource(l, p);
        if (!cloneSource) cloneSource = dest;
        drag.cloneOff = { x: cloneSource.x - dest.x, y: cloneSource.y - dest.y };
        drag.lastDest = dest;
        cloneStamp(l, dest);
        drawCanvas();
      }
    }
    return;
  }
  if (eraserActive) {
    const l = sel();
    if (l && l.type === "image" && !l.locked) {
      if (!l._eraseCanvas) {
        const img = ensureImg(l);
        if (img && img.complete && img.naturalWidth) {
          const c = document.createElement("canvas");
          c.width = l.imgW;
          c.height = l.imgH;
          c.getContext("2d").drawImage(img, 0, 0, l.imgW, l.imgH);
          l._eraseCanvas = c;
          l._eraseDirty = false;
        }
      }
      if (l._eraseCanvas) {
        const s = l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH };
        drag = {
          mode: "erase",
          id: l.id,
          eraseRadiusSrc: Math.max(1, (brushDiaPx / 2 / viewScale) * (s.sw / l.w)),
          eraseCtx: l._eraseCanvas.getContext("2d"),
          lastSrc: displayToSource(l, p),
        };
        eraseAt(l, drag.lastSrc);
        drawCanvas();
      }
    }
    return;
  }
  // --- Selección / arrastre normal ---
  const cur = sel();
  if (cur && cur.visible) {
    const hd = getHandle(cur, p);
    if (hd && !cur.locked) {
      // ángulo inicial para rotar
      const c = centerOf(cur);
      drag = {
        mode: hd === "rotate" ? "rotate" : "resize",
        handle: hd,
        id: cur.id,
        start: p,
        orig: { x: cur.x, y: cur.y, w: cur.w, h: cur.h, fontSize: cur.fontSize || 0 },
        startAng: Math.atan2(p.y - c.y, p.x - c.x),
        startRot: cur.rot || 0,
      };
      return;
    }
  }
  const hit = layerAt(p);
  if (hit) {
    selectedId = hit.id;
    if (!hit.locked) {
      drag = { mode: "move", id: hit.id, start: p, orig: { x: hit.x, y: hit.y } };
    }
    renderAll();
  } else {
    selectedId = null;
    renderAll();
  }
});
ovCv.addEventListener("pointermove", (e) => {
  const p = ptrPos(e);
  hoverPos = p;
  if (!drag) {
    drawOverlay();
    if (eraserActive || cloneActive) ovCv.style.cursor = "none";
    else ovCv.style.cursor = crop ? "crosshair" : "grab";
    return;
  }
  if (drag.mode === "compare") {
    compareX = clamp(p.x, 0, canvasW);
    drawCanvas();
    return;
  }
  if (drag.mode === "warp") {
    const l = layers.find((x) => x.id === drag.id);
    if (l && l.corners) {
      l.corners[drag.corner] = {
        x: Math.round(p.x - drag.origXY.x - (drag.corner.includes("r") ? l.w : 0)),
        y: Math.round(p.y - drag.origXY.y - (drag.corner.includes("b") ? l.h : 0)),
      };
    }
    drawCanvas();
    updateStatus();
    return;
  }
  if (drag.mode === "clone") {
    const l = layers.find((x) => x.id === drag.id);
    if (l && l._cloneCanvas) {
      const cur = displayToSource(l, p);
      cloneSegment(l, drag.lastDest, cur);
      drag.lastDest = cur;
      drawCanvas();
      updateStatus();
    }
    return;
  }
  if (drag.mode === "erase") {
    const l = layers.find((x) => x.id === drag.id);
    if (l && l._eraseCanvas) {
      const cur = displayToSource(l, p);
      eraseSegment(l, drag.lastSrc, cur);
      drag.lastSrc = cur;
      drawCanvas();
      updateStatus();
    }
    return;
  }
  const l =
    layers.find((x) => x.id === drag.id) || (crop && drag.mode === "crop" ? drag.layer : null);
  if (drag.mode === "crop" && l) {
    const b = drag.base,
      o = drag.origRect,
      r = clone(o);
    const cur = cropLocalToSrc(l, toLocal(l, p));
    const dSrc = {
      x: cur.x - (b.sx + (toLocal(l, drag.start).x / l.w) * b.sw),
      y: cur.y - (b.sy + (toLocal(l, drag.start).y / l.h) * b.sh),
    };
    const MIN = 8,
      W = l.imgW,
      H = l.imgH;
    const h = drag.handle;
    if (h === "move") {
      r.sx = clamp(o.sx + dSrc.x, 0, W - o.sw);
      r.sy = clamp(o.sy + dSrc.y, 0, H - o.sh);
    } else {
      const ex = o.sx + o.sw,
        ey = o.sy + o.sh;
      if (h.includes("w")) {
        r.sx = clamp(cur.x, 0, ex - MIN);
        r.sw = ex - r.sx;
      }
      if (h.includes("e")) r.sw = clamp(cur.x - o.sx, MIN, W - o.sx);
      if (h.includes("s")) r.sh = clamp(cur.y - o.sy, MIN, H - o.sy);
      if (h.includes("n")) {
        r.sy = clamp(cur.y, 0, ey - MIN);
        r.sh = ey - r.sy;
      }
    }
    crop.rect = r;
    drawCanvas();
    return;
  }
  if (!l) return;
  const dx = p.x - drag.start.x,
    dy = p.y - drag.start.y;
  if (drag.mode === "move") {
    let nx = drag.orig.x + dx,
      ny = drag.orig.y + dy;
    if ($("snapChk").checked) {
      nx = Math.round(nx / 10) * 10;
      ny = Math.round(ny / 10) * 10;
    }
    l.x = nx;
    l.y = ny;
  } else if (drag.mode === "rotate") {
    const c = centerOf(l);
    const ang = Math.atan2(p.y - c.y, p.x - c.x);
    let rot = drag.startRot + ((ang - drag.startAng) * 180) / Math.PI;
    rot = ((rot + 540) % 360) - 180;
    if (Math.abs(rot) < 4 || Math.abs(Math.abs(rot) - 90) < 4 || Math.abs(Math.abs(rot) - 180) < 4)
      rot = Math.round(rot);
    l.rot = rot;
  } else if (drag.mode === "resize") {
    const hd = drag.handle,
      o = drag.orig;
    if (l.type === "text") {
      const q = toLocal(l, p),
        q0 = toLocal(l, drag.start);
      const ratio = clamp((o.w + (q.x - q0.x)) / o.w, 0.1, 8);
      l.fontSize = clamp(Math.round(o.fontSize * ratio), 6, 600);
      l.w = o.w * ratio;
      refreshText(l);
      if (hd === "nw" || hd === "sw") l.x = o.x + o.w - l.w;
      if (hd === "nw" || hd === "ne") l.y = o.y + o.h - l.h;
    } else {
      const ow = o.w,
        oh = o.h;
      // punto fijo (esquina opuesta) en coords de lienzo
      const fx = hd.includes("e") ? 0 : ow,
        fy = hd.includes("s") ? 0 : oh;
      // usar capa temporal con tamaño original para fromLocal
      const tmp = { x: o.x, y: o.y, w: ow, h: oh, rot: l.rot || 0 };
      const fixed = fromLocal(tmp, fx, fy);
      const q = toLocal(l, p),
        q0 = toLocal(l, drag.start);
      let nw = ow,
        nh = oh;
      if (hd.includes("e")) nw = ow + (q.x - q0.x);
      if (hd.includes("w")) nw = ow - (q.x - q0.x);
      if (hd.includes("s")) nh = oh + (q.y - q0.y);
      if (hd.includes("n")) nh = oh - (q.y - q0.y);
      nw = clamp(nw, 4, 8000);
      nh = clamp(nh, 2, 8000);
      if (e.shiftKey) {
        const r = nw / ow;
        nh = oh * r;
      }
      l.w = nw;
      l.h = nh;
      // recolocar para que la esquina fija no se mueva
      const c2 = fromLocal(l, fx, fy);
      l.x += fixed.x - c2.x;
      l.y += fixed.y - c2.y;
      if ($("snapChk").checked) {
        l.x = Math.round(l.x / 10) * 10;
        l.y = Math.round(l.y / 10) * 10;
      }
    }
  }
  drawCanvas();
  updateStatus();
});
ovCv.addEventListener("pointerleave", () => {
  hoverPos = null;
  drawOverlay();
});
ovCv.addEventListener("pointerup", () => {
  if (!drag) return;
  const mode = drag.mode;
  const wasCrop = mode === "crop";
  drag = null;
  if (wasCrop) return; // el recorte se confirma con Aplicar/Enter
  if (mode === "erase") {
    drawCanvas();
    return;
  }
  if (mode === "compare" || mode === "clone") {
    drawCanvas();
    return;
  }
  const l = sel();
  if (l && l.type === "text") refreshText(l);
  commitHistory();
  renderAll();
});
ovCv.addEventListener("dblclick", (e) => {
  const l = sel();
  if (l && l.type === "text") {
    const ta = document.querySelector('#props textarea[data-p="text"]');
    if (ta) {
      ta.focus();
      ta.select();
    }
  } else if (l && l.type === "image") startCrop(l);
});

// zoom con Ctrl + rueda
$("workspace").addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const cur = fitMode ? viewScale : zoomVal;
    setZoom(cur * (e.deltaY < 0 ? 1.1 : 0.9));
  },
  { passive: false },
);

// arrastrar archivos sobre el lienzo
const ws = $("workspace");
["dragenter", "dragover"].forEach((ev) =>
  ws.addEventListener(ev, (e) => {
    e.preventDefault();
  }),
);
ws.addEventListener("drop", (e) => {
  e.preventDefault();
  [...e.dataTransfer.files].forEach((f) => readImageFile(f));
});

/* ============ Eventos generales ============ */
$("toolSelect").addEventListener("click", () => {
  if (crop) cancelCrop();
  if (eraserActive) endEraser();
  if (cloneActive) endClone();
});
$("toolUpload").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", (e) => {
  [...e.target.files].forEach((f) => readImageFile(f));
  e.target.value = "";
});
$("toolCrop").addEventListener("click", () => {
  const l = sel();
  if (!l || l.type !== "image") {
    alert("Selecciona primero una capa de imagen para cortarla.");
    return;
  }
  crop ? applyCrop() : startCrop(l);
});
$("toolEraser").addEventListener("click", () => {
  if (eraserActive) endEraser();
  else activateEraser();
});
$("toolClone").addEventListener("click", () => {
  if (cloneActive) endClone();
  else activateClone();
});
$("cloneDone").addEventListener("click", endClone);
$("cloneBrushSize").addEventListener("input", (e) => {
  cloneDiaPx = parseInt(e.target.value, 10) || 48;
  $("cloneBrushSizeVal").textContent = cloneDiaPx + " px";
  drawOverlay();
});
$("compareBtn").addEventListener("click", toggleCompare);
$("eraserDone").addEventListener("click", endEraser);
$("brushSize").addEventListener("input", (e) => {
  brushDiaPx = parseInt(e.target.value, 10) || 48;
  $("brushSizeVal").textContent = brushDiaPx + " px";
  drawOverlay();
});
$("toolText").addEventListener("click", addTextLayer);
document
  .querySelectorAll("[data-shape]")
  .forEach((b) => b.addEventListener("click", () => addShapeLayer(b.dataset.shape)));
$("cropApply").addEventListener("click", applyCrop);
$("cropCancel").addEventListener("click", cancelCrop);
$("replaceInput").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (f) readImageFile(f, e.target.dataset.target);
  e.target.value = "";
});

$("btnUndo").addEventListener("click", undo);
$("btnRedo").addEventListener("click", redo);
$("zoomIn").addEventListener("click", () => setZoom((fitMode ? viewScale : zoomVal) * 1.25));
$("zoomOut").addEventListener("click", () => setZoom((fitMode ? viewScale : zoomVal) / 1.25));
$("zoomFit").addEventListener("click", () => {
  fitMode = true;
  applyDisplay();
});

$("canvasPreset").addEventListener("change", (e) => {
  if (e.target.value === "custom") return;
  const [w, h] = e.target.value.split("x").map(Number);
  $("canvasW").value = w;
  $("canvasH").value = h;
});
$("applyCanvasSize").addEventListener("click", () => {
  const w = clamp(Math.round(+$("canvasW").value) || 1080, 50, 4000);
  const h = clamp(Math.round(+$("canvasH").value) || 1080, 50, 4000);
  canvasW = w;
  canvasH = h;
  sizeCanvases();
  syncCanvasInputs();
  applyDisplay();
  commitHistory();
  drawCanvas();
  updateStatus();
});
$("bgColor").addEventListener("input", (e) => {
  bgColor = e.target.value;
  if (bgTransparent) {
    bgTransparent = false;
    $("bgTransparent").checked = false;
  }
  drawCanvas();
});
$("bgColor").addEventListener("change", () => commitHistory());
$("bgTransparent").addEventListener("change", (e) => {
  bgTransparent = e.target.checked;
  commitHistory();
  drawCanvas();
});

$("btnNew").addEventListener("click", () => {
  if (
    layers.length &&
    !confirm("¿Crear un lienzo nuevo? Se perderá el diseño actual (puedes deshacer con Ctrl+Z).")
  )
    return;
  layers = [];
  selectedId = null;
  canvasW = 1080;
  canvasH = 1080;
  bgColor = "#ffffff";
  bgTransparent = false;
  sizeCanvases();
  syncCanvasInputs();
  applyDisplay();
  commitHistory();
  renderAll();
});
$("btnHelp").addEventListener("click", () => $("helpDlg").showModal());
$("helpClose").addEventListener("click", () => $("helpDlg").close());

/* Exportar */
function exportImage(kind) {
  const cv = document.createElement("canvas");
  cv.width = canvasW;
  cv.height = canvasH;
  const ctx = cv.getContext("2d");
  if (kind === "jpg") {
    ctx.fillStyle = bgTransparent ? "#ffffff" : bgColor;
    ctx.fillRect(0, 0, canvasW, canvasH);
  }
  const keepT = bgTransparent;
  if (kind === "jpg") {
    const old = bgTransparent;
    bgTransparent = true;
    drawMainTo(ctx, canvasW, canvasH);
    bgTransparent = old;
  } else drawMainTo(ctx, canvasW, canvasH);
  const a = document.createElement("a");
  const base = ($("projectName").value || "diseno").trim().replace(/[^\w\-áéíóúñ]+/gi, "-");
  a.download = base + (kind === "png" ? ".png" : ".jpg");
  a.href = cv.toDataURL(kind === "png" ? "image/png" : "image/jpeg", 0.92);
  a.click();
}
$("btnExportPng").addEventListener("click", () => exportImage("png"));
$("btnExportJpg").addEventListener("click", () => exportImage("jpg"));

/* Proyecto .json */
$("btnSaveProj").addEventListener("click", () => {
  const a = document.createElement("a");
  a.download = ($("projectName").value || "proyecto") + ".json";
  a.href = URL.createObjectURL(new Blob([serialize()], { type: "application/json" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$("btnOpenProj").addEventListener("click", () => $("projectInput").click());
$("projectInput").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  f.text().then((t) => {
    try {
      restoreFrom(t);
      resetHistory();
    } catch (err) {
      alert("No se pudo abrir el proyecto: archivo no válido.");
    }
  });
  e.target.value = "";
});

/* Teclado */
document.addEventListener("paste", (e) => {
  const tag = (document.activeElement && document.activeElement.tagName) || "";
  if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
  const f = [...((e.clipboardData || {}).files || [])].find((x) => x.type.startsWith("image/"));
  if (f) readImageFile(f);
});
document.addEventListener("keydown", (e) => {
  const tag = (document.activeElement && document.activeElement.tagName) || "";
  const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
    e.preventDefault();
    redo();
    return;
  }
  if (crop) {
    if (e.key === "Enter") applyCrop();
    if (e.key === "Escape") cancelCrop();
    return;
  }
  if ((e.key === "e" || e.key === "E") && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (eraserActive) endEraser();
    else activateEraser();
    return;
  }
  if ((e.key === "v" || e.key === "V") && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (crop) cancelCrop();
    if (eraserActive) endEraser();
    return;
  }
  if ((e.key === "c" || e.key === "C") && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (cloneActive) endClone();
    else activateClone();
    return;
  }
  if (e.key === "Escape") {
    if (compareMode) {
      toggleCompare();
      return;
    }
    if (cloneActive) {
      endClone();
      return;
    }
    if (eraserActive) {
      endEraser();
      return;
    }
    selectedId = null;
    renderAll();
    return;
  }
  const l = sel();
  if (!l) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
    e.preventDefault();
    duplicateLayer(l.id);
    return;
  }
  if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    deleteLayer(l.id);
    return;
  }
  const step = e.shiftKey ? 10 : 1;
  let used = true;
  if (e.key === "ArrowLeft") l.x -= step;
  else if (e.key === "ArrowRight") l.x += step;
  else if (e.key === "ArrowUp") l.y -= step;
  else if (e.key === "ArrowDown") l.y += step;
  else used = false;
  if (used) {
    e.preventDefault();
    drawCanvas();
    updateStatus();
    clearTimeout(window._nudgeT);
    window._nudgeT = setTimeout(() => {
      commitHistory();
      renderProps();
    }, 500);
  }
});
document.addEventListener("keyup", (e) => {
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) && sel() && !crop) {
    commitHistory();
    renderProps();
    renderLayers();
  }
});

/* ============ Inicio ============ */
function displayToSource(l, p) {
  const q = toLocal(l, p);
  const s = l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH };
  return { x: s.sx + (q.x / l.w) * s.sw, y: s.sy + (q.y / l.h) * s.sh };
}
function eraseAt(l, pt) {
  const x = drag && drag.eraseCtx;
  if (!x) return;
  x.save();
  x.globalCompositeOperation = "destination-out";
  x.fillStyle = "#000";
  x.beginPath();
  x.arc(pt.x, pt.y, drag.eraseRadiusSrc || 4, 0, Math.PI * 2);
  x.fill();
  x.restore();
  l._eraseDirty = true;
}
function eraseSegment(l, a, b) {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const step = Math.max(1, (drag.eraseRadiusSrc || 4) / 3);
  const n = Math.max(1, Math.ceil(dist / step));
  for (let i = 0; i <= n; i++)
    eraseAt(l, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
}
function activateEraser() {
  if (crop) return;
  if (cloneActive) endClone();
  let l = sel();
  if (!l || l.type !== "image") {
    const top = [...layers].reverse().find((x) => x.type === "image" && x.visible && !x.locked);
    if (top) {
      l = top;
      selectedId = top.id;
    }
  }
  if (!l || l.type !== "image") {
    alert(
      "Sube una imagen primero y selecciónala. Luego activa la goma para borrar partes y dejar fondo transparente.",
    );
    return;
  }
  if (l.locked) {
    alert("Esa capa está bloqueada. Desbloquéala con el candado en la lista de capas.");
    return;
  }
  const img = ensureImg(l);
  if (!img || !img.complete || !img.naturalWidth) {
    alert("Espera a que cargue la imagen e inténtalo de nuevo.");
    return;
  }
  if (!l._eraseCanvas) {
    const c = document.createElement("canvas");
    c.width = l.imgW;
    c.height = l.imgH;
    c.getContext("2d").drawImage(img, 0, 0, l.imgW, l.imgH);
    l._eraseCanvas = c;
    l._eraseDirty = false;
  }
  eraserActive = true;
  $("eraserBar").style.display = "flex";
  $("brushSizeVal").textContent = brushDiaPx + " px";
  toolButtonsState();
  renderAll();
  $("stHint").textContent =
    "Goma activada: dibuja sobre la imagen para borrar y dejar transparente. «Listo» o tecla V para terminar.";
}
function endEraser() {
  if (!eraserActive) return;
  eraserActive = false;
  const bar = $("eraserBar");
  if (bar) bar.style.display = "none";
  let changed = false;
  layers.forEach((l) => {
    if (l._eraseCanvas && l._eraseDirty) {
      l.src = l._eraseCanvas.toDataURL("image/png");
      ensureImg(l);
      changed = true;
    }
    delete l._eraseCanvas;
    delete l._eraseDirty;
  });
  ovCv.style.cursor = "grab";
  toolButtonsState();
  if (changed) commitHistory();
  renderAll();
  $("stHint").textContent =
    "Arrastrar: mover · Esquinas: redimensionar · Círculo superior: girar · Supr: eliminar";
}
function cloneStamp(l, dest) {
  const c = l._cloneCanvas;
  if (!c || !drag || !drag.cloneOff) return;
  const r = drag.cloneRadiusSrc;
  const sx = dest.x + drag.cloneOff.x,
    sy = dest.y + drag.cloneOff.y;
  const diam = Math.max(2, Math.ceil(r * 2));
  const tmp = document.createElement("canvas");
  tmp.width = diam;
  tmp.height = diam;
  tmp.getContext("2d").drawImage(c, sx - r, sy - r, diam, diam, 0, 0, diam, diam);
  const x = drag.cloneCtx;
  x.save();
  x.beginPath();
  x.arc(dest.x, dest.y, r, 0, Math.PI * 2);
  x.clip();
  x.drawImage(tmp, dest.x - r, dest.y - r);
  x.restore();
  l._cloneDirty = true;
}
function cloneSegment(l, a, b) {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const step = Math.max(1, (drag.cloneRadiusSrc || 4) / 3);
  const n = Math.max(1, Math.ceil(dist / step));
  for (let i = 0; i <= n; i++)
    cloneStamp(l, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
}
function activateClone() {
  if (crop) return;
  if (eraserActive) endEraser();
  let l = sel();
  if (!l || l.type !== "image") {
    const top = [...layers].reverse().find((x) => x.type === "image" && x.visible && !x.locked);
    if (top) {
      l = top;
      selectedId = top.id;
    }
  }
  if (!l || l.type !== "image") {
    alert(
      "Sube una imagen primero y selecciónala. Luego activa Clonar para pintar copiando otra parte de la foto.",
    );
    return;
  }
  if (l.locked) {
    alert("Esa capa está bloqueada. Desbloquéala con el candado en la lista de capas.");
    return;
  }
  const img = ensureImg(l);
  if (!img || !img.complete || !img.naturalWidth) {
    alert("Espera a que cargue la imagen e inténtalo de nuevo.");
    return;
  }
  if (!l._cloneCanvas) {
    const c = document.createElement("canvas");
    c.width = l.imgW;
    c.height = l.imgH;
    c.getContext("2d").drawImage(img, 0, 0, l.imgW, l.imgH);
    l._cloneCanvas = c;
    l._cloneDirty = false;
  }
  cloneActive = true;
  cloneSource = null;
  $("cloneBar").style.display = "flex";
  $("cloneBrushSizeVal").textContent = cloneDiaPx + " px";
  toolButtonsState();
  renderAll();
  $("stHint").textContent =
    "Clonar: primer clic fija el origen (círculo verde) · luego arrastra para pintar copiando desde ahí. «Listo» o tecla V termina.";
}
function endClone() {
  if (!cloneActive) return;
  cloneActive = false;
  cloneSource = null;
  const bar = $("cloneBar");
  if (bar) bar.style.display = "none";
  let changed = false;
  layers.forEach((l) => {
    if (l._cloneCanvas && l._cloneDirty) {
      l.src = l._cloneCanvas.toDataURL("image/png");
      ensureImg(l);
      changed = true;
    }
    delete l._cloneCanvas;
    delete l._cloneDirty;
  });
  ovCv.style.cursor = "grab";
  toolButtonsState();
  if (changed) commitHistory();
  renderAll();
  $("stHint").textContent =
    "Arrastrar: mover · Esquinas: redimensionar · Círculo superior: girar · Supr: eliminar";
}
function toggleCompare() {
  if (compareMode) {
    compareMode = false;
    compareSnapshot = null;
    $("compareBtn").classList.remove("active");
    drawCanvas();
    return;
  }
  const snap = document.createElement("canvas");
  snap.width = canvasW;
  snap.height = canvasH;
  drawMainTo(snap.getContext("2d"), canvasW, canvasH);
  compareSnapshot = snap;
  compareX = Math.round(canvasW / 2);
  compareMode = true;
  $("compareBtn").classList.add("active");
  drawCanvas();
}
function starterProject() {
  canvasW = 1080;
  canvasH = 1080;
  bgColor = "#ffffff";
  bgTransparent = false;
  layers = [
    {
      id: uid(),
      type: "shape",
      kind: "rect",
      name: "Fondo",
      fill: "#e0f2fe",
      stroke: "#000000",
      strokeWidth: 0,
      x: 120,
      y: 130,
      w: 840,
      h: 820,
      rot: 0,
      opacity: 1,
      visible: true,
      locked: false,
    },
    {
      id: uid(),
      type: "shape",
      kind: "circle",
      name: "Círculo",
      fill: "#f59e0b",
      stroke: "#000000",
      strokeWidth: 0,
      x: 740,
      y: 170,
      w: 220,
      h: 220,
      rot: 0,
      opacity: 1,
      visible: true,
      locked: false,
    },
    {
      id: uid(),
      type: "text",
      name: "Título",
      text: "Tu diseño aquí",
      fontSize: 92,
      fontFamily: "Arial",
      color: "#0f172a",
      bold: true,
      italic: false,
      align: "center",
      x: 190,
      y: 430,
      w: 700,
      rot: 0,
      opacity: 1,
      visible: true,
      locked: false,
    },
    {
      id: uid(),
      type: "text",
      name: "Subtítulo",
      text: "Sube una imagen, agrega texto o formas",
      fontSize: 36,
      fontFamily: "Arial",
      color: "#475569",
      bold: false,
      italic: false,
      align: "center",
      x: 190,
      y: 560,
      w: 700,
      rot: 0,
      opacity: 1,
      visible: true,
      locked: false,
    },
  ];
  layers.forEach((l) => {
    if (l.type === "text") refreshText(l);
  });
  // centrar textos verticalmente según su alto real
  layers[2].y = Math.round(540 - layers[2].h / 2) - 30;
  layers[3].y = layers[2].y + layers[2].h + 28;
}
function init() {
  let restored = false;
  try {
    const saved = localStorage.getItem("editorImagenesV1");
    if (saved) {
      const o = JSON.parse(saved);
      if (o && Array.isArray(o.layers)) {
        restoreFrom(saved);
        restored = true;
      }
    }
  } catch (e) {}
  if (!restored) {
    starterProject();
    sizeCanvases();
    syncCanvasInputs();
  }
  layers.forEach((l) => {
    if (l.type === "image") ensureImg(l);
    if (l.type === "text") refreshText(l);
  });
  sizeCanvases();
  fitMode = true;
  applyDisplay();
  resetHistory();
  renderAll();
}
window.addEventListener("resize", () => {
  if (fitMode) applyDisplay();
});
init();
// recalcular ajuste cuando el layout ya tenga tamaño real
requestAnimationFrame(() => {
  applyDisplay();
  drawCanvas();
});
(function () {
  try {
    function cargarDataUrl(du) {
      addImageDataUrl(String(du), "Imagen web");
    }
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(["kwikeditImgData", "kwikeditCaptura"], function (res) {
        if (res && res.kwikeditImgData) {
          cargarDataUrl(res.kwikeditImgData);
          chrome.storage.local.remove("kwikeditImgData");
        } else if (res && res.kwikeditCaptura) {
          cargarDataUrl(res.kwikeditCaptura);
          chrome.storage.local.remove("kwikeditCaptura");
        }
      });
    }
    var q = new URLSearchParams(location.search);
    var src = q.get("src");
    if (src && src.indexOf("data:") !== 0) {
      fetch(src, { credentials: "include" })
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.blob();
        })
        .then(function (b) {
          var fr = new FileReader();
          fr.onload = function () {
            cargarDataUrl(fr.result);
          };
          fr.readAsDataURL(b);
        })
        .catch(function (err) {
          console.warn("[Kwikedit] No se pudo descargar la imagen enlazada:", src, err);
        });
    }
  } catch (e) {}
})();
