/*---------------------------------------------------------------------------------------------
 *  BrightScript Simulation Desktop Application (https://github.com/lvcabral/brs-desktop)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

// CommonJS on purpose: this file is copied verbatim next to preload.js rather than bundled,
// and Electron loads preload scripts as CommonJS. Do not convert it to ESM.
//
// Key conversion here mirrors convertKey/convertChar in src/helpers/keyCodes.js. The two
// cannot share a module because preload.js is unbundled, so the parity is enforced by
// test/unit/app/preloadKeys.parity.spec.js instead.

// Channels the renderer may send to the main process. Every entry needs a matching
// ipcMain.on() handler; an unlisted channel is dropped with a console warning.
const SEND_CHANNELS = [
    "telnet",
    "addRecentPackage",
    "removeRecentPackage",
    "openConsole",
    "debugStarted",
    "setAudioMute",
    "setCaptionMode",
    "deviceData",
    "serialNumber",
    "engineVersion",
    "saveFile",
    "saveIcon",
    "updateRegistry",
    "showEditor",
    "contextMenu",
    "keySent",
    "runCode",
    "runFile",
    "runUrl",
    "currentApp",
    "reset",
    "openAppPackage",
    "openSettings",
    "closeSimulator",
    "externalVolumeReady",
    "setPreference",
    "rtcSignal",
    "rtcSessionFailed",
    "rtcReady",
    "rendezvousEvents",
];

// Channels the renderer may listen on. Every entry needs a matching webContents.send()
// somewhere in the main process.
const RECEIVE_CHANNELS = [
    "console",
    "postKeyDown",
    "postKeyUp",
    "postKeyPress",
    "postInputParams",
    "closeChannel",
    "debugCommand",
    "setTheme",
    "setDisplay",
    "setOverscan",
    "setDeviceInfo",
    "setCaptionStyle",
    "setCustomKeys",
    "setAudioMute",
    "setPerfStats",
    "setHomeScreenMode",
    "restoreHomeScreen",
    "setRegistryByApp",
    "setMouseCapture",
    "toggleStatusBar",
    "serverStatus",
    "copyScreenshot",
    "saveScreenshot",
    "pasteText",
    "executeFile",
    "openEditor",
    "editorUndo",
    "editorRedo",
    "mountExternalVolume",
    "unmountExternalVolume",
    "showToast",
    "setRendezvousLog",
    "rtcViewerJoined",
    "rtcViewerLeft",
    "rtcSignal",
    "setRendezvousTracking",
    "requestRendezvousEvents",
];

/**
 * Convert a Settings key name to KeyboardEvent.code format
 * @param {string} keyCode - The stored key label
 * @returns {string} - The converted code; "Home" when nothing is stored
 */
function convertSettingsKey(keyCode) {
    if (!keyCode) {
        return "Home";
    }
    const arrows = new Set(["Left", "Right", "Up", "Down"]);
    // The last segment is the key; everything before it is a modifier. Mirrors convertKey
    // in src/helpers/keyCodes.js — see the parity spec.
    const parts = keyCode.replaceAll(" ", "").split("+");
    const key = parts.at(-1);
    let converted = key;
    if (key.length === 1) {
        converted = convertSettingsChar(key);
    } else if (arrows.has(key)) {
        converted = `Arrow${key}`;
    }
    return [...parts.slice(0, -1), converted].join("+");
}

/**
 * Convert a single character to its KeyboardEvent.code name
 * @param {string} keyChar - A one-character key label
 * @returns {string} - The converted code, or the character itself when unmapped
 */
function convertSettingsChar(keyChar) {
    if (/^\d$/.test(keyChar)) {
        return `Digit${keyChar}`;
    } else if (/^[a-zA-Z]$/.test(keyChar)) {
        return `Key${keyChar.toUpperCase()}`;
    }
    const keyMap = {
        "`": "Backquote",
        "-": "Minus",
        "=": "Equal",
        "[": "BracketLeft",
        "]": "BracketRight",
        ";": "Semicolon",
        "'": "Quote",
        ",": "Comma",
        ".": "Period",
        "\\": "Backslash",
        "/": "Slash",
    };
    return keyMap[keyChar] ?? keyChar;
}

/**
 * Check if a KeyboardEvent matches a converted key code.
 * Supports modifier+key combos (e.g. "Shift+KeyA")
 * @param {object} event - The keyboard event
 * @param {string} keyCode - The converted code to match against
 * @returns {boolean} - True when the event matches
 */
function matchesKey(event, keyCode) {
    if (keyCode.includes("+")) {
        const parts = keyCode.split("+");
        // Every segment but the last is a modifier, so three-part chords work too.
        const code = parts.at(-1);
        const modifiers = parts.slice(0, -1).map((part) => part.toLowerCase());
        const wants = (...names) => modifiers.some((modifier) => names.includes(modifier));
        // A KeyboardEvent only reports the generic flag, so the sided aliases map onto it.
        const wantsShift = wants("shift", "shiftleft", "shiftright");
        const wantsControl = wants("control", "controlleft", "controlright");
        const wantsAlt = wants("alt");
        const wantsMeta = wants("meta");
        // The binding names the modifiers it wants, so anything else held is a different
        // chord: Ctrl+Shift+A must not satisfy a "Shift+KeyA" binding. The bare-key branch
        // below has always required every modifier to be absent; this keeps the two consistent.
        return (
            event.code === code &&
            event.shiftKey === wantsShift &&
            event.ctrlKey === wantsControl &&
            event.altKey === wantsAlt &&
            event.metaKey === wantsMeta
        );
    }
    return event.code === keyCode && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
}

// The browser can deliver the Esc keydown that ends a pointer lock after the lock is already gone.
// Matches the window brs-engine uses to swallow that same Esc.
const CAPTURE_ESCAPE_WINDOW_MS = 500;

/**
 * Track which Esc keydown releases the mouse capture, as it must not also act as the Home key.
 * Each release takes a single Esc (and its auto-repeats), so the next press works normally.
 * @returns {object} - `captureChanged(captured, now)` and `isReleaseEscape(event, captured, now)`
 */
function createEscapeTracker() {
    let releasedAt = -Infinity;
    let seenWhileCaptured = false;
    let isRelease = false;
    return {
        captureChanged(captured, now) {
            // No Esc is due after the release when it was the one that caused it
            releasedAt = captured || seenWhileCaptured ? -Infinity : now;
            seenWhileCaptured = false;
        },
        isReleaseEscape(event, captured, now) {
            if (event.code !== "Escape") {
                return false;
            }
            if (!event.repeat) {
                isRelease = captured || now - releasedAt < CAPTURE_ESCAPE_WINDOW_MS;
                seenWhileCaptured = captured;
                releasedAt = -Infinity;
            }
            return isRelease;
        },
    };
}

/**
 * Decide what the preload does with a keydown before brs-engine sees it
 * @param {object} event - The keyboard event
 * @param {string} homeKeyCode - The converted code bound to the Home button
 * @param {object} state - The current state
 * @param {boolean} state.captured - True while the display has the mouse captured
 * @param {boolean} state.releaseEscape - True for the Esc that releases the mouse
 * @param {boolean} state.isMacOS - True when running on macOS
 * @returns {string} - "paste" or "home" to run that action instead of the engine, "swallow" to drop
 * the key, "shield" to let the engine have it but not the menu shortcuts, "pass" to leave it alone
 */
function getKeyAction(event, homeKeyCode, { captured, releaseEscape, isMacOS }) {
    // The engine releases the mouse on this Esc and keeps it from the app, even if Esc is the Home key.
    if (releaseEscape) {
        return "pass";
    }
    const isHome = matchesKey(event, homeKeyCode);
    if (captured) {
        // macOS sends no keyup for a key released while Cmd is held, which would leave it stuck down.
        if (isHome || (isMacOS && event.metaKey)) {
            return "swallow";
        }
        // A game may use Ctrl or Alt along with WASD, which must not reach the menu: neither its
        // accelerators (Ctrl+W) nor the title bar mnemonics on Windows and Linux (Alt+W).
        return event.metaKey || event.ctrlKey || event.altKey ? "shield" : "pass";
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "v") {
        return "paste";
    }
    return isHome ? "home" : "pass";
}

module.exports = {
    SEND_CHANNELS,
    RECEIVE_CHANNELS,
    convertSettingsKey,
    convertSettingsChar,
    matchesKey,
    createEscapeTracker,
    getKeyAction,
};
