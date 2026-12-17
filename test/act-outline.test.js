const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const resources = path.join(__dirname, '../ArkhamHorrorLCG/ArkhamHorrorLCG/resources/ArkhamHorrorLCG');
const diy = path.join(resources, 'diy');
function load(name, modules) {
    let result;
    vm.runInNewContext(fs.readFileSync(path.join(diy, name), 'utf8'), {
        define(deps, factory) { result = factory(...deps.map(dep => modules[dep])); },
    }, { filename: path.join(diy, name) });
    return result;
}

function region(name) {
    const file = fs.readFileSync(path.join(resources, 'settings/faces/ActFace.settings'), 'utf8');
    const match = new RegExp('^AHLCG-ActFace-' + name + '-region = (.*)$', 'm').exec(file);
    const [x, y, width, height] = match[1].split(',').map(Number);
    return { x, y, width, height };
}

function CardFace() {}
const ActFace = load('faces/ActFace.js', {
    'faces/ActAgenda': {}, 'faces/CardFace': CardFace, 'faces/FaceUtils': {}, 'faces/LocationParts': {},
    'faces/PortraitArt': {}, 'se/strings': {}, 'se/ui': {},
});

// the outline's step beside the clue circle, in card units
function step() {
    const { outlineX, outlineY } = ActFace.prototype;
    const body = region('Body');
    const i = outlineX.indexOf(1.0);
    return {
        y: body.y + body.height * outlineY[i],
        x: body.x + body.width * outlineX[i - 1],
    };
}

test('act text is stepped in above the top of the clue circle', () => {
    for (const clues of ['Clues', 'CluesPerInv', 'CluesPerInvIcon']) {
        assert.ok(step().y <= region(clues).y, clues);
    }
});

test('act text below the step stays left of the clue circle', () => {
    for (const clues of ['Clues', 'CluesPerInv', 'CluesPerInvIcon']) {
        assert.ok(step().x <= region(clues).x, clues);
    }
});
