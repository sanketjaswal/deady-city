// Renders the Dead City brand files into public/ using headless Chrome or Edge.
//   node scripts/brand/build.mjs
// Writes: favicon.svg, logo.svg, icons/icon-192.png, icons/icon-512.png,
//         icons/maskable-512.png, icons/apple-touch-icon.png, icons/favicon-32.png, og-image.png
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { iconSvg, faviconSvg, ogSvg } from './art.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
fs.mkdirSync(path.join(pub, 'icons'), { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-brand-'));

const browser = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => p && fs.existsSync(p));
if (!browser) throw new Error('No Chrome/Edge found (set CHROME=path)');

fs.writeFileSync(path.join(pub, 'favicon.svg'), faviconSvg());
fs.writeFileSync(path.join(pub, 'logo.svg'), iconSvg({ radius: 112 }));

function shot(name, w, h, body, transparent = false) {
  const html = path.join(tmp, name.replace(/[/]/g, '_') + '.html');
  fs.writeFileSync(html, `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Creepster&family=Rajdhani:wght@600;700&display=block" rel="stylesheet">
<style>html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:${transparent ? 'transparent' : '#030204'}}svg{display:block;width:${w}px;height:${h}px}</style>
</head><body>${body}</body></html>`);
  const out = path.join(pub, name);
  execFileSync(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    `--window-size=${w},${h}`, '--virtual-time-budget=6000',
    ...(transparent ? ['--default-background-color=00000000'] : []),
    `--screenshot=${out}`, 'file:///' + html.replace(/\\/g, '/'),
  ], { stdio: 'ignore' });
  console.log('wrote', name, fs.statSync(out).size, 'bytes');
}

shot('icons/icon-512.png', 512, 512, iconSvg({ radius: 112 }), true);
shot('icons/icon-192.png', 192, 192, iconSvg({ radius: 42 }).replace('width="512" height="512"', 'width="192" height="192"'), true);
shot('icons/maskable-512.png', 512, 512, iconSvg({ pad: 0.1 }));
shot('icons/apple-touch-icon.png', 180, 180, iconSvg().replace('width="512" height="512"', 'width="180" height="180"'));
shot('icons/favicon-32.png', 32, 32, faviconSvg(), true);

const og = `${ogSvg()}
<style>
  .t{position:absolute;top:150px;font-family:Creepster,Impact,fantasy;font-size:156px;line-height:1;letter-spacing:4px}
  .d{right:782px;color:#e0162e;text-shadow:0 0 30px rgba(224,22,46,.7),0 6px 0 #2a0006}
  .c{left:782px;color:#ece2cc;text-shadow:0 0 26px rgba(255,60,60,.45),0 6px 0 #000}
  .s{position:absolute;left:0;right:0;bottom:34px;text-align:center;font-family:Rajdhani,Arial,sans-serif;font-weight:700;font-size:30px;letter-spacing:7px;color:#ece2cc;text-shadow:0 2px 0 #000,0 0 18px #000}
  .s b{color:#ff3a4a}
</style>
<div class="t d">DEAD</div><div class="t c">CITY</div>
<div class="s">ZOMBIE SURVIVAL SHOOTER <b>·</b> HOW LONG CAN YOU LAST?</div>`;
shot('og-image.png', 1200, 630, `<div style="position:relative;width:1200px;height:630px">${og}</div>`);
fs.rmSync(tmp, { recursive: true, force: true });

// WhatsApp wants a small share image: convert it to JPEG (Windows: built-in System.Drawing)
if (process.platform === 'win32') {
  const png = path.join(pub, 'og-image.png');
  const jpg = path.join(pub, 'og-image.jpg');
  execFileSync('powershell', ['-NoProfile', '-Command',
    `Add-Type -AssemblyName System.Drawing; $i=[System.Drawing.Image]::FromFile('${png}'); $e=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'}; $p=New-Object System.Drawing.Imaging.EncoderParameters 1; $p.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality),88L; $i.Save('${jpg}',$e,$p); $i.Dispose()`]);
  fs.rmSync(png);
  console.log('wrote og-image.jpg', fs.statSync(jpg).size, 'bytes');
} else console.log('convert public/og-image.png to public/og-image.jpg (quality ~88) before deploying');
