// pngdec.mjs - zero-dependency PNG decoder (8/16-bit gray, gray+alpha, RGB, RGBA, indexed)
// + automatic OS fallback (Windows PowerShell System.Drawing / macOS sips / ffmpeg) for JPEG/BMP/WebP/interlaced.
import { inflateSync } from 'node:zlib';
import { readFileSync, unlinkSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export function isPngBuffer(buf) {
  return buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a;
}

export function decodePngBuffer(buf) {
  if (!isPngBuffer(buf)) throw new Error('Not a PNG buffer');
  let off = 8;
  let width = 0, height = 0, depth = 0, ctype = 0, interlace = 0;
  let palette = null, trns = null;
  const idat = [];

  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      ctype = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }

  if (interlace) throw new Error('Interlaced PNG requires fallback');
  if (depth !== 8 && depth !== 16) throw new Error(`Unsupported PNG bit depth ${depth}`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!ch) throw new Error(`Unsupported PNG color type ${ctype}`);

  const bpc = depth === 16 ? 2 : 1;
  const bpp = ch * bpc;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(stride * height);
  let prev = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const f = raw[rowStart];
    const src = raw.subarray(rowStart + 1, rowStart + 1 + stride);
    const cur = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      cur[x] = v & 255;
    }
    prev = cur;
  }

  const out = new Uint8Array(width * height * 4);
  const trnsGray = (ctype === 0 && trns && trns.length >= 2) ? trns[bpc === 2 ? 0 : 1] : -1;
  const trnsRgb = (ctype === 2 && trns && trns.length >= 6)
    ? [trns[bpc === 2 ? 0 : 1], trns[bpc === 2 ? 2 : 3], trns[bpc === 2 ? 4 : 5]]
    : null;

  for (let i = 0, n = width * height; i < n; i++) {
    const o = i * 4;
    const s = i * bpp;
    if (ctype === 6) {
      out[o] = px[s];
      out[o + 1] = px[s + bpc];
      out[o + 2] = px[s + 2 * bpc];
      out[o + 3] = px[s + 3 * bpc];
    } else if (ctype === 2) {
      const r = px[s], g = px[s + bpc], b = px[s + 2 * bpc];
      out[o] = r; out[o + 1] = g; out[o + 2] = b;
      out[o + 3] = (trnsRgb && r === trnsRgb[0] && g === trnsRgb[1] && b === trnsRgb[2]) ? 0 : 255;
    } else if (ctype === 3) {
      const k = px[s];
      out[o] = palette[k * 3];
      out[o + 1] = palette[k * 3 + 1];
      out[o + 2] = palette[k * 3 + 2];
      out[o + 3] = (trns && k < trns.length) ? trns[k] : 255;
    } else if (ctype === 4) {
      out[o] = out[o + 1] = out[o + 2] = px[s];
      out[o + 3] = px[s + bpc];
    } else {
      const g = px[s];
      out[o] = out[o + 1] = out[o + 2] = g;
      out[o + 3] = (trnsGray >= 0 && g === trnsGray) ? 0 : 255;
    }
  }
  return { width, height, data: out };
}

function convertToPngViaOs(filePath) {
  const tmpPng = join(tmpdir(), `game-art-${randomBytes(6).toString('hex')}.png`);
  try {
    if (process.platform === 'win32') {
      const ps = [
        'Add-Type -AssemblyName System.Drawing;',
        `$src = [System.Drawing.Image]::FromFile($args[0]);`,
        `$bmp = New-Object System.Drawing.Bitmap($src.Width, $src.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb);`,
        `$g = [System.Drawing.Graphics]::FromImage($bmp);`,
        `$g.DrawImage($src, 0, 0, $src.Width, $src.Height);`,
        `$bmp.Save($args[1], [System.Drawing.Imaging.ImageFormat]::Png);`,
        `$g.Dispose(); $bmp.Dispose(); $src.Dispose();`,
      ].join(' ');
      execFileSync('powershell', ['-NoProfile', '-Command', `& { ${ps} } "${filePath.replace(/"/g, '""')}" "${tmpPng.replace(/"/g, '""')}"`], {
        stdio: 'pipe',
        timeout: 20000,
      });
    } else if (process.platform === 'darwin') {
      execFileSync('sips', ['-s', 'format', 'png', filePath, '--out', tmpPng], { stdio: 'pipe', timeout: 20000 });
    } else {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', filePath, tmpPng], { stdio: 'pipe', timeout: 20000 });
    }
    const buf = readFileSync(tmpPng);
    return decodePngBuffer(buf);
  } finally {
    if (existsSync(tmpPng)) {
      try { unlinkSync(tmpPng); } catch {}
    }
  }
}

export function loadImage(filePath) {
  const buf = readFileSync(filePath);
  if (isPngBuffer(buf)) {
    try {
      return decodePngBuffer(buf);
    } catch {
      return convertToPngViaOs(filePath);
    }
  }
  return convertToPngViaOs(filePath);
}

export function probeOsImageDecoder() {
  if (process.platform === 'win32') {
    try {
      execFileSync('powershell', ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Drawing; Write-Output OK'], {
        stdio: 'pipe',
        timeout: 8000,
      });
      return { available: true, backend: 'Windows PowerShell System.Drawing (JPEG/BMP/PNG)' };
    } catch {
      return { available: false, backend: 'none' };
    }
  }
  return { available: true, backend: process.platform === 'darwin' ? 'sips' : 'ffmpeg' };
}
