const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const zlib = require('node:zlib');

const icons = path.join(__dirname, '../ArkhamHorrorLCG/ArkhamHorrorLCG/resources/ArkhamHorrorLCG/icons');

// decodes an 8-bit RGBA, non-interlaced PNG
function readPng(file) {
    const data = fs.readFileSync(file);
    let width, height;
    const idat = [];
    for (let at = 8; at < data.length;) {
        const length = data.readUInt32BE(at);
        const type = data.toString('latin1', at + 4, at + 8);
        const body = data.subarray(at + 8, at + 8 + length);
        if (type === 'IHDR') {
            width = body.readUInt32BE(0);
            height = body.readUInt32BE(4);
            assert.equal(body[8], 8);
            assert.equal(body[9], 6);
        } else if (type === 'IDAT') idat.push(body);
        at += length + 12;
    }
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = width * 4;
    const pixels = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        for (let x = 0; x < stride; x++) {
            const a = x >= 4 ? pixels[y * stride + x - 4] : 0;
            const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
            const c = x >= 4 && y > 0 ? pixels[(y - 1) * stride + x - 4] : 0;
            const p = a + b - c;
            const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
            const predictor = [0, a, b, Math.floor((a + b) / 2), pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
            pixels[y * stride + x] = (line[x] + predictor) & 0xff;
        }
    }
    return { width, height, pixels };
}

// the disc's mean brightness and the crescent's center, from 0 (left) to 1
function moon(name) {
    const { width, height, pixels } = readPng(path.join(icons, `AHLCG-Loc${name}.png`));
    let disc = 0, discCount = 0, crescentX = 0, crescentCount = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const [r, g, b, alpha] = pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4);
            if (alpha < 250) continue;
            const brightness = (r + g + b) / 3;
            if (brightness > 160) {
                crescentX += x;
                crescentCount++;
            } else if (brightness > 40) {
                disc += brightness;
                discCount++;
            }
        }
    }
    return { disc: disc / discCount, crescent: crescentX / crescentCount / width };
}

test('Moon is the lighter disc, its crescent opening right; Moon Alt the darker, opening left', () => {
    const plain = moon('Moon');
    const alt = moon('MoonAlt');
    assert.ok(plain.disc > alt.disc, `Moon ${plain.disc} vs Moon Alt ${alt.disc}`);
    assert.ok(plain.crescent < 0.5, `Moon crescent at ${plain.crescent}`);
    assert.ok(alt.crescent > 0.5, `Moon Alt crescent at ${alt.crescent}`);
});
