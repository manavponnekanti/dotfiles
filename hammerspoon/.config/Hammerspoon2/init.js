// =============================================================================
// Hammerspoon 2 config: one caps-lock "hyper" layer for everything.
//
// Caps Lock and Right ⌘ are remapped to F19 at the HID level by a LaunchDaemon
// (dotfiles/keyboard/local.keyremap.plist). Holding F19 enters the `hyper`
// modal; every binding below lives inside it. Hold caps + Tab to see them all.
//
// Sections, in load order:
//   Core          shared helpers, styling, the hyper modal, the binding registry
//   Windows       tiling, centring, moving to the next display
//   Deeplinks     Shottr and Alfred URLs
//   System        AirPods, clearing notifications, reload
//   Caps + click  middle click, and ⌘ + click to search Google for a selection
//   Mic mute      system-wide input mute with a menu bar indicator
//   Flowmodoro    count-up focus timer with a palette and app blocking
//   Apps          launch / focus / hide apps, plus assign mode (apps.json)
//   Cheatsheet    the caps + Tab overlay
//
// Apps loads last on purpose: it takes every 0–9 / a–z key the other sections
// have not claimed, so a new binding elsewhere automatically wins its key.
//
// Types: jsconfig.json checks this file against the hammerspoon.d.ts that ships
// inside the app. After a Hammerspoon update, run
//   npx -y -p typescript tsc -p ~/.config/Hammerspoon2/jsconfig.json
// to catch any API that changed.
// =============================================================================

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------

// Cap how long one Accessibility call may block. The macOS default is ~6 s, so
// one wedged app could freeze every hotkey. This resets on every load.
hs.accessibilityTimeout = 1;

// Every window move is instant; there is no animation anywhere in this config.
hs.window.animationDuration = 0;

// Lets the `hs2` command-line tool talk to this config.
hs.ipc.start();

// --- UI kit -----------------------------------------------------------------
// Every overlay is an hs.ui window: a SwiftUI view tree built once and reused.
// Four rules of hs.ui's layout drive everything below (they are easy to trip
// over, and each one produced a broken layout here at some point):
//
//   1. frame() sizes against the WHOLE WINDOW, never the parent, and a side you
//      leave out becomes "fill the window". So frame() is only ever given both
//      sides, in points, and only to shapes.
//   2. Stacks centre their children and size themselves to them. A row is left-
//      aligned by ending it with spacer(), which stretches to the width offered.
//   3. Only stacks take padding() and spacing(); only text takes font() and
//      foregroundColor(); only shapes take fill(), stroke() and cornerRadius().
//   4. A shape without a frame fills its parent, which is exactly what a card's
//      background inside a zstack wants.
//
// Because every row has a fixed, known height (the keycap's), the window can be
// sized exactly from the number of rows, so nothing is ever squeezed or clipped.

const ui = {
    color: {
        card: "#262628", // opaque: any translucency lets bright text behind bleed through
        edge: "#FFFFFF26",
        text: "#FFFFFFEB",
        muted: "#FFFFFF8C",
        keycap: "#FFFFFF1F",
        rule: "#FFFFFF1A",
    },
    font: {
        label: HSFont.system(13),
        key: HSFont.system(12, "medium"),
        heading: HSFont.system(11, "semibold"),
        // Fixed-width digits, so a ticking clock doesn't jitter sideways.
        clock: HSFont.custom("Menlo", 34),
    },
    radius: 14,
    pad: 20, // inside the card's edge
    rowHeight: 22, // keycap height; every row is exactly this tall
    rowGap: 6,
    headingHeight: 14, // 11 pt text
    ruleGap: 6, // between a heading and its rule, and the rule and the rows
};

/**
 * A keycap: the key's symbol centred on a small rounded tile.
 * @param {HSUIWindow} w
 * @param {string} key
 * @param {number} width
 */
function keycap(w, key, width) {
    w.zstack((z) => {
        z.rectangle().fill(ui.color.keycap).cornerRadius(5).frame({ w: width, h: ui.rowHeight });
        z.text(key).font(ui.font.key).foregroundColor(ui.color.text);
    });
}

/**
 * One left-aligned "keycap · label" line. It stretches to the width offered.
 * @param {HSUIWindow} w
 * @param {string} key
 * @param {string | HSString} label
 * @param {number} keyWidth
 */
function shortcutRow(w, key, label, keyWidth) {
    w.hstack((r) => {
        keycap(r, key, keyWidth);
        r.text(label).font(ui.font.label).foregroundColor(ui.color.text);
        r.spacer();
    }).spacing(10);
}

/**
 * A borderless card window floating over everything (fullscreen apps and all
 * Spaces included), centred in the usable area of a screen. It never takes
 * keyboard focus. hs.ui windows can't move once created, so callers build one
 * per screen and cache it.
 * @param {HSScreen} screen
 * @param {number} w
 * @param {number} h
 * @param {(w: HSUIWindow) => void} content  laid out inside the card's padding
 */
function card(screen, w, h, content) {
    const f = screen.frame;
    return hs.ui.window({
        x: Math.round(f.x + (f.w - w) / 2),
        y: Math.round(f.y + (f.h - h) / 2),
        w,
        h,
    })
        .titled(false)
        .level("status")
        .behaviorList(["canJoinAllSpaces", "fullScreenAuxiliary"])
        .backgroundColor("clear")
        .zstack((z) => {
            z.rectangle().fill(ui.color.card).cornerRadius(ui.radius);
            z.rectangle().stroke(ui.color.edge).strokeWidth(1).cornerRadius(ui.radius);
            z.vstack((body) => content(body)).spacing(0).padding(ui.pad);
        });
}

/** @type {HSUIAlert | null} */
let lastAlert = null;

/**
 * Show a short message, replacing the previous one instead of stacking below it.
 * @param {string} message
 * @param {number} [seconds]
 */
function flash(message, seconds = 1.5) {
    lastAlert?.close();
    lastAlert = hs.ui.alert(message).duration(seconds).show();
}

/** The screen under the mouse pointer: where every overlay appears. */
function activeScreen() {
    return hs.mouse.getCurrentScreen() ?? hs.screen.main() ?? hs.screen.all()[0];
}

// --- The hyper modal --------------------------------------------------------

const F19 = "f19";
const hyper = hs.hotkey.createModal();

/**
 * Everything bound in the hyper layer, in the order it was bound, for the
 * cheatsheet and for Apps to work out which keys are still free.
 * @typedef {{ mods: string[], key: string, group: string, label: string | (() => string | null) }} Binding
 * @type {Map<string, Binding>}
 */
const bindings = new Map();

/**
 * @param {string[]} mods
 * @param {string} key
 */
const bindingId = (mods, key) => [...mods].sort().join("+") + ":" + key;

/** Hooks other sections attach to the layer's edges (set further down). */
const layer = {
    /** @type {() => void} Runs when caps goes down, before any binding. */
    onEnter: () => {},
    /** @type {() => void} Runs when caps comes up. */
    onExit: () => {},
};

/**
 * Bind caps + [mods] + key. A key bound twice is a config mistake, so it throws
 * instead of silently shadowing the first binding.
 * @param {string[]} mods
 * @param {string} key
 * @param {string} group      cheatsheet heading
 * @param {Binding["label"]} label  cheatsheet text; a function is re-read on each show, and returning null hides the row
 * @param {() => void} fn
 */
function bind(mods, key, group, label, fn) {
    const id = bindingId(mods, key);
    if (bindings.has(id)) throw new Error(`caps+${id} is bound twice`);
    bindings.set(id, { mods, key, group, label });
    hyper.bind(mods, key, () => {
        cheatsheet.hide();
        fn();
    });
}

function enterHyper() {
    if (hyper.isActive) return;
    layer.onEnter();
    hyper.enter();
}

function exitHyper() {
    if (!hyper.isActive) return;
    hyper.exit();
    cheatsheet.hide();
    layer.onExit();
}

// F19 down enters the layer, F19 up leaves it. The ⌘ variant lets you press ⌘
// before caps for the caps + ⌘ bindings, in either order.
for (const mods of [[], ["cmd"]]) hs.hotkey.bind(mods, F19, enterHyper, exitHyper);

// A key-up lost across sleep or the lock screen would leave the layer stuck on.
hs.power.on("systemDidWake", exitHyper);
hs.power.on("screensDidUnlock", exitHyper);

// --- Feature isolation ------------------------------------------------------

/** @type {string[]} */
const failed = [];

/**
 * Set up one section. A section that throws is reported and skipped, so one
 * mistake never takes down every other binding (or the reload key).
 * @param {string} name
 * @param {() => void} setup
 */
function feature(name, setup) {
    try {
        setup();
    } catch (e) {
        failed.push(name);
        console.error(`${name} failed to load: ${e?.message ?? e}`);
    }
}

/** Single shutdown hook; sections register what must happen on quit. */
/** @type {Array<(reason: "reload" | "quit") => void>} */
const shutdownHooks = [];
hs.onShutdown = (reason) => {
    for (const hook of shutdownHooks) {
        try { hook(reason); } catch (e) { console.error(e?.message ?? e); }
    }
};

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

feature("Windows", () => {
    // One pixel between neighbouring tiles keeps adjacent window edges visible.
    // Edges that touch the screen's edge stay flush.
    const GAP = 1;

    /** The window to act on. Some apps (Office) briefly report no focused window. */
    function targetWindow() {
        return hs.window.focusedWindow() ?? hs.application.frontmost()?.mainWindow ?? null;
    }

    /**
     * Place the window at a fraction of its screen's usable area (menu bar and
     * Dock excluded), in one move-and-resize.
     * @param {{x: number, y: number, w: number, h: number}} unit
     */
    function tile(unit) {
        const win = targetWindow();
        const screen = win?.screen;
        if (!win || !screen) return;

        const f = screen.frame;
        const x1 = Math.round(f.x + f.w * unit.x);
        const y1 = Math.round(f.y + f.h * unit.y);
        let x2 = Math.round(f.x + f.w * (unit.x + unit.w));
        let y2 = Math.round(f.y + f.h * (unit.y + unit.h));
        if (unit.x + unit.w < 1) x2 -= GAP;
        if (unit.y + unit.h < 1) y2 -= GAP;

        const target = new HSRect(x1, y1, x2 - x1, y2 - y1);
        win.moveAndResize(target, 0);

        // An app with a minimum size (Calendar is wider than half a laptop
        // screen) keeps its own width, which can leave it hanging off a right
        // or bottom edge. Slide it back on screen once.
        const actual = win.frame;
        if (actual && !actual.inside(f)) win.position = actual.fit(f).origin;
    }

    /** @type {Array<[string[], string, string, {x: number, y: number, w: number, h: number}]>} */
    const tiles = [
        [[], "k", "Maximise", { x: 0, y: 0, w: 1, h: 1 }],
        [[], "j", "Left half", { x: 0, y: 0, w: 1 / 2, h: 1 }],
        [[], "l", "Right half", { x: 1 / 2, y: 0, w: 1 / 2, h: 1 }],
        [["cmd"], "j", "Left ⅔", { x: 0, y: 0, w: 2 / 3, h: 1 }],
        [["cmd"], "l", "Right ⅓", { x: 2 / 3, y: 0, w: 1 / 3, h: 1 }],
        [[], "[", "Top-left quarter", { x: 0, y: 0, w: 1 / 2, h: 1 / 2 }],
        [[], "]", "Top-right quarter", { x: 1 / 2, y: 0, w: 1 / 2, h: 1 / 2 }],
        [[], "'", "Bottom-left quarter", { x: 0, y: 1 / 2, w: 1 / 2, h: 1 / 2 }],
        [[], "\\", "Bottom-right quarter", { x: 1 / 2, y: 1 / 2, w: 1 / 2, h: 1 / 2 }],
    ];
    for (const [mods, key, label, unit] of tiles) bind(mods, key, "Windows", label, () => tile(unit));

    bind([], "u", "Windows", "Centre", () => {
        targetWindow()?.centerOnScreen(null, { ensureInBounds: true, duration: 0 });
    });

    bind([], "h", "Windows", "Next display", () => {
        const win = targetWindow();
        const screen = win?.screen;
        if (!win || !screen) return;
        const next = screen.next();
        if (next.id === screen.id) return;

        // Keeps the window's relative position and scales it to the new screen.
        win.moveToScreen(next, { ensureInBounds: true, duration: 0 });
    });
});

// ---------------------------------------------------------------------------
// Deeplinks: one line per URL. Alfred links need an External Trigger with the
// same id in that workflow.
// ---------------------------------------------------------------------------

feature("Deeplinks", () => {
    /** @type {Array<[string[], string, string, string, string]>} */
    const links = [
        [[], "4", "Shottr", "Show last capture", "shottr://show"],
        [[], "5", "Shottr", "Scrolling capture", "shottr://grab/scrolling"],
        [["cmd"], "n", "Alfred", "Search Bear", "alfred://runtrigger/local.alfred-bear-fts/search/"],
        [["cmd"], "d", "Alfred", "Browse Downloads", "alfred://runtrigger/net.ponnekanti.misc/downloads/"],
        [["cmd"], "y", "Alfred", "Browse Y4", "alfred://runtrigger/net.ponnekanti.misc/y4/"],
    ];
    for (const [mods, key, group, label, url] of links) {
        bind(mods, key, group, label, () => hs.urlevent.openURL(url));
    }
});

// ---------------------------------------------------------------------------
// System
// ---------------------------------------------------------------------------

feature("System", () => {
    bind(["cmd"], "r", "System", "Reload config", () => hs.reload());

    // --- AirPods: hs.bluetooth connects directly; connect() times out at 20 s.
    const AIRPODS = "54-2a-43-0d-49-cf";

    bind(["cmd"], "b", "System", "Connect AirPods", async () => {
        if (!hs.permissions.checkBluetooth() && !(await hs.permissions.requestBluetooth())) {
            flash("Hammerspoon needs Bluetooth access");
            return;
        }
        const airpods = hs.bluetooth.device(AIRPODS);
        if (!airpods) return flash("AirPods aren't paired");
        const name = airpods.name ?? "AirPods";
        if (airpods.isConnected) return flash(`${name} already connected`);

        flash(`Connecting ${name}…`, 20);
        try {
            await airpods.connect();
            flash(`Connected ${name}`);
        } catch (e) {
            flash(`Couldn't connect ${name}`);
            console.error(`AirPods: ${e?.message ?? e}`);
        }
    });

    // --- Clear notifications ------------------------------------------------
    // Notification Centre has no API, so this goes through Accessibility, the
    // same way Banner Be Gone does: every banner and alert has a subrole that
    // starts with AXNotificationCenter, and its last action is always Close /
    // Clear, whatever the system language. Clearing one re-lays out the rest,
    // so find and close the first one repeatedly until three looks in a row
    // come up empty. Each step is one ~8 ms search, chained on a timer so
    // Hammerspoon never blocks.

    /** @returns {HSAXElement | null} */
    function firstNotification() {
        const app = hs.application.matchingBundleID("com.apple.notificationcenterui")?.axElement();
        if (!app) return null;
        /** @param {HSAXElement} el @param {number} depth @returns {HSAXElement | null} */
        const search = (el, depth) => {
            if (depth > 7) return null;
            for (const child of el.children()) {
                if (child.subrole?.startsWith("AXNotificationCenter")) return child;
                const hit = search(child, depth + 1);
                if (hit) return hit;
            }
            return null;
        };
        // Only the windows: the app's menu bar is large and never holds banners.
        for (const win of app.children()) {
            if (win.role !== "AXWindow") continue;
            const hit = search(win, 1);
            if (hit) return hit;
        }
        return null;
    }

    bind([], "delete", "System", "Clear notifications", () => {
        let misses = 0;
        let cleared = 0;
        const step = () => {
            const note = firstNotification();
            if (note) {
                misses = 0;
                const actions = note.actionNames();
                try {
                    note.performAction(actions[actions.length - 1]);
                    cleared += 1;
                } catch (e) {
                    misses += 1;
                }
            } else {
                misses += 1;
            }
            if (misses < 3 && cleared < 50) hs.timer.doAfter(0.05, step);
        };
        step();
    });
});

// ---------------------------------------------------------------------------
// Caps + click. One event tap on the left mouse button, switched on only while
// caps is down, so ordinary clicks never pass through JavaScript.
//
//   caps + click / drag   the middle mouse button (open a link in a new tab,
//                         close a tab, middle-drag). HS2 can't see how many
//                         fingers are on the trackpad, so caps stands in for a
//                         three-finger click.
//   caps + ⌘ + click      search Google for the selected text. The click is
//                         swallowed, so it doesn't clear the selection.
// ---------------------------------------------------------------------------

feature("Caps + click", () => {
    const T = hs.eventtap.eventTypes;
    const MIDDLE = 2; // button number
    /** @type {Record<number, number>} each left-button event and its middle-button twin */
    const TWIN = {
        [T.leftMouseDown]: T.otherMouseDown,
        [T.leftMouseDragged]: T.otherMouseDragged,
        [T.leftMouseUp]: T.otherMouseUp,
    };
    const SEARCH = "https://www.google.com/search?q=";

    /**
     * The frontmost app's selected text. Accessibility first, which leaves the
     * clipboard alone; apps that don't expose a selection that way (web pages
     * in some browsers) get a copy instead, after which the clipboard is put
     * back exactly as it was.
     * @returns {Promise<string | null>}
     */
    async function selectedText() {
        const viaAX = hs.ax.focusedElement()?.attributeValue("AXSelectedText");
        if (typeof viaAX === "string" && viaAX.trim()) return viaAX;

        const app = hs.application.frontmost();
        if (!app) return null;
        const saved = hs.pasteboard.readItems();
        const copied = new Promise((resolve) => {
            const done = (/** @type {boolean} */ ok) => {
                hs.pasteboard.off("change", onChange);
                timeout.stop();
                resolve(ok);
            };
            const onChange = () => done(true);
            const timeout = hs.timer.doAfter(1, () => done(false));
            hs.pasteboard.on("change", onChange);
        });
        // Sent to the app directly, so the caps layer's own hotkeys never see it.
        hs.eventtap.keyStroke(["cmd"], "c", app);
        if (!(await copied)) return null;
        const text = hs.pasteboard.readString();
        hs.pasteboard.writeItems(saved);
        return text;
    }

    async function searchSelection() {
        const text = (await selectedText())?.trim().replace(/\s+/g, " ");
        if (!text) return flash("Nothing selected");
        hs.urlevent.openURL(SEARCH + encodeURIComponent(text.slice(0, 500)));
    }

    /** What the press in progress is for: null when it isn't ours. */
    let press = /** @type {"middle" | "search" | null} */ (null);

    const tap = hs.eventtap.addWatcher(Object.keys(TWIN).map(Number), (event) => {
        // A press that began before caps went down passes through untouched;
        // one still held when caps comes up is finished the way it started.
        if (event.code === T.leftMouseDown) press = event.flags.includes("cmd") ? "search" : "middle";
        else if (press === null) return hs.eventtap.emit;

        if (press === "middle") {
            const { x, y } = event.location;
            const twin = hs.eventtap.makeMouseEvent(TWIN[event.code], x, y, MIDDLE);
            if (!twin) return hs.eventtap.emit;
            twin.flags = event.flags.filter((f) => f !== "fn");
            twin.post();
        }

        if (event.code === T.leftMouseUp) {
            if (press === "search") searchSelection().catch((e) => console.error(`search: ${e?.message ?? e}`));
            press = null;
            if (!hyper.isActive) tap?.stop();
        }
        return hs.eventtap.consume;
    });
    if (!tap) throw new Error("couldn't create the click watcher");

    const previousOnEnter = layer.onEnter;
    layer.onEnter = () => {
        previousOnEnter();
        tap.start();
    };
    const previousOnExit = layer.onExit;
    layer.onExit = () => {
        previousOnExit();
        if (press === null) tap.stop();
    };

    // Event taps outlive the JavaScript that made them unless removed.
    shutdownHooks.push(() => hs.eventtap.removeWatcher(tap));

    // Not hotkeys, so they are only described for the cheatsheet.
    bindings.set(bindingId([], "click"), { mods: [], key: "click", group: "System", label: "Middle click" });
    bindings.set(bindingId(["cmd"], "click"), { mods: ["cmd"], key: "click", group: "System", label: "Google selection" });
});

// ---------------------------------------------------------------------------
// Mic mute: mutes every input device, keeps them muted, and shows a menu bar
// icon while muted. The state survives reloads and crashes; quitting
// Hammerspoon unmutes, so the mic can never stay silently muted with no icon.
// ---------------------------------------------------------------------------

feature("Mic mute", () => {
    const STATE = "micmute.muted";
    // Input levels of devices that have no mute control and are muted by
    // turning their volume to 0, keyed by device uid. Kept in userdefaults so
    // a crash can't lose them.
    const LEVELS = "micmute.levels";

    let muted = hs.userdefaults.get(STATE) === true;
    const icon = hs.menubar.create(true);

    /** Aggregate devices are skipped: the real devices inside them get muted directly. */
    const mics = () => hs.audiodevice.allInputDevices().filter((d) => d.transportType !== "aggregate");

    /** @param {HSAudioDevice} d */
    const isSilent = (d) => d.inputMuted || d.inputVolume === 0;

    /** @param {HSAudioDevice} d */
    function silence(d) {
        if (isSilent(d)) return;
        d.inputMuted = true;
        if (d.inputMuted || d.inputVolume == null) return;
        // No mute control on this device: remember its level, then zero it.
        const levels = hs.userdefaults.get(LEVELS) ?? {};
        if (!(d.uid in levels)) {
            levels[d.uid] = d.inputVolume;
            hs.userdefaults.set(LEVELS, levels);
        }
        d.inputVolume = 0;
    }

    /** @param {HSAudioDevice} d */
    function restore(d) {
        if (d.inputMuted) d.inputMuted = false;
        const levels = hs.userdefaults.get(LEVELS) ?? {};
        if (d.uid in levels) {
            d.inputVolume = levels[d.uid];
            delete levels[d.uid];
            hs.userdefaults.set(LEVELS, levels);
        }
    }

    // While muted, each device is watched: if an app (Zoom, FaceTime…) unmutes
    // it or raises its level, it is silenced again straight away.
    /** @type {Map<string, {device: HSAudioDevice, listener: () => void}>} */
    const watched = new Map();

    /** @param {HSAudioDevice} d */
    function watch(d) {
        if (watched.has(d.uid)) return;
        const listener = () => {
            if (!muted) return;
            silence(d);
            refresh();
        };
        d.on("min", listener);
        d.on("vmin", listener);
        watched.set(d.uid, { device: d, listener });
    }

    function unwatchAll() {
        for (const { device, listener } of watched.values()) {
            device.off("min", listener);
            device.off("vmin", listener);
        }
        watched.clear();
    }

    /** Menu bar icon: hidden when live, a slashed mic when muted, a warning if any device stayed live. */
    function refresh() {
        if (!muted) {
            icon.hide();
            return;
        }
        const leaky = mics().some((d) => !isSilent(d));
        icon.setIcon(HSImage.fromSymbol(leaky ? "exclamationmark.triangle.fill" : "mic.slash.fill"));
        icon.setTooltip(leaky ? "Some microphones could not be muted" : "Microphone muted");
        icon.show();
    }

    icon.setMenu(() => [
        ...mics().map((d) => ({ title: `${d.name}: ${isSilent(d) ? "muted" : "LIVE"}`, disabled: true })),
        { title: "-" },
        { title: "Unmute", fn: () => setMuted(false) },
    ]);

    /** @param {boolean} on */
    function setMuted(on) {
        muted = on;
        hs.userdefaults.set(STATE, on);
        if (on) {
            for (const d of mics()) {
                silence(d);
                watch(d);
            }
        } else {
            unwatchAll();
            for (const d of mics()) restore(d);
        }
        refresh();
    }

    // A microphone plugged in (or AirPods connecting) while muted is muted too.
    hs.audiodevice.on("dev+", (device) => {
        if (!muted || !device || !("isInput" in device) || !device.isInput) return;
        if (device.transportType === "aggregate") return;
        silence(device);
        watch(device);
        refresh();
    });
    hs.audiodevice.on("dev-", (gone) => {
        if (gone && "uid" in gone) watched.delete(gone.uid);
        if (muted) refresh();
    });

    bind(["cmd"], "m", "System", () => (muted ? "Unmute microphone" : "Mute microphone"), () => {
        setMuted(!muted);
        flash(muted ? "Microphone muted" : "Microphone live");
    });

    shutdownHooks.push((reason) => {
        if (reason === "quit" && muted) setMuted(false);
    });

    // Re-apply a mute that was on before this reload (or before a crash).
    if (muted) setMuted(true);
});

// ---------------------------------------------------------------------------
// Flowmodoro: a count-up focus timer. Ending a session earns a break of a fifth
// of the time worked. The "Flowmodoro" Shortcut does the side effects (Focus
// mode, break timer, Background Sounds, logging to Calendar); this section
// keeps time, shows the palette and quits distracting apps during a session.
// ---------------------------------------------------------------------------

feature("Flowmodoro", () => {
    const SHORTCUT = "Flowmodoro";
    const STATE = "flowmodoro.startedAt"; // epoch seconds while running
    const MIN_SESSION = 10 * 60; // shorter sessions are discarded, not logged
    const BREAK_RATIO = 5;
    const CALENDAR = "Personal";

    // Quit on sight while a session runs. Bundle IDs only, so a renamed app
    // can't slip through and an unrelated app can't be caught.
    const BLOCKED = new Set([
        "com.apple.MobileSMS", // Messages
        "net.whatsapp.WhatsApp",
        "ru.keepcoder.Telegram",
        "org.telegram.desktop",
        "ph.telegra.Telegraph",
        "com.automattic.beeper.desktop",
    ]);
    // kill() is a polite quit that a save sheet can ignore; force it after this.
    const FORCE_QUIT_AFTER = 5;

    /** @returns {number | null} */
    const startedAt = () => {
        const value = hs.userdefaults.get(STATE);
        return typeof value === "number" ? value : null;
    };
    const now = () => Math.floor(Date.now() / 1000);

    /** @param {number} seconds */
    function duration(seconds) {
        const s = Math.max(0, Math.round(seconds));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const mmss = `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
        return h ? `${h}:${mmss}` : mmss;
    }

    /**
     * Run the Shortcut with text input. hs.shortcuts.run() can't pass input,
     * so this calls the shortcuts CLI with a temporary input file.
     * @param {string} input
     */
    async function runShortcut(input) {
        const path = `${hs.fs.tempDirectory().replace(/\/$/, "")}/flowmodoro-${Date.now()}.txt`;
        if (!hs.fs.write(path, input)) {
            flash("Flowmodoro couldn't write its input file");
            return;
        }
        try {
            await hs.task.runAsync("/usr/bin/shortcuts", ["run", SHORTCUT, "--input-path", path], { timeout: 30 });
        } catch (e) {
            flash(`Flowmodoro: ${e?.stderr?.trim() || e?.message || "Shortcut failed"}`, 4);
        } finally {
            hs.fs.deletePath(path);
        }
    }

    // --- App blocking -------------------------------------------------------

    /** @type {Map<number, HSTimer>} pid → pending force quit */
    const pendingForceQuits = new Map();

    /** @param {HSApplication | null} app */
    function block(app) {
        if (!app?.bundleID || !BLOCKED.has(app.bundleID) || pendingForceQuits.has(app.pid)) return;
        const pid = app.pid;
        app.kill();
        flash(`${app.name ?? "App"} closed: Flowmodoro is running`, 2.5);
        pendingForceQuits.set(pid, hs.timer.doAfter(FORCE_QUIT_AFTER, () => {
            pendingForceQuits.delete(pid);
            // The pid may have been reused by now; only force a blocked app.
            const survivor = hs.application.fromPID(pid);
            if (startedAt() !== null && survivor?.bundleID && BLOCKED.has(survivor.bundleID)) survivor.kill9();
        }));
    }

    function startBlocking() {
        hs.application.on("didLaunch", block);
        hs.application.on("didActivate", block);
        for (const app of hs.application.runningApplications()) block(app);
    }

    function stopBlocking() {
        hs.application.off("didLaunch", block);
        hs.application.off("didActivate", block);
        for (const timer of pendingForceQuits.values()) timer.stop();
        pendingForceQuits.clear();
    }

    // --- Session ------------------------------------------------------------

    function startOrEnd() {
        const started = startedAt();
        if (started === null) {
            hs.userdefaults.set(STATE, now());
            startBlocking();
            runShortcut("start");
            flash("Flowmodoro started");
            return;
        }

        const elapsed = now() - started;
        hs.userdefaults.clear(STATE);
        stopBlocking();

        if (elapsed > MIN_SESSION) {
            runShortcut([elapsed, BREAK_RATIO, "caltrue", CALENDAR].join("\n"));
            flash(`Flowmodoro ended · ${duration(elapsed)} · ${duration(elapsed / BREAK_RATIO)} break`, 3);
        } else {
            runShortcut(String(elapsed));
            flash(`Flowmodoro discarded · ${duration(elapsed)} · under ${duration(MIN_SESSION)}`, 3);
        }
    }

    // --- Palette ------------------------------------------------------------
    // caps + 2 toggles it; Esc also closes it. Its own keys (j / k / l / esc)
    // live in a second modal that is only active while caps is up: HS2 refuses
    // a second hotkey on a key another enabled hotkey holds, and the hyper
    // layer owns j / k / l for tiling. So caps going down suspends the
    // palette's keys (it stays on screen) and caps coming up resumes them.

    // Live values: the window is built once per screen and these update it.
    const clock = hs.ui.string("00:00");
    const startLabel = hs.ui.string("Start session");
    /** @type {HSTimer | null} */
    let ticker = null;
    /** @type {HSUIWindow | null} */
    let shown = null;
    /** @type {Map<number, HSUIWindow>} one palette per screen, built on first use */
    const palettes = new Map();

    function tick() {
        const started = startedAt();
        clock.set(duration(started === null ? 0 : now() - started));
        startLabel.set(started === null ? "Start session" : "End session");
    }

    // Layout (all heights fixed): clock 40 · gap 16 · 4 rows
    const PALETTE = { w: 300, clock: 40, gap: 16, rows: 4 };
    PALETTE.h = 2 * ui.pad + PALETTE.clock + PALETTE.gap
        + PALETTE.rows * ui.rowHeight + (PALETTE.rows - 1) * ui.rowGap;

    /** @param {HSScreen} screen */
    function buildPalette(screen) {
        return card(screen, PALETTE.w, PALETTE.h, (body) => {
            body.text(clock).font(ui.font.clock).foregroundColor(ui.color.text);
            body.rectangle().fill("clear").frame({ w: 1, h: PALETTE.gap });
            body.vstack((rows) => {
                shortcutRow(rows, "J", startLabel, 26);
                shortcutRow(rows, "K", "Toggle Background Sounds", 26);
                shortcutRow(rows, "L", "Change Background Sound", 26);
                shortcutRow(rows, "⎋", "Close", 26);
            }).spacing(ui.rowGap);
        });
    }

    const keys = hs.hotkey.createModal();

    function showPalette() {
        const screen = activeScreen();
        if (!palettes.has(screen.id)) palettes.set(screen.id, buildPalette(screen));
        tick();
        shown = palettes.get(screen.id).show();
        ticker = hs.timer.doEvery(1, tick);
    }

    function hidePalette() {
        ticker?.stop();
        ticker = null;
        shown?.hide();
        shown = null;
        if (keys.isActive) keys.exit();
    }

    /** Run a palette action: close the palette first, so it never lingers. */
    /** @param {() => void} action */
    const act = (action) => () => {
        hidePalette();
        action();
    };
    keys.bind([], "j", act(startOrEnd));
    keys.bind([], "k", act(() => runShortcut("bs")));
    keys.bind([], "l", act(() => runShortcut("change")));
    keys.bind([], "escape", hidePalette);

    bind([], "2", "Focus", "Flowmodoro", () => (shown ? hidePalette() : showPalette()));

    const previousOnEnter = layer.onEnter;
    layer.onEnter = () => {
        if (keys.isActive) keys.exit();
        previousOnEnter();
    };

    const previousOnExit = layer.onExit;
    layer.onExit = () => {
        previousOnExit();
        if (shown) keys.enter();
    };

    // A session that was running before this reload keeps running; only the
    // blocking needs to be re-armed (the Shortcut's own state is unaffected).
    if (startedAt() !== null) startBlocking();
});

// ---------------------------------------------------------------------------
// Apps: caps + key toggles an app: launch it, bring it forward, or hide it if
// it is already in front. caps + ` arms assign mode: the next caps + key binds
// (or unbinds) the frontmost app to that key. Bindings live in apps.json.
// ---------------------------------------------------------------------------

feature("Apps", () => {
    const FILE = `${hs.appinfo.configDir}/apps.json`;
    const ARM_SECONDS = 8;

    /** @type {Record<string, string>} key → bundle ID */
    let apps = {};
    const text = hs.fs.read(FILE);
    if (text === null) {
        flash("apps.json is missing");
    } else {
        try {
            apps = JSON.parse(text);
        } catch (e) {
            flash("apps.json is not valid JSON");
            console.error(`apps.json: ${e?.message ?? e}`);
        }
    }

    /** Keys sorted, so the file diffs cleanly in git. */
    function save() {
        const sorted = Object.fromEntries(Object.keys(apps).sort().map((k) => [k, apps[k]]));
        return hs.fs.write(FILE, JSON.stringify(sorted, null, 2) + "\n");
    }

    /** @type {Map<string, string>} */
    const names = new Map();
    /** @param {string} bundleID */
    function appName(bundleID) {
        if (!names.has(bundleID)) {
            const path = hs.application.pathForBundleID(bundleID);
            names.set(bundleID, path ? path.replace(/\/$/, "").split("/").pop().replace(/\.app$/, "") : bundleID);
        }
        return names.get(bundleID);
    }

    /** @param {string} bundleID */
    async function toggle(bundleID) {
        const app = hs.application.matchingBundleID(bundleID);
        if (!app) {
            if (!(await hs.application.launchOrFocus(bundleID))) flash(`Not installed: ${bundleID}`);
            return;
        }
        if (hs.application.frontmost()?.pid === app.pid) {
            app.hide();
            return;
        }
        // An app whose windows are all closed only builds a new one for the
        // "reopen" event that a Dock click (and launchOrFocus) sends.
        const win = app.mainWindow;
        if (win) win.focus();
        else hs.application.launchOrFocus(bundleID);
    }

    /** @type {HSTimer | null} */
    let armed = null;
    /** @type {HSUIAlert | null} the "press caps + a key" prompt */
    let prompt = null;

    /** Leave assign mode quietly: the prompt just disappears. */
    function disarm() {
        armed?.stop();
        armed = null;
        prompt?.close();
        prompt = null;
    }

    /** @param {string} key */
    function assign(key) {
        disarm();
        const front = hs.application.frontmost();
        const bundleID = front?.bundleID;
        if (!bundleID) return flash("No app to assign");

        const previous = apps[key];
        if (previous === bundleID) delete apps[key];
        else apps[key] = bundleID;

        if (!save()) {
            if (previous) apps[key] = previous;
            else delete apps[key];
            return flash("Couldn't save apps.json");
        }
        flash(previous === bundleID ? `caps+${key} cleared` : `caps+${key} → ${appName(bundleID)}`);
    }

    bind([], "`", "Apps", "Assign frontmost app", () => {
        if (armed) return disarm();
        const name = hs.application.frontmost()?.name ?? "app";
        armed = hs.timer.doAfter(ARM_SECONDS, disarm);
        flash(`Assign ${name}: press caps + a key`, ARM_SECONDS);
        prompt = lastAlert;
    });

    // Every digit and letter nothing else has claimed. Unassigned keys are
    // still bound (and do nothing) so assign mode can use them.
    const claimed = new Set([...bindings.values()].filter((b) => b.mods.length === 0).map((b) => b.key));
    for (const key of "1234567890abcdefghijklmnopqrstuvwxyz") {
        if (claimed.has(key)) continue;
        bind([], key, "Apps", () => (apps[key] ? appName(apps[key]) : null), () => {
            if (armed) assign(key);
            else if (apps[key]) toggle(apps[key]);
        });
    }
});

// ---------------------------------------------------------------------------
// Cheatsheet: hold caps and press Tab; release caps to close it.
//
// Two areas side by side. On the left, the commands: each group a titled
// section of keycap rows, flowed into two columns without ever splitting a
// section, with the break placed where it best balances the two. On the right,
// the app keys under one heading, split evenly into two columns whose rows line
// up with each other.
//
// Every piece has a fixed height, so the card is sized exactly to its tallest
// column. The window is built once per screen and rebuilt only when a visible
// label changes (an app assignment, or the mic's mute state).
// ---------------------------------------------------------------------------

const cheatsheet = (() => {
    const COMMAND_GROUPS = ["Windows", "Focus", "Shottr", "Alfred", "System"];
    const COLUMN = 220; // width of one column
    const COLUMN_GAP = 28;
    const AREA_GAP = 44; // between the commands and the apps
    const SECTION_GAP = 18; // above each section after a column's first
    const KEY_WIDTH = 52; // wide enough for "⌘ Click"
    const MOD_SYMBOLS = { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘" };
    const KEY_SYMBOLS = { delete: "⌫", tab: "⇥", escape: "⎋", space: "␣", click: "Click" };

    /**
     * The pieces a column is made of.
     * @typedef {{kind: "heading", text: string} | {kind: "rule"} | {kind: "gap"} | {kind: "row", key: string, label: string}} Entry
     */
    const HEIGHT = { heading: ui.headingHeight, rule: 1, gap: SECTION_GAP - ui.rowGap, row: ui.rowHeight };

    /** @param {Entry[]} col  its rendered height, the stack's spacing included */
    const columnHeight = (col) =>
        col.reduce((h, e) => h + HEIGHT[e.kind], 0) + ui.rowGap * Math.max(0, col.length - 1);

    /** @param {Binding} b */
    const keyLabel = (b) =>
        b.mods.map((m) => MOD_SYMBOLS[m] ?? m).join("")
        + (b.mods.length ? " " : "")
        + (KEY_SYMBOLS[b.key] ?? b.key.toUpperCase());

    /** Visible bindings by group, each in the order it was bound. */
    function groups() {
        /** @type {Map<string, Array<{key: string, label: string}>>} */
        const byGroup = new Map();
        for (const b of bindings.values()) {
            const label = typeof b.label === "function" ? b.label() : b.label;
            if (!label) continue;
            if (!byGroup.has(b.group)) byGroup.set(b.group, []);
            byGroup.get(b.group).push({ key: keyLabel(b), label });
        }
        return byGroup;
    }

    /**
     * @param {string} heading  "" keeps the heading's space empty, so rows align with a neighbour
     * @param {Array<{key: string, label: string}>} items
     * @returns {Entry[]}
     */
    const section = (heading, items) => [
        { kind: "heading", text: heading },
        { kind: "rule" },
        ...items.map((item) => /** @type {Entry} */ ({ kind: "row", ...item })),
    ];

    /** @type {Entry} */
    const GAP = { kind: "gap" };

    /**
     * @param {Entry[][]} sections  stacked into one column, with gaps between
     * @returns {Entry[]}
     */
    const stack = (sections) => sections.flatMap((s, i) => (i ? [GAP, ...s] : s));

    /**
     * @param {Map<string, Array<{key: string, label: string}>>} byGroup
     * @returns {{cols: Entry[][], commandColumns: number}}
     */
    function columns(byGroup) {
        const commands = COMMAND_GROUPS
            .filter((g) => byGroup.get(g)?.length)
            .map((g) => section(g, byGroup.get(g)));

        // Two command columns: try every break between sections, keep the most even.
        let best = [stack(commands), []];
        for (let i = 1; i < commands.length; i++) {
            const pair = [stack(commands.slice(0, i)), stack(commands.slice(i))];
            if (Math.max(...pair.map(columnHeight)) < Math.max(...best.map(columnHeight))) best = pair;
        }

        // Apps: one column if short, otherwise two even halves.
        const apps = byGroup.get("Apps") ?? [];
        const half = Math.ceil(apps.length / 2);
        const appColumns = apps.length <= 12
            ? [section("Apps", apps)]
            : [section("Apps", apps.slice(0, half)), section("", apps.slice(half))];

        const commandCols = best.filter((c) => c.length);
        return { cols: [...commandCols, ...(apps.length ? appColumns : [])], commandColumns: commandCols.length };
    }

    /**
     * @param {HSUIWindow} v
     * @param {Entry} e
     */
    function draw(v, e) {
        if (e.kind === "heading") {
            if (!e.text) {
                v.rectangle().fill("clear").frame({ w: 1, h: HEIGHT.heading });
                return;
            }
            v.hstack((t) => {
                t.text(e.text.toUpperCase()).font(ui.font.heading).foregroundColor(ui.color.muted);
                t.spacer();
            });
        } else if (e.kind === "rule") {
            v.rectangle().fill(ui.color.rule).frame({ w: COLUMN, h: 1 });
        } else if (e.kind === "gap") {
            v.rectangle().fill("clear").frame({ w: 1, h: HEIGHT.gap });
        } else {
            shortcutRow(v, e.key, e.label, KEY_WIDTH);
        }
    }

    /**
     * @param {HSScreen} screen
     * @param {Entry[][]} cols
     * @param {number} commandColumns  how many of cols are commands (the rest are apps)
     */
    function build(screen, cols, commandColumns) {
        const gaps = cols.map((_, i) => (i === 0 ? 0 : i === commandColumns ? AREA_GAP : COLUMN_GAP));
        const width = 2 * ui.pad + cols.length * COLUMN + gaps.reduce((a, b) => a + b, 0);
        const height = 2 * ui.pad + Math.max(...cols.map(columnHeight));

        return card(screen, width, height, (body) => {
            body.hstack((h) => {
                cols.forEach((col, i) => {
                    if (i > 0) h.rectangle().fill("clear").frame({ w: gaps[i], h: 1 });
                    h.vstack((v) => {
                        for (const e of col) draw(v, e);
                        v.spacer(); // top-align columns of different heights
                    }).spacing(ui.rowGap);
                });
            }).spacing(0);
        });
    }

    /** @type {Map<number, {window: HSUIWindow, signature: string}>} */
    const cache = new Map();
    /** @type {HSUIWindow | null} */
    let shown = null;

    function show() {
        const screen = activeScreen();
        const byGroup = groups();
        const signature = JSON.stringify([...byGroup]);
        let entry = cache.get(screen.id);
        if (!entry || entry.signature !== signature) {
            entry?.window.destroy();
            const { cols, commandColumns } = columns(byGroup);
            entry = { window: build(screen, cols, commandColumns), signature };
            cache.set(screen.id, entry);
        }
        shown = entry.window.show();
    }

    function hide() {
        shown?.hide();
        shown = null;
    }

    // Screens added, removed or rearranged invalidate every cached position.
    hs.screen.on("change", () => {
        for (const { window } of cache.values()) window.destroy();
        cache.clear();
        shown = null;
    });

    return { show, hide };
})();

// Tab is bound directly on the modal: it isn't a command, so it stays out of
// the cheatsheet itself.
hyper.bind([], "tab", () => cheatsheet.show());

flash(failed.length ? `Config loaded without ${failed.join(", ")}` : "Config loaded");
