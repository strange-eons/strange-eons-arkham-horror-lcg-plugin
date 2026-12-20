const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const resources = path.join(__dirname, '../ArkhamHorrorLCG/ArkhamHorrorLCG/resources/ArkhamHorrorLCG');
const diy = path.join(resources, 'diy');

function guidePage(bleed) {
    let result;
    const name = 'guide/GuidePage.js';
    const modules = {
        'core/PluginInfo': { locale: () => 'en' },
        'faces/FaceUtils': { bleedPixels: () => bleed },
        'legacy/ImageFilters': {},
        'se/common': { Region: function (x, y, width, height) { Object.assign(this, { x, y, width, height }); } },
        'se/imageutils': {
            ImageUtils: {
                get: key => ({ key, getWidth: () => 1161, getHeight: () => 1161 }),
                mirror: image => ({ mirrored: image }),
            },
        },
        'se/java': { type: () => function () {} },
        'se/strings': { gstring: key => key },
    };
    vm.runInNewContext(fs.readFileSync(path.join(diy, name), 'utf8'), {
        define(deps, factory) { result = factory(...deps.map(dep => modules[dep])); },
    }, { filename: path.join(diy, name) });
    return result;
}

// paints a Guide75 page of the given type and returns where its template went
function paintTemplate(bleed, values) {
    const painted = [];
    const card = {
        type: () => 'Guide75',
        get: key => values[key],
        key: (_, name) => 'AHLCG-Guide75-' + name,
    };
    const settings = {
        get: key => ({ 'AHLCG-Guide75Empty-template': 'empty', 'AHLCG-Guide75Title-template': 'title' })[key] ?? null,
        getRegion: key => ({ key }),
    };
    const sheet = {
        getSheetIndex: () => 0,
        isHighResolutionRendering: () => false,
        paintImage: (g, image, region) => painted.push({ ...region, x: region.x + 0, y: region.y + 0 }),
    };
    const label = { drawAsSingleLine() {} };
    guidePage(bleed).paintTemplate(card, {}, { settings }, sheet, label);
    return painted[0];
}

test('a guide template with bleed is painted from the bleed edge, as large as its image', () => {
    assert.deepEqual(paintTemplate(18, { PageType: 'Empty', Page: '1' }), { x: -18, y: -18, width: 1161, height: 1161 });
    assert.deepEqual(paintTemplate(18, { PageType: 'Title' }), { x: -18, y: -18, width: 1161, height: 1161 });
});

test('a guide template without bleed is painted at the trim edge', () => {
    assert.deepEqual(paintTemplate(0, { PageType: 'Empty', Page: '2' }), { x: 0, y: 0, width: 1161, height: 1161 });
});

test('the square guide declares its bleed under its front template key', () => {
    const settings = fs.readFileSync(path.join(resources, 'settings/AHLCG-Guide75.settings'), 'utf8');
    assert.match(settings, /^AHLCG-Guide75-Default-bleed-margin = 8\.64$/m);
});
