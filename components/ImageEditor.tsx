// @ts-nocheck
"use client";
import { useEffect, useRef } from "react";
export default function ImageEditor() {
  const rootRef = useRef(null);
  useEffect(() => {
    const root: any = rootRef.current;
    if (!root || root.dataset.inited) return;
    root.dataset.inited = "1";

    const $ = (id) => document.getElementById(id);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const uid = () =>
      "l" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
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
    let showRulers = false,
      hoverPos = null;
    let eraserActive = false,
      brushDiaPx = 48;
    let cloneActive = false,
      cloneDiaPx = 48,
      cloneSource = null;
    let compareMode = false,
      compareX = 0,
      compareSnapshot = null;
    let watermarkOn = false,
      watermarkImg = null;
    let selectedIds = new Set();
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
              while (cut < word.length && ctx.measureText(word.slice(0, cut + 1)).width <= maxW)
                cut++;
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
      } else if (l.kind === "arrow") {
        ctx.moveTo(-w / 2, -h * 0.18);
        ctx.lineTo(w * 0.08, -h * 0.18);
        ctx.lineTo(w * 0.08, -h / 2);
        ctx.lineTo(w / 2, 0);
        ctx.lineTo(w * 0.08, h / 2);
        ctx.lineTo(w * 0.08, h * 0.18);
        ctx.lineTo(-w / 2, h * 0.18);
        ctx.closePath();
      } else ctx.rect(x, y, w, h);
    }
    function defaultFilter() {
      return { brightness: 100, contrast: 100, saturate: 100, grayscale: 0, sepia: 0 };
    }
    function filterStr(l) {
      const f = l.filter;
      if (!f) return "none";
      const parts = [];
      if (f.brightness && f.brightness !== 100) parts.push("brightness(" + f.brightness + "%)");
      if (f.contrast && f.contrast !== 100) parts.push("contrast(" + f.contrast + "%)");
      if (f.saturate && f.saturate !== 100) parts.push("saturate(" + f.saturate + "%)");
      if (f.grayscale) parts.push("grayscale(" + f.grayscale + "%)");
      if (f.sepia) parts.push("sepia(" + f.sepia + "%)");
      return parts.length ? parts.join(" ") : "none";
    }
    function hexA(hex, a) {
      const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
      if (!m) return "rgba(0,0,0," + a + ")";
      const n = parseInt(m[1], 16);
      return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
    }
    function applyShadow(ctx, l) {
      if (!l.shadowOn) return;
      ctx.shadowColor = hexA(
        l.shadowColor || "#000000",
        l.shadowAlpha == null ? 0.35 : l.shadowAlpha,
      );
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
        if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi)
          inside = !inside;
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
        tx.filter = filterStr(l);
        tx.drawImage(baseSrc, s.sx, s.sy, s.sw, s.sh, 0, 0, tw, th);
        tx.filter = "none";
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
          const cent = {
            x: (tr[6].x + tr[7].x + tr[8].x) / 3,
            y: (tr[6].y + tr[7].y + tr[8].y) / 3,
          };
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
      ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
      ctx.globalAlpha = clamp(l.opacity == null ? 1 : l.opacity, 0, 1);
      if (l.type === "image") {
        const img = ensureImg(l);
        const drawSrc =
          l._cloneCanvas && l._cloneCanvas.width === l.imgW
            ? l._cloneCanvas
            : l._eraseCanvas && l._eraseCanvas.width === l.imgW
              ? l._eraseCanvas
              : img;
        if (
          drawSrc &&
          (drawSrc === l._eraseCanvas ||
            drawSrc === l._cloneCanvas ||
            (drawSrc.complete && drawSrc.naturalWidth))
        ) {
          const s = l.srcR || { sx: 0, sy: 0, sw: l.imgW, sh: l.imgH };
          try {
            ctx.filter = filterStr(l);
            applyShadow(ctx, l);
            ctx.drawImage(drawSrc, s.sx, s.sy, s.sw, s.sh, -l.w / 2, -l.h / 2, l.w, l.h);
            clearShadow(ctx);
            ctx.filter = "none";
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
          if (l.type === "shape" && l.kind === "pixelate") drawPixelate(ctx, l);
          else if (l.type === "image" && l.corners) drawWarped(ctx, l);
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
      if (watermarkOn && watermarkImg && watermarkImg.complete && watermarkImg.naturalWidth) {
        const ww = Math.round(canvasW * 0.18);
        const wh = Math.max(
          1,
          Math.round((ww * watermarkImg.naturalHeight) / watermarkImg.naturalWidth),
        );
        const oa = ctx.globalAlpha;
        ctx.globalAlpha = 0.55;
        ctx.drawImage(watermarkImg, canvasW - ww - 16, canvasH - wh - 16, ww, wh);
        ctx.globalAlpha = oa;
      }
      ctx.restore();
    }
    function drawCanvas() {
      drawMainTo(mainCtx, canvasW, canvasH);
      drawOverlay();
      drawRulers();
    }

    /* ============ Geometría / selección ============ */
    const centerOf = (l) => ({ x: l.x + l.w / 2, y: l.y + l.h / 2 });
    const fsign = (l) => ({ x: l.flipX ? -1 : 1, y: l.flipY ? -1 : 1 });
    function toLocal(l, p) {
      const c = centerOf(l),
        a = (-(l.rot || 0) * Math.PI) / 180,
        dx = p.x - c.x,
        dy = p.y - c.y,
        s = fsign(l);
      return {
        x: (dx * Math.cos(a) - dy * Math.sin(a)) * s.x + l.w / 2,
        y: (dx * Math.sin(a) + dy * Math.cos(a)) * s.y + l.h / 2,
      };
    }
    function fromLocal(l, lx, ly) {
      const c = centerOf(l),
        a = ((l.rot || 0) * Math.PI) / 180,
        s = fsign(l);
      const dx = (lx - l.w / 2) * s.x,
        dy = (ly - l.h / 2) * s.y;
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
        const yPad =
          l.type === "shape" && l.kind === "line" ? Math.max(0, 8 / viewScale - l.h / 2) : 0;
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
    function canvasHandleAt(p) {
      if (sel() || crop) return null;
      const hsC = 13 / viewScale,
        r = hsC + 4 / viewScale;
      const pts = {
        nw: [hsC / 2, hsC / 2],
        ne: [canvasW - hsC / 2, hsC / 2],
        sw: [hsC / 2, canvasH - hsC / 2],
        se: [canvasW - hsC / 2, canvasH - hsC / 2],
      };
      let best = null,
        bd = Infinity;
      for (const k in pts) {
        const pt = pts[k];
        const dd = Math.abs(p.x - pt[0]) + Math.abs(p.y - pt[1]);
        if (Math.abs(p.x - pt[0]) <= r && Math.abs(p.y - pt[1]) <= r && dd < bd) {
          bd = dd;
          best = k;
        }
      }
      return best;
    }
    function drawOverlay() {
      ovCtx.clearRect(0, 0, canvasW, canvasH);
      if (crop) {
        drawCropOverlay();
        return;
      }
      const l = layers.find((x) => x.id === selectedId);
      const hsC = (!l ? 13 : 8) / viewScale;
      ovCtx.save();
      [
        [hsC / 2, hsC / 2],
        [canvasW - hsC / 2, hsC / 2],
        [hsC / 2, canvasH - hsC / 2],
        [canvasW - hsC / 2, canvasH - hsC / 2],
      ].forEach((pt) => {
        ovCtx.fillStyle = !l ? "#f2a33c" : "rgba(154,163,178,.5)";
        ovCtx.strokeStyle = "#ffffff";
        ovCtx.lineWidth = 1.5 / viewScale;
        ovCtx.fillRect(pt[0] - hsC / 2, pt[1] - hsC / 2, hsC, hsC);
        ovCtx.strokeRect(pt[0] - hsC / 2, pt[1] - hsC / 2, hsC, hsC);
      });
      ovCtx.restore();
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
      ovCtx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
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
      if (drag && drag.guides && (drag.guides.v !== null || drag.guides.h !== null)) {
        ovCtx.save();
        ovCtx.strokeStyle = "#f2a33c";
        ovCtx.lineWidth = 1.5 / viewScale;
        ovCtx.setLineDash([6 / viewScale, 5 / viewScale]);
        if (drag.guides.v !== null) {
          ovCtx.beginPath();
          ovCtx.moveTo(drag.guides.v, 0);
          ovCtx.lineTo(drag.guides.v, canvasH);
          ovCtx.stroke();
        }
        if (drag.guides.h !== null) {
          ovCtx.beginPath();
          ovCtx.moveTo(0, drag.guides.h);
          ovCtx.lineTo(canvasW, drag.guides.h);
          ovCtx.stroke();
        }
        ovCtx.restore();
      }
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
      ovCtx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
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
      selectedIds.clear();
      if (selectedId) selectedIds.add(selectedId);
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
    function rulerStep() {
      const s = Math.max(1, 64 / viewScale);
      const pow = Math.pow(10, Math.floor(Math.log10(s)));
      for (const m of [1, 2, 5, 10]) {
        if (pow * m >= s) return Math.max(1, pow * m);
      }
      return pow * 10;
    }
    function fitRulerCanvas(cv, w, h) {
      const dpr = window.devicePixelRatio || 1;
      const iw = Math.max(1, Math.round(w * dpr)),
        ih = Math.max(1, Math.round(h * dpr));
      if (cv.width !== iw || cv.height !== ih) {
        cv.width = iw;
        cv.height = ih;
      }
      cv.style.width = w + "px";
      cv.style.height = h + "px";
      return dpr;
    }
    function drawRulers() {
      const top = $("rulerTop"),
        left = $("rulerLeft"),
        corner = $("rulerCorner");
      if (!top || !left || !corner || !showRulers) return;
      const wrap = $("canvasWrap");
      const ww = wrap.clientWidth,
        wh = wrap.clientHeight;
      if (!ww || !wh) return;
      const step = rulerStep(),
        minor = step / 5;
      let dpr = fitRulerCanvas(corner, 24, 24);
      let x = corner.getContext("2d");
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, 24, 24);
      x.strokeStyle = "#4a5265";
      x.lineWidth = 1;
      x.beginPath();
      x.moveTo(4, 20);
      x.lineTo(20, 4);
      x.stroke();
      dpr = fitRulerCanvas(top, ww, 24);
      x = top.getContext("2d");
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, ww, 24);
      x.strokeStyle = "#5b6678";
      x.fillStyle = "#9aa3b2";
      x.font = "9px system-ui,sans-serif";
      x.textBaseline = "top";
      x.lineWidth = 1;
      for (let n = 0; ; n++) {
        const v = n * minor;
        if (v > canvasW + 0.001) break;
        const sx = Math.round(v * viewScale) + 0.5;
        if (sx < 0 || sx > ww) continue;
        const major = n % 5 === 0;
        x.beginPath();
        x.moveTo(sx, 24);
        x.lineTo(sx, major ? 13 : 19);
        x.stroke();
        if (major) x.fillText(String(Math.round(v)), sx + 3, 3);
      }
      if (hoverPos && hoverPos.x >= 0 && hoverPos.x <= canvasW) {
        const sx = Math.round(hoverPos.x * viewScale) + 0.5;
        x.strokeStyle = "#f2a33c";
        x.beginPath();
        x.moveTo(sx, 11);
        x.lineTo(sx, 24);
        x.stroke();
      }
      dpr = fitRulerCanvas(left, 24, wh);
      x = left.getContext("2d");
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, 24, wh);
      x.strokeStyle = "#5b6678";
      x.fillStyle = "#9aa3b2";
      x.font = "9px system-ui,sans-serif";
      x.textBaseline = "top";
      x.lineWidth = 1;
      for (let n = 0; ; n++) {
        const v = n * minor;
        if (v > canvasH + 0.001) break;
        const sy = Math.round(v * viewScale) + 0.5;
        if (sy < 0 || sy > wh) continue;
        const major = n % 5 === 0;
        x.beginPath();
        x.moveTo(24, sy);
        x.lineTo(major ? 13 : 19, sy);
        x.stroke();
        if (major) x.fillText(String(Math.round(v)), 2, sy + 3);
      }
      if (hoverPos && hoverPos.y >= 0 && hoverPos.y <= canvasH) {
        const sy = Math.round(hoverPos.y * viewScale) + 0.5;
        x.strokeStyle = "#f2a33c";
        x.beginPath();
        x.moveTo(11, sy);
        x.lineTo(24, sy);
        x.stroke();
      }
    }
    function applyRulers() {
      const st = $("stageWrap");
      if (st) st.classList.toggle("no-rulers", !showRulers);
      const chk = $("rulersChk");
      if (chk) chk.checked = showRulers;
      const wmChk = $("watermarkChk");
      if (wmChk) wmChk.checked = watermarkOn;
      applyDisplay();
    }
    function applyDisplay() {
      const ws = $("workspace");
      const pad = showRulers ? 80 : 56;
      const fit = Math.min((ws.clientWidth - pad) / canvasW, (ws.clientHeight - pad) / canvasH);
      const eff = fitMode ? Math.max(0.02, fit) : zoomVal;
      viewScale = eff;
      const wrap = $("canvasWrap");
      wrap.style.width = Math.round(canvasW * eff) + "px";
      wrap.style.height = Math.round(canvasH * eff) + "px";
      $("zoomLabel").textContent = Math.round(eff * 100) + "%";
      drawOverlay();
      drawRulers();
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
      const list = selectedList();
      $("stSel").innerHTML =
        list.length > 1
          ? "<b>" + list.length + " capas</b> seleccionadas · arrastra una para moverlas todas"
          : l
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
      const bar = $("selBar");
      if (bar) {
        if (l && !crop && !eraserActive && !cloneActive) {
          bar.style.display = "flex";
          $("selBarName").textContent = list.length > 1 ? list.length + " capas" : l.name;
          $("selCrop").style.display =
            list.length === 1 && l.type === "image" && !l.locked ? "" : "none";
        } else {
          bar.style.display = "none";
        }
      }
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
    const COPY =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
    const TRASH_SVG =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7"/></svg>';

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
          "layerItem" +
          (getSelectedIds().includes(l.id) ? " selected" : "") +
          (!l.visible ? " hiddenLayer" : "");
        d.draggable = true;
        d.dataset.id = l.id;
        d.innerHTML =
          '<span class="thumb">' +
          thumbHtml(l) +
          "</span>" +
          '<input class="name" value="' +
          escapeHtml(l.name) +
          '" title="Nombre de la capa">' +
          '<button class="iconBtn tt-left" data-act="dup" data-tooltip="Duplicar capa" aria-label="Duplicar capa">' +
          COPY +
          "</button>" +
          '<button class="iconBtn tt-left" data-act="vis" data-tooltip="' +
          (l.visible ? "Ocultar capa" : "Mostrar capa") +
          '" aria-label="' +
          (l.visible ? "Ocultar capa" : "Mostrar capa") +
          '">' +
          (l.visible ? EYE_ON : EYE_OFF) +
          "</button>" +
          '<button class="iconBtn tt-left' +
          (l.locked ? " on" : "") +
          '" data-act="lock" data-tooltip="' +
          (l.locked ? "Desbloquear (se podrá mover)" : "Bloquear (no se podrá mover)") +
          '" aria-label="Bloquear o desbloquear capa">' +
          (l.locked ? LOCK : UNLOCK) +
          "</button>" +
          '<button class="iconBtn tt-left" data-act="del" data-tooltip="Eliminar capa (Ctrl+Z deshace)" aria-label="Eliminar capa">' +
          TRASH_SVG +
          "</button>";
        d.addEventListener("mousedown", (ev) => {
          selectLayer(l.id, ev.shiftKey);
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
        d.querySelector('[data-act="dup"]').addEventListener("click", (e) => {
          e.stopPropagation();
          duplicateLayer(l.id);
        });
        d.querySelector('[data-act="del"]').addEventListener("click", (e) => {
          e.stopPropagation();
          deleteLayer(l.id);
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
          '<p class="hint" style="margin-bottom:10px"><b style="color:var(--text)">¿Qué quieres hacer?</b><br>Elige una opción, o haz clic en un elemento del lienzo para editarlo.</p>' +
          '<button class="qsBtn" id="qsUpload"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>Subir una imagen</button>' +
          '<button class="qsBtn" id="qsText"><span class="qsT">T</span>Agregar texto</button>' +
          '<button class="qsBtn" id="qsShape"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="6" width="16" height="12" rx="1"/></svg>Agregar una forma</button>' +
          '<p class="hint">Tip: también puedes arrastrar una imagen desde tu PC y soltarla en el lienzo, o pegarla con Ctrl+V.</p>';
        const q = (id, fn) => {
          const b = $(id);
          if (b) b.addEventListener("click", fn);
        };
        q("qsUpload", () => $("fileInput").click());
        q("qsText", () => addTextLayer());
        q("qsShape", () => addShapeLayer("rect"));
        return;
      }
      if (getSelectedIds().length > 1) {
        const nSel = getSelectedIds().length;
        box.innerHTML =
          '<p class="hint" style="margin-bottom:10px"><b style="color:var(--text)">' +
          nSel +
          " capas seleccionadas</b><br>Arrastra una para moverlas todas juntas. Con Mayús+clic sumas o quitas capas de la selección.</p>" +
          '<div class="btnRow"><button id="pDupM">Duplicar todo</button><button id="pDelM" class="danger">Eliminar todo</button></div>' +
          '<div class="btnRow"><button id="pFlipXM">Voltear horizontal</button><button id="pFlipYM">Voltear vertical</button></div>' +
          '<div class="btnRow"><button id="pCenterM">Centrar grupo en el lienzo</button></div>';
        bindProps(l);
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
        '<div class="row"><input type="range" data-p="rot" min="-180" max="180" value="' +
        Math.round(l.rot || 0) +
        '" ' +
        dis +
        ">" +
        '<input type="number" data-p="rotNum" min="-180" max="180" step="1" value="' +
        Math.round(l.rot || 0) +
        '" ' +
        dis +
        ' title="Grados" style="width:74px;flex:none"></div></div>';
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
          '<div class="btnRow"><button id="pRemoveBg" ' +
          dis +
          '>Quitar fondo</button><button id="pEnhance" ' +
          dis +
          ">Mejorar foto</button></div>";
        h +=
          '<div class="btnRow"><button id="pPersp" ' +
          dis +
          ">" +
          (l.corners ? "Quitar perspectiva" : "Perspectiva (4 esquinas)") +
          "</button></div>";
        const fl = l.filter || (l.filter = defaultFilter());
        h +=
          '<div class="field" style="margin-top:10px"><label>Brillo: ' +
          Math.round(fl.brightness) +
          '%</label><input type="range" data-f="brightness" min="40" max="200" value="' +
          fl.brightness +
          '" ' +
          dis +
          ' style="width:100%"></div>';
        h +=
          '<div class="field"><label>Contraste: ' +
          Math.round(fl.contrast) +
          '%</label><input type="range" data-f="contrast" min="40" max="200" value="' +
          fl.contrast +
          '" ' +
          dis +
          ' style="width:100%"></div>';
        h +=
          '<div class="field"><label>Color (saturación): ' +
          Math.round(fl.saturate) +
          '%</label><input type="range" data-f="saturate" min="0" max="300" value="' +
          fl.saturate +
          '" ' +
          dis +
          ' style="width:100%"></div>';
        h +=
          '<div class="field"><label>Filtros rápidos</label><div class="btnRow" style="margin-top:0">' +
          '<button data-preset="normal">Normal</button><button data-preset="bw">Blanco y negro</button><button data-preset="sepia">Sepia</button></div>' +
          '<div class="btnRow"><button data-preset="warm">Cálido</button><button data-preset="vintage">Vintage</button></div></div>';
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
            ["arrow", "Flecha"],
            ["pixelate", "Censurar (píxeles)"],
          ]
            .map(
              ([v, t]) =>
                '<option value="' +
                v +
                '" ' +
                (l.kind === v ? "selected" : "") +
                ">" +
                t +
                "</option>",
            )
            .join("") +
          "</select></div>";
        if (l.kind === "pixelate") {
          h +=
            '<p class="hint" style="margin-bottom:9px">Censura tapando con píxeles lo que quede debajo de esta forma. Mueve y redimensiona el rectángulo para cubrir lo que quieres ocultar.</p>';
          h +=
            '<div class="field"><label>Tamaño del píxel: ' +
            Math.round(l.pixelSize || 14) +
            ' px</label><input type="range" data-p="pixelSize" min="6" max="40" value="' +
            Math.round(l.pixelSize || 14) +
            '" style="width:100%"></div>';
        } else if (l.kind !== "line") {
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
        '<div class="btnRow"><button id="pFlipX" class="' +
        (l.flipX ? "active" : "") +
        '" title="Reflejar sobre el eje vertical">Voltear horizontal</button><button id="pFlipY" class="' +
        (l.flipY ? "active" : "") +
        '" title="Reflejar sobre el eje horizontal">Voltear vertical</button></div>';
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
          fn(parseFloat(el.value));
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
        if (el.dataset.f) {
          const fname = el.dataset.f;
          el.addEventListener("input", () => {
            if (!l.filter) l.filter = defaultFilter();
            l.filter[fname] = parseFloat(el.value) || 0;
            drawCanvas();
          });
          el.addEventListener("change", () => {
            if (!l.filter) l.filter = defaultFilter();
            l.filter[fname] = parseFloat(el.value) || 0;
            afterProp(l, true);
          });
          return;
        }
        if (el.type === "range" || el.type === "number") {
          num(el, (v) => {
            if (isNaN(v)) return;
            const prop = k === "opacity" ? "opacity" : k === "rotNum" ? "rot" : k;
            l[prop] =
              prop === "opacity" || prop === "shadowAlpha"
                ? v / 100
                : prop === "rot"
                  ? ((v + 540) % 360) - 180
                  : v;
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
      on("pDupM", () => duplicateSelectedLayers());
      on("pDelM", () => deleteSelectedLayers());
      on("pFlipXM", () => flipSelected("x"));
      on("pFlipYM", () => flipSelected("y"));
      on("pCenterM", () => centerSelectedGroup());
      on("pRemoveBg", () => removeWhiteBg(l));
      on("pEnhance", () => enhanceImage(l));
      document.querySelectorAll("[data-preset]").forEach((b) =>
        b.addEventListener("click", () => {
          const p = b.dataset.preset;
          l.filter =
            p === "bw"
              ? { brightness: 102, contrast: 118, saturate: 0, grayscale: 100, sepia: 0 }
              : p === "sepia"
                ? { brightness: 104, contrast: 106, saturate: 95, grayscale: 0, sepia: 85 }
                : p === "warm"
                  ? { brightness: 105, contrast: 102, saturate: 135, grayscale: 0, sepia: 28 }
                  : p === "vintage"
                    ? { brightness: 108, contrast: 88, saturate: 82, grayscale: 0, sepia: 48 }
                    : defaultFilter();
          afterProp(l, true);
        }),
      );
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
      on("pFlipX", () => {
        l.flipX = !l.flipX;
        afterProp(l, true);
      });
      on("pFlipY", () => {
        l.flipY = !l.flipY;
        afterProp(l, true);
      });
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
    function selectLayer(id, additive) {
      if (crop) return;
      if (additive) setSelected(id, true);
      else if (getSelectedIds().length > 1 && getSelectedIds().includes(id)) selectedId = id;
      else setSelected(id, false);
      renderAll();
    }
    function addLayer(l) {
      layers.push(l);
      selectedId = l.id;
      commitHistory();
      renderAll();
      return l;
    }
    function getSelectedIds() {
      if (selectedIds.size && selectedId && selectedIds.has(selectedId)) return [...selectedIds];
      return selectedId ? [selectedId] : [];
    }
    function setSelected(id, additive) {
      if (additive) {
        if (!id) return;
        if (selectedIds.has(id)) {
          selectedIds.delete(id);
          if (selectedId === id)
            selectedId = selectedIds.size ? [...selectedIds][selectedIds.size - 1] : null;
        } else {
          selectedIds.add(id);
          selectedId = id;
        }
      } else {
        selectedId = id;
        selectedIds = new Set(id ? [id] : []);
      }
    }
    function selectedList() {
      const ids = getSelectedIds();
      return layers.filter((l) => ids.includes(l.id));
    }
    function deleteSelectedLayers() {
      const list = selectedList();
      if (!list.length) return;
      const ids = new Set(list.map((l) => l.id));
      layers = layers.filter((l) => !ids.has(l.id));
      selectedIds.clear();
      selectedId = null;
      commitHistory();
      renderAll();
    }
    function duplicateSelectedLayers() {
      const list = selectedList();
      if (!list.length) return;
      const clones = [];
      const newsel = new Set();
      list.forEach((src) => {
        const c = clone(src);
        c.id = uid();
        c.name = src.name + " copia";
        c.x += 24;
        c.y += 24;
        if (c.type === "text") refreshText(c);
        delete c._eraseCanvas;
        delete c._cloneCanvas;
        delete c._eraseDirty;
        delete c._cloneDirty;
        layers.splice(layers.indexOf(src) + 1, 0, c);
        clones.push(c);
        newsel.add(c.id);
      });
      selectedIds = newsel;
      selectedId = clones.length ? clones[clones.length - 1].id : null;
      commitHistory();
      renderAll();
    }
    function flipSelected(axis) {
      selectedList().forEach((l) => {
        if (axis === "x") l.flipX = !l.flipX;
        else l.flipY = !l.flipY;
      });
      commitHistory();
      renderAll();
    }
    function centerSelectedGroup() {
      const list = selectedList();
      if (!list.length) return;
      const minX = Math.min.apply(
          null,
          list.map((l) => l.x),
        ),
        maxX = Math.max.apply(
          null,
          list.map((l) => l.x + l.w),
        );
      const minY = Math.min.apply(
          null,
          list.map((l) => l.y),
        ),
        maxY = Math.max.apply(
          null,
          list.map((l) => l.y + l.h),
        );
      const dx = Math.round((canvasW - (maxX - minX)) / 2 - minX),
        dy = Math.round((canvasH - (maxY - minY)) / 2 - minY);
      list.forEach((l) => {
        l.x += dx;
        l.y += dy;
      });
      commitHistory();
      renderAll();
    }
    function deleteLayer(id) {
      layers = layers.filter((x) => x.id !== id);
      selectedIds.delete(id);
      if (selectedId === id)
        selectedId = selectedIds.size ? [...selectedIds][selectedIds.size - 1] : null;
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
      arrow: { name: "Flecha", w: 340, h: 180, fill: "#f59e0b" },
      pixelate: { name: "Censurar", w: 300, h: 180, fill: "#94a3b8" },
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

    function floodRemove(x, W, H) {
      const id = x.getImageData(0, 0, W, H);
      const d = id.data;
      const cornerAvg = (cx, cy) => {
        let sr = 0,
          sg = 0,
          sb = 0,
          n = 0;
        for (let yy = cy; yy < cy + 4; yy++)
          for (let xx = cx; xx < cx + 4; xx++) {
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            const ii = (yy * W + xx) * 4;
            sr += d[ii];
            sg += d[ii + 1];
            sb += d[ii + 2];
            n++;
          }
        return n ? [sr / n, sg / n, sb / n] : [255, 255, 255];
      };
      const c1 = cornerAvg(0, 0),
        c2 = cornerAvg(W - 4, 0),
        c3 = cornerAvg(0, H - 4),
        c4 = cornerAvg(W - 4, H - 4);
      const bg = [
        (c1[0] + c2[0] + c3[0] + c4[0]) / 4,
        (c1[1] + c2[1] + c3[1] + c4[1]) / 4,
        (c1[2] + c2[2] + c3[2] + c4[2]) / 4,
      ];
      const bgDist = (idx) => {
        const dr = d[idx] - bg[0],
          dg = d[idx + 1] - bg[1],
          db = d[idx + 2] - bg[2];
        return Math.sqrt(dr * dr + dg * dg + db * db);
      };
      const isBg = (idx) => bgDist(idx) < 52;
      const seen = new Uint8Array(W * H);
      const stack = [];
      for (let px = 0; px < W; px++) {
        stack.push(px, (H - 1) * W + px);
      }
      for (let py = 0; py < H; py++) {
        stack.push(py * W, py * W + (W - 1));
      }
      while (stack.length) {
        const cur = stack.pop();
        if (seen[cur]) continue;
        if (!isBg(cur * 4)) continue;
        seen[cur] = 1;
        const cx = cur % W,
          cy = (cur - cx) / W;
        if (cx > 0) stack.push(cur - 1);
        if (cx < W - 1) stack.push(cur + 1);
        if (cy > 0) stack.push(cur - W);
        if (cy < H - 1) stack.push(cur + W);
      }
      for (let p = 0; p < W * H; p++) {
        if (!seen[p]) continue;
        const idx = p * 4;
        const a = clamp((bgDist(idx) - 16) / 46, 0, 1);
        d[idx + 3] = Math.round(d[idx + 3] * a);
      }
      x.putImageData(id, 0, 0);
    }
    function removeWhiteBg(l) {
      if (!l || l.type !== "image") return;
      const img = ensureImg(l);
      if (!img || !img.complete || !img.naturalWidth) {
        alert("Espera a que cargue la imagen e inténtalo de nuevo.");
        return;
      }
      if (
        !confirm(
          "Esto quita el fondo de color uniforme de la imagen (lo detecta por las esquinas) y lo vuelve transparente. ¿Seguir?",
        )
      )
        return;
      const hint = $("stHint");
      const prevHint = hint.textContent;
      hint.textContent = "Quitando fondo…";
      setTimeout(() => {
        try {
          const c = document.createElement("canvas");
          c.width = l.imgW;
          c.height = l.imgH;
          const x = c.getContext("2d", { willReadFrequently: true });
          x.drawImage(img, 0, 0, l.imgW, l.imgH);
          floodRemove(x, c.width, c.height);
          l.src = c.toDataURL("image/png");
          ensureImg(l);
          commitHistory();
          renderAll();
          hint.textContent = prevHint;
        } catch (err) {
          hint.textContent = prevHint;
          alert("No se pudo quitar el fondo de esta imagen.");
        }
      }, 30);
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
      l.flipX = false;
      l.flipY = false;
      l.filter = defaultFilter();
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
          flipX: !!l.flipX,
          flipY: !!l.flipY,
          filter: l.filter ? clone(l.filter) : undefined,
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
        "Recorte: mueve las esquinas naranjas · Enter confirma · Esc cancela";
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
          l.flipX = pb.flipX;
          l.flipY = pb.flipY;
          if (pb.filter) l.filter = pb.filter;
          else delete l.filter;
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
        "Arrastra para mover · Tira de las esquinas para cambiar el tamaño · Círculo de arriba para girar · Supr elimina";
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
      const ch = canvasHandleAt(p);
      if (ch) {
        drag = {
          mode: "canvas",
          handle: ch,
          start: p,
          startClient: { x: e.clientX, y: e.clientY },
          startScale: viewScale,
          origW: canvasW,
          origH: canvasH,
          layerOrig: layers.map((x) => ({ id: x.id, x: x.x, y: x.y })),
        };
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
        if (e.shiftKey) setSelected(hit.id, true);
        else if (getSelectedIds().length > 1 && getSelectedIds().includes(hit.id))
          selectedId = hit.id;
        else setSelected(hit.id, false);
        if (!hit.locked) {
          const grp = selectedList();
          drag = {
            mode: "move",
            id: hit.id,
            start: p,
            orig: { x: hit.x, y: hit.y },
            groupOrig: grp.length > 1 ? grp.map((x) => ({ id: x.id, x: x.x, y: x.y })) : null,
          };
        }
        renderAll();
      } else {
        selectedId = null;
        selectedIds.clear();
        renderAll();
      }
    });
    ovCv.addEventListener("pointermove", (e) => {
      const p = ptrPos(e);
      hoverPos = p;
      if (!drag) {
        drawOverlay();
        drawRulers();
        if (eraserActive || cloneActive) ovCv.style.cursor = "none";
        else if (crop) ovCv.style.cursor = "crosshair";
        else {
          const chH = canvasHandleAt(p);
          ovCv.style.cursor = chH
            ? chH === "nw" || chH === "se"
              ? "nwse-resize"
              : "nesw-resize"
            : "grab";
        }
        return;
      }
      if (drag.mode === "canvas") {
        const dxC = (e.clientX - drag.startClient.x) / drag.startScale;
        const dyC = (e.clientY - drag.startClient.y) / drag.startScale;
        const east = drag.handle.includes("e"),
          south = drag.handle.includes("s");
        let nw = clamp(Math.round(drag.origW + (east ? dxC : -dxC)), 50, 4000);
        let nh = clamp(Math.round(drag.origH + (south ? dyC : -dyC)), 50, 4000);
        if (e.shiftKey) {
          const r = drag.origW / drag.origH;
          nh = clamp(Math.round(nw / r), 50, 4000);
          nw = clamp(Math.round(nh * r), 50, 4000);
        }
        const shiftX = east ? 0 : -(nw - drag.origW),
          shiftY = south ? 0 : -(nh - drag.origH);
        canvasW = nw;
        canvasH = nh;
        drag.layerOrig.forEach((o) => {
          const lay = layers.find((x) => x.id === o.id);
          if (lay) {
            lay.x = o.x + shiftX;
            lay.y = o.y + shiftY;
          }
        });
        sizeCanvases();
        const wrap = $("canvasWrap");
        wrap.style.width = Math.round(canvasW * drag.startScale) + "px";
        wrap.style.height = Math.round(canvasH * drag.startScale) + "px";
        ovCv.style.cursor = east === south ? "nwse-resize" : "nesw-resize";
        syncCanvasInputs();
        drawCanvas();
        updateStatus();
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
        const tol = 8 / viewScale,
          gx = [0, canvasW / 2, canvasW],
          gy = [0, canvasH / 2, canvasH];
        layers.forEach((o) => {
          if (o.id !== l.id && o.visible) {
            gx.push(o.x, o.x + o.w / 2, o.x + o.w);
            gy.push(o.y, o.y + o.h / 2, o.y + o.h);
          }
        });
        drag.guides = { v: null, h: null };
        const snapAxis = (pos, size, targets) => {
          const mine = [pos, pos + size / 2, pos + size];
          let bestD = 0,
            bestT = null,
            bd = tol;
          targets.forEach((t) =>
            mine.forEach((m) => {
              const dd = t - m;
              if (Math.abs(dd) < bd) {
                bd = Math.abs(dd);
                bestD = dd;
                bestT = t;
              }
            }),
          );
          return bestT === null ? null : { d: bestD, t: bestT };
        };
        const sgx = snapAxis(nx, l.w, gx);
        if (sgx) {
          nx += sgx.d;
          drag.guides.v = sgx.t;
        }
        const sgy = snapAxis(ny, l.h, gy);
        if (sgy) {
          ny += sgy.d;
          drag.guides.h = sgy.t;
        }
        l.x = nx;
        l.y = ny;
        if (drag.groupOrig) {
          const ddx = nx - drag.orig.x,
            ddy = ny - drag.orig.y;
          drag.groupOrig.forEach((o) => {
            const lay = layers.find((x) => x.id === o.id);
            if (lay && lay.id !== l.id) {
              lay.x = o.x + ddx;
              lay.y = o.y + ddy;
            }
          });
        }
      } else if (drag.mode === "rotate") {
        const c = centerOf(l);
        const ang = Math.atan2(p.y - c.y, p.x - c.x);
        let rot = drag.startRot + ((ang - drag.startAng) * 180) / Math.PI;
        rot = ((rot + 540) % 360) - 180;
        if (
          Math.abs(rot) < 4 ||
          Math.abs(Math.abs(rot) - 90) < 4 ||
          Math.abs(Math.abs(rot) - 180) < 4
        )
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
      drawRulers();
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
      if (mode === "canvas") {
        syncCanvasInputs();
        applyDisplay();
        commitHistory();
        renderAll();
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
    ws.addEventListener("dragenter", (e) => {
      e.preventDefault();
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files"))
        ws.classList.add("dragging-files");
    });
    ws.addEventListener("dragover", (e) => {
      e.preventDefault();
    });
    ws.addEventListener("dragleave", (e) => {
      if (!ws.contains(e.relatedTarget)) ws.classList.remove("dragging-files");
    });
    ws.addEventListener("drop", (e) => {
      e.preventDefault();
      ws.classList.remove("dragging-files");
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
    $("watermarkChk").addEventListener("change", (e) => {
      watermarkOn = e.target.checked;
      try {
        localStorage.setItem("kwikeditWatermarkOn", watermarkOn ? "1" : "0");
      } catch (err) {}
      if (watermarkOn && !watermarkImg) $("watermarkInput").click();
      drawCanvas();
    });
    $("watermarkBtn").addEventListener("click", () => $("watermarkInput").click());
    $("watermarkInput").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        const du = String(r.result);
        loadWatermark(du);
        watermarkOn = true;
        $("watermarkChk").checked = true;
        try {
          localStorage.setItem("kwikeditWatermark", du);
          localStorage.setItem("kwikeditWatermarkOn", "1");
        } catch (err) {}
        drawCanvas();
      };
      r.readAsDataURL(f);
    });
    $("eraserDone").addEventListener("click", endEraser);
    $("brushSize").addEventListener("input", (e) => {
      brushDiaPx = parseInt(e.target.value, 10) || 48;
      $("brushSizeVal").textContent = brushDiaPx + " px";
      drawOverlay();
    });
    $("toolText").addEventListener("click", addTextLayer);
    $("toolSticker").addEventListener("click", (e) => {
      e.stopPropagation();
      $("stickerPop").classList.toggle("open");
    });
    document.querySelectorAll("[data-emoji]").forEach((b) =>
      b.addEventListener("click", () => {
        addStickerLayer(b.dataset.emoji);
        $("stickerPop").classList.remove("open");
      }),
    );
    document.addEventListener("click", (e) => {
      const pop = $("stickerPop");
      if (
        pop &&
        pop.classList.contains("open") &&
        !pop.contains(e.target) &&
        !$("toolSticker").contains(e.target)
      )
        pop.classList.remove("open");
    });
    document
      .querySelectorAll("[data-shape]")
      .forEach((b) => b.addEventListener("click", () => addShapeLayer(b.dataset.shape)));
    $("cropApply").addEventListener("click", applyCrop);
    $("cropCancel").addEventListener("click", cancelCrop);
    $("selDup").addEventListener("click", () => {
      if (getSelectedIds().length > 1) duplicateSelectedLayers();
      else {
        const l = sel();
        if (l) duplicateLayer(l.id);
      }
    });
    $("selCenter").addEventListener("click", () => {
      if (getSelectedIds().length > 1) centerSelectedGroup();
      else {
        const l = sel();
        if (l) {
          l.x = Math.round((canvasW - l.w) / 2);
          l.y = Math.round((canvasH - l.h) / 2);
          commitHistory();
          renderAll();
        }
      }
    });
    $("selFlipX").addEventListener("click", () => {
      if (getSelectedIds().length > 1) flipSelected("x");
      else {
        const l = sel();
        if (l) {
          l.flipX = !l.flipX;
          commitHistory();
          renderAll();
        }
      }
    });
    $("selFlipY").addEventListener("click", () => {
      if (getSelectedIds().length > 1) flipSelected("y");
      else {
        const l = sel();
        if (l) {
          l.flipY = !l.flipY;
          commitHistory();
          renderAll();
        }
      }
    });
    $("selCrop").addEventListener("click", () => {
      const l = sel();
      if (l && l.type === "image" && getSelectedIds().length === 1) startCrop(l);
    });
    $("selDel").addEventListener("click", () => {
      if (getSelectedIds().length > 1) deleteSelectedLayers();
      else {
        const l = sel();
        if (l) deleteLayer(l.id);
      }
    });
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
    document
      .querySelectorAll("[data-tpl]")
      .forEach((b) => b.addEventListener("click", () => applyTemplate(b.dataset.tpl)));
    $("saveDesignBtn").addEventListener("click", saveCurrentDesign);
    $("shareDesignBtn").addEventListener("click", async () => {
      const code = encLink(serialize());
      if (code.length > 18000) {
        alert(
          "Este diseño es muy grande para compartirlo por link (suele pasar con muchas fotos). Usa «Guardar» para compartir el archivo .json.",
        );
        return;
      }
      const url = location.origin + location.pathname + "#d=" + code;
      try {
        await navigator.clipboard.writeText(url);
        alert("¡Link copiado! Quien lo abra verá tu diseño tal cual, sin cuenta.");
      } catch (e) {
        prompt("Copia este link para compartir tu diseño:", url);
      }
    });
    $("batchBtn").addEventListener("click", () => $("batchInput").click());
    $("batchInput").addEventListener("change", (e) => {
      const fs = [...e.target.files];
      e.target.value = "";
      if (fs.length) processBatch(fs);
    });
    $("rulersChk").addEventListener("change", (e) => {
      showRulers = e.target.checked;
      try {
        localStorage.setItem("kwikeditReglas", showRulers ? "1" : "0");
      } catch (err) {}
      applyRulers();
    });
    $("sideToggle").addEventListener("click", () => {
      const hidden = $("app").classList.toggle("no-side");
      try {
        localStorage.setItem("kwikeditPanelOculto", hidden ? "1" : "0");
      } catch (e) {}
      applyDisplay();
    });
    document.querySelectorAll("[data-sec-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = btn.closest(".section");
        if (sec) {
          sec.classList.toggle("collapsed");
          persistirSecciones();
        }
      });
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
        !confirm(
          "¿Crear un lienzo nuevo? Se perderá el diseño actual (puedes deshacer con Ctrl+Z).",
        )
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
    $("helpWelcome").addEventListener("click", () => {
      $("helpDlg").close();
      try {
        localStorage.removeItem("kwikeditBienvenidaV1");
      } catch (e) {}
      const d = $("welcomeDlg");
      if (d && !d.open) d.showModal();
    });

    /* PWA: boton de instalacion */
    let deferredInstall = null;
    function mostrarBotonInstalar(show) {
      const b = $("btnInstall");
      if (b) b.style.display = show ? "" : "none";
      const w = $("welcomeInstall");
      if (w) w.style.display = show ? "" : "none";
    }
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstall = e;
      mostrarBotonInstalar(true);
    });
    window.addEventListener("appinstalled", () => {
      deferredInstall = null;
      mostrarBotonInstalar(false);
    });
    async function instalarApp() {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try {
        await deferredInstall.userChoice;
      } catch (err) {}
      deferredInstall = null;
      mostrarBotonInstalar(false);
    }
    if ($("btnInstall")) $("btnInstall").addEventListener("click", instalarApp);

    /* Modal de bienvenida: solo la primera visita */
    function cerrarBienvenida() {
      try {
        localStorage.setItem("kwikeditBienvenidaV1", "1");
      } catch (e) {}
      const d = $("welcomeDlg");
      if (d && d.open) d.close();
    }
    function maybeShowWelcome() {
      try {
        if (localStorage.getItem("kwikeditBienvenidaV1")) return;
        const d = $("welcomeDlg");
        if (d && !d.open) d.showModal();
      } catch (e) {}
    }
    if ($("welcomeClose")) $("welcomeClose").addEventListener("click", cerrarBienvenida);
    if ($("welcomeInstall"))
      $("welcomeInstall").addEventListener("click", () => {
        instalarApp();
        cerrarBienvenida();
      });
    if ($("welcomeDlg")) {
      $("welcomeDlg").addEventListener("cancel", () => {
        try {
          localStorage.setItem("kwikeditBienvenidaV1", "1");
        } catch (e) {}
      });
      $("welcomeDlg").addEventListener("click", (e) => {
        if (e.target === $("welcomeDlg")) cerrarBienvenida();
      });
    }

    /* Exportar */
    function buildExportCanvas(kind, targetW, forceWhite) {
      const sc = targetW ? targetW / canvasW : 1;
      const outW = Math.max(1, Math.round(canvasW * sc)),
        outH = Math.max(1, Math.round(canvasH * sc));
      const inner = document.createElement("canvas");
      inner.width = canvasW;
      inner.height = canvasH;
      const oldBg = bgTransparent;
      if (kind === "jpg" || forceWhite) bgTransparent = true;
      drawMainTo(inner.getContext("2d"), canvasW, canvasH);
      bgTransparent = oldBg;
      const cv = document.createElement("canvas");
      cv.width = outW;
      cv.height = outH;
      const x = cv.getContext("2d");
      if (kind === "jpg" || forceWhite) {
        x.fillStyle = forceWhite ? "#ffffff" : oldBg ? "#ffffff" : bgColor;
        x.fillRect(0, 0, outW, outH);
      }
      x.drawImage(inner, 0, 0, outW, outH);
      return cv;
    }
    function exportImage(kind) {
      const targetW = parseInt(($("exportSize") && $("exportSize").value) || "0", 10) || 0;
      const cv = buildExportCanvas(kind, targetW, false);
      const a = document.createElement("a");
      const base = ($("projectName").value || "diseno").trim().replace(/[^\w\-áéíóúñ]+/gi, "-");
      a.download =
        base + (targetW ? "-" + targetW + "px" : "") + (kind === "png" ? ".png" : ".jpg");
      a.href = cv.toDataURL(kind === "png" ? "image/png" : "image/jpeg", 0.92);
      a.click();
    }
    async function copyDesignImage() {
      const targetW = parseInt(($("exportSize") && $("exportSize").value) || "0", 10) || 0;
      const cv = buildExportCanvas("png", targetW, false);
      const blob = await canvasBlob(cv, "image/png");
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        const hint = $("stHint");
        const prev = hint.textContent;
        hint.textContent = "¡Imagen copiada! Pégala con Ctrl+V en WhatsApp, Word o correo.";
        setTimeout(() => {
          hint.textContent = prev;
        }, 3500);
      } catch (e) {
        alert(
          "Tu navegador no permitió copiar la imagen. Usa «Exportar PNG» y adjunta el archivo.",
        );
      }
    }
    function renderCover(tw, th, whiteBg) {
      const inner = document.createElement("canvas");
      inner.width = canvasW;
      inner.height = canvasH;
      const oldBg = bgTransparent;
      if (whiteBg) bgTransparent = true;
      drawMainTo(inner.getContext("2d"), canvasW, canvasH);
      bgTransparent = oldBg;
      const cv = document.createElement("canvas");
      cv.width = tw;
      cv.height = th;
      const x = cv.getContext("2d");
      if (whiteBg) {
        x.fillStyle = "#ffffff";
        x.fillRect(0, 0, tw, th);
      }
      const sc = Math.max(tw / canvasW, th / canvasH);
      const dw = canvasW * sc,
        dh = canvasH * sc;
      x.drawImage(inner, (tw - dw) / 2, (th - dh) / 2, dw, dh);
      return cv;
    }
    async function exportPack() {
      const specs = [
        { name: "kwikedit-instagram-post.png", w: 1080, h: 1080, white: false },
        { name: "kwikedit-historia.png", w: 1080, h: 1920, white: false },
        { name: "kwikedit-whatsapp-512.png", w: 512, h: 512, white: false },
        { name: "kwikedit-marketplace-1200.png", w: 1200, h: 1200, white: true },
      ];
      const files = [];
      for (const s of specs) {
        const blob = await canvasBlob(renderCover(s.w, s.h, s.white), "image/png");
        files.push({ name: s.name, blob });
      }
      downloadBlob(await makeZip(files), "kwikedit-pack-redes.zip");
    }
    $("btnExportPng").addEventListener("click", () => exportImage("png"));
    $("btnExportJpg").addEventListener("click", () => exportImage("jpg"));
    $("btnCopyImg").addEventListener("click", copyDesignImage);
    $("btnExportPack").addEventListener("click", exportPack);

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
      if ((e.key === "r" || e.key === "R") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        showRulers = !showRulers;
        try {
          localStorage.setItem("kwikeditReglas", showRulers ? "1" : "0");
        } catch (err) {}
        applyRulers();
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
        if (selectedIds.size) selectedIds.clear();
        selectedId = null;
        renderAll();
        return;
      }
      const l = sel();
      if (!l) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        if (getSelectedIds().length > 1) duplicateSelectedLayers();
        else duplicateLayer(l.id);
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelectedLayers();
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      let used = true;
      const dxk = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dyk = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      if (!dxk && !dyk) used = false;
      else
        selectedList().forEach((x) => {
          x.x += dxk;
          x.y += dyk;
        });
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
    function tplText(name, text, x, y, w, size, color, bold, align) {
      return {
        id: uid(),
        type: "text",
        name,
        text,
        fontSize: size,
        fontFamily: "Arial",
        color,
        bold: !!bold,
        italic: false,
        align: align || "center",
        x,
        y,
        w,
        rot: 0,
        opacity: 1,
        visible: true,
        locked: false,
      };
    }
    function tplShape(kind, name, x, y, w, h, fill, strokeW, strokeCol) {
      return {
        id: uid(),
        type: "shape",
        kind,
        name,
        fill,
        stroke: strokeCol || "#000000",
        strokeWidth: strokeW || 0,
        x,
        y,
        w,
        h,
        rot: 0,
        opacity: 1,
        visible: true,
        locked: false,
      };
    }
    const TEMPLATES = {
      post: {
        w: 1080,
        h: 1080,
        bg: "#ffffff",
        build: () => [
          tplShape("rect", "Fondo", 70, 70, 940, 940, "#dbeafe"),
          tplShape("circle", "Círculo", 760, 110, 200, 200, "#f59e0b"),
          tplText("Título", "Tu oferta aquí", 190, 400, 700, 84, "#0f172a", true),
          tplText("Subtítulo", "Escribe tu mensaje", 240, 565, 600, 38, "#475569"),
        ],
      },
      story: {
        w: 1080,
        h: 1920,
        bg: "#111827",
        build: () => [
          tplShape("circle", "Círculo", 640, 140, 300, 300, "#f59e0b"),
          tplText("Etiqueta", "DESLIZA", 190, 540, 700, 64, "#f59e0b", true),
          tplText("Título", "Tu historia aquí", 140, 650, 800, 92, "#ffffff", true),
          tplText("Subtítulo", "Toca para agregar tu foto o texto", 190, 810, 700, 36, "#cbd5e1"),
          tplShape("rect", "Botón", 290, 1500, 500, 92, "#2ea6a0"),
          tplText("Texto botón", "EMPIEZA AHORA", 290, 1526, 500, 40, "#ffffff", true),
        ],
      },
      youtube: {
        w: 1920,
        h: 1080,
        bg: "#b91c1c",
        build: () => [
          tplText("Título", "NUEVO\nVIDEO", 120, 320, 950, 150, "#ffffff", true, "left"),
          tplText(
            "Subtítulo",
            "Mira el video completo",
            125,
            620,
            900,
            52,
            "#fecaca",
            false,
            "left",
          ),
          tplShape("circle", "Círculo", 1350, 300, 420, 420, "#ffffff"),
          tplText("Play", "▶", 1350, 425, 420, 170, "#b91c1c", true),
        ],
      },
      product: {
        w: 1080,
        h: 1080,
        bg: "#ffffff",
        build: () => [
          tplShape("rect", "Marco", 90, 90, 900, 900, "#ffffff", 4, "#94a3b8"),
          tplText("Título", "Tu producto aquí", 190, 340, 700, 72, "#334155", true),
          tplText("Subtítulo", "Foto del producto", 240, 475, 600, 38, "#94a3b8"),
          tplText("Precio", "$ 000", 290, 720, 500, 92, "#16a34a", true),
        ],
      },
      tienda3d: {
        w: 1080,
        h: 1080,
        bg: "#0f172a",
        build: () => [
          tplText("Título", "IMPRESIÓN 3D", 90, 240, 820, 92, "#38bdf8", true, "left"),
          tplText(
            "Subtítulo",
            "Figuras personalizadas",
            95,
            385,
            800,
            54,
            "#ffffff",
            false,
            "left",
          ),
          tplShape("rect", "Botón", 90, 540, 440, 90, "#f59e0b"),
          tplText("Texto botón", "PEDIR AHORA", 90, 566, 440, 40, "#111827", true),
          tplShape("circle", "Círculo", 760, 600, 220, 220, "#f59e0b"),
        ],
      },
      restaurante: {
        w: 1080,
        h: 1080,
        bg: "#fff7ed",
        build: () => [
          tplText("Título", "Menú del día", 140, 240, 800, 96, "#7c2d12", true),
          tplText("Línea 1", "Sopa + plato fuerte", 240, 430, 600, 48, "#7c2d12"),
          tplText("Línea 2", "Ensalada + jugo", 240, 520, 600, 48, "#7c2d12"),
          tplShape("circle", "Precio fondo", 720, 640, 260, 260, "#dc2626"),
          tplText("Precio", "$12.000", 720, 742, 260, 52, "#ffffff", true),
        ],
      },
      ropa: {
        w: 1080,
        h: 1080,
        bg: "#fdf2f8",
        build: () => [
          tplText("Título", "NUEVA\nCOLECCIÓN", 140, 280, 800, 92, "#831843", true),
          tplText("Subtítulo", "Tallas S a XL · Envíos hoy", 190, 510, 700, 44, "#9d174d"),
          tplShape("rect", "Botón", 340, 700, 400, 84, "#ec4899"),
          tplText("Texto botón", "COMPRA AHORA", 340, 726, 400, 36, "#ffffff", true),
        ],
      },
      servicios: {
        w: 1080,
        h: 1080,
        bg: "#eff6ff",
        build: () => [
          tplText("Título", "¿Qué necesitas?", 140, 240, 800, 88, "#1e3a8a", true),
          tplText("Item 1", "✓ Instalación", 200, 430, 620, 52, "#334155", false, "left"),
          tplText("Item 2", "✓ Mantenimiento", 200, 530, 620, 52, "#334155", false, "left"),
          tplText("Item 3", "✓ Garantía", 200, 630, 620, 52, "#334155", false, "left"),
          tplShape("rect", "Botón", 290, 800, 500, 90, "#2563eb"),
          tplText("Texto botón", "COTIZA GRATIS", 290, 826, 500, 40, "#ffffff", true),
        ],
      },
    };
    function applyTemplate(key) {
      const T = TEMPLATES[key];
      if (!T) return;
      if (
        layers.length &&
        !confirm(
          "Aplicar la plantilla reemplazará tu diseño actual. Podrás deshacerlo con Ctrl+Z.\n¿Seguir?",
        )
      )
        return;
      canvasW = T.w;
      canvasH = T.h;
      bgColor = T.bg;
      bgTransparent = false;
      layers = T.build();
      layers.forEach((l) => {
        if (l.type === "text") refreshText(l);
      });
      selectedId = null;
      if (crop) {
        crop = null;
        $("cropBar").style.display = "none";
        toolButtonsState();
      }
      sizeCanvases();
      syncCanvasInputs();
      applyDisplay();
      commitHistory();
      renderAll();
    }
    function addStickerLayer(emoji) {
      const l = {
        id: uid(),
        type: "text",
        name: "Sticker",
        text: emoji,
        fontSize: 130,
        fontFamily: "Arial",
        color: "#111827",
        bold: false,
        italic: false,
        align: "center",
        x: Math.round((canvasW - 180) / 2),
        y: Math.round((canvasH - 160) / 2),
        w: 180,
        rot: 0,
        opacity: 1,
        visible: true,
        locked: false,
      };
      refreshText(l);
      l.y = Math.round((canvasH - l.h) / 2);
      addLayer(l);
    }
    const PROJECTS_KEY = "kwikeditProyectosV1";
    function loadProjects() {
      try {
        const a = JSON.parse(localStorage.getItem(PROJECTS_KEY) || "[]");
        return Array.isArray(a) ? a : [];
      } catch (e) {
        return [];
      }
    }
    function persistirSecciones() {
      try {
        const cerradas = [...document.querySelectorAll(".section.collapsed")]
          .map((s) => s.dataset.sec)
          .filter(Boolean);
        localStorage.setItem("kwikeditSeccionesCerradas", JSON.stringify(cerradas));
      } catch (e) {}
    }
    function restaurarSecciones() {
      try {
        const raw = localStorage.getItem("kwikeditSeccionesCerradas");
        const cerradas = raw === null ? ["lote"] : JSON.parse(raw || "[]");
        document.querySelectorAll("[data-sec]").forEach((s) => {
          if (cerradas.includes(s.dataset.sec)) s.classList.add("collapsed");
        });
      } catch (e) {}
    }
    function persistProjects(list) {
      try {
        localStorage.setItem(PROJECTS_KEY, JSON.stringify(list));
        return true;
      } catch (e) {
        return false;
      }
    }
    function makeThumb() {
      const tw = 160,
        th = Math.max(1, Math.round((tw * canvasH) / canvasW));
      const c = document.createElement("canvas");
      c.width = tw;
      c.height = th;
      const x = c.getContext("2d");
      x.scale(tw / canvasW, th / canvasH);
      drawMainTo(x, canvasW, canvasH);
      return c.toDataURL("image/jpeg", 0.72);
    }
    function renderProjectList() {
      const box = $("projectList");
      if (!box) return;
      const list = loadProjects();
      if (!list.length) {
        box.innerHTML =
          '<p class="hint">Todavía no guardaste diseños aquí. Usa «Guardar diseño» para guardar varios y reabrirlos cuando quieras.</p>';
        return;
      }
      box.innerHTML = "";
      list.forEach((p) => {
        const d = document.createElement("div");
        d.className = "projItem";
        d.innerHTML =
          '<img class="projThumb" src="' +
          p.thumb +
          '" alt="">' +
          '<div class="projMeta"><div class="projName">' +
          escapeHtml(p.name) +
          '</div><div class="projDate">' +
          new Date(p.ts).toLocaleDateString("es") +
          "</div></div>" +
          '<button class="projOpen">Abrir</button>' +
          '<button class="iconBtn tt-left" data-tooltip="Borrar diseño" aria-label="Borrar diseño">' +
          TRASH_SVG +
          "</button>";
        d.querySelector(".projOpen").addEventListener("click", () => {
          if (!confirm("Abrir «" + p.name + "» reemplazará tu diseño actual. ¿Seguir?")) return;
          restoreFrom(p.data);
          commitHistory();
        });
        d.querySelector(".iconBtn").addEventListener("click", () => {
          if (!confirm("¿Borrar el diseño «" + p.name + "»?")) return;
          persistProjects(loadProjects().filter((x) => x.id !== p.id));
          renderProjectList();
        });
        box.appendChild(d);
      });
    }
    function saveCurrentDesign() {
      const name = ($("projectName").value || "Mi diseño").trim() || "Mi diseño";
      const list = loadProjects();
      list.unshift({ id: uid(), name, ts: Date.now(), thumb: makeThumb(), data: serialize() });
      if (!persistProjects(list.slice(0, 24))) {
        alert(
          "No quedó espacio en el navegador para guardar más diseños. Borra algunos diseños guardados e inténtalo de nuevo.",
        );
        return;
      }
      renderProjectList();
    }
    function downloadBlob(blob, name) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    const canvasBlob = (cv, type, q) => new Promise((r) => cv.toBlob(r, type, q));
    let crcTable = null;
    function crc32(bytes) {
      if (!crcTable) {
        crcTable = new Uint8Array(256);
        for (let n = 0; n < 256; n++) {
          let c = n;
          for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
          crcTable[n] = c;
        }
      }
      let crc = 0xffffffff;
      for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
      return (crc ^ 0xffffffff) >>> 0;
    }
    async function makeZip(files) {
      const enc = new TextEncoder();
      const parts = [];
      const central = [];
      let offset = 0;
      for (const f of files) {
        const nameBytes = enc.encode(f.name);
        const data = new Uint8Array(await f.blob.arrayBuffer());
        const crc = crc32(data);
        const lh = new DataView(new ArrayBuffer(30));
        lh.setUint32(0, 0x04034b50, true);
        lh.setUint16(4, 20, true);
        lh.setUint16(6, 0x0800, true);
        lh.setUint16(8, 0, true);
        lh.setUint16(10, 0, true);
        lh.setUint16(12, 0, true);
        lh.setUint32(14, crc, true);
        lh.setUint32(18, data.length, true);
        lh.setUint32(22, data.length, true);
        lh.setUint16(26, nameBytes.length, true);
        lh.setUint16(28, 0, true);
        const lhBytes = new Uint8Array(lh.buffer);
        parts.push(lhBytes, nameBytes, data);
        const ch = new DataView(new ArrayBuffer(46));
        ch.setUint32(0, 0x02014b50, true);
        ch.setUint16(4, 20, true);
        ch.setUint16(6, 20, true);
        ch.setUint16(8, 0x0800, true);
        ch.setUint16(10, 0, true);
        ch.setUint16(12, 0, true);
        ch.setUint16(14, 0, true);
        ch.setUint32(16, crc, true);
        ch.setUint32(20, data.length, true);
        ch.setUint32(24, data.length, true);
        ch.setUint16(28, nameBytes.length, true);
        ch.setUint32(42, offset, true);
        central.push(new Uint8Array(ch.buffer), nameBytes);
        offset += lhBytes.length + nameBytes.length + data.length;
      }
      const centralSize = central.reduce((a, b) => a + b.length, 0);
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true);
      end.setUint16(8, files.length, true);
      end.setUint16(10, files.length, true);
      end.setUint32(12, centralSize, true);
      end.setUint32(16, offset, true);
      parts.push(...central, new Uint8Array(end.buffer));
      return new Blob(parts, { type: "application/zip" });
    }
    function enhanceImage(l) {
      if (!l || l.type !== "image") return;
      const img = ensureImg(l);
      if (!img || !img.complete || !img.naturalWidth) {
        alert("Espera a que cargue la imagen e inténtalo de nuevo.");
        return;
      }
      const c = document.createElement("canvas");
      c.width = l.imgW;
      c.height = l.imgH;
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(img, 0, 0, l.imgW, l.imgH);
      const id = x.getImageData(0, 0, c.width, c.height);
      const d = id.data;
      const hist = new Float64Array(256);
      let total = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 250) continue;
        hist[Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])]++;
        total++;
      }
      if (total < 100) return;
      let acc = 0,
        lo = 0,
        hi = 255,
        foundLo = false;
      const loT = total * 0.01,
        hiT = total * 0.99;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (!foundLo && acc >= loT) {
          lo = i;
          foundLo = true;
        }
        if (acc >= hiT) {
          hi = i;
          break;
        }
      }
      if (hi - lo < 24) hi = Math.min(255, lo + 24);
      const scale = 255 / (hi - lo);
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 250) continue;
        const r = clamp((d[i] - lo) * scale, 0, 255),
          g = clamp((d[i + 1] - lo) * scale, 0, 255),
          b = clamp((d[i + 2] - lo) * scale, 0, 255);
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        d[i] = clamp(gray + (r - gray) * 1.14, 0, 255);
        d[i + 1] = clamp(gray + (g - gray) * 1.14, 0, 255);
        d[i + 2] = clamp(gray + (b - gray) * 1.14, 0, 255);
      }
      x.putImageData(id, 0, 0);
      l.src = c.toDataURL("image/png");
      ensureImg(l);
      commitHistory();
      renderAll();
    }
    async function processBatch(files) {
      const size = parseInt(($("batchSize") && $("batchSize").value) || "1080", 10) || 1080;
      const removeBg = $("batchRemoveBg").checked;
      const hint = $("stHint");
      const prev = hint.textContent;
      const out = [];
      let idx = 0;
      for (const file of files) {
        idx++;
        hint.textContent = "Procesando lote " + idx + "/" + files.length + "…";
        try {
          const img = await new Promise((res, rej) => {
            const im = new Image();
            const url = URL.createObjectURL(file);
            im.onload = () => res(im);
            im.onerror = rej;
            im.src = url;
            setTimeout(() => URL.revokeObjectURL(url), 8000);
          });
          const cv = document.createElement("canvas");
          cv.width = size;
          cv.height = size;
          const x = cv.getContext("2d", { willReadFrequently: true });
          if (!removeBg) {
            x.fillStyle = "#ffffff";
            x.fillRect(0, 0, size, size);
          }
          const sc = Math.max(size / img.naturalWidth, size / img.naturalHeight);
          const dw = img.naturalWidth * sc,
            dh = img.naturalHeight * sc;
          x.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
          if (removeBg) floodRemove(x, size, size);
          const blob = await canvasBlob(cv, "image/png");
          const base =
            file.name.replace(/\.[^.]+$/, "").replace(/[^\w\-áéíóúñ]+/gi, "-") || "foto-" + idx;
          out.push({ name: base + "-kwikedit.png", blob });
        } catch (e) {}
        await new Promise((r) => setTimeout(r, 10));
      }
      hint.textContent = prev;
      if (!out.length) {
        alert("No se pudo procesar ninguna imagen del lote.");
        return;
      }
      downloadBlob(await makeZip(out), "kwikedit-productos.zip");
    }
    function encLink(s) {
      const bytes = new TextEncoder().encode(s);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 8192)
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
      return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
    function decLink(s) {
      s = s.replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      const bin = atob(s);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }
    function drawPixelate(ctx, l) {
      const Wpx = ctx.canvas.width,
        Hpx = ctx.canvas.height;
      const x0 = clamp(Math.round(l.x), 0, Wpx),
        y0 = clamp(Math.round(l.y), 0, Hpx);
      const wpx = clamp(Math.round(l.w), 1, Math.max(1, Wpx - x0)),
        hpx = clamp(Math.round(l.h), 1, Math.max(1, Hpx - y0));
      if (wpx < 2 || hpx < 2) return;
      const cell = Math.max(4, Math.round(l.pixelSize || 14));
      const tmp = document.createElement("canvas");
      tmp.width = wpx;
      tmp.height = hpx;
      tmp.getContext("2d").drawImage(ctx.canvas, x0, y0, wpx, hpx, 0, 0, wpx, hpx);
      const sw = Math.max(1, Math.ceil(wpx / cell)),
        sh = Math.max(1, Math.ceil(hpx / cell));
      const small = document.createElement("canvas");
      small.width = sw;
      small.height = sh;
      const sx = small.getContext("2d");
      sx.imageSmoothingEnabled = true;
      sx.drawImage(tmp, 0, 0, sw, sh);
      ctx.save();
      ctx.globalAlpha = clamp(l.opacity == null ? 1 : l.opacity, 0, 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, x0, y0, wpx, hpx);
      ctx.restore();
    }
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
        "Arrastra para mover · Tira de las esquinas para cambiar el tamaño · Círculo de arriba para girar · Supr elimina";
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
        "Arrastra para mover · Tira de las esquinas para cambiar el tamaño · Círculo de arriba para girar · Supr elimina";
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
    function loadWatermark(dataUrl) {
      watermarkImg = new Image();
      watermarkImg.onload = () => drawCanvas();
      watermarkImg.src = dataUrl;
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
      try {
        showRulers = localStorage.getItem("kwikeditReglas") === "1";
      } catch (e) {}
      try {
        watermarkOn = localStorage.getItem("kwikeditWatermarkOn") === "1";
        const wm = localStorage.getItem("kwikeditWatermark");
        if (wm) loadWatermark(wm);
      } catch (e) {}
      let restored = false;
      try {
        if (location.hash.startsWith("#d=")) {
          const json = decLink(location.hash.slice(3));
          const o = JSON.parse(json);
          if (o && Array.isArray(o.layers)) {
            restoreFrom(json);
            restored = true;
          }
        }
      } catch (e) {}
      if (!restored) {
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
      }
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
      maybeShowWelcome();
      renderProjectList();
      applyRulers();
      restaurarSecciones();
      try {
        if (localStorage.getItem("kwikeditPanelOculto") === "1") $("app").classList.add("no-side");
      } catch (e) {}
    }
    window.addEventListener("resize", () => {
      if (fitMode) applyDisplay();
    });
    if (typeof ResizeObserver !== "undefined") {
      const roFit = new ResizeObserver(() => {
        if (fitMode) applyDisplay();
      });
      roFit.observe($("workspace"));
    }
    init();
    // recalcular ajuste cuando el layout ya tenga tamaño real
    requestAnimationFrame(() => {
      applyDisplay();
      drawCanvas();
    });
  }, []);
  return (
    <div ref={rootRef}>
      <header>
        <div className="logo">
          Kwik<span>edit</span>
        </div>
        <div className="sep"></div>
        <input id="projectName" defaultValue="Mi diseño" title="Nombre del proyecto" />
        <button
          id="btnUndo"
          className="tt-below"
          data-tooltip="Deshacer (Ctrl+Z)"
          aria-label="Deshacer"
        >
          ↶ Deshacer
        </button>
        <button
          id="btnRedo"
          className="tt-below"
          data-tooltip="Rehacer (Ctrl+Y)"
          aria-label="Rehacer"
        >
          ↷ Rehacer
        </button>
        <div className="sep"></div>
        <div className="zoomHud">
          <button id="zoomOut" className="tt-below" data-tooltip="Alejar" aria-label="Alejar">
            −
          </button>
          <b id="zoomLabel">100%</b>
          <button
            id="zoomIn"
            className="tt-below"
            data-tooltip="Acercar (o Ctrl + rueda del mouse)"
            aria-label="Acercar"
          >
            +
          </button>
          <button id="zoomFit" className="tt-below" data-tooltip="Encajar el lienzo en la pantalla">
            Ajustar
          </button>
          <button
            id="compareBtn"
            className="tt-below"
            data-tooltip="Antes/Después: la mitad izquierda queda congelada al activar; arrastra la línea para comparar"
          >
            Antes/Después
          </button>
        </div>
        <label
          className="chkRow tt-below"
          style={{ margin: "0" }}
          data-tooltip="Mueve los elementos de a 10 px en 10 px (más fácil alinear)"
        >
          <input type="checkbox" id="snapChk" /> Pasos de 10px
        </label>
        <button
          id="sideToggle"
          className="tt-below"
          data-tooltip="Ocultar/mostrar el panel lateral (más espacio para el lienzo)"
          aria-label="Mostrar u ocultar panel lateral"
        >
          Panel
        </button>
        <div className="spacer"></div>
        <button
          id="btnNew"
          className="tt-below"
          data-tooltip="Empezar un lienzo vacío (borra el actual)"
        >
          Nuevo
        </button>
        <button
          id="btnHelp"
          className="tt-below"
          data-tooltip="Ayuda y atajos de teclado"
          aria-label="Ayuda"
        >
          ?
        </button>
        <button
          id="btnOpenProj"
          className="tt-below"
          data-tooltip="Abrir un diseño guardado (.json)"
        >
          Abrir
        </button>
        <button
          id="btnSaveProj"
          className="tt-below"
          data-tooltip="Guardar tu diseño como archivo (.json)"
        >
          Guardar
        </button>
        <button
          id="btnInstall"
          className="tt-below"
          data-tooltip="Instalar Kwikedit en este equipo"
          style={{ display: "none" }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            style={{ verticalAlign: "-2px", marginRight: "5px" }}
          >
            <path d="M12 3v11m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          </svg>
          Instalar app
        </button>
        <button
          id="btnCopyImg"
          className="tt-below"
          data-tooltip="Copiar la imagen (PNG) — pégala en WhatsApp, Word o correo con Ctrl+V"
        >
          Copiar
        </button>
        <button
          id="btnExportPng"
          className="tt-below"
          data-tooltip="Descargar en PNG (conserva el fondo transparente)"
          style={{ background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" }}
        >
          Exportar PNG
        </button>
        <button id="btnExportJpg" className="tt-below" data-tooltip="Descargar en JPG">
          JPG
        </button>
      </header>

      <div id="app">
        {/* Herramientas */}
        <aside id="tools">
          <button
            className="toolBtn active tt-right"
            id="toolSelect"
            data-tooltip="Seleccionar y mover (tecla V)"
            aria-label="Mover y seleccionar"
          >
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M5 3l14 7-6.5 1.5L15 19l-2.5 1-2.3-6.8L6 17z" />
            </svg>
            Mover
          </button>
          <button
            className="toolBtn tt-right"
            id="toolUpload"
            data-tooltip="Subir imagen desde tu PC — o arrástrala al lienzo, o pega con Ctrl+V"
            aria-label="Subir imagen"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <circle cx="9" cy="10" r="2" />
              <path d="M21 16l-5-5-9 9" />
            </svg>
            Imagen
          </button>
          <button
            className="toolBtn tt-right"
            id="toolCrop"
            data-tooltip="Cortar la imagen seleccionada"
            aria-label="Cortar imagen"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2" />
            </svg>
            Cortar
          </button>
          <button
            className="toolBtn tt-right"
            id="toolEraser"
            data-tooltip="Goma: borra partes de la imagen y deja fondo transparente (tecla E)"
            aria-label="Goma de borrar"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M16.5 3.5l4 4L10 18H4l-1.5-4.5z" />
              <path d="M13 21h8" />
            </svg>
            Goma
          </button>
          <button
            className="toolBtn tt-right"
            id="toolClone"
            data-tooltip="Clonar: pinta copiando otra parte de la foto (tapa objetos) (tecla C)"
            aria-label="Clonar"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="9" y="9" width="11" height="11" rx="2" />
              <path d="M5 15V6a2 2 0 0 1 2-2h9" />
            </svg>
            Clonar
          </button>
          <div className="toolsSep"></div>
          <button
            className="toolBtn tt-right"
            id="toolText"
            data-tooltip="Agregar texto (tecla T)"
            aria-label="Agregar texto"
          >
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M4 4h16v3h-6v12h3v3H7v-3h3V7H4z" />
            </svg>
            Texto
          </button>
          <button
            className="toolBtn tt-right"
            id="toolSticker"
            data-tooltip="Agregar un sticker (emoji grande)"
            aria-label="Agregar sticker"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" />
              <circle cx="9" cy="10" r="0.6" fill="currentColor" />
              <circle cx="15" cy="10" r="0.6" fill="currentColor" />
              <path d="M8.5 14.5c1 1.6 2.2 2.4 3.5 2.4s2.5-.8 3.5-2.4" />
            </svg>
            Stickers
          </button>
          <div id="stickerPop" className="stickerPop">
            <button type="button" className="stickerBtn" data-emoji="⭐">
              ⭐
            </button>
            <button type="button" className="stickerBtn" data-emoji="❤️">
              ❤️
            </button>
            <button type="button" className="stickerBtn" data-emoji="🔥">
              🔥
            </button>
            <button type="button" className="stickerBtn" data-emoji="🎉">
              🎉
            </button>
            <button type="button" className="stickerBtn" data-emoji="👍">
              👍
            </button>
            <button type="button" className="stickerBtn" data-emoji="💡">
              💡
            </button>
            <button type="button" className="stickerBtn" data-emoji="✅">
              ✅
            </button>
            <button type="button" className="stickerBtn" data-emoji="⬆️">
              ⬆️
            </button>
            <button type="button" className="stickerBtn" data-emoji="➡️">
              ➡️
            </button>
            <button type="button" className="stickerBtn" data-emoji="💬">
              💬
            </button>
            <button type="button" className="stickerBtn" data-emoji="🎁">
              🎁
            </button>
            <button type="button" className="stickerBtn" data-emoji="⚽">
              ⚽
            </button>
            <button type="button" className="stickerBtn" data-emoji="🚀">
              🚀
            </button>
            <button type="button" className="stickerBtn" data-emoji="👀">
              👀
            </button>
            <button type="button" className="stickerBtn" data-emoji="💯">
              💯
            </button>
            <button type="button" className="stickerBtn" data-emoji="🌟">
              🌟
            </button>
          </div>
          <div className="toolsLabel">Formas</div>
          <button
            className="toolBtn tt-right"
            data-shape="rect"
            data-tooltip="Agregar un rectángulo"
            aria-label="Agregar rectángulo"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="4" y="6" width="16" height="12" rx="1" />
            </svg>
            Rectángulo
          </button>
          <button
            className="toolBtn tt-right"
            data-shape="circle"
            data-tooltip="Agregar un círculo o elipse"
            aria-label="Agregar círculo"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="8" />
            </svg>
            Círculo
          </button>
          <button
            className="toolBtn tt-right"
            data-shape="triangle"
            data-tooltip="Agregar un triángulo"
            aria-label="Agregar triángulo"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 4L21 20H3z" />
            </svg>
            Triángulo
          </button>
          <button
            className="toolBtn tt-right"
            data-shape="line"
            data-tooltip="Agregar una línea"
            aria-label="Agregar línea"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 12h16" />
            </svg>
            Línea
          </button>
          <button
            className="toolBtn tt-right"
            data-shape="star"
            data-tooltip="Agregar una estrella"
            aria-label="Agregar estrella"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.4l6.1-.8z" />
            </svg>
            Estrella
          </button>
          <button
            className="toolBtn tt-right"
            data-shape="arrow"
            data-tooltip="Agregar una flecha"
            aria-label="Agregar flecha"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            >
              <path d="M3 12h11M11 5l7 7-7 7" />
            </svg>
            Flecha
          </button>
          <button
            className="toolBtn tt-right"
            data-shape="pixelate"
            data-tooltip="Agregar censura (pixela lo que quede debajo)"
            aria-label="Agregar censura"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="4" y="4" width="7" height="7" />
              <rect x="13" y="4" width="7" height="7" />
              <rect x="4" y="13" width="7" height="7" />
              <rect x="13" y="13" width="7" height="7" />
            </svg>
            Censurar
          </button>
        </aside>

        {/* Lienzo */}
        <main>
          <div id="workspace">
            <div id="dropHint">Suelta la imagen aquí para agregarla al lienzo</div>
            <div id="stageWrap" className="no-rulers">
              <canvas id="rulerCorner"></canvas>
              <canvas id="rulerTop"></canvas>
              <canvas id="rulerLeft"></canvas>
              <div id="canvasWrap">
                <canvas id="main"></canvas>
                <canvas id="overlay"></canvas>
                <div id="emptyHint">
                  <div>
                    <b>Lienzo vacío</b>
                    <br />
                    Sube una imagen con el botón <b>Imagen</b>,<br />
                    arrastra un archivo aquí o pega con <b>Ctrl+V</b>.<br />
                    Agrega texto o formas desde el panel izquierdo.
                  </div>
                </div>
              </div>
            </div>
            <div id="cropBar">
              <span>✂ Recorte: arrastra esquinas y bordes</span>
              <button id="cropCancel">Cancelar</button>
              <button
                id="cropApply"
                style={{ background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" }}
              >
                Aplicar corte
              </button>
            </div>
            <div id="eraserBar">
              <span>Goma: dibuja sobre la imagen para borrar</span>
              <label>Tamaño</label>
              <input type="range" id="brushSize" min="8" max="180" step="2" defaultValue="48" />
              <b id="brushSizeVal">48 px</b>
              <button
                id="eraserDone"
                style={{ background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" }}
              >
                Listo
              </button>
            </div>
            <div id="cloneBar">
              <span>Clonar: clic fija el origen · arrastra para pintar</span>
              <label>Tamaño</label>
              <input
                type="range"
                id="cloneBrushSize"
                min="8"
                max="180"
                step="2"
                defaultValue="48"
              />
              <b id="cloneBrushSizeVal">48 px</b>
              <button
                id="cloneDone"
                style={{ background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" }}
              >
                Listo
              </button>
            </div>
          </div>
          <div id="selBar">
            <span id="selBarName"></span>
            <button id="selCenter">Centrar</button>
            <button id="selDup">Duplicar</button>
            <button id="selFlipX">Voltear ↔</button>
            <button id="selFlipY">Voltear ↕</button>
            <button id="selCrop">Cortar</button>
            <button id="selDel" className="danger">
              Eliminar
            </button>
          </div>
          <div id="statusbar">
            <span id="stSize"></span>
            <span id="stSel"></span>
            <span id="stHint">
              Arrastra para mover · Esquinas: tamaño · Círculo arriba: girar · Sin selección:
              esquinas naranjas = tamaño del lienzo
            </span>
            <span
              className="privacyBadge"
              data-tooltip="Tus diseños e imágenes se guardan solo en este navegador. Nada se sube a ningún servidor."
            >
              <svg
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <rect x="5" y="11" width="14" height="9" rx="2" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
              100% local · sin cuenta
            </span>
          </div>
        </main>

        {/* Panel derecho */}
        <aside id="side">
          <section className="section" data-sec="lienzo">
            <button type="button" className="secHead" data-sec-toggle="lienzo">
              <span>Lienzo</span>
              <span className="secChevron">▾</span>
            </button>
            <div className="field">
              <label>Tamaño predefinido</label>
              <select id="canvasPreset" style={{ width: "100%" }}>
                <option value="1080x1080">Cuadrado 1080 × 1080</option>
                <option value="1920x1080">Horizontal 1920 × 1080</option>
                <option value="1080x1920">Vertical 1080 × 1920</option>
                <option value="1080x1350">Retrato 1080 × 1350</option>
                <option value="800x800">Pequeño 800 × 800</option>
                <option value="custom">Personalizado…</option>
              </select>
            </div>
            <div className="row2">
              <div className="field">
                <label>Ancho (px)</label>
                <input
                  type="number"
                  id="canvasW"
                  defaultValue="1080"
                  min="50"
                  max="4000"
                  style={{ width: "100%" }}
                />
              </div>
              <div className="field">
                <label>Alto (px)</label>
                <input
                  type="number"
                  id="canvasH"
                  defaultValue="1080"
                  min="50"
                  max="4000"
                  style={{ width: "100%" }}
                />
              </div>
            </div>
            <button id="applyCanvasSize" style={{ width: "100%" }}>
              Aplicar tamaño
            </button>
            <p className="hint" style={{ marginTop: "8px" }}>
              Tip: sin nada seleccionado, arrastra las esquinas naranjas del lienzo para cambiar su
              tamaño. Mayús mantiene la proporción.
            </p>
            <label
              className="chkRow"
              style={{ marginTop: "8px" }}
              data-tooltip="Mostrar reglas con medidas en píxeles (tecla R)"
            >
              <input type="checkbox" id="rulersChk" /> Mostrar reglas
            </label>
            <div className="row" style={{ marginTop: "8px" }}>
              <label className="chkRow">
                <input type="checkbox" id="watermarkChk" /> Marca de agua
              </label>
              <button id="watermarkBtn">Subir logo</button>
              <input type="file" id="watermarkInput" accept="image/*" hidden />
            </div>
            <div className="row2" style={{ marginTop: "10px" }}>
              <div className="field" style={{ margin: "0" }}>
                <label>Color de fondo</label>
                <input type="color" id="bgColor" defaultValue="#ffffff" style={{ width: "100%" }} />
              </div>
              <div className="field" style={{ margin: "0" }}>
                <label>&nbsp;</label>
                <label className="chkRow">
                  <input type="checkbox" id="bgTransparent" /> Fondo transparente
                </label>
              </div>
            </div>
            <div className="field" style={{ marginTop: "10px" }}>
              <label>Exportar a lo ancho</label>
              <select id="exportSize" style={{ width: "100%" }}>
                <option value="0">Tamaño original</option>
                <option value="1920">1920 px (grande)</option>
                <option value="1080">1080 px (redes sociales)</option>
                <option value="512">512 px (ligero)</option>
              </select>
            </div>
            <button
              id="btnExportPack"
              className="tt-below"
              data-tooltip="ZIP con tu imagen en tamaños para Instagram, historia, WhatsApp y Marketplace"
              style={{ width: "100%", marginTop: "10px" }}
            >
              Descargar pack para redes (ZIP)
            </button>
          </section>

          <section className="section" data-sec="plantillas">
            <button type="button" className="secHead" data-sec-toggle="plantillas">
              <span>Plantillas</span>
              <span className="secChevron">▾</span>
            </button>
            <div className="row2">
              <button data-tpl="post">Post cuadrado</button>
              <button data-tpl="story">Historia (vertical)</button>
              <button data-tpl="youtube">Portada de video</button>
              <button data-tpl="product">Foto de producto</button>
            </div>
            <div className="row2" style={{ marginTop: "8px" }}>
              <button data-tpl="tienda3d">Tienda 3D</button>
              <button data-tpl="restaurante">Restaurante</button>
              <button data-tpl="ropa">Ropa</button>
              <button data-tpl="servicios">Servicios</button>
            </div>
            <p className="hint" style={{ marginTop: "8px" }}>
              Empiezas con un diseño listo y cambias textos y colores. Reemplaza el diseño actual
              (puedes deshacer con Ctrl+Z).
            </p>
          </section>

          <section className="section" data-sec="disenos">
            <button type="button" className="secHead" data-sec-toggle="disenos">
              <span>Mis diseños</span>
              <span className="secChevron">▾</span>
            </button>
            <button id="saveDesignBtn" style={{ width: "100%" }}>
              Guardar diseño actual
            </button>
            <button id="shareDesignBtn" style={{ width: "100%", marginTop: "8px" }}>
              Compartir por link
            </button>
            <div
              id="projectList"
              style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "8px" }}
            ></div>
          </section>

          <section className="section" data-sec="lote">
            <button type="button" className="secHead" data-sec-toggle="lote">
              <span>Fotos de producto (lote)</span>
              <span className="secChevron">▾</span>
            </button>
            <div className="row2">
              <div className="field" style={{ margin: "0" }}>
                <label>Tamaño</label>
                <select id="batchSize" style={{ width: "100%" }}>
                  <option value="1080">1080 px cuadrado</option>
                  <option value="512">512 px (WhatsApp)</option>
                </select>
              </div>
              <div className="field" style={{ margin: "0" }}>
                <label>&nbsp;</label>
                <label className="chkRow">
                  <input type="checkbox" id="batchRemoveBg" /> Quitar fondo
                </label>
              </div>
            </div>
            <button id="batchBtn" style={{ width: "100%", marginTop: "10px" }}>
              Procesar lote de fotos (ZIP)
            </button>
            <p className="hint" style={{ marginTop: "8px" }}>
              Sube varias fotos: todas salen cuadradas, centradas y con el mismo tamaño.
            </p>
            <input type="file" id="batchInput" accept="image/*" multiple hidden />
          </section>

          <section className="section" id="propsSection" data-sec="propiedades">
            <button type="button" className="secHead" data-sec-toggle="propiedades">
              <span>Propiedades</span>
              <span className="secChevron">▾</span>
            </button>
            <div id="props">
              <p className="hint">
                Selecciona una capa del lienzo o de la lista de capas para editarla: posición,
                tamaño, rotación, texto, colores y recorte.
              </p>
            </div>
          </section>

          <section className="section" data-sec="capas">
            <button type="button" className="secHead" data-sec-toggle="capas">
              <span>Capas</span>
              <span className="secChevron">▾</span>
            </button>
            <div id="layerList"></div>
            <p className="hint" style={{ marginTop: "8px" }}>
              Arriba = capa superior. Arrastra para reordenar; usa el ojo para ocultar y el candado
              para bloquear.
            </p>
          </section>
        </aside>
      </div>

      <input type="file" id="fileInput" accept="image/*" multiple hidden />
      <input type="file" id="replaceInput" accept="image/*" hidden />
      <input type="file" id="projectInput" accept=".json,application/json" hidden />

      <dialog id="helpDlg">
        <h2>Atajos de teclado</h2>
        <table>
          <tbody>
            <tr>
              <td>Ctrl+Z / Ctrl+Y</td>
              <td>Deshacer / rehacer</td>
            </tr>
            <tr>
              <td>Supr / Backspace</td>
              <td>Eliminar capa seleccionada</td>
            </tr>
            <tr>
              <td>Ctrl+D</td>
              <td>Duplicar capa</td>
            </tr>
            <tr>
              <td>Flechas</td>
              <td>Mover 1 px (Mayús: 10 px)</td>
            </tr>
            <tr>
              <td>V / T</td>
              <td>Herramienta seleccionar / texto</td>
            </tr>
            <tr>
              <td>Ctrl+V</td>
              <td>Pegar imagen desde el portapapeles</td>
            </tr>
            <tr>
              <td>Ctrl+rueda</td>
              <td>Zoom del lienzo</td>
            </tr>
            <tr>
              <td>R</td>
              <td>Mostrar / ocultar reglas</td>
            </tr>
            <tr>
              <td>Esc</td>
              <td>Salir del recorte / deseleccionar</td>
            </tr>
          </tbody>
        </table>
        <button id="helpWelcome">Ver presentación inicial</button>
        <button id="helpClose">Cerrar</button>
      </dialog>

      <dialog id="welcomeDlg" className="welcomeDlg">
        <div className="welcomeCard">
          <div className="welcomeLogo">
            Kwik<span>edit</span>
          </div>
          <p className="welcomeTag">
            El editor de imágenes rápido y sencillo: lienzo, capas, textos y formas, directo en tu
            navegador.
          </p>
          <ul className="welcomeList">
            <li>
              <b>Gratis y sin registro</b> — abres la página y ya estás editando
            </li>
            <li>
              <b>PWA instalable</b> — instálala en tu PC y úsala sin conexión
            </li>
            <li>
              <b>Lienzo por capas</b> — sube imágenes, ordénalas, ocúltalas o bloquéalas
            </li>
            <li>
              <b>Recorta, gira, voltea y redimensiona</b> cualquier elemento
            </li>
            <li>
              <b>Textos y formas</b> — rectángulos, círculos, triángulos, líneas y estrellas
            </li>
            <li>
              <b>Exporta PNG o JPG</b> — con fondo transparente si lo necesitas
            </li>
            <li>
              <b>Tus diseños se guardan solos</b> en tu navegador, sin cuentas
            </li>
          </ul>
          <div className="welcomeBtns">
            <button id="welcomeInstall" style={{ display: "none" }}>
              Instalar app
            </button>
            <button
              id="welcomeClose"
              style={{ background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" }}
            >
              Empezar a editar
            </button>
          </div>
          <p className="welcomeNote">Sin registro · Tus archivos nunca salen de tu equipo</p>
        </div>
      </dialog>
    </div>
  );
}
