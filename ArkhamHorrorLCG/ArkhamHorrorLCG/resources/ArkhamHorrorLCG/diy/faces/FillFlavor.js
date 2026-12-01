// Flavor text centered in the space the other parts leave, and victory text
// at the bottom of the body, as space in the body's markup, when
// FillFlavor<suffix> is set. Victory sits a little above the bottom; Flavor
// takes the rest of the leftover space evenly above and below, or, without
// Victory, a little more below, as text looks low when centered exactly.
//
// On a text block face (see TextBlocks), it puts a victory block that ends
// the side at the bottom.
//
// Module: returns { KEY, isOn, setDefault, fills, pads, solve }.
define(function () {
    const KEY = 'FillFlavor';
    // the share of Flavor's space above it, with and without Victory
    const MIDDLE = 0.5;
    const HIGH = 0.4;
    // the space below Victory, in points, at most a quarter of the total
    const LIFT = 6;

    function isOn(value) {
        return ['1', 'yes', 'true'].includes(String(value).toLowerCase());
    }

    // sets the face's FillFlavor<suffix> to off where it has none; project,
    // if given, holds the project's value, which a side still off takes
    function setDefault(face, diy, faceIndex, keep, project) {
        var key = KEY + face.suffix(faceIndex);
        var fill = {};
        fill[key] = '0';
        face.setSettings(diy, keep, fill);
        if (
            project != null &&
            KEY in project &&
            String(diy.settings.get(key)) === '0'
        )
            diy.settings.set(key, project[KEY]);
    }

    function hasText(settings, parts, part, suffix) {
        return (
            parts.indexOf(part) >= 0 &&
            String(settings.get(part + suffix, '')) !== ''
        );
    }

    // the parts that take the leftover space, of Flavor and Victory, or null
    // when the side doesn't fill or has neither part
    function fills(settings, parts, suffix) {
        if (!isOn(settings.get(KEY + suffix, '0'))) return null;
        var list = ['Flavor', 'Victory'].filter(function (part) {
            return hasText(settings, parts, part, suffix);
        });
        return list.length > 0 ? list : null;
    }

    // the space above and below each part, in points, sharing total:
    // { <part>: { before, after } }
    function pads(list, total) {
        var result = {};
        var victory = list.indexOf('Victory') >= 0;
        var flavor = list.indexOf('Flavor') >= 0;
        var lift = victory ? Math.min(LIFT, total / 4) : 0;
        var rest = total - lift;
        if (flavor) {
            let above = victory ? MIDDLE : HIGH;
            result.Flavor = { before: rest * above, after: rest * (1 - above) };
        }
        if (victory)
            result.Victory = { before: flavor ? 0 : rest, after: lift };
        return result;
    }

    // The total padding, in points, at which measure( total ), the height of
    // the text, comes closest to height without passing it; null if the text
    // doesn't fit without padding. Text height grows in steps as lines
    // rewrap, so this keeps the largest total found to fit.
    function solve(measure, height) {
        var p0 = 0;
        var h0 = measure(p0);
        if (h0 > height) return null;
        var best = 0;
        var p1 = 10;
        for (let i = 0; i < 8; i++) {
            let h1 = measure(p1);
            // padding that shows nowhere, as below the last line
            if (h1 === h0) break;
            if (h1 <= height && p1 > best) best = p1;
            if (h1 <= height && height - h1 < 0.5) break;
            // aims a little short, as an overflowing box draws its outline
            let next = p1 + ((height - 0.25 - h1) * (p1 - p0)) / (h1 - h0);
            p0 = p1;
            h0 = h1;
            p1 = Math.max(0, next);
        }
        return best;
    }

    return {
        KEY: KEY,
        isOn: isOn,
        setDefault: setDefault,
        fills: fills,
        pads: pads,
        solve: solve,
    };
});
