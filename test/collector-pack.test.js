const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const diy = path.join(__dirname, '../ArkhamHorrorLCG/ArkhamHorrorLCG/resources/ArkhamHorrorLCG/diy');

function collectorInfo() {
    let result;
    const name = 'faces/CollectorInfo.js';
    const types = {
        'resources.StrangeImage': { get: () => ({ toBufferedImage: () => ({}) }) },
    };
    const modules = {
        'faces/FaceUtils': {
            plugin: () => ({ collectionFontOffset: '0' }),
            bleedPixels: () => 0,
        },
        'se/imageutils': {},
        'se/strings': {},
        'se/java': { type: name => types[name] || {} },
    };
    vm.runInNewContext(fs.readFileSync(path.join(diy, name), 'utf8'), {
        define(deps, factory) { result = factory(...deps.map(dep => modules[dep])); },
    }, { filename: path.join(diy, name) });
    return result;
}

const REGIONS = {
    CollectionNumber: { x: 282, width: 29 },
    CollectionIcon: { x: 268, width: 13 },
    EncounterNumber: { x: 218, width: 37 },
    Copyright: { x: 69, width: 86 },
};

// paints the collector line and returns where each part was drawn
function paint(values, { pack = true, widths = {} } = {}) {
    const drawn = {};
    const settings = { get: (key, fallback) => values[key] ?? fallback ?? null };
    const face = {
        packCollector: pack,
        collectorRegion: (_, part) => ({ ...REGIONS[part], y: 490, height: 10 }),
    };
    const box = part => ({
        drawAsSingleLine(g, region) {
            drawn[part] = region;
            return widths[part] ?? 0;
        },
    });
    const sheet = {
        getSheetIndex: () => 0,
        getTemplateWidth: () => 375,
        isPrototypeRenderingModeEnabled: () => false,
        paintImage(g, image, region) { drawn.CollectionIcon = region; },
    };
    const g = { getTransform: () => ({ getScaleX: () => 1 }) };
    const boxes = {
        collectionNumber: box('CollectionNumber'),
        encounterNumber: box('EncounterNumber'),
        copyright: box('Copyright'),
    };
    collectorInfo().paint(g, { settings }, sheet, face, boxes, { suffix: true }, false);
    return drawn;
}

const CARD = {
    Collection: 'CoreSet',
    CollectionNumber: '1',
    EncounterNumber: '3',
    EncounterTotal: '4',
};

test('a packing face sets the icon and encounter number against a narrow collection number', () => {
    const drawn = paint(CARD, { widths: { CollectionNumber: 8 } });
    assert.equal(drawn.CollectionIcon.x, 311 - 8 - 3 - 13);
    assert.equal(drawn.EncounterNumber.x + drawn.EncounterNumber.width, drawn.CollectionIcon.x - 11);
});

test('a face that does not pack keeps the icon and encounter number in their regions', () => {
    const drawn = paint(CARD, { pack: false, widths: { CollectionNumber: 8 } });
    assert.equal(drawn.CollectionIcon.x, 268);
    assert.equal(drawn.EncounterNumber.x, 218);
});

test('a face that does not pack still moves the icon left of a wide number', () => {
    const drawn = paint(CARD, { pack: false, widths: { CollectionNumber: 40 } });
    assert.equal(drawn.CollectionIcon.x, 311 - 40 - 3 - 13);
});

test('a packing face without a collection number keeps the regions', () => {
    const drawn = paint({ ...CARD, CollectionNumber: '' });
    assert.equal(drawn.CollectionIcon.x, 268);
    assert.equal(drawn.EncounterNumber.x, 218);
});

test('a packing face with the collection number hidden keeps the encounter number region', () => {
    const drawn = paint({ ...CARD, ShowCollectionNumberFront: '0' }, { widths: { CollectionNumber: 8 } });
    assert.equal(drawn.CollectionIcon, undefined);
    assert.equal(drawn.EncounterNumber.x, 218);
});
