const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const res = path.join(__dirname, '../ArkhamHorrorLCG/ArkhamHorrorLCG/resources/ArkhamHorrorLCG');
function load(name) {
    let result;
    vm.runInNewContext(fs.readFileSync(path.join(res, 'diy/data', name), 'utf8'), {
        define(factory) { result = JSON.parse(JSON.stringify(factory())); },
    });
    return result;
}

const collections = load('Collections.js').standard;
const encounters = load('EncounterSets.js').standard;
const strings = new Set(
    fs.readFileSync(path.join(res, 'text/AHLCG-Interface.properties'), 'latin1')
        .split('\n')
        .map(line => line.split('=')[0].trim()),
);

function duplicates(values) {
    return values.filter((value, index) => values.indexOf(value) !== index);
}

test('each collection has its own key, tag and use flag', () => {
    assert.deepEqual(duplicates(collections.map(c => c[0])), []);
    assert.deepEqual(duplicates(collections.map(c => c[1])), []);
    assert.deepEqual(duplicates(collections.map(c => c[2])), []);
});

test('each encounter set has its own key, tag and use flag', () => {
    assert.deepEqual(duplicates(encounters.map(e => e[0])), []);
    assert.deepEqual(duplicates(encounters.map(e => e[2])), []);
    assert.deepEqual(duplicates(encounters.map(e => e[3])), []);
});

test('each encounter set names a collection', () => {
    const ids = new Set(collections.map(c => c[2]));
    assert.deepEqual(encounters.filter(e => !ids.has(e[1])).map(e => e[0]), []);
});

test('each set has a name and both icons', () => {
    const missing = [];
    for (const key of [...collections, ...encounters].map(entry => entry[0])) {
        if (!strings.has('AHLCG-' + key)) missing.push(key + ' name');
        for (const ext of ['png', 'svg'])
            if (!fs.existsSync(path.join(res, 'icons', `AHLCG-${key}.${ext}`)))
                missing.push(`${key}.${ext}`);
    }
    assert.deepEqual(missing, []);
});

test('no set tag is another tag with a size suffix, or a text tag', () => {
    const settings = fs.readFileSync(path.join(res, 'settings/AHLCG-Game.settings'), 'utf8');
    const text = [...settings.matchAll(/^\S+-tag\s*=\s*(\S+)/gm)].map(m => m[1]);
    const tags = [...collections.map(c => c[1]), ...encounters.map(e => e[2])];
    const sized = new Set(tags.flatMap(tag => ['s', 'm', 'l'].map(size => tag + size)));
    assert.deepEqual(tags.filter(tag => sized.has(tag) || text.includes(tag)), []);
});

test('each text tag has a tag, a replacement and the images it names', () => {
    let lists;
    vm.runInNewContext(fs.readFileSync(path.join(res, 'diy/core/TagLists.js'), 'utf8'), {
        define(factory) { lists = factory(); },
    });
    const o = {};
    lists.apply(o);
    const settings = Object.fromEntries(
        [...fs.readFileSync(path.join(res, 'settings/AHLCG-Game.settings'), 'utf8')
            .matchAll(/^(\S+)\s*=\s*(.*)$/gm)].map(m => [m[1], m[2]]),
    );
    const missing = [];
    for (const item of o.TagList) {
        const replacement = settings[item + '-tag-replacement'];
        if (!settings[item + '-tag'] || replacement == null) missing.push(item);
        for (const [, image] of (replacement || '').matchAll(/res:\/\/ArkhamHorrorLCG\/(\S+)/g))
            if (!fs.existsSync(path.join(res, image))) missing.push(image);
    }
    assert.deepEqual(missing, []);
    assert.equal(settings['Blood-tag'], 'blo');
    assert.equal(settings['Night-tag'], 'night');
    assert.equal(settings['RuneZ-tag'], 'runez');
    assert.equal(o.TagList.filter(item => item.startsWith('Rune')).length, 26);
});
