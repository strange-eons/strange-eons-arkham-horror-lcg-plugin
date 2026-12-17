// The collector line, drawn right to left: collection number and icon, then
// encounter number; the copyright and artist, in their own regions; and the
// encounter icon, in the face's own place.
//
// Face settings: CollectionNumber, EncounterNumber, Copyright, Artist
// (-region, boxes), CollectionIcon-region, EncounterIcon-region and
// ReturnEncounterIcon-region.
//
// Module: returns CollectorInfo.
define(['faces/FaceUtils', 'se/imageutils', 'se/strings', 'se/java'], function (
    FaceUtils,
    imageutils,
    strings,
    Java
) {
    const AlphaComposite = Java.type('java.awt.AlphaComposite');
    const AffineTransform = Java.type('java.awt.geom.AffineTransform');
    const Color = Java.type('java.awt.Color');
    const Ellipse = Java.type('java.awt.geom.Ellipse2D$Double');
    const InversionFilter = Java.type(
        'ca.cgjennings.graphics.filters.InversionFilter'
    );
    const RenderingHints = Java.type('java.awt.RenderingHints');
    const StrangeImage = Java.type('resources.StrangeImage');
    const Sides = ['Front', 'Back'];

    // a built-in set icon: a vector image trimmed to its artwork
    function setIcon(name) {
        return StrangeImage.get(
            'res://ArkhamHorrorLCG/icons/AHLCG-' + name + '.svg'
        );
    }

    // the pixel size g draws region with, at least the region's own
    function pixelSize(g, region) {
        var scale = Math.max(Math.abs(g.getTransform().getScaleX()), 1);
        return {
            width: Math.max(1, Math.ceil(region.width * scale)),
            height: Math.max(1, Math.ceil(region.height * scale)),
        };
    }

    // the part of a width x height box that an image fits, centered
    function fitBox(image, x, y, width, height) {
        var scale = Math.min(
            width / image.getWidth(),
            height / image.getHeight()
        );
        var w = image.getWidth() * scale;
        var h = image.getHeight() * scale;
        return {
            x: x + (width - w) / 2,
            y: y + (height - h) / 2,
            width: w,
            height: h,
        };
    }

    // an image fit whole and centered in a new width x height bitmap
    function fitImage(image, width, height) {
        var out = imageutils.ImageUtils.create(width, height, true);
        var g = out.createGraphics();
        try {
            g.setRenderingHint(
                RenderingHints.KEY_INTERPOLATION,
                RenderingHints.VALUE_INTERPOLATION_BICUBIC
            );
            let box = fitBox(image, 0, 0, width, height);
            g.drawImage(
                image,
                Math.round(box.x),
                Math.round(box.y),
                Math.round(box.width),
                Math.round(box.height),
                null
            );
        } finally {
            g.dispose();
        }
        return out;
    }

    // a set icon as a bitmap with the pixels g draws region with, fit and
    // centered
    function setIconBitmap(g, name, region) {
        var size = pixelSize(g, region);
        return setIcon(name).toBufferedImage(size.width, size.height, true);
    }

    function inverted(image) {
        return new InversionFilter().filter(image, null);
    }

    // the region, moved left to end at x if it would otherwise pass it, or
    // always when packed
    function endAt(region, x, packed) {
        if (packed || x - region.width < region.x) region.x = x - region.width;
        return region;
    }

    // Light collector text would vanish on ink saver's white sheet. The sheet
    // can switch modes after its boxes are made, so this is set for each paint.
    function setText(box, sheet, text) {
        box.markupText = sheet.isPrototypeRenderingModeEnabled()
            ? '<color #000000>' + text + '</color>'
            : text;
    }

    // returns the left edge of the number
    function paintCollectionNumber(g, diy, sheet, face, box, suffix, x) {
        var faceIndex = sheet.getSheetIndex();
        var number = String(diy.settings.get('CollectionNumber', ''));
        if (number === '') return x;

        var region = face.collectorRegion(diy, 'CollectionNumber');
        region.y += parseInt(FaceUtils.plugin().collectionFontOffset);

        if (suffix) {
            let flip = String(diy.settings.get('flipSuffix', '0')) === '1';
            number += (faceIndex === 0) !== flip ? 'a' : 'b';
        }
        setText(box, sheet, number);

        return region.x + region.width - box.drawAsSingleLine(g, region);
    }

    // returns the left edge of the icon
    function paintCollectionIcon(diy, g, sheet, face, portrait, x, packed) {
        var region = endAt(
            face.collectorRegion(diy, 'CollectionIcon'),
            x,
            packed
        );
        var icon;
        if (String(diy.settings.get('CollectionType', '0')) === '0')
            icon = setIconBitmap(g, diy.settings.get('Collection'), region);
        else {
            let size = pixelSize(g, region);
            icon = fitImage(portrait.getImage(), size.width, size.height);
        }
        sheet.paintImage(
            g,
            face.invertCollectionIcon ? inverted(icon) : icon,
            region
        );
        return region.x;
    }

    function paintEncounterNumber(g, diy, sheet, face, box, x, packed) {
        var number = String(diy.settings.get('EncounterNumber', ''));
        var total = String(diy.settings.get('EncounterTotal', ''));
        if (number === '' && total === '') return;

        var region = endAt(
            face.collectorRegion(diy, 'EncounterNumber'),
            x,
            packed
        );
        region.y += parseInt(FaceUtils.plugin().collectionFontOffset);

        var separator = ' / ';
        if (face.compactEncounterTotal) separator = '/';
        else if (FaceUtils.plugin().OS === 'Mac') separator = '\u200a/\u200a';
        setText(box, sheet, number + separator + total);
        box.drawAsSingleLine(g, region);
    }

    function paintCopyright(g, diy, sheet, face, box) {
        var region = face.collectorRegion(diy, 'Copyright');
        var o = FaceUtils.plugin();
        region.y += parseInt(o.collectionFontOffset);
        if (String(o.bodyFamily) === 'Times New Roman') region.y -= 1;

        setText(box, sheet, String(diy.settings.get('Copyright', '')));
        box.drawAsSingleLine(g, region);
    }

    // The return-to disc in region, drawn with the pixels g draws it with: a
    // black circle as wide as the region, cut off at its height, with icon
    // cut out of it, fit and centered in iconRegion.
    function returnToImage(g, region, iconRegion, icon) {
        var size = pixelSize(g, region);
        var sx = size.width / region.width;
        var sy = size.height / region.height;
        var image = imageutils.ImageUtils.create(size.width, size.height, true);
        var ig = image.createGraphics();
        try {
            ig.setRenderingHint(
                RenderingHints.KEY_ANTIALIASING,
                RenderingHints.VALUE_ANTIALIAS_ON
            );
            ig.setRenderingHint(
                RenderingHints.KEY_INTERPOLATION,
                RenderingHints.VALUE_INTERPOLATION_BICUBIC
            );
            ig.setPaint(Color.BLACK);
            ig.fill(new Ellipse(0, 0, size.width, region.width * sy));
            ig.setComposite(AlphaComposite.DstOut);
            let box = fitBox(
                icon,
                (iconRegion.x - region.x) * sx,
                (iconRegion.y - region.y) * sy,
                iconRegion.width * sx,
                iconRegion.height * sy
            );
            let t = AffineTransform.getTranslateInstance(box.x, box.y);
            t.scale(box.width / icon.getWidth(), box.height / icon.getHeight());
            ig.drawImage(icon, t, null);
        } finally {
            ig.dispose();
        }
        return image;
    }

    // the icon of the set a return-to set returns to
    var ReturnedIcons = {
        ExtracurricularActivities: 'ExtracurricularActivity',
        TheRainforest: 'Rainforest',
    };

    // the image scaled into a region that may have fractional bounds
    function paintIcon(g, image, region) {
        var t = AffineTransform.getTranslateInstance(region.x, region.y);
        t.scale(
            region.width / image.getWidth(),
            region.height / image.getHeight()
        );
        g.drawImage(image, t, null);
    }

    function portraitClip(diy, portrait) {
        return diy.settings.getRegion(
            portrait.getBaseKey() + '-portrait-clip-region'
        );
    }

    // where the painted side draws the custom icon: its own clip, else the
    // portrait's
    function customEncounterClip(diy, sheet, face, portrait) {
        return (
            face.encounterClip(diy, sheet.getSheetIndex()) ||
            portraitClip(diy, portrait)
        );
    }

    // the portrait, placed in its clip region, painted with g scaled from that
    // clip to fit box
    function paintPortraitIn(g, sheet, portrait, clip, box) {
        var fit = fitBox(clip, box.x, box.y, box.width, box.height);
        g.translate(fit.x, fit.y);
        g.scale(fit.width / clip.width, fit.height / clip.height);
        g.translate(-clip.x, -clip.y);
        portrait.paint(g, sheet.getRenderTarget());
    }

    // the portrait as placed in its clip, drawn to box, as a bitmap of region
    // at the pixels g draws it with
    function portraitBitmap(g, diy, sheet, portrait, region, box) {
        var size = pixelSize(g, region);
        var sx = size.width / region.width;
        var sy = size.height / region.height;
        var image = imageutils.ImageUtils.create(size.width, size.height, true);
        var ig = image.createGraphics();
        try {
            ig.setRenderingHint(
                RenderingHints.KEY_INTERPOLATION,
                RenderingHints.VALUE_INTERPOLATION_BICUBIC
            );
            paintPortraitIn(ig, sheet, portrait, portraitClip(diy, portrait), {
                x: (box.x - region.x) * sx,
                y: (box.y - region.y) * sy,
                width: box.width * sx,
                height: box.height * sy,
            });
        } finally {
            ig.dispose();
        }
        return image;
    }

    // The custom icon portrait, placed in its clip region, drawn scaled from
    // that clip to the clip of the side painted.
    function paintCustomEncounterIcon(g, diy, sheet, face, portrait) {
        var saved = g.getTransform();
        try {
            paintPortraitIn(
                g,
                sheet,
                portrait,
                portraitClip(diy, portrait),
                customEncounterClip(diy, sheet, face, portrait)
            );
        } finally {
            g.setTransform(saved);
        }
    }

    function paintEncounterIcon(g, diy, sheet, face, portrait) {
        var settings = diy.settings;
        var name = String(settings.get('Encounter', ''));
        var custom = String(settings.get('EncounterType', '0')) !== '0';

        // the returned set's icon is cut out where the face draws its own
        if (name.substring(0, 6) === 'Return' && face.fillReturnEncounterIcon) {
            let returned = name.substring(8);
            let region = face.collectorRegion(diy, 'ReturnEncounterIcon', true);
            let iconRegion, icon;
            if (custom) {
                // the whole disc, as the icon is not clipped
                iconRegion = region;
                icon = portraitBitmap(
                    g,
                    diy,
                    sheet,
                    portrait,
                    region,
                    customEncounterClip(diy, sheet, face, portrait)
                );
            } else {
                iconRegion = face.collectorRegion(diy, 'EncounterIcon', true);
                icon = setIconBitmap(
                    g,
                    ReturnedIcons[returned] || returned,
                    iconRegion
                );
            }
            paintIcon(g, returnToImage(g, region, iconRegion, icon), region);
            return;
        }

        if (name.substring(0, 6) === 'Return') {
            setIcon(name).paint(
                g,
                face.collectorRegion(diy, 'ReturnEncounterIcon', true),
                true
            );
            return;
        }

        if (!custom) {
            setIcon(name).paint(
                g,
                face.collectorRegion(diy, 'EncounterIcon', true),
                true
            );
        } else {
            paintCustomEncounterIcon(g, diy, sheet, face, portrait);
        }
    }

    // the face's $Artist<suffix>, if any
    function paintArtist(g, diy, sheet, face, box) {
        var suffix = face.suffix(sheet.getSheetIndex());
        var artist = String(diy.settings.get('Artist' + suffix, ''));
        // a back showing the front's art credits the front's artist
        if (
            artist.length === 0 &&
            suffix !== '' &&
            String(diy.settings.get('PortraitShare', '0')) === '1'
        )
            artist = String(diy.settings.get('Artist', ''));
        if (artist.length === 0) return;

        var region = face.collectorRegion(diy, 'Artist');
        region.y += parseInt(FaceUtils.plugin().collectionFontOffset);

        setText(
            box,
            sheet,
            strings.gstring('AHLCG-IllustratorShort') + ' ' + artist
        );
        box.drawAsSingleLine(g, region);
    }

    // collector: { collection, encounter, suffix }, the card's portraits and
    // whether the collection number takes a side suffix; encounterNumber is
    // false for a face that leaves out the encounter number
    function paint(
        g,
        diy,
        sheet,
        face,
        boxes,
        collector,
        encounterIcon,
        encounterNumber
    ) {
        var faceIndex = sheet.getSheetIndex();
        var side = Sides[faceIndex];
        var x = sheet.getTemplateWidth() - 2 * FaceUtils.bleedPixels(sheet);
        // a packing face sets the icon and encounter number against the
        // collection number, when there is one, not in their own regions
        var packed = false;

        if (
            String(diy.settings.get('ShowCollectionNumber' + side, '1')) === '1'
        ) {
            let left = paintCollectionNumber(
                g,
                diy,
                sheet,
                face,
                boxes.collectionNumber,
                collector.suffix,
                x
            );
            packed = face.packCollector === true && left < x;
            x =
                paintCollectionIcon(
                    diy,
                    g,
                    sheet,
                    face,
                    collector.collection,
                    left - 3,
                    packed
                ) - 11;
        } else x -= 21;

        if (encounterIcon)
            paintEncounterIcon(g, diy, sheet, face, collector.encounter);

        if (
            encounterNumber !== false &&
            String(diy.settings.get('ShowEncounterNumber' + side, '1')) === '1'
        ) {
            paintEncounterNumber(
                g,
                diy,
                sheet,
                face,
                boxes.encounterNumber,
                x,
                packed
            );
        }

        if (String(diy.settings.get('ShowCopyright' + side, '1')) === '1') {
            paintCopyright(g, diy, sheet, face, boxes.copyright);
        }
    }

    // the copyright alone, for a face without the rest of the collector line
    function paintCopyrightOnly(g, diy, sheet, face, box) {
        var side = Sides[sheet.getSheetIndex()];
        if (String(diy.settings.get('ShowCopyright' + side, '1')) === '1')
            paintCopyright(g, diy, sheet, face, box);
    }

    // the collection icon alone, in its region
    function paintCollectionIconOnly(g, diy, sheet, face, collector) {
        paintCollectionIcon(
            diy,
            g,
            sheet,
            face,
            collector.collection,
            Number.MAX_VALUE
        );
    }

    function paintEncounterIconOnly(g, diy, sheet, face, collector) {
        paintEncounterIcon(g, diy, sheet, face, collector.encounter);
    }

    return {
        paint: paint,
        paintCollectionIcon: paintCollectionIconOnly,
        paintEncounterIcon: paintEncounterIconOnly,
        paintArtist: paintArtist,
        paintCopyright: paintCopyrightOnly,
    };
});
