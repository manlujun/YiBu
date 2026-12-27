'use strict';

/* 生成应用图标与托盘图标（纯 Node 实现 PNG 编码，不依赖第三方库） */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.resolve(__dirname, '..', 'assets');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function sdRoundedRect(px, py, hw, hh, r) {
  const qx = Math.abs(px) - (hw - r);
  const qy = Math.abs(py) - (hh - r);
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function sample(u, v) {
  // 圆角矩形底
  const dRect = sdRoundedRect(u - 0.5, v - 0.5, 0.5, 0.5, 0.235);
  if (dRect > 0) return null;
  // 渐变底色
  const t = Math.max(0, Math.min(1, (u + v) / 2));
  let r = Math.round(34 + (13 - 34) * t);
  let g = Math.round(198 + (132 - 198) * t);
  let b = Math.round(128 + (86 - 128) * t);
  // 顶部柔光
  const glow = Math.max(0, 1 - v * 2.4) * 0.14;
  r = Math.round(r + (255 - r) * glow);
  g = Math.round(g + (255 - g) * glow);
  b = Math.round(b + (255 - b) * glow);
  // 对勾
  const ax = 0.27; const ay = 0.53; const bx = 0.43; const by = 0.69; const cx = 0.75; const cy = 0.335;
  const halfW = 0.052;
  const d1 = distToSegment(u, v, ax, ay, bx, by);
  const d2 = distToSegment(u, v, bx, by, cx, cy);
  const d = Math.min(d1, d2);
  if (d < halfW) {
    r = 255; g = 255; b = 255;
  } else if (d < halfW + 0.012) {
    const k = (d - halfW) / 0.012;
    r = Math.round(r + (255 - r) * (1 - k));
    g = Math.round(g + (255 - g) * (1 - k));
    b = Math.round(b + (255 - b) * (1 - k));
  }
  // 圆角矩形边缘抗锯齿
  const edge = Math.max(0, Math.min(1, -dRect * 0 + 0.0));
  void edge;
  return [r, g, b];
}

function renderIcon(size) {
  const SS = 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sr = 0; let sg = 0; let sb = 0; let sa = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const u = (x + (sx + 0.5) / SS) / size;
          const v = (y + (sy + 0.5) / SS) / size;
          // 基于距离场判断圆角矩形内部，并在边界做 1 个子像素宽度平滑
          const dRect = sdRoundedRect(u - 0.5, v - 0.5, 0.5, 0.5, 0.235) * size;
          const cov = Math.max(0, Math.min(1, 0.5 - dRect / (size * 0.10) + 0.35));
          const color = sample(u, v);
          if (color) {
            sr += color[0]; sg += color[1]; sb += color[2]; sa += 1;
          }
        }
      }
      const n = SS * SS;
      const idx = (y * size + x) * 4;
      if (sa > 0) {
        const cover = sa / n;
        rgba[idx] = Math.round(sr / sa);
        rgba[idx + 1] = Math.round(sg / sa);
        rgba[idx + 2] = Math.round(sb / sa);
        rgba[idx + 3] = Math.round(cover * 255);
      } else {
        rgba[idx] = 0; rgba[idx + 1] = 0; rgba[idx + 2] = 0; rgba[idx + 3] = 0;
      }
    }
  }
  return encodePng(size, size, rgba);
}

function renderTray(size) {
  // 托盘图标使用更粗的对勾，保证小尺寸可辨认
  const SS = 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sr = 0; let sg = 0; let sb = 0; let sa = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const u = (x + (sx + 0.5) / SS) / size;
          const v = (y + (sy + 0.5) / SS) / size;
          const dRect = sdRoundedRect(u - 0.5, v - 0.5, 0.46, 0.46, 0.22) * size;
          if (dRect > 1) continue;
          let r = 22; let g = 158; let b = 107;
          const halfW = 0.075;
          const d = Math.min(
            distToSegment(u, v, 0.24, 0.52, 0.42, 0.70),
            distToSegment(u, v, 0.42, 0.70, 0.77, 0.31)
          );
          if (d < halfW) { r = 255; g = 255; b = 255; }
          sr += r; sg += g; sb += b; sa += 1;
        }
      }
      const idx = (y * size + x) * 4;
      if (sa > 0) {
        const n = SS * SS;
        rgba[idx] = Math.round(sr / sa);
        rgba[idx + 1] = Math.round(sg / sa);
        rgba[idx + 2] = Math.round(sb / sa);
        rgba[idx + 3] = Math.round((sa / n) * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), renderIcon(256));
  fs.writeFileSync(path.join(OUT_DIR, 'icon-64.png'), renderIcon(64));
  fs.writeFileSync(path.join(OUT_DIR, 'icon-32.png'), renderIcon(32));
  fs.writeFileSync(path.join(OUT_DIR, 'icon-16.png'), renderIcon(16));
  fs.writeFileSync(path.join(OUT_DIR, 'tray.png'), renderTray(32));
  fs.writeFileSync(path.join(OUT_DIR, 'tray-16.png'), renderTray(16));
  console.log('图标已生成到', OUT_DIR);
}

main();
