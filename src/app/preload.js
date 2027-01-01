/*---------------------------------------------------------------------------------------------
 *  BrightScript Simulation Desktop Application (https://github.com/lvcabral/brs-desktop)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
const { contextBridge, ipcRenderer, shell } = require("electron");
const { getCurrentWebContents, getGlobal } = require("@electron/remote");
const customTitlebar = require("custom-electron-titlebar");
const { SEND_CHANNELS, RECEIVE_CHANNELS, convertSettingsKey, getKeyAction } = require("./preloadKeys");
const Mousetrap = require("mousetrap");
const path = require("node:path");
const isMacOS = process.platform === "darwin";

let onPreferencesUpdatedHandler = () => {};
let titleBar;
let titleBarConfig;

// True while brs-engine has the mouse locked to the simulator display
function isMouseCaptured() {
    return document.pointerLockElement?.id === "display";
}

globalThis.addEventListener("DOMContentLoaded", () => {
    // Detect Clipboard Copy to create Screenshot
    Mousetrap.bind(isMacOS ? "command+c" : "ctrl+c", function () {
        if (isMouseCaptured()) {
            return;
        }
        getCurrentWebContents().send("copyScreenshot");
        return false;
    });
    // Only apply keyboard interceptions in the main simulator window (which has the #display canvas)
    if (document.getElementById("display")) {
        let homeKeyCode = convertSettingsKey(ipcRenderer.sendSync("getPreferences")?.remote?.keyHome ?? "Home");
        let mouseCaptured = false;
        let mouseReleasedAt = -Infinity;
        document.addEventListener("pointerlockchange", () => {
            const captured = isMouseCaptured();
            if (mouseCaptured && !captured) {
                mouseReleasedAt = performance.now();
            }
            mouseCaptured = captured;
        });
        // Intercept Cmd+V / Ctrl+V (paste) and the Home remote key (acts as "Close App"), and keep
        // both, along with the menu shortcuts, from firing while a game has the mouse captured
        document.addEventListener(
            "keydown",
            function (e) {
                const action = getKeyAction(e, homeKeyCode, {
                    captured: isMouseCaptured(),
                    releasedAgo: performance.now() - mouseReleasedAt,
                });
                if (action === "pass") {
                    return;
                }
                e.preventDefault();
                if (action === "shield") {
                    return;
                }
                e.stopImmediatePropagation();
                if (action === "paste") {
                    const { clipboard } = require("electron");
                    const text = clipboard.readText();
                    if (text && text.length > 0) {
                        getCurrentWebContents().send("pasteText", text);
                    }
                } else if (action === "home") {
                    getCurrentWebContents().send("closeChannel", "EXIT_USER_NAV");
                }
            },
            true
        ); // capture phase fires before brs-engine's bubbling-phase handler

        // Update the Home key binding when preferences change
        ipcRenderer.on("preferencesUpdated", (_, preferences) => {
            if (preferences?.remote?.keyHome) {
                homeKeyCode = convertSettingsKey(preferences.remote.keyHome);
            }
        });
    }
});

contextBridge.exposeInMainWorld("api", {
    showPreferences: () => {
        ipcRenderer.send("showPreferences");
    },
    getPreferences: () => {
        return ipcRenderer.sendSync("getPreferences");
    },
    setPreference: (key, value) => {
        ipcRenderer.send("setPreference", key, value);
    },
    onPreferencesUpdated: (handler) => {
        onPreferencesUpdatedHandler = handler;
    },
    getConsoleBuffer: () => {
        return ipcRenderer.sendSync("getConsoleBuffer");
    },
    isStatusEnabled: () => {
        const settings = ipcRenderer.sendSync("getPreferences");
        const options = settings?.simulator?.options;
        return options ? options.includes("statusBar") : false;
    },
    getDeviceInfo: () => {
        return getGlobal("sharedObject").deviceInfo;
    },
    getTheme: () => {
        return getGlobal("sharedObject").theme;
    },
    setBackgroundColor: (color) => {
        ipcRenderer.send("setBackgroundColor", color);
    },
    openExternal: (url) => {
        shell.openExternal(url);
    },
    pathParse: (fullPath) => {
        return path.parse(fullPath);
    },
    isFullScreen: () => {
        return ipcRenderer.sendSync("isFullScreen");
    },
    toggleFullScreen: () => {
        ipcRenderer.send("toggleFullScreen");
    },
    createNewTitleBar: (mnColor, bgColor, itColor) => {
        titleBarConfig = {
            backgroundColor: customTitlebar.TitlebarColor.fromHex(bgColor),
            itemBackgroundColor: customTitlebar.TitlebarColor.fromHex(itColor),
            icon: "./images/icon.png",
            containerOverflow: "hidden",
            enableMnemonics: true,
            shadow: true,
        };
        titleBar = new customTitlebar.Titlebar(titleBarConfig);
    },
    updateTitle: (title) => {
        titleBar.updateTitle(title);
    },
    updateTitlebarColor: (mnColor, bgColor, itColor) => {
        titleBarConfig.backgroundColor = customTitlebar.TitlebarColor.fromHex(bgColor);
        titleBar.updateBackground(titleBarConfig.backgroundColor);
        titleBar.updateItemBGColor(customTitlebar.TitlebarColor.fromHex(itColor));
    },
    enableMenuItem: (id, enable) => {
        ipcRenderer.send("enableMenuItem", id, enable);
        if (titleBar) {
            titleBar.refreshMenu();
        }
    },
    processPlatform: () => {
        return process.platform;
    },
    send: (channel, ...args) => {
        if (SEND_CHANNELS.includes(channel)) {
            ipcRenderer.send(channel, ...args);
        } else {
            console.warn(`api.send() - invalid channel: ${channel}`);
        }
    },
    receive: (channel, func) => {
        if (RECEIVE_CHANNELS.includes(channel)) {
            // Deliberately strip event as it includes `sender`
            ipcRenderer.on(channel, (event, ...args) => func(...args));
        } else {
            console.warn(`api.receive() - invalid channel: ${channel}`);
        }
    },
});

ipcRenderer.on("refreshMenu", () => {
    if (titleBar) {
        titleBar.refreshMenu();
        if (!isMacOS) {
            titleBar.updateTitleAlignment("center");
        }
    }
});

ipcRenderer.on("preferencesUpdated", (e, preferences) => {
    onPreferencesUpdatedHandler(preferences);
});
