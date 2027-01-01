/*---------------------------------------------------------------------------------------------
 *  BrightScript Simulation Desktop Application (https://github.com/lvcabral/brs-desktop)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { ECP_PORT, WEB_INSTALLER_PORT, REMOTE_SCREEN_PORT } from "../constants";
import { shortenPath, getUIType } from "./statusbarUtils";

// Status Bar Objects
const statusBar = document.getElementById("status");
const statusDevTools = document.getElementById("statusDevTools");
const statusError = document.getElementById("statusError");
const statusWarn = document.getElementById("statusWarn");
const statusIconFile = document.getElementById("statusIconFile");
const statusFile = document.getElementById("statusFile");
const statusIconVersion = document.getElementById("statusIconVersion");
const statusAudio = document.getElementById("statusAudio");
const statusIconAudio = document.getElementById("statusIconAudio");
const statusMouse = document.getElementById("statusMouse");
const statusVersion = document.getElementById("statusVersion");
const statusDisplay = document.getElementById("statusDisplay");
const statusLocale = document.getElementById("statusLocale");
const statusSepRes = document.getElementById("statusSepRes");
const statusIconRes = document.getElementById("statusIconRes");
const statusResolution = document.getElementById("statusResolution");
const statusECP = document.getElementById("statusECP");
const statusECPText = document.getElementById("statusECPText");
const statusTelnet = document.getElementById("statusTelnet");
const statusTelnetText = document.getElementById("statusTelnetText");
const statusDebug = document.getElementById("statusDebug");
const statusDebugText = document.getElementById("statusDebugText");
const statusWeb = document.getElementById("statusWeb");
const statusWebText = document.getElementById("statusWebText");
const statusScreen = document.getElementById("statusScreen");
const statusScreenText = document.getElementById("statusScreenText");
const colorValues = getComputedStyle(document.documentElement);

statusResolution.style.display = "none";
statusIconRes.style.display = "none";
statusSepRes.style.display = "none";
statusError.innerText = "0";
statusWarn.innerText = "0";
let errorCount = 0;
let warnCount = 0;
let ECPPort = ECP_PORT;
statusECP.onclick = function () {
    api.openExternal(`http://localhost:${ECPPort}/query/device-info`);
};
let installerPort = WEB_INSTALLER_PORT;
statusWeb.onclick = function () {
    api.openExternal(`http://localhost:${installerPort}/`);
};
let screenPort = REMOTE_SCREEN_PORT;
statusScreen.onclick = function () {
    api.openExternal(`http://localhost:${screenPort}/`);
};
statusDevTools.onclick = function () {
    api.send("openConsole");
};
statusAudio.onclick = function () {
    const muted = !brs.getAudioMute();
    brs.setAudioMute(muted);
    api.send("setAudioMute", muted);
    setAudioStatus(muted);
    showToast(`Audio is ${muted ? "off" : "on"}`);
};
statusFile.onclick = function () {
    if (filePath) {
        navigator.clipboard
            .writeText(filePath)
            .then(() => {
                showToast("Path copied to clipboard");
            })
            .catch((err) => {
                showToast(`Error copying path to clipboard: ${err.message}`, 5000, true);
            });
    }
};

const deviceInfo = api.getDeviceInfo();
let displayMode = deviceInfo.displayMode;
let ui = getUIType(displayMode);
statusDisplay.innerText = `${ui} (${displayMode})`;
const MIN_PATH_SIZE = 30;
const PATH_SIZE_FACTOR = 0.045;
let filePath = "";
// Locale on StatusBar
setLocaleStatus(deviceInfo.locale);
// Subscribe Events
brs.subscribe("statusbar", (event, data) => {
    if (event === "closed") {
        updateStatus(false);
    } else if (event === "redraw") {
        redrawStatus(data);
    } else if (event === "control" && data.key === "volumemute" && data.mod === 0) {
        const muted = brs.getAudioMute();
        api.send("setAudioMute", muted);
        setAudioStatus(muted);
        showToast(`Audio is ${muted ? "off" : "on"}`);
    } else if (event === "mouseCapture") {
        setMouseStatus(data);
    } else if (event === "resolution") {
        updateResolution(data.width, data.height);
    } else if (event === "display") {
        statusDisplay.innerText = `${getUIType(data)} (${data})`;
    } else if (event === "debug") {
        setStatusColor(data.level);
    }
});
// Set status bar colors
export function setStatusColor(level = "") {
    if (level === "error") {
        errorCount++;
    } else if (level === "warning") {
        warnCount++;
    }
    statusError.innerText = errorCount.toString();
    statusWarn.innerText = warnCount.toString();
    if (errorCount > 0) {
        statusBar.className = "statusbarError";
        statusAudio.className = "statusIconsError";
        statusWeb.className = "statusIconsError";
        statusECP.className = "statusIconsError";
        statusScreen.className = "statusIconsError";
        statusDevTools.className = "statusIconsError";
        if (filePath) {
            statusFile.className = "statusClickableError";
        }
    } else if (warnCount > 0) {
        statusBar.className = "statusbarWarn";
        statusAudio.className = "statusIconsWarn";
        statusWeb.className = "statusIconsWarn";
        statusECP.className = "statusIconsWarn";
        statusScreen.className = "statusIconsWarn";
        statusDevTools.className = "statusIconsWarn";
        if (filePath) {
            statusFile.className = "statusClickableWarn";
        }
    } else {
        statusBar.className = "statusbar";
        statusAudio.className = "statusIcons";
        statusWeb.className = "statusIcons";
        statusECP.className = "statusIcons";
        statusScreen.className = "statusIcons";
        statusDevTools.className = "statusIcons";
        if (filePath) {
            statusFile.className = "statusClickable";
        }
    }
}

// Update Screen Resolution on Status Bar
function updateResolution(width, height) {
    statusResolution.innerText = `${width}x${height}`;
    statusIconRes.innerHTML = "<i class='fa fa-ruler-combined'></i>";
    statusResolution.style.display = "";
    statusIconRes.style.display = "";
    statusSepRes.style.display = "";
}

// Update Audio icon on Status Bar
export function setAudioStatus(mute) {
    if (mute) {
        statusIconAudio.innerHTML = "<i class='fa fa-volume-off'></i>";
    } else {
        statusIconAudio.innerHTML = "<i class='fa fa-volume-up'></i>";
    }
}

// Show on the Status Bar that the mouse is captured, or in a Toast when the bar is hidden
function setMouseStatus(captured) {
    statusMouse.style.display = captured ? "" : "none";
    if (captured && (api.isFullScreen() || !api.isStatusEnabled())) {
        showToast("Mouse captured, press Esc to release it");
    }
}

// Update locale id on Status Bar
export function setLocaleStatus(localeId) {
    statusLocale.innerText = localeId.replace("_", "-");
}
// Update server icons on Status Bar
export function setServerStatus(server, enabled, port) {
    if (server === "ECP") {
        if (enabled) {
            ECPPort = port;
            statusECPText.innerText = port.toString();
            statusECP.style.display = "";
        } else {
            statusECP.style.display = "none";
        }
    } else if (server === "Installer") {
        if (enabled) {
            installerPort = port;
            statusWebText.innerText = port.toString();
            statusWeb.style.display = "";
        } else {
            statusWeb.style.display = "none";
        }
    } else if (server === "Telnet") {
        if (enabled) {
            statusTelnetText.innerText = port.toString();
            statusTelnet.style.display = "";
        } else {
            statusTelnet.style.display = "none";
        }
    } else if (server === "Debug") {
        if (enabled) {
            statusDebugText.innerText = port.toString();
            statusDebug.style.display = "";
        } else {
            statusDebug.style.display = "none";
        }
    } else if (server === "Screen") {
        if (enabled) {
            screenPort = port;
            statusScreenText.innerText = port.toString();
            statusScreen.style.display = "";
        } else {
            statusScreen.style.display = "none";
        }
    }
}
// Clear error and warning counters
export function clearCounters() {
    errorCount = 0;
    warnCount = 0;
}

// Function to display a Toast (from the bottom) with messages to the user
export function showToast(message, duration = 3000, error = false, onClick = null) {
    const toastColor = error ? "--status-error-color" : "--status-background-color";
    const options = {
        text: message,
        duration: duration,
        close: false,
        gravity: "bottom",
        position: "center",
        stopOnFocus: true,
        offset: { y: 10 },
        style: {
            background: colorValues.getPropertyValue(toastColor).trim(),
            fontSize: "14px",
        },
    };
    if (typeof onClick === "function") {
        options.onClick = function () {
            toast.hideToast();
            onClick();
        };
    }
    const toast = Toastify(options);
    toast.showToast();
}

// Events from Main process
api.receive("toggleStatusBar", function () {
    if (!api.isFullScreen()) {
        brs.redraw(false);
    }
});
api.receive("serverStatus", function (server, enable, port) {
    if (enable) {
        console.info(`${server} server started listening port ${port}`);
    } else {
        console.info(`${server} server was disabled.`);
    }
    setServerStatus(server, enable, port);
});

export function updateStatus(data, homeMode = false) {
    if (data) {
        clearCounters();
        setStatusColor();
        // Show different icon and text based on TV mode
        if (homeMode) {
            statusIconFile.innerHTML = "<i class='fa fa-home'></i>";
            statusFile.innerText = "Home";
            statusFile.className = "";
            statusFile.title = "";
            filePath = "";
        } else {
            statusIconFile.innerHTML = data.path.toLowerCase().endsWith(".brs")
                ? "<i class='fa fa-file'></i>"
                : "<i class='fa fa-cube'></i>";
            statusFile.innerText = shortenPath(
                data.path,
                Math.max(MIN_PATH_SIZE, globalThis.innerWidth * PATH_SIZE_FACTOR)
            );
            statusFile.className = "statusClickable";
            statusFile.title = data.path;
            filePath = data.path;
        }
        if (data.version !== "") {
            statusVersion.innerText = data.version;
            statusIconVersion.innerHTML = "<i class='fa fa-tag'></i>";
            statusIconVersion.style.display = "";
        }
        setAudioStatus(brs.getAudioMute());
        statusAudio.style.display = "";
    } else {
        statusIconFile.innerText = "";
        statusFile.innerText = "";
        statusFile.className = "";
        statusFile.title = "";
        filePath = "";
        statusVersion.innerText = "";
        statusIconVersion.style.display = "none";
        statusAudio.style.display = "none";
        statusResolution.style.display = "none";
        statusIconRes.style.display = "none";
        statusSepRes.style.display = "none";
    }
}
// Helper Functions

function redrawStatus(fullscreen) {
    if (!fullscreen && api.isStatusEnabled()) {
        statusBar.style.visibility = "visible";
        if (filePath !== "") {
            statusFile.innerText = shortenPath(
                filePath,
                Math.max(MIN_PATH_SIZE, globalThis.innerWidth * PATH_SIZE_FACTOR)
            );
        }
    } else {
        statusBar.style.visibility = "hidden";
    }
}
