/*---------------------------------------------------------------------------------------------
 *  BrightScript Simulation Desktop Application (https://github.com/lvcabral/brs-desktop)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import "./styles/main.css";
import "./styles/fontawesome.min.css";
import { setStatusColor, setAudioStatus, showToast, clearCounters, updateStatus, setLocaleStatus } from "./statusbar";
import { initRemoteScreen } from "./webrtc";
import { BRS_HOME_APP_PATH } from "../constants";
import { stripBuffers, stringifyWithMaps } from "../helpers/mapJson";

const isMacOS = api.processPlatform() === "darwin";

// Simulator display
const display = document.getElementById("display");

// Stats overlay
const stats = document.getElementById("stats");

// App menu and theme configuration
const defaultTitle = document.title;
const colorValues = getComputedStyle(document.documentElement);
let titleColor = colorValues.getPropertyValue("--title-color").trim();
let titleBgColor = colorValues.getPropertyValue("--title-background-color").trim();
let itemBgColor = colorValues.getPropertyValue("--item-background-color").trim();
let backColor = colorValues.getPropertyValue("--background-color").trim();
api.setBackgroundColor(backColor);
api.createNewTitleBar(titleColor, titleBgColor, itemBgColor);
const customDeviceInfo = api.getDeviceInfo();
// On device reset, prevent sending back items not customizable
if ("registry" in customDeviceInfo) {
    delete customDeviceInfo.registry;
}
if ("registryBuffer" in customDeviceInfo) {
    delete customDeviceInfo.registryBuffer;
}
if ("models" in customDeviceInfo) {
    delete customDeviceInfo.models;
}
if ("assets" in customDeviceInfo) {
    delete customDeviceInfo.assets;
}
// Read settings for home screen mode
const initialSettings = api.getPreferences();
let brsHomeMode = !initialSettings?.simulator?.options?.includes("disableHomeScreen");
// "Registry by App" is a simulator-only concern, not part of brs-engine's deviceInfo, so it is
// read from preferences and updated live the same way brsHomeMode/setHomeScreenMode is, rather
// than being added to customDeviceInfo/brs.deviceData.
let registryByApp = initialSettings?.device?.registryByApp?.includes("enabled") ?? false;

// The un-suffixed Developer Id, kept in sync with the setting (see the "developerId" case in
// the setDeviceInfo receiver below) and used as the base for every app-scoped id computed by
// `prepareAppRegistry()`. Never applied to `brs.deviceData.developerId` outside of
// `prepareAppRegistry()` itself, so a change here only takes effect the next time an app starts.
let baseDeveloperId = customDeviceInfo.developerId;
// Fixed reference to what brs-engine's own boot-time loadRegistry() (run once, inside
// initialize()) built its live, self-updating registry for — used only by prepareAppRegistry()
// to detect whether its very first call can leave that state untouched. Deliberately not kept
// in sync with baseDeveloperId above.
const bootDeveloperId = baseDeveloperId;

// Initialize variables
const defaultAppInfo = { id: "", path: "", icon: "", running: false };
let appList = structuredClone(customDeviceInfo.appList ?? []);
let currentApp = structuredClone(defaultAppInfo);
let launchAppId = "";
let debugMode = "continue";
let editor = null;
let externalVolumeMountedLabel = "";
let externalVolumeReadySent = false;
let isAppStarting = false;
let isEngineReady = false;
let pendingExecute = null;

// Initialize BrightScript Engine when window loads
globalThis.addEventListener("load", main, false);

// Sends `deviceData` to main; `encode` runs inside the try so a payload that can't be serialized
// (BigInt, a cycle) is logged instead of aborting the rest of startup.
function sendDeviceData(encode) {
    try {
        api.send("deviceData", encode());
        return true;
    } catch (error) {
        console.warn("Sending deviceData via IPC failed:", error.message);
        return false;
    }
}

// Main function to initialize the BrightScript engine
async function main() {
    // Custom key mappings
    const customKeys = new Map();
    customKeys.set("NumpadMultiply", "info");
    // Support for Games with multi_key_events=1 in the manifest
    customKeys.set("ShiftLeft", "playonly");
    customKeys.set("Shift+ArrowRight", "right");
    customKeys.set("Shift+ArrowLeft", "left");
    customKeys.set("Shift+ArrowUp", "up");
    customKeys.set("Shift+ArrowDown", "down");
    // Add SceneGraph extension
    customDeviceInfo.extensions = new Map([[brs.SupportedExtension.SceneGraph, getExtensionPath("brs-sg.js")]]);
    // Initialize BRS Engine
    // eslint-disable-next-line sonarjs/cognitive-complexity -- pre-existing; split up when next reworked
    brs.subscribe("desktop", (event, data) => {
        if (event === "loaded") {
            if (!brsHomeMode) {
                launchAppId = "";
            }
            brs.deviceData.appList = structuredClone(appList);
            currentApp = data;
            appLoaded(data);
        } else if (event === "started") {
            currentApp = data;
            stats.style.visibility = "visible";
        } else if (event === "launch") {
            if (typeof data?.app === "string") {
                if (data.app === "turn-off") {
                    api.send("closeSimulator");
                    return;
                } else if (data.app === "add-apps") {
                    api.send("openAppPackage");
                    return;
                } else if (data.app.startsWith("settings_")) {
                    const settingsMap = {
                        settings_display: "display",
                        settings_audio: "audio",
                        settings_captioning: "captions",
                        settings_system: "device",
                    };
                    api.send("openSettings", settingsMap[data.app]);
                    return;
                }
                if (data.params instanceof Map && data.params.get("remove") === "1") {
                    appList = appList.filter((a) => a.id !== data.app);
                    api.send("removeRecentPackage", data.app);
                    return;
                }
                launchAppId = data.app;
            }
        } else if (event === "browser") {
            if (data?.url) {
                const newWindow = globalThis.open(
                    data.url,
                    "_blank",
                    `width=${data.width},height=${data.height},popup`
                );
                if (newWindow) {
                    newWindow.focus();
                } else {
                    showToast("Warning: It was not possible to open a new window!", true);
                }
            }
        } else if (event === "closed" || event === "error") {
            handleAppClosing(event, data);
        } else if (event === "redraw") {
            redrawEvent(data);
        } else if (event === "control") {
            api.send("keySent", data);
        } else if (event === "mouseCapture") {
            if (data) {
                // This click captured the mouse, so it needs no warning
                cancelClickToast();
            }
        } else if (event === "captionMode") {
            api.send("setCaptionMode", data);
            showToast(`Caption mode changed to: ${data}`);
        } else if (event === "debug") {
            if (data.level === "stop") {
                api.send("debugStarted");
                showToast(`App stopped and Micro Debugger is active!`);
            } else if (typeof data.content === "string") {
                api.send("telnet", data.content, data.level);
            }
            if (["stop", "pause", "continue"].includes(data.level)) {
                debugMode = data.level;
            }
        } else if (event === "icon") {
            api.send("saveIcon", { path: currentApp.path, iconData: data });
        } else if (event === "registry") {
            api.send("updateRegistry", data);
        } else if (event === "reset") {
            api.send("reset");
        } else if (event === "version") {
            // brs-engine requests the version from the worker as the last step on initialize
            isEngineReady = true;
            if (pendingExecute) {
                prepareAppRegistry(pendingExecute.filePath);
                brs.execute(pendingExecute.filePath, pendingExecute.data, pendingExecute.options, pendingExecute.input);
                pendingExecute = null;
            }
            startupProcess();
            if (!externalVolumeReadySent) {
                externalVolumeReadySent = true;
                api.send("externalVolumeReady");
            }
        }
    });

    await brs.initialize(customDeviceInfo, {
        debugToConsole: false,
        showStats: false,
        customKeys: customKeys,
        enableMouse: initialSettings?.remote?.mouseCapture?.includes("enabled") ?? false,
    });

    // Send deviceData via IPC, falling back to Map-aware JSON if structured clone still fails.
    const deviceData = stripBuffers(brs.deviceData);
    if (!sendDeviceData(() => deviceData)) {
        sendDeviceData(() => stringifyWithMaps(deviceData));
    }
    api.send("serialNumber", brs.getSerialNumber());
    api.send("engineVersion", brs.getVersion());
    // Registered after initialize() so brs.getDisplayMode() and the display canvas are ready
    // by the time the first viewer arrives.
    initRemoteScreen();
    brs.redraw(api.isFullScreen());
}

// True once prepareAppRegistry() has ever rebuilt the registry from localStorage itself. Until
// then, it can leave brs-engine's own boot-time registry state (SharedArrayBuffer-backed, and
// kept live by a running app's Flush() calls) untouched — the common case (Registry by App off,
// Developer Id never changed at runtime) then costs nothing beyond that one-time boot-time load.
// This must be a one-way switch, never reset back to false: unlike that SharedArrayBuffer, a
// plain Map (what a rebuild switches to) isn't kept live-updated by a running app's Flush()
// calls, so once we've rebuilt at all, every later app-start must rebuild again from localStorage
// even if it lands back on a previously-seen id — reusing an old Map verbatim would serve that
// app's now-stale prior state instead of what it (or another app under the same id) wrote since.
let registryEverRebuilt = false;

// Sets the effective Developer Id for the app about to start, and — except for the fast path
// above — rebuilds the registry the engine hands to that app's worker from whatever is currently
// in localStorage under that id. Must only be called right before `brs.execute()` (never while
// an app is running): `deviceData` is captured into a fresh payload on every execute(), so this
// is what lets both a Developer Id change and "Registry by App" take effect per app-start without
// a full engine re-initialize — but flipping the id mid-run would make a running app's Read/Write
// calls land in a different registry namespace than its Flush() expects.
// `registryBuffer` (the SharedArrayBuffer brs-engine's own boot-time load produces) always wins
// over `registry` in the worker's setup, so it must be cleared here for a plain Map to be used
// instead — the worker's registry loader accepts either.
function prepareAppRegistry(filePath) {
    let developerId = baseDeveloperId;
    if (registryByApp) {
        const app = appList.find((a) => a.path === filePath);
        const appId = app ? app.id : filePath.hashCode();
        developerId = `${baseDeveloperId}-${appId}`;
    }
    // Mirrors brs-engine's own developerId normalization (BrsDevice.normalizeDeviceInfoValue in
    // brs.worker.js), applied by the worker before ever using the id as a registry-key prefix —
    // matching it here keeps this localStorage scan aligned with what a Flush() actually writes.
    developerId = developerId.replace(".", ":");
    if (!registryEverRebuilt && developerId === bootDeveloperId) {
        return;
    }
    registryEverRebuilt = true;
    brs.deviceData.developerId = developerId;
    const storage = globalThis.localStorage;
    const registry = new Map();
    for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (key?.split(".")[0] === developerId) {
            registry.set(key, storage.getItem(key) ?? "");
        }
    }
    brs.deviceData.registryBuffer = undefined;
    brs.deviceData.registry = registry;
}

// Helper function to get the path of the extension script
function getExtensionPath(lib) {
    const scripts = document.getElementsByTagName("script");
    for (const script of scripts) {
        if (script.src.endsWith("brs.api.js")) {
            return script.src.replace("brs.api.js", lib);
        }
    }
    return `./${lib}`;
}

// Events from Main process
api.receive("openEditor", function () {
    if (editor === null || editor.closed) {
        editor = globalThis.open("editor.html", "BrightScript Editor", "width=1440,height=800");
    } else {
        api.send("showEditor");
    }
});
api.receive("setTheme", function (theme) {
    if (theme !== document.documentElement.getAttribute("data-theme")) {
        document.documentElement.setAttribute("data-theme", theme);
        let bg = colorValues.getPropertyValue("--background-color").trim();
        api.setBackgroundColor(bg);
        titleColor = colorValues.getPropertyValue("--title-color").trim();
        titleBgColor = colorValues.getPropertyValue("--title-background-color").trim();
        itemBgColor = colorValues.getPropertyValue("--item-background-color").trim();
        api.updateTitlebarColor(titleColor, titleBgColor, itemBgColor);
        setStatusColor();
    }
});
api.receive("setDeviceInfo", function (key, value) {
    if (key in brs.deviceData) {
        brs.deviceData[key] = value;
        if (key === "deviceModel") {
            api.send("serialNumber", brs.getSerialNumber());
        } else if (key === "appList") {
            appList = structuredClone(value);
            if (currentApp.running && currentApp.path === BRS_HOME_APP_PATH) {
                api.send("runFile", BRS_HOME_APP_PATH);
            }
        } else if (key === "locale") {
            setLocaleStatus(value);
        } else if (key === "developerId") {
            // Mirrors baseDeveloperId, the source prepareAppRegistry() reads: this only takes
            // effect the next time an app starts (never mid-run), same as registryByApp.
            baseDeveloperId = value;
        }
    }
});
api.receive("setCaptionStyle", function (newStyles) {
    brs.setCaptionStyle(newStyles);
});
api.receive("executeFile", function (filePath, data, clear, mute, debug, input) {
    // Close the SceneGraph warning dialog if it's still open
    const dialog = document.getElementById("scenegraph-warning-dialog");
    if (dialog?.style?.display === "flex") {
        dialog.style.display = "none";
    }

    try {
        isAppStarting = true;
        const fileExt = filePath.split(".").pop()?.toLowerCase().split("?")[0];
        let password = "";
        let debugState = !filePath.includes(BRS_HOME_APP_PATH);
        if (fileExt === "bpk") {
            const settings = api.getPreferences();
            password = settings?.device?.developerPwd ?? "";
            debugState = false;
        }
        brs.setDebugState(debugState);
        if (brsHomeMode) {
            launchAppId = BRS_HOME_APP_PATH;
        }
        const options = {
            clearDisplayOnExit: clear,
            muteSound: mute,
            debugOnCrash: debug,
            password: password,
        };
        if (!isEngineReady) {
            pendingExecute = { filePath: filePath.split("?")[0], data, options, input };
            return;
        }
        prepareAppRegistry(filePath.split("?")[0]);
        brs.execute(filePath.split("?")[0], data, options, input);
    } catch (error) {
        isAppStarting = false;
        const errorMsg = `Error opening ${filePath}:${error.message}`;
        console.error(errorMsg);
        showToast(errorMsg, 5000, true);
    }
});
api.receive("closeChannel", function (source, appID) {
    if (currentApp.running) {
        if (appID && appID !== currentApp.id) {
            return;
        }
        if (!brsHomeMode) {
            launchAppId = "";
        }
        brs.terminate(source);
    }
});
api.receive("console", function (text, error) {
    if (error) {
        console.error(text);
    } else {
        console.log(text);
    }
    showToast(text, 5000, error);
});
api.receive("showToast", function (message, duration, error) {
    showToast(message, duration, error);
});
api.receive("debugCommand", function (cmd) {
    brs.debug(cmd);
});
api.receive("postInputParams", function (params) {
    brs.sendInput(params);
});
api.receive("setCustomKeys", function (keys) {
    brs.setCustomKeys(keys);
});
api.receive("postKeyDown", function (key, remote) {
    brs.sendKeyDown(key, remote);
});
api.receive("postKeyUp", function (key, remote) {
    brs.sendKeyUp(key, remote);
});
api.receive("postKeyPress", function (key, delay, remote) {
    brs.sendKeyPress(key, delay, remote);
});
api.receive("copyScreenshot", function () {
    takeScreenshot();
});
api.receive("saveScreenshot", function (file) {
    takeScreenshot(file);
});
// Paste Text Handler - sends each character as a sequential Lit_ keypress
let pasteQueue = [];
let isPasting = false;
function processPasteQueue() {
    if (pasteQueue.length === 0) {
        isPasting = false;
        return;
    }
    isPasting = true;
    const key = pasteQueue.shift();
    brs.sendKeyPress(key, 50);
    setTimeout(processPasteQueue, 100);
}
let lastPasteTime = 0;
api.receive("pasteText", function (text) {
    if (!currentApp.running) {
        return;
    }
    // Debounce to prevent double-paste from menu accelerator + capture handler
    const now = Date.now();
    if (now - lastPasteTime < 200) {
        return;
    }
    lastPasteTime = now;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === "\r") {
            pasteQueue.push("enter");
            // Skip the following \n in a \r\n sequence
            if (i + 1 < text.length && text[i + 1] === "\n") {
                i++;
            }
        } else if (char === "\n") {
            pasteQueue.push("enter");
        } else {
            pasteQueue.push(`Lit_${char}`);
        }
    }
    if (!isPasting) {
        processPasteQueue();
    }
});
api.receive("setDisplay", function (mode) {
    if (mode !== brs.getDisplayMode()) {
        brs.setDisplayMode(mode);
        brs.redraw(api.isFullScreen());
    }
});
api.receive("setOverscan", function (mode) {
    if (mode !== brs.getOverscanMode()) {
        brs.setOverscanMode(mode);
        brs.redraw(api.isFullScreen());
    }
});
api.receive("setAudioMute", function (mute) {
    brs.setAudioMute(mute);
    setAudioStatus(mute);
});
api.receive("setPerfStats", function (enabled) {
    brs.enableStats(enabled);
});
api.receive("setRendezvousLog", function (enabled) {
    brs.setRendezvousLog(enabled);
});
api.receive("setRendezvousTracking", function (enabled) {
    brs.setRendezvousTracking(enabled);
});
api.receive("requestRendezvousEvents", function () {
    const result = brs.requestRendezvousEvents();
    api.send("rendezvousEvents", result);
});
api.receive("mountExternalVolume", function (zipData, label = "External volume") {
    try {
        const zipBuffer = getExternalVolumeArrayBuffer(zipData);
        if (!zipBuffer) {
            showToast("Error mounting external volume: Invalid data provided.", 5000, true);
            return;
        }
        brs.mountExt(zipBuffer);
        externalVolumeMountedLabel = label;
        showToast(`${externalVolumeMountedLabel} mounted as ext1:/`, 4000);
    } catch (error) {
        showToast(`Error mounting external volume: ${error.message}`, 5000, true);
    }
});
api.receive("unmountExternalVolume", function () {
    try {
        brs.umountExt();
        if (externalVolumeMountedLabel) {
            showToast(`${externalVolumeMountedLabel} unmounted from ext1:/`, 3000);
        }
    } catch (error) {
        showToast(`Error unmounting external volume: ${error.message}`, 5000, true);
    } finally {
        externalVolumeMountedLabel = "";
    }
});
api.receive("setHomeScreenMode", function (enabled) {
    brsHomeMode = enabled;
    if (brsHomeMode) {
        launchAppId = BRS_HOME_APP_PATH;
        if (!currentApp.running) {
            api.send("runFile", BRS_HOME_APP_PATH);
        }
    } else {
        launchAppId = "";
        if (currentApp.running && currentApp.path.includes(BRS_HOME_APP_PATH)) {
            brs.terminate("EXIT_USER_NAV");
        }
    }
});
// Sent when a package is refused. Unlike setHomeScreenMode, it must leave launchAppId alone: the user may
// have just picked another app that is waiting for the home screen to close.
api.receive("restoreHomeScreen", startHomeApp);
api.receive("setRegistryByApp", function (enabled) {
    registryByApp = enabled;
});
api.receive("setMouseCapture", function (enabled) {
    brs.setControlMode({ mouse: enabled });
});

// Window Resize Event
globalThis.onresize = function () {
    brs.redraw(api.isFullScreen());
};

// Window Focus Events
globalThis.addEventListener(
    "focus",
    function () {
        if (currentApp.running && debugMode === "pause") {
            brs.debug("cont");
        }
        if (isMacOS) {
            const isHomeApp = currentApp.path.includes(BRS_HOME_APP_PATH);
            api.enableMenuItem("close-channel", currentApp.running && !isHomeApp);
            api.enableMenuItem("save-screen", currentApp.running);
            api.enableMenuItem("copy-screen", currentApp.running);
        }
    },
    false
);

globalThis.addEventListener(
    "blur",
    function () {
        if (currentApp.running && debugMode === "continue") {
            let settings = api.getPreferences();
            if (settings?.simulator?.options?.includes("pauseOnBlur")) {
                brs.debug("pause");
            }
        }
        if (isMacOS) {
            api.enableMenuItem("close-channel", false);
            api.enableMenuItem("save-screen", false);
            api.enableMenuItem("copy-screen", false);
        }
    },
    false
);

// Toggle Full Screen when Double Click
let clickTimeout = null;
function cancelClickToast() {
    if (clickTimeout) {
        clearTimeout(clickTimeout);
        clickTimeout = null;
    }
}
display.ondblclick = function () {
    cancelClickToast();
    // While the mouse is captured the clicks belong to the game
    if (brs.isMouseCaptured()) {
        return;
    }
    api.toggleFullScreen();
};
// Warn user to use keyboard
display.onclick = function () {
    if (brs.isMouseCaptured()) {
        return;
    }
    const settings = api.getPreferences();
    const options = settings?.simulator?.options ?? [];
    const displayToast = !options.includes("disableClickToast");
    if (currentApp.running && displayToast) {
        // Delay the toast to allow double-click to cancel it
        cancelClickToast();
        clickTimeout = setTimeout(() => {
            showToast(
                "Use the keyboard or a gamepad to interact with the app. Double click toggles full screen. Click here to disable this warning.",
                7000,
                false,
                function () {
                    const currentSettings = api.getPreferences();
                    const currentOptions = currentSettings?.simulator?.options ?? [];
                    if (!currentOptions.includes("disableClickToast")) {
                        currentOptions.push("disableClickToast");
                        api.setPreference("simulator.options", currentOptions);
                    }
                }
            );
            clickTimeout = null;
        }, 250); // 250ms delay to detect double-click
    }
};

// Helper functions

function getExternalVolumeArrayBuffer(payload) {
    if (!payload) {
        return null;
    }
    if (payload instanceof ArrayBuffer) {
        return payload;
    }
    if (ArrayBuffer.isView(payload)) {
        const { buffer, byteOffset, byteLength } = payload;
        return buffer.slice(byteOffset, byteOffset + byteLength);
    }
    if (payload?.type === "Buffer" && Array.isArray(payload.data)) {
        return Uint8Array.from(payload.data).buffer;
    }
    return null;
}

function handleAppClosing(event, reason) {
    appTerminated();
    if (launchAppId !== "" && event === "closed") {
        let path = "";
        if (launchAppId === BRS_HOME_APP_PATH) {
            path = BRS_HOME_APP_PATH;
        } else {
            const app = appList.find((a) => a.id === launchAppId);
            if (app) {
                path = app.path;
            }
        }
        if (reason.endsWith("CRASH")) {
            showCloseMessage(event, reason, false);
        }
        if (path.startsWith("http") || path.startsWith("file:")) {
            api.send("runUrl", path);
        } else if (path) {
            api.send("runFile", path);
        } else {
            showToast(`Error: Could not find app with id ${launchAppId} to launch!`, 5000, true);
        }
    } else if (brsHomeMode) {
        showCloseMessage(event, reason, false);
        api.send("runFile", BRS_HOME_APP_PATH);
    } else {
        showCloseMessage(event, reason);
        brs.setDebugState(true);
    }
    launchAppId = brsHomeMode ? BRS_HOME_APP_PATH : "";
}

function takeScreenshot(file = "") {
    const screenshot = brs.getScreenshot();
    if (screenshot === null) {
        showToast("Error: Could not get a screenshot!", 3000, true);
        return;
    }
    const canvas = new OffscreenCanvas(screenshot.width, screenshot.height);
    const ctx = canvas.getContext("2d");
    ctx.putImageData(screenshot, 0, 0);
    const ext = file.split(".").pop().toLowerCase();
    const mimeType = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png";
    const action = file === "" ? "copying screenshot to clipboard" : "saving screenshot";
    canvas
        .convertToBlob({ type: mimeType })
        .then(async function (blob) {
            if (file === "") {
                await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
            } else {
                api.send("saveFile", [file, await blob.arrayBuffer()]);
            }
        })
        .catch((err) => {
            showToast(`Error ${action}: ${err.message}`, 5000, true);
        });
}

function showCloseMessage(event, reason, success = true) {
    if (event === "error") {
        showToast(`Error: ${reason}`, 5000, true);
    } else if (reason.endsWith("CRASH")) {
        showToast(`App crashed, check the console for details!`, 5000, true);
    } else if (reason === "EXIT_MISSING_PASSWORD") {
        showToast(`Missing developer password, unable to unpack the app!`, 5000, true);
    } else if (reason !== "EXIT_USER_NAV") {
        showToast(`App closed with exit reason: ${reason}`, 5000, true);
    } else if (success) {
        showToast(`App closed with success!`);
    }
}

function appLoaded(appData) {
    let settings = api.getPreferences();
    if (settings?.display?.overscanMode) {
        brs.setOverscanMode(settings.display.overscanMode);
    }
    if (settings?.display?.options) {
        brs.enableStats(settings.display.options.includes("perfStats"));
    }
    if (appData.title.startsWith(defaultTitle)) {
        api.updateTitle(defaultTitle);
    } else {
        api.updateTitle(`${appData.title} - ${defaultTitle}`);
    }
    const isHomeApp = appData.path.includes(BRS_HOME_APP_PATH);
    if (!isHomeApp) {
        if (!appData.path.toLowerCase().endsWith(".brs")) {
            api.send("addRecentPackage", appData);
        }
    }
    api.enableMenuItem("close-channel", !isHomeApp);
    api.enableMenuItem("save-screen", true);
    api.enableMenuItem("copy-screen", true);
    api.send("currentApp", appData);
    updateStatus(appData, isHomeApp);
}

function appTerminated() {
    isAppStarting = false;
    currentApp = structuredClone(defaultAppInfo);
    stats.style.visibility = "hidden";
    api.updateTitle(defaultTitle);
    api.enableMenuItem("close-channel", false);
    api.enableMenuItem("save-screen", false);
    api.enableMenuItem("copy-screen", false);
    api.send("currentApp", currentApp);
}

function redrawEvent(redraw) {
    const windowTitleBar = document.querySelector("body > div.cet-titlebar.cet-mac.cet-shadow");
    const windowContainer = document.querySelector("body > div.cet-container");
    if (windowTitleBar && windowContainer) {
        if (redraw) {
            windowTitleBar.style.visibility = "hidden";
            windowContainer.style.top = "0px";
        } else if (windowTitleBar.style.visibility !== "visible") {
            windowTitleBar.style.visibility = "visible";
            windowContainer.style.top = `${windowTitleBar.clientHeight + 1}px`;
            const titleText = document.querySelector("div.cet-title");
            if (titleText) {
                titleText.style.lineHeight = windowContainer.style.top;
            }
        }
    }
}

// Simulator Startup Process
function startupProcess() {
    const settings = api.getPreferences();
    const splashVideoEnabled = !settings?.simulator?.options?.includes("disableSplashVideo");
    const runLastApp = settings?.simulator?.options?.includes("runLastChannel") ?? false;

    // Get dialog elements
    const dontShowWarning = localStorage.getItem("sceneGraphBetaDismissed") === "true";
    const dialog = document.getElementById("scenegraph-warning-dialog");
    const closeButton = document.getElementById("close-scenegraph-warning");
    const dontShowAgainCheckbox = document.getElementById("dont-show-warning-again");

    const runStartupChoice = () => {
        if (isAppStarting || currentApp.running) return;
        if (runLastApp) {
            setTimeout(() => startLastApp(), 300);
        } else if (splashVideoEnabled) {
            setTimeout(() => startSplashVideo(), 300);
        } else if (brsHomeMode) {
            setTimeout(() => startHomeApp(), 300);
        }
    };

    if (dontShowWarning || !dialog || !closeButton || !dontShowAgainCheckbox) {
        runStartupChoice();
        return;
    }
    // Show the dialog after a short delay to ensure UI is ready
    setTimeout(() => {
        dialog.style.display = "flex";
    }, 500);
    // Function to handle dialog dismissal
    const handleDialogClose = () => {
        if (dontShowAgainCheckbox.checked) {
            localStorage.setItem("sceneGraphBetaDismissed", "true");
        }
        dialog.style.display = "none";
        runStartupChoice();
    };
    closeButton.addEventListener("click", handleDialogClose);
    document.addEventListener("keydown", (event) => {
        if (["Escape", "Enter"].includes(event.key) && dialog.style.display === "flex") {
            handleDialogClose();
        }
    });
    // Prevent dialog from closing when clicking inside the modal content
    const modalDialog = dialog.querySelector(".modal-dialog");
    if (modalDialog) {
        modalDialog.addEventListener("click", (event) => {
            event.stopPropagation();
        });
    }
    // Close dialog when clicking on overlay
    dialog.addEventListener("click", handleDialogClose);
}

function startSplashVideo() {
    if (isAppStarting) return;
    const player = document.getElementById("player");
    if (!player) {
        return;
    }
    // Store original player state
    const originalControls = player.controls;
    const originalAutoplay = player.autoplay;
    const originalMuted = player.muted;
    // Define assets
    const splashVideo = "assets/brs-bouncing.mp4";
    // Configure and start splash video
    player.src = splashVideo;
    player.controls = false;
    player.autoplay = false;
    player.muted = true;

    // Function to restore player state
    const restorePlayer = () => {
        // Clear the canvas to remove the video content
        if (display) {
            const ctx = display.getContext("2d");
            ctx.clearRect(0, 0, display.width, display.height);
        }
        // Only run home app if home screen mode is enabled
        if (player.src.endsWith(splashVideo) && brsHomeMode) {
            startHomeApp();
        }
        // Restore original state
        player.pause();
        player.removeAttribute("src");
        player.load();
        player.style.display = "none";
        player.controls = originalControls;
        player.autoplay = originalAutoplay;
        player.muted = originalMuted;
    };

    // Add event listeners
    player.addEventListener("ended", restorePlayer, { once: true });
    player.addEventListener("error", restorePlayer, { once: true });

    // Start playing
    player.play().catch((error) => {
        console.warn("Could not play splash video:", error);
    });
}

function startHomeApp() {
    if (brsHomeMode && !currentApp.running && !isAppStarting) {
        api.send("runFile", BRS_HOME_APP_PATH);
    }
}

function startLastApp() {
    if (isAppStarting) return;
    if (appList.length > 0) {
        const lastApp = appList[0];
        if (lastApp.path.startsWith("http") || lastApp.path.startsWith("file:")) {
            api.send("runUrl", lastApp.path);
        } else if (lastApp.path) {
            api.send("runFile", lastApp.path);
        }
    }
}

// Exposed API to Child Windows
globalThis.getEngineContext = () => {
    return [brs, currentApp, api.getConsoleBuffer(), debugMode];
};

globalThis.clearStatusCounters = () => {
    clearCounters();
    setStatusColor();
};
