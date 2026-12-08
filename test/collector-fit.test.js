const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const diy = path.join(__dirname, '../ArkhamHorrorLCG/ArkhamHorrorLCG/resources/ArkhamHorrorLCG/diy');

// the controls each tab places, found by the label of a button
const buttons = {};
// each portrait panel made, in order
const panels = [];
function Control() {}
Control.prototype.addActionListener = function () {};
Control.prototype.setHorizontalAlignment = function () {};
const ui = {
    Grid: function () { this.setTitle = () => {}; this.place = () => {}; },
    portraitPanel: function () { panels.push(this); this.updated = 0; this.updatePanel = () => { this.updated++; }; },
    comboBox: Control,
    textField: Control,
    checkBox: Control,
    button: function (label, icon, listener) { buttons[label] = { listener }; },
};

const Collector = (() => {
    let result;
    vm.runInNewContext(fs.readFileSync(path.join(diy, 'handlers/Collector.js'), 'utf8'), {
        define(deps, factory) {
            const modules = {
                'core/UserImages': {},
                'faces/FaceUtils': { plugin: () => ({}) },
                'se/common': {},
                'se/imageutils': {},
                'se/strings': { string: key => key },
                'se/ui': ui,
                'se/java': { type: () => ({ RIGHT: 4 }) },
            };
            result = factory(...deps.map(name => modules[name]));
        },
    }, { filename: path.join(diy, 'handlers/Collector.js') });
    return result;
})();

// a portrait moved, scaled and turned by hand, whose image fits its clip at
// scale 0.25
function placedPortrait() {
    const image = { width: 128 };
    return {
        image,
        panX: 3, panY: -2, rotation: 15, scale: 0.9,
        getImage() { return image; },
        computeDefaultImageScale(of) { return of === image ? 0.25 : NaN; },
        setPanX(x) { this.panX = x; },
        setPanY(y) { this.panY = y; },
        setRotation(r) { this.rotation = r; },
        setScale(s) { this.scale = s; },
    };
}

const placement = p => [p.panX, p.panY, p.rotation, p.scale];

test('fitPortrait restores the automatic placement: centered, unrotated, fit whole', () => {
    const portrait = placedPortrait();
    Collector.fitPortrait(portrait);
    assert.deepEqual(placement(portrait), [0, 0, 0, 0.25]);
});

for (const kind of ['Collection', 'Encounter']) {
    test(`the ${kind} tab has a button that fits the set's icon and refreshes its panel`, () => {
        delete buttons['AHLCG-FitIcon'];
        const portrait = placedPortrait();
        const card = { settings: { set() {} } };
        const tab = Collector.createTab(card, { add() {} }, kind, 1, portrait, [0]);
        assert.ok(tab.panel);
        const panel = panels[panels.length - 1];
        buttons['AHLCG-FitIcon'].listener();
        assert.deepEqual(placement(portrait), [0, 0, 0, 0.25]);
        assert.equal(panel.updated, 1);
    });
}
