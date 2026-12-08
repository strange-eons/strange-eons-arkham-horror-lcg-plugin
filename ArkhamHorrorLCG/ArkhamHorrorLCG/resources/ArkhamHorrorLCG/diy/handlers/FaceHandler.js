// Card handler that dispatches to a front and back face (diy/faces).
// Subclasses pass their configuration and faces to the constructor and export
// an instance with handlers/exportHandler.
//
// diy.version is handlers/CardVersion, written on create and read.
//
// config:
//   templateKeys  [ front, back ] template keys of the component; each face's
//                 template settings are copied to them, since the component's
//                 template keys can't change after create
//   cardDefaults  settings a new card starts with, over the faces' own
//   legacyPortraits, upgrade
//                 for a legacy card type, in place of overriding them
//   upgradeArt    function( diy, art ) run after an older save's portraits
//                 are read; art[faceIndex] lists each face's art portraits
//
// Subclasses may override setCardDefaults( diy ) for extra card-level
// defaults, upgrade( diy ) for version steps when reading older saves, before
// the portraits are read and while diy.version is the saved version,
// legacyPortraits( diy ) for the portraits a legacy save holds, and
// createGeneralPanels( diy, editor, bindings ).
//
// Module: returns FaceHandler.
define([
    'core/ProjectDefaults',
    'handlers/CardVersion',
    'handlers/Collector',
    'handlers/TemplateReplacement',
    'faces/FaceUtils',
    'se/diy',
    'se/imageutils',
    'se/strings',
    'se/ui',
    'ui/Bindings',
    'se/java',
    'require',
], function (
    ProjectDefaults,
    CardVersion,
    Collector,
    TemplateReplacement,
    FaceUtils,
    diyLibrary,
    imageutils,
    strings,
    ui,
    Bindings,
    Java,
    require
) {
    const PropertyChangeListener = Java.type(
        'java.beans.PropertyChangeListener'
    );
    const DefaultPortrait = Java.type(
        'ca.cgjennings.apps.arkham.component.DefaultPortrait'
    );
    // where cards once kept their encounter portrait's clip
    const CARD_CLIP_KEY = 'AHLCG-Face-Encounter-portrait-clip-region';
    // the encounter portrait every face once shared
    const SHARED_KEY = 'AHLCG-Face-Encounter';
    // cards saved before this placed set icons to cover their clip
    const SET_ICONS_FIT_SINCE = 32;
    const FACE_FRONT = 0;
    const FACE_BACK = 1;
    const GeneralHint = 'wrap, pushx, growx';
    const FlexibleScript = 'ArkhamHorrorLCG/diy/Flexible.js';

    function FaceHandler(config, front, back) {
        this.version = CardVersion;
        this.templateKeys = config.templateKeys;
        this.config = config;

        this.faces = [front, back];
        this.boxes = [null, null];
        // each side's art portraits, in the order of its face's portraits
        this.art = [[], []];
        // the kinds of set the faces draw, and a portrait for each custom icon
        this.portraitKinds = [];
        this.portraits = [];

        // the open editor: its bindings, General tab panel and tab, and what
        // each side added to them
        this.editor = null;
        this.bindings = null;
        this.generalPanel = null;
        this.generalTab = null;
        this.sideInterfaces = [null, null];
        this.artTab = null;
        this.collectorTabs = [];
        this.copyright = null;
        this.templatePanel = null;
    }

    FaceHandler.prototype.setFace = function (faceIndex, face) {
        this.faces[faceIndex] = face;
        this.boxes[faceIndex] = null;
    };

    FaceHandler.prototype.setCardDefaults = function (diy) {
        var values = this.config.cardDefaults || {};
        for (let key in values) diy.settings.set(key, values[key]);
    };

    FaceHandler.prototype.upgrade = function (diy) {
        if (this.config.upgrade && diy.version < this.version)
            this.config.upgrade(diy);
    };

    FaceHandler.prototype.setFaceTemplates = function (diy) {
        for (let i = 0; i < this.faces.length; i++) {
            let face = this.faces[i];
            let key = this.templateKeys[i];
            diy.settings.set(
                key + '-template',
                diy.settings.get(face.template + '-template')
            );
            diy.settings.set(key + '-bleed-margin', String(face.bleedMargin));
            if (face.dpi != null)
                diy.settings.set(key + '-dpi', String(face.dpi));
            else diy.settings.reset(key + '-dpi');
        }
    };

    // panels placed first on the General tab
    FaceHandler.prototype.createGeneralPanels = function (
        diy,
        editor,
        bindings
    ) {
        return [];
    };

    FaceHandler.prototype.usesKind = function (faceIndex, kind) {
        return kind === 'Collection'
            ? this.faces[faceIndex].usesCollection
            : this.faces[faceIndex].usesEncounter;
    };

    FaceHandler.prototype.showsCollectionNumber = function (faceIndex) {
        var face = this.faces[faceIndex];
        return face.usesCollection && face.showsCollectionNumber;
    };

    FaceHandler.prototype.createArtPortrait = function (diy, key, faceIndex) {
        var portrait = new DefaultPortrait(diy, key, true);
        // the back's also updates the front, as the portrait panel needs
        portrait.facesToUpdate =
            faceIndex === FACE_FRONT ? [FACE_FRONT] : [FACE_FRONT, FACE_BACK];
        portrait.backgroundFilled = true;
        portrait.installDefault();
        return portrait;
    };

    // Matches the art portraits to what the faces draw. Portraits still in
    // use are kept. Art with mirrored edges gets <key>-MirrorEdges if it
    // lacks one.
    FaceHandler.prototype.updateArt = function (diy) {
        this.art = this.faces.map(function (face, faceIndex) {
            var current = this.art[faceIndex];
            return face.portraits.map(function (name) {
                let key = face.portraitKey(faceIndex, name);
                if (
                    face.mirrorsArtEdges(name) &&
                    diy.settings.get(key + '-MirrorEdges') == null
                )
                    diy.settings.set(key + '-MirrorEdges', 'Default');
                let kept = current.filter(function (portrait) {
                    return String(portrait.getBaseKey()) === key;
                });
                return kept.length > 0
                    ? kept[0]
                    : this.createArtPortrait(diy, key, faceIndex);
            }, this);
        }, this);
    };

    // art portraits first, front then back, then those of the sets
    FaceHandler.prototype.allPortraits = function () {
        return this.art[FACE_FRONT].concat(this.art[FACE_BACK], this.portraits);
    };

    // the portrait of a kind of set, or null
    FaceHandler.prototype.findPortrait = function (kind) {
        var index = this.portraitKinds.indexOf(kind);
        return index < 0 ? null : this.portraits[index];
    };

    // The custom encounter icon portrait's key: the front's when it draws the
    // encounter set, else the back's. Faces draw the icon scaled from the
    // key's clip to their own region.
    FaceHandler.prototype.encounterKey = function () {
        var faceIndex = this.usesKind(FACE_FRONT, 'Encounter')
            ? FACE_FRONT
            : FACE_BACK;
        return this.faces[faceIndex].encounterKey(faceIndex);
    };

    // the base key of the portrait of a kind of set
    FaceHandler.prototype.kindKey = function (kind) {
        return kind === 'Encounter'
            ? this.encounterKey()
            : 'AHLCG-Face-' + kind;
    };

    function clipOf(diy, key) {
        return diy.settings.getRegion(key + '-portrait-clip-region');
    }

    // The encounter portrait under the faces' key, refit from the clip of
    // the key it had.
    FaceHandler.prototype.rekeyEncounter = function (diy, portrait) {
        var from = clipOf(diy, String(portrait.getBaseKey()));
        var moved = this.adoptPortrait('Encounter', portrait);
        if (moved !== portrait) this.placeEncounter(diy, moved, from);
        return moved;
    };

    // The encounter portrait, placed in the from clip, refit to its own.
    FaceHandler.prototype.placeEncounter = function (diy, portrait, from) {
        refitEncounter(
            portrait,
            from,
            clipOf(diy, String(portrait.getBaseKey())),
            false
        );
    };

    function near(a, b) {
        return Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(b), 1);
    }

    // An icon placed in the from clip, placed in the to clip. One still at
    // its automatic placement is fit whole; one placed by hand keeps its
    // place, scaled. The automatic placement fits the clip, or for a card
    // saved by an older version (covered) covers it.
    function refitEncounter(portrait, from, to, covered) {
        if (portrait == null || to == null) return;
        if (String(portrait.getSource()) === '') return;
        if (from == null) from = to;
        var image = portrait.getImage();
        var iw = image.getWidth();
        var ih = image.getHeight();
        var scale = portrait.getScale();
        var x = portrait.getPanX();
        var y = portrait.getPanY();
        var placed = covered
            ? Math.max(from.width / iw, from.height / ih)
            : Math.min(from.width / iw, from.height / ih);
        var automatic = near(x, 0) && near(y, 0) && near(scale, placed);
        var ratio = Math.min(to.width / from.width, to.height / from.height);
        var fitted = automatic
            ? Math.min(to.width / iw, to.height / ih)
            : scale * ratio;
        if (!near(scale, fitted)) portrait.setScale(fitted);
        if (automatic) return;
        if (!near(ratio, 1)) {
            portrait.setPanX(x * ratio);
            portrait.setPanY(y * ratio);
        }
    }
    FaceHandler.refitEncounter = refitEncounter;

    // A set icon's default scale fits it whole in its region: an SVG's bounds
    // are its artwork, so a tall or wide icon would otherwise overflow.
    function fitWhole(portrait) {
        if (!portrait.getScaleUsesMinimum()) portrait.setScaleUsesMinimum(true);
        return portrait;
    }

    FaceHandler.prototype.createPortrait = function (diy, kind) {
        var portrait = new DefaultPortrait(diy, this.kindKey(kind), true);
        portrait.facesToUpdate = [FACE_FRONT, FACE_BACK];
        portrait.backgroundFilled = false;
        fitWhole(portrait);
        portrait.installDefault();
        return portrait;
    };

    // Matches the portraits and set settings to what the faces draw. Portraits
    // still in use are kept.
    FaceHandler.prototype.updateCollector = function (diy) {
        this.updateArt(diy);
        var kinds = ['Collection', 'Encounter'].filter(function (kind) {
            return (
                this.usesKind(FACE_FRONT, kind) ||
                this.usesKind(FACE_BACK, kind)
            );
        }, this);
        // an encounter portrait follows a change of face to its key, and its
        // clip only sizes it
        var portraits = kinds.map(function (kind) {
            var portrait = this.findPortrait(kind);
            if (portrait == null) portrait = this.createPortrait(diy, kind);
            else if (kind === 'Encounter')
                portrait = this.rekeyEncounter(diy, portrait);
            if (kind === 'Encounter' && portrait.getClipping())
                portrait.setClipping(false);
            return portrait;
        }, this);

        this.portraitKinds = kinds;
        this.portraits = portraits;
        kinds.forEach(function (kind, i) {
            Collector.setDefaults(diy, kind, portraits[i]);
        });
        if (this.copyrightFaces().length > 0) {
            Collector.setCopyrightDefaults(diy, true);
        }
        if (this.templateReplacementFaces().length > 0) {
            TemplateReplacement.setDefaults(diy, true);
        }
    };

    // the sides that offer an image to replace the template
    FaceHandler.prototype.templateReplacementFaces = function () {
        return [FACE_FRONT, FACE_BACK].filter(function (faceIndex) {
            return this.faces[faceIndex].usesTemplateReplacement;
        }, this);
    };

    // the sides that draw the card's copyright
    FaceHandler.prototype.copyrightFaces = function () {
        return [FACE_FRONT, FACE_BACK].filter(function (faceIndex) {
            return this.faces[faceIndex].usesCopyright;
        }, this);
    };

    // Adds a tab for each kind of set a face draws, after the sides' tabs, and
    // the copyright and template replacement panels, after the sides' panels,
    // if a face uses them.
    FaceHandler.prototype.addCollectorInterface = function (diy) {
        var tabPane = this.editor.getTabbedPane();
        var index = this.collectorTabIndex();

        this.portraitKinds.forEach(function (kind, i) {
            let faces = [FACE_FRONT, FACE_BACK].filter(function (faceIndex) {
                return this.usesKind(faceIndex, kind);
            }, this);
            let tab = Collector.createTab(
                diy,
                this.bindings,
                kind,
                this.art[FACE_FRONT].length + this.art[FACE_BACK].length + i,
                this.portraits[i],
                faces
            );
            tab.panel.editorTabScrolling = true;
            tab.panel.addToEditor(
                this.editor,
                tab.title,
                null,
                null,
                index + i
            );
            this.collectorTabs.push({
                kind: kind,
                title: tab.title,
                component: tabPane.getComponentAt(index + i),
                controls: tab.controls,
            });
        }, this);
        this.updateCollectorTabs(diy);

        var copyrightFaces = this.copyrightFaces();
        if (copyrightFaces.length > 0) {
            let copyright = Collector.createCopyrightPanel(
                this.bindings,
                copyrightFaces
            );
            let panel = copyright.panel.realize();
            this.generalPanel['add(java.awt.Component,java.lang.Object)'](
                panel,
                GeneralHint
            );
            this.copyright = { component: panel, controls: copyright.controls };
        }

        var templateFaces = this.templateReplacementFaces();
        if (templateFaces.length > 0) {
            let template = TemplateReplacement.createPanel(
                this.bindings,
                templateFaces
            );
            let panel = template.panel.realize();
            this.generalPanel['add(java.awt.Component,java.lang.Object)'](
                panel,
                GeneralHint
            );
            this.templatePanel = {
                component: panel,
                controls: template.controls,
            };
        }
    };

    // whether a side draws the encounter set as the card's settings stand
    FaceHandler.prototype.showsEncounterTab = function (diy) {
        return [FACE_FRONT, FACE_BACK].some(function (faceIndex) {
            return this.faces[faceIndex].showsEncounterTab(diy, faceIndex);
        }, this);
    };

    // Shows the encounter set tab only while a side draws the set; the tab
    // stays at its place after the collection tab.
    FaceHandler.prototype.updateCollectorTabs = function (diy) {
        if (this.editor == null) return;
        var tabPane = this.editor.getTabbedPane();
        var previous = null;
        this.collectorTabs.forEach(function (tab) {
            var shown = tabPane.indexOfComponent(tab.component) >= 0;
            var wanted =
                tab.kind !== 'Encounter' || this.showsEncounterTab(diy);
            if (shown && !wanted) {
                if (tabPane.getSelectedComponent() === tab.component)
                    tabPane.setSelectedIndex(0);
                tabPane.remove(tab.component);
            } else if (!shown && wanted) {
                let index =
                    previous != null
                        ? tabPane.indexOfComponent(previous.component) + 1
                        : this.collectorTabIndex();
                tabPane.insertTab(tab.title, null, tab.component, null, index);
            }
            if (wanted) previous = tab;
        }, this);
    };

    // where the first collector tab goes, after the sides' tabs
    FaceHandler.prototype.collectorTabIndex = function () {
        var tabPane = this.editor.getTabbedPane();
        return (
            tabPane.indexOfComponent(this.generalTab) +
            1 +
            this.sideInterfaces[FACE_FRONT].tabs.length +
            this.sideInterfaces[FACE_BACK].tabs.length +
            (this.artTab == null ? 0 : 1)
        );
    };

    FaceHandler.prototype.removeCollectorInterface = function () {
        var tabPane = this.editor.getTabbedPane();
        this.collectorTabs.forEach(function (tab) {
            tab.controls.forEach(function (control) {
                this.bindings.remove(control);
            }, this);
            tabPane.remove(tab.component);
        }, this);
        this.collectorTabs = [];

        [this.copyright, this.templatePanel].forEach(function (panel) {
            if (panel == null) return;
            panel.controls.forEach(function (control) {
                this.bindings.remove(control);
            }, this);
            this.generalPanel.remove(panel.component);
        }, this);
        this.copyright = null;
        this.templatePanel = null;
    };

    FaceHandler.prototype.getPortraitCount = function () {
        return this.allPortraits().length;
    };

    FaceHandler.prototype.getPortrait = function (index) {
        var portraits = this.allPortraits();
        if (index < 0 || index >= portraits.length) {
            throw new Error('Invalid portrait index: ' + index);
        }
        return portraits[index];
    };

    FaceHandler.prototype.create = function (diy) {
        this.setFaceTemplates(diy);
        diy.frontTemplateKey = this.templateKeys[FACE_FRONT];
        diy.backTemplateKey = this.templateKeys[FACE_BACK];

        diy.faceStyle = diyLibrary.FaceStyle.TWO_FACES;
        diy.customPortraitHandling = true;

        diy.name = '';

        this.setDefaults(diy);

        diy.setCornerRadius(8);
        diy.version = this.version;
    };

    FaceHandler.prototype.setDefaults = function (diy) {
        for (let i = 0; i < this.faces.length; i++) {
            this.faces[i].setDefaults(
                diy,
                i,
                false,
                ProjectDefaults.forNewCard(this.faces[i])
            );
        }

        this.setCardDefaults(diy);
        if (this.copyrightFaces().length > 0) {
            Collector.setCopyrightDefaults(diy, false);
        }
        if (this.templateReplacementFaces().length > 0) {
            TemplateReplacement.setDefaults(diy, false);
        }
        this.updateCollector(diy);
    };

    FaceHandler.prototype.createInterface = function (diy, editor) {
        var tabPane = editor.getTabbedPane();

        this.editor = editor;
        this.bindings = new Bindings(editor, diy);

        var GeneralTab = new ui.Grid();
        GeneralTab.editorTabScrolling = true;
        var general = this.createGeneralPanels(diy, editor, this.bindings);
        for (let i = 0; i < general.length; i++) {
            GeneralTab.place(general[i], GeneralHint);
        }
        this.generalPanel = GeneralTab.addToEditor(
            editor,
            strings.string('AHLCG-General')
        );
        // added before the last tab
        this.generalTab = tabPane.getComponentAt(tabPane.getTabCount() - 2);

        for (let faceIndex = 0; faceIndex < this.faces.length; faceIndex++) {
            this.addFaceInterface(diy, faceIndex);
        }
        this.addArtInterface(diy);
        this.addCollectorInterface(diy);

        this.bindings.bind();

        // a change of template or class can hide or show the encounter set
        var handler = this;
        if (this.settingsListener != null)
            diy.settings.removePropertyChangeListener(this.settingsListener);
        this.settingsListener = new PropertyChangeListener({
            propertyChange: function () {
                try {
                    handler.updateCollectorTabs(diy);
                } catch (ex) {
                    Error.handleUncaught(ex);
                }
            },
        });
        diy.settings.addPropertyChangeListener(this.settingsListener);
    };

    // Adds a side's panels to the General tab and its tabs after the General
    // tab, before those of the back.
    FaceHandler.prototype.addFaceInterface = function (diy, faceIndex) {
        var tabPane = this.editor.getTabbedPane();
        var faceUi = this.faces[faceIndex].createInterface(
            diy,
            this.bindings,
            faceIndex
        );
        var side = { general: [], tabs: [] };
        var sideName = strings.string(
            faceIndex === FACE_FRONT ? 'AHLCG-Front' : 'AHLCG-Back'
        );
        var back =
            faceIndex === FACE_FRONT ? this.sideInterfaces[FACE_BACK] : null;

        var generalIndex =
            this.generalPanel.getComponentCount() -
            (back ? back.general.length : 0);
        for (let j = 0; j < faceUi.general.length; j++) {
            faceUi.general[j].panel.setTitle(
                faceUi.general[j].title + ': ' + sideName
            );
            let panel = faceUi.general[j].panel.realize();
            this.generalPanel['add(java.awt.Component,java.lang.Object,int)'](
                panel,
                GeneralHint,
                generalIndex + j
            );
            side.general.push(panel);
        }

        var tabIndex = tabPane.indexOfComponent(this.generalTab) + 1;
        if (faceIndex !== FACE_FRONT)
            tabIndex += this.sideInterfaces[FACE_FRONT].tabs.length;
        for (let j = 0; j < faceUi.tabs.length; j++) {
            faceUi.tabs[j].panel.editorTabScrolling = true;
            faceUi.tabs[j].panel.addToEditor(
                this.editor,
                faceUi.tabs[j].title + ': ' + sideName,
                null,
                null,
                tabIndex + j
            );
            side.tabs.push(tabPane.getComponentAt(tabIndex + j));
        }

        this.sideInterfaces[faceIndex] = side;
        this.generalPanel.revalidate();
        this.generalPanel.repaint();
    };

    // mirrors the portrait's image left to right, keeping its placement
    function mirrorPortrait(portrait) {
        var scale = portrait.getScale();
        var rotation = portrait.getRotation();
        var panX = portrait.getPanX();
        var panY = portrait.getPanY();
        portrait.setImage(
            portrait.getSource(),
            imageutils.ImageUtils.mirror(portrait.getImage(), true, false)
        );
        portrait.setScale(scale);
        portrait.setRotation(rotation);
        portrait.setPanX(panX);
        portrait.setPanY(panY);
    }

    // A side's art portraits, a mirror button for each, and the face's
    // $Artist<suffix>.
    // whether the back's art can be the front's: both sides have art of a
    // name
    FaceHandler.prototype.canShareArt = function () {
        var back = this.faces[FACE_BACK].portraits;
        return this.faces[FACE_FRONT].portraits.some(function (name) {
            return back.indexOf(name) >= 0;
        });
    };

    // $PortraitShare: the back shows the front's art, and its artist unless
    // it names its own
    FaceHandler.prototype.sharesArt = function (diy) {
        return (
            this.canShareArt() &&
            String(diy.settings.get('PortraitShare', '0')) === '1'
        );
    };

    // Default, Enable and Disable buttons bound to the portrait's
    // <key>-MirrorEdges; the back can show the front's art
    FaceHandler.prototype.createMirrorEdgesControl = function (
        portrait,
        faceIndex
    ) {
        var values = ['Default', 'Enable', 'Disable'];
        var buttons = values.map(function (value) {
            return new ui.radioButton(
                strings.string('AHLCG-MirrorEdges-' + value),
                false,
                null
            );
        });
        var group = new ui.buttonGroup(buttons, values);
        this.bindings.add(
            portrait.getBaseKey() + '-MirrorEdges',
            group,
            faceIndex === FACE_FRONT ? [FACE_FRONT, FACE_BACK] : [FACE_BACK]
        );
        var panel = new ui.Grid('insets 0');
        buttons.forEach(function (button) {
            panel.place(button, '');
        });
        return { panel: panel, group: group };
    };

    FaceHandler.prototype.createArtPanel = function (diy, faceIndex, both) {
        var face = this.faces[faceIndex];
        var first = faceIndex === FACE_FRONT ? 0 : this.art[FACE_FRONT].length;
        var panel = new ui.Grid();
        var controls = [];
        var side = both
            ? ': ' +
              strings.string(
                  faceIndex === FACE_FRONT ? 'AHLCG-Front' : 'AHLCG-Back'
              )
            : '';
        var options = new ui.Grid();
        options.setTitle(strings.string('AHLCG-Options') + side);

        if (faceIndex === FACE_BACK && this.canShareArt()) {
            let share = new ui.checkBox(
                strings.string('AHLCG-SharePortrait'),
                false,
                null
            );
            this.bindings.add('PortraitShare', share, [FACE_FRONT, FACE_BACK]);
            controls.push(share);
            options.place(share, 'wrap, span 2');
        }
        var artistField = new ui.textField('', 30);
        this.bindings.add(
            'Artist' + face.suffix(faceIndex),
            artistField,
            faceIndex === FACE_FRONT ? [FACE_FRONT, FACE_BACK] : [FACE_BACK]
        );
        controls.push(artistField);
        options.place(
            strings.string('AHLCG-Artist'),
            'align right',
            artistField,
            'pushx, growx'
        );

        this.art[faceIndex].forEach(function (portrait, j) {
            let imagePanel = new ui.portraitPanel(
                diy,
                first + j,
                strings.string('AHLCG-Portrait') + side
            );
            panel.place(imagePanel, 'wrap, pushx, growx');
            options.place(
                new ui.button(
                    strings.string('AHLCG-Mirror'),
                    null,
                    function mirror() {
                        try {
                            mirrorPortrait(portrait);
                            imagePanel.updatePanel();
                        } catch (ex) {
                            Error.handleUncaught(ex);
                        }
                    }
                ),
                'align right'
            );
            if (face.mirrorsArtEdges(face.portraits[j])) {
                let edges = this.createMirrorEdgesControl(portrait, faceIndex);
                controls.push(edges.group);
                options.place(
                    strings.string('AHLCG-MirrorEdges'),
                    'newline, align right',
                    edges.panel,
                    'span'
                );
            }
        }, this);
        panel.place(options, 'wrap, pushx, growx');

        return { panel: panel, controls: controls };
    };

    // Both sides' art and options share one tab after the sides' text tabs.
    FaceHandler.prototype.addArtInterface = function (diy) {
        var sides = [FACE_FRONT, FACE_BACK].filter(function (faceIndex) {
            return this.art[faceIndex].length > 0;
        }, this);
        if (sides.length === 0) return;
        var panel = new ui.Grid();
        var controls = [];
        sides.forEach(function (faceIndex) {
            let art = this.createArtPanel(diy, faceIndex, sides.length > 1);
            panel.place(art.panel, GeneralHint);
            controls = controls.concat(art.controls);
        }, this);
        panel.editorTabScrolling = true;
        var index = this.collectorTabIndex();
        panel.addToEditor(
            this.editor,
            strings.string('AHLCG-Portraits'),
            null,
            null,
            index
        );
        this.artTab = {
            component: this.editor.getTabbedPane().getComponentAt(index),
            controls: controls,
        };
    };

    FaceHandler.prototype.removeArtInterface = function () {
        if (this.artTab == null) return;
        this.artTab.controls.forEach(function (control) {
            this.bindings.remove(control);
        }, this);
        this.editor.getTabbedPane().remove(this.artTab.component);
        this.artTab = null;
    };

    FaceHandler.prototype.removeFaceInterface = function (diy, faceIndex) {
        var tabPane = this.editor.getTabbedPane();
        var side = this.sideInterfaces[faceIndex];

        this.faces[faceIndex].removeInterface(diy, this.bindings, faceIndex);
        for (let j = 0; j < side.general.length; j++) {
            this.generalPanel.remove(side.general[j]);
        }
        for (let j = 0; j < side.tabs.length; j++) {
            tabPane.remove(side.tabs[j]);
        }
        this.sideInterfaces[faceIndex] = null;
    };

    // Calls change, which replaces the face on a side, updating the open editor
    // in place: the side's controls, and new sheets, since templates can differ.
    FaceHandler.prototype.changeFace = function (diy, faceIndex, change) {
        this.bindings.flush();
        this.removeCollectorInterface();
        this.removeArtInterface();
        this.removeFaceInterface(diy, faceIndex);
        change();
        this.addFaceInterface(diy, faceIndex);
        this.addArtInterface(diy);
        this.addCollectorInterface(diy);
        this.editor.setGameComponent(diy);
        diy.markChanged(faceIndex);
    };

    FaceHandler.prototype.createFacePainter = function (diy, sheet, faceIndex) {
        this.boxes[faceIndex] = this.faces[faceIndex].createPainter(
            diy,
            sheet,
            faceIndex
        );
    };

    FaceHandler.prototype.createFrontPainter = function (diy, sheet) {
        this.createFacePainter(diy, sheet, FACE_FRONT);
    };

    FaceHandler.prototype.createBackPainter = function (diy, sheet) {
        this.createFacePainter(diy, sheet, FACE_BACK);
    };

    FaceHandler.prototype.paintFace = function (g, diy, sheet) {
        var faceIndex = sheet.getSheetIndex();
        var bothShow =
            String(diy.settings.get('ShowCollectionNumberFront', '1')) ===
                '1' &&
            String(diy.settings.get('ShowCollectionNumberBack', '1')) === '1';
        var face = this.faces[faceIndex];
        var art = {};
        face.portraits.forEach(function (name, j) {
            art[name] = this.art[faceIndex][j];
        }, this);
        if (faceIndex === FACE_BACK && this.sharesArt(diy)) {
            this.faces[FACE_FRONT].portraits.forEach(function (name, j) {
                if (name in art) art[name] = this.art[FACE_FRONT][j];
            }, this);
        }
        face.paint(
            g,
            diy,
            sheet,
            this.boxes[faceIndex],
            {
                collection: this.findPortrait('Collection'),
                encounter: this.findPortrait('Encounter'),
                suffix:
                    bothShow &&
                    this.showsCollectionNumber(FACE_FRONT) &&
                    this.showsCollectionNumber(FACE_BACK),
            },
            art
        );
    };

    FaceHandler.prototype.paintFront = function (g, diy, sheet) {
        this.paintFace(g, diy, sheet);
    };

    FaceHandler.prototype.paintBack = function (g, diy, sheet) {
        this.paintFace(g, diy, sheet);
    };

    FaceHandler.prototype.onClear = function (diy) {
        this.setDefaults(diy);
    };

    // A portrait saved under another key, such as a legacy handler's, moved
    // to the faces' key; its image, pan and scale are kept.
    FaceHandler.prototype.adoptPortrait = function (kind, portrait) {
        var key = this.kindKey(kind);
        if (String(portrait.getBaseKey()) === key) return fitWhole(portrait);

        var adopted = new DefaultPortrait(key, portrait);
        adopted.facesToUpdate = [FACE_FRONT, FACE_BACK];
        adopted.backgroundFilled = false;
        return fitWhole(adopted);
    };

    // An art portrait saved under another key, moved to the key of the one
    // created in its place, with that one's settings.
    FaceHandler.prototype.adoptArt = function (portrait, created) {
        var key = String(created.getBaseKey());
        if (String(portrait.getBaseKey()) === key) return portrait;

        var adopted = new DefaultPortrait(key, portrait);
        adopted.facesToUpdate = created.facesToUpdate;
        adopted.backgroundFilled = created.backgroundFilled;
        return adopted;
    };

    // The portraits a save from before this version holds, in order, or null
    // if it holds those of the faces: 'Collection' or 'Encounter' for a set,
    // [ faceIndex, name ] for art and null for one that is dropped. Called
    // after the upgrade, while diy.version is the saved version.
    FaceHandler.prototype.legacyPortraits = function (diy) {
        return this.config.legacyPortraits || null;
    };

    // Reads the portraits listed by legacyPortraits into the faces' art and
    // sets; those the faces don't use are dropped. Returns the saved key of
    // the encounter portrait read, or null.
    FaceHandler.prototype.readLegacyPortraits = function (diy, ois, list) {
        var saved = null;
        for (let i = 0; i < list.length; i++) {
            let portrait;
            try {
                portrait = ois.readObject();
            } catch (ex) {
                return saved;
            }
            let entry = list[i];
            if (entry == null) continue;
            if (typeof entry === 'string') {
                let k = this.portraitKinds.indexOf(entry);
                if (k < 0) continue;
                if (entry === 'Encounter')
                    saved = String(portrait.getBaseKey());
                this.portraits[k] = this.adoptPortrait(entry, portrait);
                Collector.update(diy, entry, this.portraits[k]);
                continue;
            }
            let j = this.faces[entry[0]].portraits.indexOf(entry[1]);
            if (j < 0) continue;
            this.art[entry[0]][j] = this.adoptArt(
                portrait,
                this.art[entry[0]][j]
            );
        }
        return saved;
    };

    // Reads the faces' art, then their sets, each kept as created if the
    // save ends first. Returns the saved key of the encounter portrait read,
    // or null.
    FaceHandler.prototype.readPortraits = function (diy, ois) {
        var saved = null;
        this.art.forEach(function (portraits) {
            for (let j = 0; j < portraits.length; j++) {
                try {
                    portraits[j] = this.adoptArt(
                        ois.readObject(),
                        portraits[j]
                    );
                } catch (ex) {
                    return;
                }
            }
        }, this);
        this.portraitKinds.forEach(function (kind, i) {
            // a save from before the faces used this set has no portrait
            let portrait;
            try {
                portrait = ois.readObject();
            } catch (ex) {
                return;
            }
            if (kind === 'Encounter') saved = String(portrait.getBaseKey());
            this.portraits[i] = this.adoptPortrait(kind, portrait);
            Collector.update(diy, kind, this.portraits[i]);
        }, this);
        return saved;
    };

    // The clip a saved encounter icon was placed in: the one the card kept,
    // else that of a legacy key it was saved under; null when it is the
    // faces' own.
    function savedClip(diy, key, kept) {
        if (kept != null) return kept;
        return key == null || key === SHARED_KEY ? null : clipOf(diy, key);
    }

    FaceHandler.prototype.onRead = function (diy, ois) {
        diy.faceStyle = diyLibrary.FaceStyle.TWO_FACES;
        FaceUtils.clearBleedMargin(diy);
        this.upgrade(diy);
        // an older save lacks the settings the faces added since
        if (diy.version < this.version) {
            for (let i = 0; i < this.faces.length; i++) {
                this.faces[i].setDefaults(diy, i, true);
            }
            this.setFaceTemplates(diy);
        }

        // the clip a card saved before each face had its own encounter
        // portrait keeps
        var kept = diy.settings.getRegion(CARD_CLIP_KEY);
        diy.settings.reset(CARD_CLIP_KEY);
        this.updateCollector(diy);
        var legacy =
            diy.version < this.version ? this.legacyPortraits(diy) : null;
        var saved =
            legacy != null
                ? this.readLegacyPortraits(diy, ois, legacy)
                : this.readPortraits(diy, ois);
        var encounter = this.findPortrait('Encounter');
        if (encounter != null)
            refitEncounter(
                encounter,
                savedClip(diy, saved, kept),
                clipOf(diy, String(encounter.getBaseKey())),
                diy.version < SET_ICONS_FIT_SINCE
            );
        if (diy.version < this.version && this.config.upgradeArt)
            this.config.upgradeArt(diy, this.art);

        diy.setCornerRadius(8);
        diy.version = this.version;
    };

    FaceHandler.prototype.onWrite = function (diy, oos) {
        this.allPortraits().forEach(function (portrait) {
            oos.writeObject(portrait);
        });
    };

    // settings of the component that a converted card doesn't keep: those
    // the template keys hold
    FaceHandler.prototype.componentSettingKeys = function () {
        var keys = [];
        this.templateKeys.forEach(function (key) {
            keys.push(key + '-template', key + '-bleed-margin', key + '-dpi');
        });
        return keys;
    };

    // Converting to a flexible card: the card gets this card's settings and
    // the ids of its faces, which its handler applies (see
    // FaceChoiceHandler.onConvertTo). Cancels the conversion when a face has
    // no id.
    FaceHandler.prototype.onConvertFrom = function (diy, session) {
        var target = session.getTarget();
        if (
            typeof target.getHandlerScript !== 'function' ||
            String(target.getHandlerScript()) !== FlexibleScript
        )
            return;

        var FlexibleFaces = require('handlers/FlexibleFaces');
        var ids = this.faces.map(FlexibleFaces.idOf);
        if (ids.indexOf(null) >= 0) {
            session.cancel('no flexible face for ' + diy.handlerScript);
            return;
        }
        session.copyAllSettings();
        this.componentSettingKeys().forEach(function (key) {
            target.settings.reset(key);
        });
        target.settings.set('FrontFace', ids[FACE_FRONT]);
        target.settings.set('BackFace', ids[FACE_BACK]);
    };

    return FaceHandler;
});
