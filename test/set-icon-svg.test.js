const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const diy = path.join(__dirname, '../ArkhamHorrorLCG/ArkhamHorrorLCG/resources/ArkhamHorrorLCG/diy');
function load(name, modules, globals = {}) {
    let result;
    vm.runInNewContext(fs.readFileSync(path.join(diy, name), 'utf8'), {
        ...globals,
        define(deps, factory) { result = factory(...deps.map(name => modules[name])); },
    }, { filename: path.join(diy, name) });
    return result;
}

// --- built-in set icons painted from SVG -----------------------------------

function strangeImages(calls) {
    return {
        get(id) {
            return {
                paint(g, region, fit) { calls.push(['paint', id, region.name, fit]); },
                toBufferedImage(w, h, fit) { calls.push(['bitmap', id, w, h, fit]); return { bitmap: id, w, h, getWidth: () => w, getHeight: () => h }; },
            };
        },
    };
}

function collectorInfo(calls) {
    const types = {
        'java.awt.AlphaComposite': { DstOut: 'dstOut' },
        'java.awt.RenderingHints': {},
        'java.awt.Color': { BLACK: 'black' },
        'java.awt.geom.Ellipse2D$Double': function (...shape) {
            this.ellipse = shape;
        },
        'java.awt.geom.AffineTransform': {
            getTranslateInstance: (x, y) => ({ x, y, scale(sx, sy) { Object.assign(this, { sx, sy }); } }),
        },
        'ca.cgjennings.graphics.filters.InversionFilter': function () {
            this.filter = image => ({ inverted: image });
        },
        'resources.StrangeImage': strangeImages(calls),
    };
    const imageutils = {
        ImageUtils: {
            get: key => ({ image: key, getWidth: () => 36, getHeight: () => 33 }),
            create: (w, h) => {
                const image = { w, h, drawn: [], filled: [], getWidth: () => w, getHeight: () => h };
                image.createGraphics = () => ({
                    setRenderingHint() {},
                    setPaint(paint) { image.filled.push(paint); },
                    fill(shape) { image.filled.push(shape.ellipse); },
                    setComposite(composite) { image.drawn.push(composite); },
                    dispose() {},
                    drawImage(src, ...rest) { image.drawn.push([src, ...rest.slice(0, 4)]); },
                    translate(x, y) { image.drawn.push(['translate', x, y]); },
                    scale(x, y) { image.drawn.push(['scale', x, y]); },
                });
                return image;
            },
        },
    };
    return load('faces/CollectorInfo.js', {
        'faces/FaceUtils': { plugin: () => ({ collectionFontOffset: '0' }) },
        'se/imageutils': imageutils,
        'se/strings': {},
        'se/java': { type: name => types[name] },
    });
}

function settings(values) {
    return { get: (key, fallback) => values[key] ?? fallback ?? null, setRegion() {} };
}

function face(extra = {}) {
    return {
        collectorRegion: (_, name) => ({ name, x: 10, y: 20, width: 13, height: 13 }),
        ...extra,
    };
}

function graphics(scale = 1) {
    return {
        getTransform: () => ({ getScaleX: () => scale }),
        drawImage() {},
    };
}

test('a built-in encounter icon paints its SVG fit to the region', () => {
    const calls = [];
    collectorInfo(calls).paintEncounterIcon(
        graphics(), { settings: settings({ Encounter: 'TheGathering' }) }, {}, face(), { encounter: null }
    );
    assert.deepEqual(calls, [['paint', 'res://ArkhamHorrorLCG/icons/AHLCG-TheGathering.svg', 'EncounterIcon', true]]);
});

test('a return-to icon paints its own SVG in the return region', () => {
    const calls = [];
    collectorInfo(calls).paintEncounterIcon(
        graphics(), { settings: settings({ Encounter: 'ReturnToTheGathering' }) }, {}, face(), { encounter: null }
    );
    assert.deepEqual(calls, [
        ['paint', 'res://ArkhamHorrorLCG/icons/AHLCG-ReturnToTheGathering.svg', 'ReturnEncounterIcon', true],
    ]);
});

// a face whose return disc and own icon regions differ, as on a treachery
function fillFace(extra = {}) {
    const regions = {
        ReturnEncounterIcon: { x: 10, y: 20, width: 36, height: 33 },
        EncounterIcon: { x: 17.5, y: 25, width: 21, height: 21 },
    };
    return face({ fillReturnEncounterIcon: true, collectorRegion: (_, name) => ({ name, ...regions[name] }), ...extra });
}

test('a filled return-to disc is drawn at device pixels, cut to the region', () => {
    const drawn = [];
    const g = { getTransform: () => ({ getScaleX: () => 2 }), drawImage: (image, t) => drawn.push([image, t]) };
    collectorInfo([]).paintEncounterIcon(
        g, { settings: settings({ Encounter: 'ReturnToTheGathering' }) }, {}, fillFace(), { encounter: null }
    );
    const [[image, t]] = drawn;
    assert.deepEqual([image.w, image.h], [72, 66]);
    assert.deepEqual(image.filled, ['black', [0, 0, 72, 72]]);
    assert.deepEqual([t.x, t.y, t.sx, t.sy], [10, 20, 0.5, 0.5]);
});

test('a filled return-to disc cuts out the returned set icon where the face draws its own', () => {
    const calls = [];
    const drawn = [];
    const g = { getTransform: () => ({ getScaleX: () => 2 }), drawImage: image => drawn.push(image) };
    collectorInfo(calls).paintEncounterIcon(
        g,
        { settings: settings({ Encounter: 'ReturnToExtracurricularActivities' }) },
        {},
        fillFace(),
        { encounter: null }
    );
    const id = 'res://ArkhamHorrorLCG/icons/AHLCG-ExtracurricularActivity.svg';
    assert.deepEqual(calls, [['bitmap', id, 42, 42, true]]);
    const [composite, [icon, t]] = drawn[0].drawn;
    assert.equal(composite, 'dstOut');
    assert.equal(icon.bitmap, id);
    assert.deepEqual([t.x, t.y, t.sx, t.sy], [15, 10, 1, 1]);
});

test('a custom return-to icon is cut out as placed in its portrait, at the face\'s own clip, unclipped across the disc', () => {
    const drawn = [];
    const g = { getTransform: () => ({ getScaleX: () => 2 }), drawImage: image => drawn.push(image) };
    const portraitClip = { x: 100, y: 100, width: 28, height: 28, getWidth: () => 28, getHeight: () => 28 };
    const card = {
        settings: {
            ...settings({ Encounter: 'ReturnToTheGathering', EncounterType: '-1' }),
            getRegion: key => (key === 'AHLCG-TestFace-Encounter-portrait-clip-region' ? portraitClip : null),
        },
    };
    const portrait = {
        getBaseKey: () => 'AHLCG-TestFace-Encounter',
        paint: (ig, target) => assert.equal(target, 'target'),
    };
    const own = { x: 16, y: 24, width: 24, height: 24 };
    const sheet = { getSheetIndex: () => 0, getRenderTarget: () => 'target' };
    collectorInfo([]).paintEncounterIcon(g, card, sheet, fillFace({ encounterClip: () => own }), { encounter: portrait });
    const [, [icon, t]] = drawn[0].drawn;
    assert.deepEqual([icon.w, icon.h], [72, 66]);
    assert.deepEqual(icon.drawn, [['translate', 12, 8], ['scale', 48 / 28, 48 / 28], ['translate', -100, -100]]);
    assert.deepEqual([t.x, t.y, t.sx, t.sy], [0, 0, 1, 1]);
});

test('a built-in collection icon is a bitmap at the pixels the region is drawn with', () => {
    const calls = [];
    const painted = [];
    const sheet = { getSheetIndex: () => 0, paintImage: (g, image, region) => painted.push([image, region.name]) };
    collectorInfo(calls).paintCollectionIcon(
        graphics(4), { settings: settings({ Collection: 'CoreSet' }) }, sheet, face({ invertCollectionIcon: true }), {}
    );
    const id = 'res://ArkhamHorrorLCG/icons/AHLCG-CoreSet.svg';
    assert.deepEqual(calls, [['bitmap', id, 52, 52, true]]);
    assert.deepEqual(JSON.parse(JSON.stringify(painted)), [[{ inverted: { bitmap: id, w: 52, h: 52 } }, 'CollectionIcon']]);
});

test('a collection icon is never rasterized below the region size', () => {
    const calls = [];
    const sheet = { getSheetIndex: () => 0, paintImage() {} };
    collectorInfo(calls).paintCollectionIcon(
        graphics(0.5), { settings: settings({ Collection: 'CoreSet' }) }, sheet, face(), {}
    );
    assert.deepEqual(calls.map(c => c.slice(2)), [[13, 13, true]]);
});

test('a custom collection icon is fit whole and centered at the drawn pixels', () => {
    const painted = [];
    const sheet = { getSheetIndex: () => 0, paintImage: (g, image, region) => painted.push([image, region.name]) };
    const tall = { getWidth: () => 10, getHeight: () => 20 };
    collectorInfo([]).paintCollectionIcon(
        graphics(4), { settings: settings({ CollectionType: '-1' }) }, sheet, face(), { collection: { getImage: () => tall } }
    );
    const [image, region] = painted[0];
    assert.equal(region, 'CollectionIcon');
    assert.deepEqual([image.w, image.h], [52, 52]);
    assert.deepEqual(image.drawn.map(d => d.slice(1)), [[13, 0, 26, 52]]);
});

// Paints a custom encounter icon saved in a 28 unit clip on the back of a
// face whose own clip is ownClip; returns the graphics operations.
function paintCustom(ownClip) {
    const ops = [];
    const g = {
        getTransform: () => 'saved',
        setTransform: t => ops.push(['set', t]),
        translate: (x, y) => ops.push(['translate', x, y]),
        scale: (x, y) => ops.push(['scale', x, y]),
    };
    const clip = { x: 100, y: 100, width: 28, height: 28, getWidth: () => 28, getHeight: () => 28 };
    const card = {
        settings: {
            get: (key, fallback) => ({ Encounter: 'CustomEncounterSet', EncounterType: '-1' })[key] ?? fallback,
            getRegion: key => (key === 'AHLCG-TestFace-Encounter-portrait-clip-region' ? clip : null),
            setRegion() { throw new Error('settings written while painting'); },
        },
    };
    const portrait = { getBaseKey: () => 'AHLCG-TestFace-Encounter', paint: () => ops.push(['paint']) };
    const face = {
        collectorRegion: () => { throw new Error('icon region read for a custom icon'); },
        encounterClip: (diy, i) => (diy === card && i === 1 ? ownClip : undefined),
    };
    collectorInfo([]).paintEncounterIcon(
        g, card, { getRenderTarget: () => 'target', getSheetIndex: () => 1 }, face, { encounter: portrait }
    );
    return ops;
}

test('a custom encounter icon is drawn from its clip to the painted side\'s own clip, without writing settings', () => {
    assert.deepEqual(paintCustom({ x: 10, y: 20, width: 24, height: 24 }), [
        ['translate', 10, 20],
        ['scale', 24 / 28, 24 / 28],
        ['translate', -100, -100],
        ['paint'],
        ['set', 'saved'],
    ]);
});

test('a face without its own encounter clip draws the icon in the portrait\'s clip', () => {
    assert.deepEqual(paintCustom(null).slice(0, 3), [['translate', 100, 100], ['scale', 1, 1], ['translate', -100, -100]]);
});

// --- set icon portraits fit whole ------------------------------------------

function recordingPortrait(key, minimum = false) {
    const p = {
        key,
        minimum,
        fired: 0,
        getBaseKey: () => key,
        getScaleUsesMinimum: () => p.minimum,
        setScaleUsesMinimum(value) { p.minimum = value; p.fired++; },
        installDefault() { p.installedMinimum = p.minimum; },
        clipping: true,
        clipSets: 0,
        getClipping: () => p.clipping,
        setClipping(value) { p.clipping = value; p.clipSets++; },
    };
    return p;
}

function faceHandler(extra = {}, modules = {}) {
    function DefaultPortrait(a, b) {
        const key = typeof a === 'string' ? a : b;
        return recordingPortrait(key, typeof a === 'string' ? b.minimum : false);
    }
    const types = { 'ca.cgjennings.apps.arkham.component.DefaultPortrait': DefaultPortrait, ...extra };
    return load('handlers/FaceHandler.js', {
        'core/ProjectDefaults': {}, 'handlers/CardVersion': {}, 'handlers/Collector': {},
        'handlers/TemplateReplacement': {}, 'faces/FaceUtils': {}, 'se/diy': {}, 'se/imageutils': {},
        'se/strings': {}, 'se/ui': {}, 'ui/Bindings': {}, 'require': () => ({}),
        'se/java': { type: name => types[name] || function () {} },
        ...modules,
    });
}

// a face that draws the encounter set, or not, under template
function encounterFace(template, usesEncounter = true) {
    return { usesEncounter, encounterKey: i => template + (i === 0 ? '' : '-Back') + '-Encounter' };
}

function handlerOf(FaceHandler, front, back) {
    const handler = Object.create(FaceHandler.prototype);
    handler.faces = [front, back];
    return handler;
}

test('the encounter portrait key is the front face\'s, or the back\'s when the front draws no encounter set', () => {
    const FaceHandler = faceHandler();
    const both = handlerOf(FaceHandler, encounterFace('Front'), encounterFace('Back'));
    assert.equal(both.encounterKey(), 'Front-Encounter');
    assert.equal(both.kindKey('Encounter'), 'Front-Encounter');
    assert.equal(both.kindKey('Collection'), 'AHLCG-Face-Collection');
    const back = handlerOf(FaceHandler, encounterFace('Front', false), encounterFace('Back'));
    assert.equal(back.encounterKey(), 'Back-Back-Encounter');
});

test('a new set icon portrait fits its icon whole before its default is set', () => {
    const FaceHandler = faceHandler();
    const portrait = handlerOf(FaceHandler, encounterFace('Front'), null).createPortrait({}, 'Encounter');
    assert.equal(portrait.key, 'Front-Encounter');
    assert.equal(portrait.installedMinimum, true);
});

test('a set icon portrait read from a save fits its icon whole, under the face key', () => {
    const handler = handlerOf(faceHandler(), encounterFace('Front'), null);
    const own = recordingPortrait('Front-Encounter');
    assert.equal(handler.adoptPortrait('Encounter', own), own);
    assert.equal(own.minimum, true);

    for (const key of ['AHLCG-Act-Encounter', 'AHLCG-Face-Encounter']) {
        const adopted = handler.adoptPortrait('Encounter', recordingPortrait(key));
        assert.equal(adopted.key, 'Front-Encounter');
        assert.equal(adopted.minimum, true);
    }
});

test('a portrait that already fits whole is left unmodified', () => {
    const own = recordingPortrait('AHLCG-Face-Collection', true);
    faceHandler().prototype.adoptPortrait('Collection', own);
    assert.equal(own.fired, 0);
});

test('legacy set icon portraits fit whole; art still covers its region', () => {
    const made = {};
    function DefaultPortrait(_, key) {
        this.key = key;
        this.setScaleUsesMinimum = value => { made[key] = value; };
        this.installDefault = () => {};
    }
    const Portraits = load('legacy/Portraits.js', {
        'faces/FaceUtils': {}, 'faces/PortraitArt': {}, 'se/common': {}, 'se/imageutils': {},
        'se/strings': {}, 'se/ui': {},
        'se/java': { type: () => DefaultPortrait },
    });
    const card = {
        portraitTypes: ['Portrait-Front', 'Encounter-Both', 'Collection-Both', 'Portrait1-Front'],
        portraits: [],
        portraitIndex(key) { return this.portraitTypes.findIndex(t => t.startsWith(key + '-')); },
        key: (_, key, part) => 'AHLCG-Test-' + key + (part || ''),
        type: () => 'Test',
    };
    const store = { 'AHLCG-Test-Encounter-portrait-clip-region': '0,0,1,1' };
    Portraits.create(card, { settings: { get: (k, d) => store[k] ?? d ?? null, set(k, v) { store[k] = v; } } });
    assert.deepEqual(made, {
        'AHLCG-Test-Portrait-portrait-template': false,
        'AHLCG-Test-Encounter-portrait-template': true,
        'AHLCG-Test-Collection-portrait-template': true,
        'AHLCG-Test-Portrait1-portrait-template': true,
    });
});

// --- saved icons refit to the current clip ---------------------------------

function region(x, y, width, height) {
    return { x, y, width, height, equals: o => o != null && o.x === x && o.y === y && o.width === width && o.height === height };
}

function placed(scale, panX = 0, panY = 0, size = [100, 200], source = 'icon.svg', key = 'Front-Encounter') {
    const p = {
        key, scale, panX, panY, sets: [], minimum: true,
        getBaseKey: () => p.key,
        getScaleUsesMinimum: () => p.minimum,
        getSource: () => source,
        getImage: () => ({ getWidth: () => size[0], getHeight: () => size[1] }),
        getScale: () => p.scale,
        getPanX: () => p.panX,
        getPanY: () => p.panY,
        setScale(v) { p.scale = v; p.sets.push('scale'); },
        setPanX(v) { p.panX = v; p.sets.push('panX'); },
        setPanY(v) { p.panY = v; p.sets.push('panY'); },
        clipping: true,
        clipSets: 0,
        getClipping: () => p.clipping,
        setClipping(value) { p.clipping = value; p.clipSets++; },
    };
    return p;
}

const OLD = region(171, 58, 34, 34);
const NEW = region(174, 61, 28, 28);

test('an icon an older version placed to cover its clip is fit whole in the new clip', () => {
    const refit = faceHandler().refitEncounter;
    const p = placed(Math.max(34 / 100, 34 / 200));
    refit(p, OLD, NEW, true);
    assert.equal(p.scale, Math.min(28 / 100, 28 / 200));
    assert.deepEqual(p.sets, ['scale']);
});

test('an older cover placement is refit even when the clip is unchanged', () => {
    const p = placed(Math.max(28 / 100, 28 / 200));
    faceHandler().refitEncounter(p, NEW, NEW, true);
    assert.equal(p.scale, 28 / 200);
});

test('an icon still fit to its clip is refit to the new clip', () => {
    const p = placed(Math.min(34 / 100, 34 / 200));
    faceHandler().refitEncounter(p, OLD, NEW, false);
    assert.equal(p.scale, 28 / 200);
    assert.deepEqual(p.sets, ['scale']);
});

test('a current card is never taken for a cover placement', () => {
    const p = placed(Math.max(34 / 100, 34 / 200));
    faceHandler().refitEncounter(p, OLD, NEW, false);
    assert.equal(p.scale, (34 / 100) * (28 / 34));
});

test('an icon placed by hand keeps its place, scaled to the new clip', () => {
    const p = placed(0.5, 6, -3);
    faceHandler().refitEncounter(p, OLD, NEW, true);
    const ratio = 28 / 34;
    assert.equal(p.scale, 0.5 * ratio);
    assert.equal(p.panX, 6 * ratio);
    assert.equal(p.panY, -3 * ratio);
});

test('an icon already in place, or with no image, is left unmodified', () => {
    const refit = faceHandler().refitEncounter;
    const fit = placed(28 / 200);
    refit(fit, NEW, NEW, false);
    refit(fit, null, NEW, false);
    const manual = placed(0.5, 6, -3);
    refit(manual, NEW, NEW, false);
    const empty = placed(1, 0, 0, [1, 1], '');
    refit(empty, OLD, NEW, true);
    refit(fit, OLD, null, true);
    refit(null, OLD, NEW, true);
    assert.deepEqual([fit.sets, manual.sets, empty.sets], [[], [], []]);
});

// a FaceHandler whose adopted portraits keep the original's placement
function movingHandler() {
    function DefaultPortrait(key, original) {
        const p = placed(original.scale, original.panX, original.panY, [100, 200], 'icon.svg', key);
        p.minimum = original.minimum;
        return p;
    }
    return faceHandler({ 'ca.cgjennings.apps.arkham.component.DefaultPortrait': DefaultPortrait });
}

function clipSettings(values) {
    return {
        values,
        getRegion: key => values[key] ?? null,
        reset(key) { delete values[key]; },
    };
}

test('an encounter portrait follows a change of face to its key, refit from the old face clip', () => {
    const handler = handlerOf(movingHandler(), encounterFace('Front'), null);
    const settings = clipSettings({
        'Old-Encounter-portrait-clip-region': OLD,
        'Front-Encounter-portrait-clip-region': NEW,
    });
    const fit = handler.rekeyEncounter({ settings }, placed(34 / 200, 0, 0, [100, 200], 'icon.svg', 'Old-Encounter'));
    assert.equal(fit.key, 'Front-Encounter');
    assert.equal(fit.scale, 28 / 200);

    const hand = handler.rekeyEncounter({ settings }, placed(0.5, 6, -3, [100, 200], 'icon.svg', 'Old-Encounter'));
    assert.deepEqual([hand.scale, hand.panX, hand.panY], [0.5 * 28 / 34, 6 * 28 / 34, -3 * 28 / 34]);
});

test('updateCollector moves the encounter portrait to the new face key, keeps the collection one and makes missing ones', () => {
    const kinds = [];
    const FaceHandler = faceHandler(
        { 'ca.cgjennings.apps.arkham.component.DefaultPortrait': function (key, original) {
            if (typeof key !== 'string') return recordingPortrait(original);
            return placed(original.scale, original.panX, original.panY, [100, 200], 'icon.svg', key);
        } },
        { 'handlers/Collector': { setDefaults: (_, kind, p) => kinds.push([kind, p.key]) } },
    );
    const front = { ...encounterFace('New'), usesCollection: true };
    const handler = handlerOf(FaceHandler, front, { usesEncounter: false, usesCollection: false });
    Object.assign(handler, { updateArt() {}, copyrightFaces: () => [], templateReplacementFaces: () => [] });
    const collection = recordingPortrait('AHLCG-Face-Collection');
    handler.portraitKinds = ['Collection', 'Encounter'];
    handler.portraits = [collection, placed(34 / 200, 0, 0, [100, 200], 'icon.svg', 'Old-Encounter')];
    const settings = clipSettings({
        'Old-Encounter-portrait-clip-region': OLD,
        'New-Encounter-portrait-clip-region': NEW,
    });

    handler.updateCollector({ settings });
    assert.equal(handler.portraits[0], collection);
    assert.equal(handler.portraits[1].key, 'New-Encounter');
    assert.equal(handler.portraits[1].scale, 28 / 200);
    assert.deepEqual(kinds, [['Collection', 'AHLCG-Face-Collection'], ['Encounter', 'New-Encounter']]);
    assert.equal(collection.clipping, true, 'collection icon still clipped');
    assert.equal(handler.portraits[1].clipping, false, 'encounter icon clip only sizes it');

    const kept = handler.portraits[1];
    handler.updateCollector({ settings });
    assert.equal(handler.portraits[1], kept);
    assert.equal(kept.clipSets, 1, 'an unclipped portrait is left alone');

    handler.portraitKinds = [];
    handler.portraits = [];
    handler.updateCollector({ settings });
    assert.deepEqual(Array.from(handler.portraits, p => p.key), ['AHLCG-Face-Collection', 'New-Encounter']);
    assert.deepEqual(Array.from(handler.portraits, p => p.clipping), [true, false]);
});

test('an encounter portrait already under the face key is kept as is', () => {
    const handler = handlerOf(movingHandler(), encounterFace('Front'), null);
    const p = placed(0.5, 6, -3);
    const settings = clipSettings({ 'Front-Encounter-portrait-clip-region': NEW });
    assert.equal(handler.rekeyEncounter({ settings }, p), p);
    assert.deepEqual(p.sets, []);
});

test('placeEncounter refits a portrait from another clip to its own', () => {
    const handler = handlerOf(faceHandler(), encounterFace('Front'), null);
    const p = placed(34 / 200);
    handler.placeEncounter({ settings: clipSettings({ 'Front-Encounter-portrait-clip-region': NEW }) }, p, OLD);
    assert.equal(p.scale, 28 / 200);
});

// onRead with the portraits of a save, at the current version; the save's
// encounter portrait was saved under savedKey
function readCard(values, portrait, savedKey = portrait == null ? null : 'Front-Encounter') {
    const FaceHandler = faceHandler({}, {
        'se/diy': { FaceStyle: { TWO_FACES: 'two' } },
        'faces/FaceUtils': { clearBleedMargin() {} },
    });
    const handler = handlerOf(FaceHandler, encounterFace('Front'), null);
    handler.version = 32;
    handler.config = {};
    handler.updateCollector = () => {};
    handler.readPortraits = () => {
        handler.portraitKinds = portrait == null ? [] : ['Encounter'];
        handler.portraits = portrait == null ? [] : [portrait];
        return savedKey;
    };
    const settings = clipSettings(values);
    handler.onRead({ settings, version: 32, setCornerRadius() {} }, null);
    return settings.values;
}

test('a card that kept its encounter clip is refit from it, and the clip removed', () => {
    const p = placed(34 / 200);
    const values = readCard({
        'AHLCG-Face-Encounter-portrait-clip-region': OLD,
        'Front-Encounter-portrait-clip-region': NEW,
    }, p);
    assert.equal(p.scale, 28 / 200);
    assert.deepEqual(Object.keys(values), ['Front-Encounter-portrait-clip-region']);
});

test('a card without a kept clip leaves its encounter icon in place', () => {
    const p = placed(0.5, 6, -3);
    readCard({ 'Front-Encounter-portrait-clip-region': NEW }, p);
    assert.deepEqual(p.sets, []);
});

test('an icon saved under another key is refit from that key\'s clip', () => {
    const p = placed(34 / 200);
    readCard({
        'AHLCG-Treachery-Encounter-portrait-clip-region': OLD,
        'Front-Encounter-portrait-clip-region': NEW,
    }, p, 'AHLCG-Treachery-Encounter');
    assert.equal(p.scale, 28 / 200);
});

test('an icon saved under the shared key without a kept clip stays in place', () => {
    const p = placed(0.5, 6, -3);
    readCard({ 'Front-Encounter-portrait-clip-region': NEW }, p, 'AHLCG-Face-Encounter');
    assert.deepEqual(p.sets, []);
});

test('a kept clip wins over the clip of the saved key', () => {
    const p = placed(34 / 200);
    readCard({
        'AHLCG-Face-Encounter-portrait-clip-region': OLD,
        'Front-Encounter-portrait-clip-region': NEW,
    }, p, 'AHLCG-Face-Encounter');
    assert.equal(p.scale, 28 / 200);
});

// an ObjectInputStream that reads the objects, then fails
function stream(objects) {
    return { readObject() { if (objects.length === 0) throw new Error('end'); return objects.shift(); } };
}

test('reading portraits returns the key the encounter portrait was saved under', () => {
    const FaceHandler = faceHandler({}, { 'handlers/Collector': { update() {} } });
    const handler = handlerOf(FaceHandler, encounterFace('Front'), null);
    const reset = kinds => {
        handler.art = [[], []];
        handler.portraitKinds = kinds;
        handler.portraits = kinds.map(() => null);
    };
    const diy = {};

    reset(['Collection', 'Encounter']);
    const saved = handler.readPortraits(diy, stream([recordingPortrait('AHLCG-Face-Collection'), recordingPortrait('AHLCG-Face-Encounter')]));
    assert.equal(saved, 'AHLCG-Face-Encounter');
    assert.equal(handler.portraits[1].key, 'Front-Encounter');
    reset(['Encounter']);
    assert.equal(handler.readPortraits(diy, stream([])), null);

    reset(['Encounter']);
    const legacy = ['Collection', 'Encounter'];
    assert.equal(handler.readLegacyPortraits(diy, stream([recordingPortrait('a'), recordingPortrait('AHLCG-Act-Encounter')]), legacy), 'AHLCG-Act-Encounter');
    assert.equal(handler.portraits[0].key, 'Front-Encounter');
    reset(['Encounter']);
    assert.equal(handler.readLegacyPortraits(diy, stream([recordingPortrait('a')]), legacy), null);
});

test('an encounter portrait missing from the save stays as created', () => {
    const p = placed(0.5, 6, -3);
    readCard({ 'Front-Encounter-portrait-clip-region': NEW }, p, null);
    assert.deepEqual(p.sets, []);
});

test('a card that draws no encounter set drops a kept clip', () => {
    assert.deepEqual(readCard({ 'AHLCG-Face-Encounter-portrait-clip-region': OLD }, null), {});
});
