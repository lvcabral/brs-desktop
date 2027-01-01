/*---------------------------------------------------------------------------------------------
 *  BrightScript Simulation Desktop Application (https://github.com/lvcabral/brs-desktop)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { app, BrowserWindow, nativeTheme, ipcMain } from "electron";
import { DateTime } from "luxon";
import path from "node:path";
import http from "node:http";
import fs from "node:fs";
import ElectronPreferences from "@lvcabral/electron-preferences";
import { convertKey } from "./keyCodes";
import {
    extractFirmwareFromServer,
    extractSerialNumberFromUSN,
    normalizeIpAddress,
    isRokuDiscoveryResponse,
    parseDeviceMetadata,
} from "./discovery";
import {
    getLocaleIdArray,
    getTextFontArray,
    getTextEffectArray,
    getTextSizeArray,
    getCaptionColorArray,
    getTextOpacityArray,
    getBackgroundOpacityArray,
    getTracksLanguageArray,
    getCountryArray,
} from "./settingsOptions";
import { Client as SSDPClient } from "@lvcabral/node-ssdp";
import { setAspectRatio } from "./window";
import { enableECP, disableECP, isECPEnabled, setECPLocalOnly } from "../server/ecp";
import { enableTelnet, disableTelnet, isTelnetEnabled, setTelnetLocalOnly } from "../server/telnet";
import { enableDebugServer, disableDebugServer, isDebugEnabled, setDebugLocalOnly } from "../server/debug";
import {
    enableInstaller,
    disableInstaller,
    setPort,
    isInstallerEnabled,
    setInstallerLocalOnly,
    setPassword,
} from "../server/installer";
import {
    enableRemoteScreen,
    disableRemoteScreen,
    isRemoteScreenEnabled,
    setRemoteScreenLocalOnly,
} from "../server/remotescreen";
import { createMenu, createShortMenu, checkMenuItem, updatePeerRokuMenuLabels } from "../menu/menuService";
import {
    WEB_INSTALLER_PORT,
    DEFAULT_USRPWD,
    ECP_PORT,
    TELNET_PORT,
    DEBUG_PORT,
    REMOTE_SCREEN_PORT,
    MAX_PACKAGE_SIZE_MB,
} from "../constants";
import { getLocalIps, formatPath, readJsonFile, writeJsonFile } from "./util";
import { parseWithMaps } from "./mapJson";

const isMacOS = process.platform === "darwin";
const isWindows = process.platform === "win32";
const isLinux = process.platform === "linux";
const timeZoneLabels = new Map();
const discoveredDevices = new Map();
const pendingMetadataRequests = new Set();
const deviceCacheFile = path.resolve(app.getPath("userData"), "roku-devices.json");
const w = 800;
const h = 700;
let settings;
let settingsWindow;
let statusBarVisible = true;
let ssdpClient;
let localIps = [];
let peerRokuOptionsTimer = null;
const externalVolumeState = { mounted: false, zipPath: "", label: "" };

export function getSettings(window) {
    if (settings !== undefined) {
        return settings;
    }
    const bounds = window.getBounds();
    const x = Math.round(bounds.x + Math.abs(bounds.width - w) / 2);
    const y = Math.round(bounds.y + Math.abs(bounds.height - h + 25) / 2);
    if (!app.isPackaged) {
        console.log("Loading settings from:", path.resolve(app.getPath("userData"), "brs-settings.json"));
    }
    settings = new ElectronPreferences({
        debug: false,
        config: {
            css: "app/css/settings.css",
            dataStore: path.resolve(app.getPath("userData"), "brs-settings.json"),
        },
        defaults: {
            simulator: {
                options: ["statusBar", "debugOnCrash"],
                theme: "purple",
                skippedUpdateVersion: "",
            },
            services: {
                installer: isLinux ? [] : ["enabled"],
                webPort: WEB_INSTALLER_PORT,
                password: DEFAULT_USRPWD,
                maxPackageSize: MAX_PACKAGE_SIZE_MB,
                ecp: ["enabled"],
                telnet: ["enabled"],
                debug: ["enabled"],
                // Off by default, unlike every other service: Remote Screen is unauthenticated,
                // so anyone who can reach the port sees the screen. Strictly opt-in.
                screen: [],
                remoteAccess: ["enabled"],
            },
            device: {
                deviceModel: globalThis.sharedObject.deviceInfo.deviceModel,
                clientId: globalThis.sharedObject.deviceInfo.clientId,
                RIDA: globalThis.sharedObject.deviceInfo.RIDA,
                customerId: globalThis.sharedObject.deviceInfo.customerId,
                developerId: globalThis.sharedObject.deviceInfo.developerId,
                developerPwd: "",
                registryByApp: [],
                autoPlayEnabled: globalThis.sharedObject.deviceInfo.autoPlayEnabled ? ["enabled"] : [],
            },
            display: {
                displayMode: "720p",
                overscanMode: "disabled",
                maxFps: 60,
                options: [],
            },
            remote: {
                keyBack: "Escape",
                keyHome: "Home",
                keyInfo: "Insert",
                keyReplay: "Backspace",
                keyPlayPause: "End",
                keyRev: "PageUp",
                keyFwd: "PageDown",
                keyMute: "F10",
                mouseCapture: [],
            },
            audio: {
                maxSimulStreams: globalThis.sharedObject.deviceInfo.maxSimulStreams,
                audioVolume: globalThis.sharedObject.deviceInfo.audioVolume,
                muted: [false],
                audioLanguage: globalThis.sharedObject.deviceInfo.audioLanguage,
            },
            localization: {
                locale: globalThis.sharedObject.deviceInfo.locale,
                countryCode: globalThis.sharedObject.deviceInfo.countryCode,
                clockFormat: globalThis.sharedObject.deviceInfo.clockFormat,
                timeZone: "system",
            },
            captions: {
                captionMode: globalThis.sharedObject.deviceInfo.captionMode,
                textFont: "default",
                textEffect: "default",
                textSize: "default",
                textColor: "default",
                textOpacity: "default",
                backgroundColor: "default",
                backgroundOpacity: "default",
                captionLanguage: globalThis.sharedObject.deviceInfo.captionLanguage,
            },
            peerRoku: {
                ip: "",
                manualIp: "",
                password: DEFAULT_USRPWD,
            },
            editor: {
                indentationType: "spaces",
                indentationSize: 4,
                fontSize: 14,
                logLevel: 1,
                options: [],
            },
            externalVolume: {
                mount: [],
                zipPath: "",
            },
            deepLinking: {
                sendInput: [],
                inputMap: {},
            },
            customization: {
                customFeatures: [],
            },
        },
        browserWindowOverrides: {
            title: "Settings",
            titleBarStyle: isWindows || isMacOS ? "hidden" : null,
            titleBarOverlay: getTitleOverlayTheme("purple"),
            frame: false,
            // Electron 43 defaults frameless windows to rounded corners on Linux; keep the square
            // look (see the same fix in helpers/window.js's createWindow). Omitted rather than set
            // to undefined on macOS/Windows, since those already round natively.
            ...(!isMacOS && !isWindows && { roundedCorners: false }),
            parent: window,
            modal: !isMacOS,
            icon: __dirname + "/images/icon.ico",
            x: x,
            y: y,
            width: w,
            maxWidth: w,
            height: h,
            maxHeight: h,
            minimizable: false,
            maximizable: false,
        },
        sections: [
            {
                id: "simulator",
                label: "General",
                icon: "settings-gear-63",
                form: {
                    groups: [
                        {
                            fields: [
                                {
                                    label: "Simulator Options",
                                    key: "options",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Enter Fullscreen Mode on Startup",
                                            value: "fullScreen",
                                        },
                                        {
                                            label: "Run Last Loaded App on Startup",
                                            value: "runLastChannel",
                                        },
                                        {
                                            label: "Open Developer Tools on Startup",
                                            value: "devToolsStartup",
                                        },
                                        {
                                            label: "Open Editor and Console on Startup",
                                            value: "consoleStartup",
                                        },
                                        {
                                            label: "Developer Mode: Debugger Starts on Crashes or STOP Statement",
                                            value: "debugOnCrash",
                                        },
                                        {
                                            label: "Open Console screen when the Debugger starts",
                                            value: "consoleOnDebug",
                                        },
                                        {
                                            label: "Clear the Console when BrightScript App starts",
                                            value: "clearConsoleOnStartup",
                                        },
                                        {
                                            label: "Pause App when the Simulator loses the Focus",
                                            value: "pauseOnBlur",
                                        },
                                        {
                                            label: "Make the Simulator Window Always on Top",
                                            value: "alwaysOnTop",
                                        },
                                        {
                                            label: "Show the Status Bar",
                                            value: "statusBar",
                                        },
                                        {
                                            label: "Disable Splash Video on Startup",
                                            value: "disableSplashVideo",
                                        },
                                        {
                                            label: "Disable Home Screen mode",
                                            value: "disableHomeScreen",
                                        },
                                        {
                                            label: "Disable Focus and Restore of the Window on BrightScript App Launch",
                                            value: "disableFocusOnLaunch",
                                        },
                                        {
                                            label: "Disable Warning to use Keyboard or Gamepad on Display Click",
                                            value: "disableClickToast",
                                        },
                                        {
                                            label: "Disable Check for Updates on Startup",
                                            value: "disableCheckForUpdates",
                                        },
                                    ],
                                    help: "Configure your preferences for the Simulator window and debugging tools",
                                },
                                {
                                    label: "Simulator UI Theme",
                                    key: "theme",
                                    type: "radio",
                                    options: [
                                        {
                                            label: "Purple (default)",
                                            value: "purple",
                                        },
                                        { label: "Light", value: "light" },
                                        { label: "Dark", value: "dark" },
                                        {
                                            label: "System",
                                            value: "system",
                                        },
                                    ],
                                    help: "Select the application theme, 'System' will follow your OS configuration",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "editor",
                label: "Code Editor",
                icon: formatPath(path.join(__dirname, "/images/svg/coding.svg")),
                form: {
                    groups: [
                        {
                            label: "Code Editor Settings",
                            fields: [
                                {
                                    label: "Indentation Type",
                                    key: "indentationType",
                                    type: "radio",
                                    options: [
                                        {
                                            label: "Spaces",
                                            value: "spaces",
                                        },
                                        {
                                            label: "Tabs",
                                            value: "tabs",
                                        },
                                    ],
                                    help: "Choose whether to use spaces or tabs for indentation in the code editor",
                                },
                                {
                                    label: "Indentation Size",
                                    key: "indentationSize",
                                    type: "slider",
                                    style: { width: "50%" },
                                    min: 2,
                                    max: 8,
                                    help: "Set the number of spaces per indentation level",
                                },
                                {
                                    key: "placeholder1",
                                    type: "message",
                                    style: { width: "40%" },
                                },
                                {
                                    label: "Font Size",
                                    key: "fontSize",
                                    type: "slider",
                                    style: { width: "50%" },
                                    min: 10,
                                    max: 24,
                                    help: "Set the font size for the code editor",
                                },
                                {
                                    key: "placeholder2",
                                    type: "message",
                                    style: { width: "40%" },
                                },
                                {
                                    label: "Console Log Level",
                                    key: "logLevel",
                                    type: "dropdown",
                                    style: { width: "50%" },
                                    options: [
                                        {
                                            label: "Debug",
                                            value: 0,
                                        },
                                        {
                                            label: "Warning (default)",
                                            value: 1,
                                        },
                                        {
                                            label: "Error",
                                            value: 2,
                                        },
                                    ],
                                    help: "Set the minimum log level for the console output",
                                },
                                {
                                    key: "placeholder3",
                                    type: "message",
                                    style: { width: "40%" },
                                },
                                {
                                    label: "Options",
                                    key: "options",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Save Code Snippet on Run",
                                            value: "saveOnRun",
                                        },
                                        {
                                            label: "Disable Console Log Coloring",
                                            value: "disableConsoleColors",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "services",
                label: "Services",
                icon: "app-terminal",
                form: {
                    groups: [
                        {
                            label: "Remote Access Services",
                            fields: [
                                {
                                    key: "remoteAccess",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Allow connections from other devices on the network",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "When disabled, all services only accept connections from this machine",
                                },
                                {
                                    label: "Application Installer (Web)",
                                    key: "installer",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Service Enabled",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "This service allows to remotely side load an app, to make port change effective, restart the service",
                                },
                                {
                                    label: "Port (default: 80)",
                                    key: "webPort",
                                    type: "number",
                                    style: { width: "22%" },
                                },
                                {
                                    label: "Password (default: rokudev)",
                                    key: "password",
                                    type: "text",
                                    inputType: "password",
                                    style: { width: "36%" },
                                },
                                {
                                    label: `Max Package Size (MB)`,
                                    key: "maxPackageSize",
                                    type: "number",
                                    style: { width: "32%" },
                                },
                                {
                                    label: "External Control Protocol (ECP)",
                                    key: "ecp",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Service Enabled (Port 8060)",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "ECP service allows the simulator to be controlled over the network",
                                },
                                {
                                    label: "BrightScript Telnet Services",
                                    key: "telnet",
                                    type: "checkbox",
                                    style: { width: "45%" },
                                    options: [
                                        {
                                            label: "Remote Console (Port 8085)",
                                            value: "enabled",
                                        },
                                    ],
                                },
                                {
                                    // No label: this shares the title rendered by the "telnet" field above.
                                    // The keys stay "telnet" and "debug" so existing settings files keep working.
                                    key: "debug",
                                    type: "checkbox",
                                    style: { width: "45%" },
                                    options: [
                                        {
                                            label: "Debug Server (Port 8080)",
                                            value: "enabled",
                                        },
                                    ],
                                },
                                {
                                    // The two services above share one help line; a full-width message keeps it
                                    // on a single row instead of wrapping inside a 45% column. The `help` class
                                    // is the library's own, so it picks up the themed help color with no styling.
                                    key: "telnetHelp",
                                    type: "message",
                                    style: { width: "100%" },
                                    content:
                                        '<span class="help">Both services can be accessed using an application ' +
                                        "such as PuTTY or terminal on Mac and Linux</span>",
                                },
                                {
                                    label: "Remote Screen (WebRTC)",
                                    key: "screen",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Service Enabled (Port 8090)",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "Streams the simulator screen to a browser on your network. This service has no password, so anyone who can reach the port can watch; the remote buttons also require ECP to be enabled",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "device",
                label: "Device",
                icon: formatPath(path.join(__dirname, "/images/svg/roku-box.svg")),
                form: {
                    groups: [
                        {
                            label: "Device Information",
                            fields: [
                                {
                                    label: "Roku Model",
                                    key: "deviceModel",
                                    type: "dropdown",
                                    options: getRokuModelArray(),
                                    help: "Device model returned by ifDeviceInfo.GetModel(). This setting doesn't affect any behavior of the simulator",
                                },
                                {
                                    label: "Channel Client Id",
                                    key: "clientId",
                                    type: "text",
                                    style: { width: "45%" },
                                    help: "Unique device identifier returned by ifDeviceInfo.GetChannelClientId()",
                                },
                                {
                                    label: "Roku Customer Id",
                                    key: "customerId",
                                    type: "text",
                                    style: { width: "45%" },
                                    help: "Roku account id (32-digit hex) returned by the ChannelStore GetRokuCustomerId command",
                                },
                                {
                                    label: "RIDA",
                                    key: "RIDA",
                                    type: "text",
                                    help: "Unique identifier for advertisement tracking returned by ifDevideInfo.GetRIDA()",
                                },
                                {
                                    label: "Developer Id",
                                    key: "developerId",
                                    type: "text",
                                    style: { width: "45%" },
                                    help: "Unique id to segregate registry data. Takes effect for the next app that starts — never mid-run.",
                                },
                                {
                                    label: "Developer Password",
                                    key: "developerPwd",
                                    type: "text",
                                    style: { width: "45%" },
                                    help: "Password used to encrypt and decrypt the app package source code, needs to be 32 bytes long",
                                },
                                {
                                    key: "registryByApp",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Registry by App",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "Appends the running app's id to the Developer Id used to segregate registry data. Toggling this changes which registry entries an app sees, nothing already stored is deleted.",
                                },
                                {
                                    key: "autoPlayEnabled",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Video Auto-Play",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "Enables or disables Video Auto-Play setting returned by ifDeviceInfo.IsAutoPlayEnabled()",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "remote",
                label: "Control",
                icon: formatPath(path.join(__dirname, "/images/svg/roku-remote.svg")),
                form: {
                    groups: [
                        {
                            label: "Remote Control Keyboard Mapping",
                            fields: [
                                {
                                    label: "Button: Back",
                                    key: "keyBack",
                                    type: "accelerator",
                                    style: { width: "40%" },
                                    help: "Select a keyboard shortcut for the `back` button.",
                                    modifierRequired: false,
                                },
                                {
                                    label: "Button: Home",
                                    key: "keyHome",
                                    type: "accelerator",
                                    style: { width: "40%" },
                                    help: "Select a keyboard shortcut for the `home` button.",
                                },
                                {
                                    label: "Button: Instant Replay",
                                    key: "keyReplay",
                                    type: "accelerator",
                                    style: { width: "40%" },
                                    help: "Select a keyboard shortcut for the `replay` button.",
                                },
                                {
                                    label: "Button: Info",
                                    key: "keyInfo",
                                    type: "accelerator",
                                    style: { width: "40%" },
                                    help: "Select a keyboard shortcut for the `(*)` button.",
                                },
                                {
                                    label: "Button: Rewind",
                                    key: "keyRev",
                                    type: "accelerator",
                                    style: { width: "40%" },
                                    help: "Select a keyboard shortcut for the `rewind` button.",
                                },
                                {
                                    label: "Button: Forward",
                                    key: "keyFwd",
                                    type: "accelerator",
                                    style: { width: "40%" },
                                    help: "Select a keyboard shortcut for the `forward` button.",
                                },
                                {
                                    label: "Button: Play/Pause",
                                    key: "keyPlayPause",
                                    type: "accelerator",
                                    style: { width: "40%" },
                                    help: "Select a keyboard shortcut for the `play` button.",
                                },
                                {
                                    label: "Button: Mute",
                                    key: "keyMute",
                                    type: "accelerator",
                                    style: { width: "40%" },
                                    help: "Select a keyboard shortcut for the `mute` button.",
                                },
                            ],
                        },
                        {
                            label: "Mouse",
                            fields: [
                                {
                                    key: "mouseCapture",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Capture the Mouse on Display Click",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "Lets games with `mouse_controls=1` in the manifest use the mouse. Click the display to capture it and press Esc to release it. Simulator only, Roku devices have no mouse support.",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "display",
                label: "Display",
                icon: "tv-screen",
                form: {
                    groups: [
                        {
                            label: "Display Settings",
                            fields: [
                                {
                                    label: "Display Mode",
                                    key: "displayMode",
                                    type: "radio",
                                    options: [
                                        {
                                            label: "SD 480p (4:3)",
                                            value: "480p",
                                        },
                                        {
                                            label: "HD 720p (16:9)",
                                            value: "720p",
                                        },
                                        {
                                            label: "FHD 1080p (16:9)",
                                            value: "1080p",
                                        },
                                    ],
                                    help: "Device display mode. Changing this setting will close any running app",
                                },
                                {
                                    label: "TV Overscan",
                                    key: "overscanMode",
                                    type: "radio",
                                    options: [
                                        {
                                            label: "Overscan Disabled",
                                            value: "disabled",
                                        },
                                        {
                                            label: "Show Overscan Guide Lines",
                                            value: "guidelines",
                                        },
                                        {
                                            label: "Enable Overscan Effect",
                                            value: "overscan",
                                        },
                                    ],
                                    help: "Enable overscan to verify potential cuts of the UI on the TV borders",
                                },
                                {
                                    label: "Maximum Display Framerate",
                                    key: "maxFps",
                                    type: "radio",
                                    options: [
                                        {
                                            label: "Low: 15 fps",
                                            value: 15,
                                        },
                                        {
                                            label: "Medium: 30 fps",
                                            value: 30,
                                        },
                                        {
                                            label: "High: 60 fps (default)",
                                            value: 60,
                                        },
                                    ],
                                    help: "The maximum # of frames per second (fps) to be generated by the simulator.",
                                },
                                {
                                    label: "Options",
                                    key: "options",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Keep Last Display Image when the App is Closed",
                                            value: "keepDisplayOnExit",
                                        },
                                        {
                                            label: "Show Performance Statistics Overlay",
                                            value: "perfStats",
                                        },
                                        {
                                            // Disable-by-presence, so transitions stay on for existing
                                            // installs: their persisted options array replaces the default.
                                            label: "Disable UI Transitions (applies on next app launch)",
                                            value: "disableUiTransitions",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "audio",
                label: "Audio",
                icon: "speaker",
                form: {
                    groups: [
                        {
                            label: "Audio Settings",
                            fields: [
                                {
                                    label: "Maximum Simultaneous Streams",
                                    key: "maxSimulStreams",
                                    type: "slider",
                                    style: { width: "60%" },
                                    min: 1,
                                    max: 2,
                                    help: "Maximum number of audio streams that can be mixed together",
                                },
                                {
                                    key: "placeholder1",
                                    type: "message",
                                    style: { width: "30%" },
                                },
                                {
                                    label: "Sound Effects Volume",
                                    key: "audioVolume",
                                    type: "slider",
                                    style: { width: "60%" },
                                    min: 0,
                                    max: 100,
                                    help: "Volume level of the app sound effects",
                                },
                                {
                                    key: "placeholder2",
                                    type: "message",
                                    style: { width: "30%" },
                                },
                                {
                                    label: "Audio Preferred Language",
                                    key: "audioLanguage",
                                    type: "dropdown",
                                    style: { width: "50%" },
                                    options: getTracksLanguageArray(),
                                    help: "Sets the preferred language for audio tracks in video playback",
                                },
                                {
                                    key: "placeholder3",
                                    type: "message",
                                    style: { width: "30%" },
                                },
                                {
                                    label: "Mute Audio",
                                    key: "muted",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Mute Video, Audio and Sound Effects",
                                            value: true,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "localization",
                label: "Localization",
                icon: "world",
                form: {
                    groups: [
                        {
                            label: "Localization Settings",
                            fields: [
                                {
                                    label: "Language",
                                    key: "locale",
                                    type: "dropdown",
                                    style: { width: "40%" },
                                    options: getLocaleIdArray(),
                                    help: "Configure the current locale, this setting only affects BrightScript apps not the simulator UI",
                                },
                                {
                                    key: "placeholder1",
                                    type: "message",
                                    style: { width: "30%" },
                                },
                                {
                                    label: "Device Country",
                                    key: "countryCode",
                                    type: "dropdown",
                                    style: { width: "40%" },
                                    options: getCountryArray(),
                                    help: "Configure the device country (app store), this is returned by ifDeviceInfo.GetCountryCode()",
                                },
                                {
                                    key: "placeholder2",
                                    type: "message",
                                    style: { width: "30%" },
                                },
                                {
                                    label: "Time Zone",
                                    key: "timeZone",
                                    style: { width: "40%" },
                                    type: "dropdown",
                                    options: getTimezoneArray(),
                                },
                                {
                                    key: "placeholder3",
                                    type: "message",
                                    style: { width: "30%" },
                                },
                                {
                                    label: "Clock Format",
                                    key: "clockFormat",
                                    type: "radio",
                                    options: [
                                        {
                                            value: "12h",
                                            label: "12-hour AM/PM format",
                                        },
                                        {
                                            value: "24h",
                                            label: "24-hour format",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "captions",
                label: "Captioning",
                icon: "closed-caption",
                form: {
                    groups: [
                        {
                            label: "Closed Caption Settings",
                            fields: [
                                {
                                    label: "Captions Mode",
                                    key: "captionMode",
                                    type: "radio",
                                    style: { width: "25%" },
                                    options: [
                                        {
                                            value: "Off",
                                            label: "Off",
                                        },
                                        {
                                            value: "On",
                                            label: "On Always",
                                        },
                                        {
                                            value: "Instant replay",
                                            label: "On Replay",
                                        },
                                        {
                                            value: "When mute",
                                            label: "On Mute",
                                        },
                                    ],
                                },
                                {
                                    label: "Preferred Language",
                                    key: "captionLanguage",
                                    type: "dropdown",
                                    style: { width: "70%" },
                                    options: getTracksLanguageArray(),
                                    help: "Sets the preferred language for closed caption tracks in video playback",
                                },
                                {
                                    label: "Text Style",
                                    key: "textFont",
                                    type: "dropdown",
                                    options: getTextFontArray(),
                                },
                                {
                                    label: "Text Edge Effect",
                                    key: "textEffect",
                                    type: "dropdown",
                                    options: getTextEffectArray(),
                                },
                                {
                                    label: "Text Size",
                                    key: "textSize",
                                    type: "dropdown",
                                    options: getTextSizeArray(),
                                },
                                {
                                    label: "Text Color",
                                    key: "textColor",
                                    type: "dropdown",
                                    style: { width: "40%" },
                                    options: getCaptionColorArray(),
                                },
                                {
                                    label: "Text Opacity",
                                    key: "textOpacity",
                                    type: "dropdown",
                                    style: { width: "40%" },
                                    options: getTextOpacityArray(),
                                },
                                {
                                    label: "Background Color",
                                    key: "backgroundColor",
                                    type: "dropdown",
                                    style: { width: "40%" },
                                    options: getCaptionColorArray(),
                                },
                                {
                                    label: "Background Opacity",
                                    key: "backgroundOpacity",
                                    type: "dropdown",
                                    style: { width: "40%" },
                                    options: getBackgroundOpacityArray(),
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "peerRoku",
                label: "Peer Roku",
                icon: formatPath(path.join(__dirname, "/images/svg/roku-logo.svg")),
                form: {
                    groups: [
                        {
                            label: "Peer Roku Device",
                            fields: [
                                {
                                    key: "deploy",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Deploy App to peer Roku device",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "If enabled, the simulator will side load the app on the peer Roku device in parallel",
                                },
                                {
                                    label: "Roku Device",
                                    key: "ip",
                                    type: "dropdown",
                                    style: { width: "100%" },
                                    options: getRokuDeviceOptions(),
                                    help: "Select a discovered Roku device or choose manual entry",
                                },
                                {
                                    label: "Manual IP Address",
                                    key: "manualIp",
                                    type: "text",
                                    style: { width: "40%" },
                                    help: "Enter the IP address when Manual Entry is selected",
                                },
                                {
                                    key: "placeholder1",
                                    type: "message",
                                    style: { width: "40%" },
                                },
                                {
                                    label: "Installer Password (default: rokudev)",
                                    key: "password",
                                    type: "text",
                                    inputType: "password",
                                    style: { width: "40%" },
                                },
                                {
                                    key: "placeholder2",
                                    type: "message",
                                    style: { width: "40%" },
                                },
                                {
                                    key: "syncControl",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Synchronize Remote Control with Roku device",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "If enabled, the simulator will replicate all pressed control keys on the peer Roku device",
                                },
                                {
                                    key: "keepAppOpen",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Do not close the app on Roku when Simulator exits",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "If enabled, the app will continue running on the peer Roku device after the simulator finishes",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "deepLinking",
                label: "Deep Linking",
                icon: formatPath(path.join(__dirname, "/images/svg/deep-link.svg")),
                form: {
                    groups: [
                        {
                            label: "Deep Linking",
                            fields: [
                                {
                                    key: "sendInput",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Send Deep Linking input parameters when executing an app",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "If enabled, the simulator will send the input parameters listed below, as deep links, when an app is launched",
                                },
                                {
                                    label: "Input Parameters Map",
                                    key: "inputMap",
                                    type: "map",
                                    keyLabel: "Key",
                                    valueLabel: "Value",
                                    addButtonLabel: "Add Parameter",
                                    help: "Key-value pairs for deep linking input parameters",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "externalVolume",
                label: "External Volume",
                icon: formatPath(path.join(__dirname, "/images/svg/usb-stick.svg")),
                form: {
                    groups: [
                        {
                            label: "External Storage - ext1:/",
                            fields: [
                                {
                                    key: "mount",
                                    type: "checkbox",
                                    options: [
                                        {
                                            label: "Mount selected ZIP into ext1:/",
                                            value: "enabled",
                                        },
                                    ],
                                    help: "Enable to simulate mounting an USB drive as ext1:/ volume inside the simulator.",
                                },
                                {
                                    label: "External Volume ZIP",
                                    key: "zipPath",
                                    type: "file",
                                    buttonLabel: "Choose ZIP File",
                                    filters: [
                                        { name: "ZIP Files", extensions: ["zip"] },
                                        { name: "All Files", extensions: ["*"] },
                                    ],
                                    properties: ["openFile"],
                                    help: "Choose the archive (max 32MB) to be mounted as the ext1:/ volume in the simulated device.",
                                },
                            ],
                        },
                    ],
                },
            },
            {
                id: "customization",
                label: "Customization",
                icon: formatPath(path.join(__dirname, "/images/svg/custom-features.svg")),
                form: {
                    groups: [
                        {
                            label: "Customization",
                            fields: [
                                {
                                    label: "Custom Feature Flags",
                                    key: "customFeatures",
                                    type: "list",
                                    addItemLabel: "Add Feature",
                                    help: "Add custom feature flags to be passed to the BrightScript app via roDeviceInfo.hasFeature() method.",
                                },
                            ],
                        },
                    ],
                },
            },
        ],
    });
    updatePeerRokuFieldOptions();
    settings.on("save", (preferences) => {
        saveSimulatorSettings(preferences.simulator.options, window);
        saveServicesSettings(preferences.services, window);
        setDeviceInfo("device", "deviceModel", true);
        setDeviceInfo("device", "clientId", true);
        setDeviceInfo("device", "RIDA", true);
        setDeviceInfo("device", "customerId", true);
        // Safe to notify live: prepareAppRegistry() in app.js only applies developerId when the
        // next app starts, never to one already running, so this can't corrupt a live registry.
        setDeviceInfo("device", "developerId", true);
        const autoPlay = preferences.device.autoPlayEnabled.includes("enabled");
        if (globalThis.sharedObject.deviceInfo.autoPlayEnabled !== autoPlay) {
            globalThis.sharedObject.deviceInfo.autoPlayEnabled = autoPlay;
            window.webContents.send("setDeviceInfo", "autoPlayEnabled", autoPlay);
        }
        // Not deviceInfo (see the default above) and safe to push unconditionally, like
        // saveSimulatorSettings' setHomeScreenMode above: the renderer only reads this flag
        // when starting the next app, never while one is running.
        window.webContents.send("setRegistryByApp", preferences.device.registryByApp.includes("enabled"));
        saveDisplaySettings(window);
        setRemoteKeys(settings.defaults.remote, preferences.remote);
        // Not deviceInfo, like registryByApp above: it is a control mode of the engine's host page
        window.webContents.send("setMouseCapture", preferences.remote.mouseCapture?.includes("enabled") ?? false);
        if (preferences.audio) {
            setDeviceInfo("audio", "maxSimulStreams", true);
            setDeviceInfo("audio", "audioVolume", true);
            setDeviceInfo("audio", "audioLanguage", true);
            window.webContents.send("setAudioMute", preferences.audio.muted[0]);
        }
        if (preferences.localization) {
            const localeId = preferences.localization.locale;
            if (localeId === "") {
                setPreference("localization.locale", globalThis.sharedObject.deviceInfo.locale);
            } else if (globalThis.sharedObject.deviceInfo.locale !== localeId) {
                setDeviceInfo("localization", "locale", true);
                checkMenuItem(localeId, true);
            }
            setDeviceInfo("localization", "clockFormat", true);
            setDeviceInfo("localization", "countryCode", true);
            setTimeZone(true);
        }
        if (preferences.captions) {
            setDeviceInfo("captions", "captionMode", true);
            setDeviceInfo("captions", "captionLanguage", true);
            saveCaptionStyle();
        }
        if (preferences.externalVolume) {
            handleExternalVolumeSettings(window, preferences.externalVolume);
        }
        if (preferences.editor) {
            setDeviceInfo("editor", "logLevel", true);
        }
        if (preferences.customization) {
            setDeviceInfo("customization", "customFeatures", true);
        }
        updatePeerRokuMenuLabels();
    });
    nativeTheme.on("updated", () => {
        if (settings.value("simulator.theme") === "system") {
            const userTheme = nativeTheme.shouldUseDarkColors ? "dark" : "light";
            window.webContents.send("setTheme", userTheme);
            globalThis.sharedObject.theme = userTheme;
        }
    });
    return settings;
}

export function setRemoteKeys(defaults, remote) {
    // Each key is restored to its default when it is missing, not just when it is empty:
    // a settings file from an older build can omit one entirely, and convertKey would
    // throw on the nullish value from inside the settings-save handler.
    const customKeys = new Map();
    if (!remote.keyBack) {
        settings.value("remote.keyBack", defaults.keyBack);
    } else if (defaults.keyBack !== remote.keyBack) {
        customKeys.set(convertKey(remote.keyBack), "back");
    }
    if (!remote.keyHome) {
        settings.value("remote.keyHome", defaults.keyHome);
    } else if (defaults.keyHome !== remote.keyHome) {
        customKeys.set(convertKey(remote.keyHome), "home");
    }
    if (!remote.keyInfo) {
        settings.value("remote.keyInfo", defaults.keyInfo);
    } else if (defaults.keyInfo !== remote.keyInfo) {
        customKeys.set(convertKey(remote.keyInfo), "info");
    }
    if (!remote.keyReplay) {
        settings.value("remote.keyReplay", defaults.keyReplay);
    } else if (defaults.keyReplay !== remote.keyReplay) {
        customKeys.set(convertKey(remote.keyReplay), "instantreplay");
    }
    if (!remote.keyPlayPause) {
        settings.value("remote.keyPlayPause", defaults.keyPlayPause);
    } else if (defaults.keyPlayPause !== remote.keyPlayPause) {
        customKeys.set(convertKey(remote.keyPlayPause), "play");
    }
    if (!remote.keyRev) {
        settings.value("remote.keyRev", defaults.keyRev);
    } else if (defaults.keyRev !== remote.keyRev) {
        customKeys.set(convertKey(remote.keyRev), "rev");
    }
    if (!remote.keyFwd) {
        settings.value("remote.keyFwd", defaults.keyFwd);
    } else if (defaults.keyFwd !== remote.keyFwd) {
        customKeys.set(convertKey(remote.keyFwd), "fwd");
    }
    if (!remote.keyMute) {
        settings.value("remote.keyMute", defaults.keyMute);
    } else if (defaults.keyMute !== remote.keyMute) {
        customKeys.set(convertKey(remote.keyMute), "volumemute");
    }
    if (customKeys.size > 0) {
        const window = BrowserWindow.fromId(1);
        if (window) {
            window.webContents.send("setCustomKeys", customKeys);
        }
    }
}

export function showSettings(section) {
    const window = BrowserWindow.fromId(1);
    if (window.isFullScreen()) {
        window.setFullScreen(false);
    } else if (window.isMinimized()) {
        window.restore();
    } else if (!window.isVisible()) {
        window.show();
    }
    const bounds = window.getBounds();
    let x = Math.round(bounds.x + Math.abs(bounds.width - w) / 2);
    let y = Math.round(bounds.y + Math.abs(bounds.height - h + 25) / 2);

    if (isMacOS) {
        createShortMenu();
    } else {
        const userTheme = globalThis.sharedObject.theme;
        if (isWindows) {
            settings.browserWindowOverrides.titleBarOverlay = getTitleOverlayTheme(userTheme);
        }
    }

    updatePeerRokuFieldOptions();
    settingsWindow = settings.show(section);
    if (window.isAlwaysOnTop()) {
        settingsWindow.setAlwaysOnTop(true);
    }
    settingsWindow.setBounds({ x: x, y: y });
    settingsWindow.on("closed", () => {
        settingsWindow = null;
        if (isMacOS) {
            createMenu();
            const displayMode = settings.value("display.displayMode");
            checkMenuItem(displayMode, true);
            const overscanMode = settings.value("display.overscanMode");
            checkMenuItem(overscanMode, true);
            const localeId = settings.value("localization.locale");
            checkMenuItem(localeId, true);
            const installerEnabled = settings.value("services.installer").includes("enabled");
            checkMenuItem("web-installer", installerEnabled);
            const ecpEnabled = settings.value("services.ecp").includes("enabled");
            checkMenuItem("ecp-api", ecpEnabled);
            const telnetEnabled = settings.value("services.telnet").includes("enabled");
            checkMenuItem("telnet", telnetEnabled);
            const debugEnabled = settings.value("services.debug")?.includes("enabled") ?? false;
            checkMenuItem("debug-server", debugEnabled);
            const screenEnabled = settings.value("services.screen")?.includes("enabled") ?? false;
            checkMenuItem("remote-screen", screenEnabled);
            const options = settings.value("simulator.options");
            if (options) {
                checkMenuItem("on-top", options.includes("alwaysOnTop"));
                checkMenuItem("status-bar", options.includes("statusBar"));
            }
            const userTheme = settings.value("simulator.theme");
            checkMenuItem(`theme-${userTheme}`, true);
            const peerRoku = getPeerRoku();
            checkMenuItem("peer-roku-deploy", peerRoku.deploy);
            checkMenuItem("peer-roku-control", peerRoku.syncControl);
        }
    });
}

export function closeSettings() {
    if (settingsWindow && !settingsWindow.isDestroyed()) {
        settingsWindow.close();
    }
}

export function setPreference(key, value) {
    settings.value(key, value);
}

export function setDeviceInfo(section, key, notifyApp) {
    const oldValue = globalThis.sharedObject.deviceInfo[key];
    const newValue = settings.value(`${section}.${key}`);
    let isDifferent = newValue !== oldValue;
    if (Array.isArray(newValue) && Array.isArray(oldValue)) {
        isDifferent = JSON.stringify(newValue) !== JSON.stringify(oldValue);
    }
    if (newValue !== undefined && isDifferent) {
        globalThis.sharedObject.deviceInfo[key] = Array.isArray(newValue) ? [...newValue] : newValue;
        if (notifyApp) {
            const window = BrowserWindow.fromId(1);
            window?.webContents.send("setDeviceInfo", key, Array.isArray(newValue) ? [...newValue] : newValue);
        }
    }
}

export function saveCaptionStyle() {
    const window = BrowserWindow.fromId(1);
    const captionStyle = globalThis.sharedObject.deviceInfo.captionStyle;
    if (Array.isArray(captionStyle)) {
        // Map of caption preference keys to their corresponding style IDs
        const captionStyleMappings = [
            { id: "text/font", preference: "textFont" },
            { id: "text/effect", preference: "textEffect" },
            { id: "text/size", preference: "textSize" },
            { id: "text/color", preference: "textColor" },
            { id: "text/opacity", preference: "textOpacity" },
            { id: "background/color", preference: "backgroundColor" },
            { id: "background/opacity", preference: "backgroundOpacity" },
        ];
        // Update or add each caption style setting
        for (const mapping of captionStyleMappings) {
            const preferenceValue = settings.preferences.captions[mapping.preference];
            if (preferenceValue) {
                const index = captionStyle.findIndex((style) => style.id === mapping.id);
                if (index === -1) {
                    captionStyle.push({ id: mapping.id, style: preferenceValue });
                } else {
                    captionStyle[index].style = preferenceValue;
                }
            }
        }
        window.webContents.send("setCaptionStyle", captionStyle);
    }
}

export function setStatusBar(visible) {
    const window = BrowserWindow.fromId(1);
    if (window) {
        setAspectRatio(false);
        if (isMacOS) {
            if (visible) {
                window.setBounds({ height: window.getBounds().height + 20 });
            } else {
                window.setBounds({ height: window.getBounds().height - 20 });
            }
        }
        window.webContents.send("toggleStatusBar");
    }
    statusBarVisible = visible;
}

export function setDisplayOption(option, mode, notifyApp) {
    const current = settings.value(`display.${option}`);
    if (mode) {
        settings.value(`display.${option}`, mode);
    } else {
        mode = current;
    }
    if (option in globalThis.sharedObject.deviceInfo) {
        globalThis.sharedObject.deviceInfo[option] = mode;
    }
    if (mode !== current && (mode === "480p" || current === "480p")) {
        setAspectRatio();
    }
    checkMenuItem(mode, true);
    if (notifyApp) {
        const window = BrowserWindow.fromId(1);
        const msg = option === "displayMode" ? "setDisplay" : "setOverscan";
        window.webContents.send(msg, mode);
    }
}

export function setThemeSource(userTheme, notifyApp) {
    if (userTheme) {
        settings.value("simulator.theme", userTheme);
    } else {
        userTheme = settings.value("simulator.theme");
    }
    checkMenuItem(`theme-${userTheme}`, true);
    let systemTheme = userTheme === "purple" ? "system" : userTheme;
    nativeTheme.themeSource = systemTheme;
    if (userTheme === "system") {
        userTheme = nativeTheme.shouldUseDarkColors ? "dark" : "light";
    }
    globalThis.sharedObject.theme = userTheme;
    if (notifyApp) {
        const window = BrowserWindow.fromId(1);
        window.webContents.send("setTheme", userTheme);
        window.webContents.send("refreshMenu");

        if (isWindows) {
            const titleTheme = getTitleOverlayTheme(userTheme);
            settingsWindow?.setTitleBarOverlay(titleTheme);
            const allWindows = BrowserWindow.getAllWindows();
            allWindows.some((window) => {
                if (window.webContents.getURL().endsWith("editor.html")) {
                    window.setTitleBarOverlay(titleTheme);
                    return true;
                }
            });
        }
    }
    return userTheme;
}

export function getSimulatorOption(key) {
    const options = settings.value("simulator.options");
    return options?.includes(key) ?? false;
}

/**
 * The largest package, in MB, that the simulator will run
 * @returns {number} - The configured limit, the Roku default when the setting is missing or not a
 * positive number
 */
export function getMaxPackageSizeMB() {
    // A number field can come back as a string, and a cleared field as "" (which Number() reads as 0).
    const maxSize = Number(settings.value("services.maxPackageSize"));
    return Number.isFinite(maxSize) && maxSize > 0 ? maxSize : MAX_PACKAGE_SIZE_MB;
}

export function getDeepLink() {
    const sendInput = settings.value("deepLinking.sendInput");
    if (!sendInput?.includes("enabled")) {
        return {};
    }
    return settings.value("deepLinking.inputMap") || {};
}

export function setSimulatorOption(key, enable, menuId) {
    let options = settings.value("simulator.options");
    if (options) {
        if (enable && !options.includes(key)) {
            options.push(key);
        } else if (!enable && options.includes(key)) {
            options = options.filter((item) => item !== key);
        }
        settings.value("simulator.options", options);
        if (menuId) {
            checkMenuItem(menuId, enable);
        }
    }
}

export function getDisplayOption(key) {
    const options = settings.value("display.options");
    return options?.includes(key) ?? false;
}

export function setDisplayCheckboxOption(key, enable, menuId) {
    let options = settings.value("display.options");
    if (options) {
        if (enable && !options.includes(key)) {
            options.push(key);
        } else if (!enable && options.includes(key)) {
            options = options.filter((item) => item !== key);
        }
        settings.value("display.options", options);
        if (menuId) {
            checkMenuItem(menuId, enable);
        }
    }
}

export function setPeerRoku(key, enable, menuId) {
    let options = settings.value("peerRoku");
    if (options) {
        if (enable && !options[key]?.length) {
            settings.value(`peerRoku.${key}`, ["enabled"]);
        } else if (!enable && options[key]?.length) {
            settings.value(`peerRoku.${key}`, []);
        }
        if (menuId) {
            checkMenuItem(menuId, enable);
        }
    }
}

export function getPeerRoku() {
    const selectedIp = settings.value("peerRoku.ip");
    const manualIp = settings.value("peerRoku.manualIp");
    const resolvedIp = !selectedIp || selectedIp === "manual" ? manualIp : selectedIp;
    return {
        deploy: settings.value("peerRoku.deploy")?.includes("enabled") || false,
        ip: resolvedIp || "",
        friendlyName: getRokuDeviceNameByIp(resolvedIp),
        username: DEFAULT_USRPWD,
        password: settings.value("peerRoku.password"),
        syncControl: settings.value("peerRoku.syncControl")?.includes("enabled") || false,
        keepAppOpen: settings.value("peerRoku.keepAppOpen")?.includes("enabled") || false,
    };
}

export function getRokuDeviceNameByIp(ip) {
    const device = discoveredDevices.get(ip);
    return device ? device.friendlyName || device.deviceModel : "";
}

export function setLocaleId(locale) {
    setPreference("localization.locale", locale);
    setDeviceInfo("localization", "locale", true);
}

export function setTimeZone(notifyApp) {
    let timeZone = settings.value("localization.timeZone");
    if (timeZone) {
        const di = globalThis.sharedObject.deviceInfo;
        const dt = DateTime.now().setZone(timeZone.replace("Other/", ""));
        if (dt.invalidReason) {
            console.warn(`Warning: ${dt.invalidReason} - ${dt.invalidExplanation}`);
            return;
        }
        const timeZoneIANA = timeZone === "system" ? dt.zoneName : timeZone;
        if (di.timeZoneIANA !== timeZoneIANA) {
            di.timeZone = timeZoneLabels.get(timeZoneIANA) || timeZoneIANA;
            di.timeZoneIANA = timeZoneIANA;
            di.timeZoneAuto = timeZone === "system";
            di.timeZoneOffset = dt.offset;
            if (notifyApp) {
                const window = BrowserWindow.fromId(1);
                window.webContents.send("setDeviceInfo", "timeZone", di.timeZone);
                window.webContents.send("setDeviceInfo", "timeZoneIANA", di.timeZoneIANA);
                window.webContents.send("setDeviceInfo", "timeZoneAuto", di.timeZoneAuto);
                window.webContents.send("setDeviceInfo", "timeZoneOffset", di.timeZoneOffset);
            }
        }
    }
}

export function getAudioMuted() {
    let muted = settings.value("audio.muted");
    return muted[0] ? muted[0] : false;
}

ipcMain.on("setPreference", (_, key, value) => {
    setPreference(key, value);
});

ipcMain.on("setAudioMute", (event, mute) => {
    settings.value("audio.muted", mute ? [mute] : []);
});

ipcMain.on("setCaptionMode", (event, mode) => {
    globalThis.sharedObject.deviceInfo.captionMode = mode;
    setPreference("captions.captionMode", mode);
});

// Looks up a field in the preferences schema, for options that can only be filled at runtime.
function findSettingsField(sectionId, key) {
    return settings?.options?.sections
        ?.find((section) => section.id === sectionId)
        ?.form?.groups?.flatMap((group) => group.fields || [])
        .find((field) => field.key === key);
}

const DEVICE_DATA_IGNORED_KEYS = new Set(["audioCodecs", "fonts", "fontPath", "defaultFont", "appList"]);

ipcMain.on("deviceData", (_, payload) => {
    // A string is the renderer's JSON fallback, sent when structured clone failed.
    const deviceData = typeof payload === "string" ? parseWithMaps(payload) : payload;
    if (!deviceData) {
        return;
    }
    const appDeviceInfo = globalThis.sharedObject.deviceInfo;
    for (const [key, value] of Object.entries(deviceData)) {
        if (DEVICE_DATA_IGNORED_KEYS.has(key) || key in appDeviceInfo) {
            continue;
        }
        // First delivery wins, so refuse a non-Map `models` (e.g. collapsed to `{}`) to let a later one fill it.
        if (key === "models" && !(value instanceof Map)) {
            console.warn("Ignoring deviceData.models: expected a Map, got", typeof value);
            continue;
        }
        appDeviceInfo[key] = value;
    }
    // The schema is built at startup, before the engine's model list arrives.
    const modelField = findSettingsField("device", "deviceModel");
    if (modelField && appDeviceInfo.models?.size) {
        modelField.options = getRokuModelArray();
    }
});

ipcMain.on("serialNumber", (_, serialNumber) => {
    globalThis.sharedObject.deviceInfo.serialNumber = serialNumber;
});

ipcMain.on("externalVolumeReady", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) {
        return;
    }
    if (settings?.preferences?.externalVolume) {
        handleExternalVolumeSettings(window, settings.preferences.externalVolume, true);
    }
});

export function updateServerStatus(service, menuItem, enabled, port) {
    setPreference(`services.${service.toLowerCase()}`, enabled ? ["enabled"] : []);
    checkMenuItem(menuItem, enabled);
    const window = BrowserWindow.fromId(1);
    window?.webContents.send("serverStatus", service, enabled, port);
    window?.webContents.send("refreshMenu");
}

// Settings Helper Functions

function saveSimulatorSettings(options, window) {
    if (options) {
        const onTop = options.includes("alwaysOnTop");
        const statusBar = options.includes("statusBar");
        const homeScreenMode = !options.includes("disableHomeScreen");
        checkMenuItem("on-top", onTop);
        window.setAlwaysOnTop(onTop);
        if (statusBarVisible !== statusBar) {
            checkMenuItem("status-bar", statusBar);
            setStatusBar(statusBar);
        }
        window.webContents.send("setHomeScreenMode", homeScreenMode);
        setThemeSource(undefined, true);
    }
}

// One entry per network service, because every one of them is saved the same way: enable it,
// or -- if it is already running -- just push the new local-only value at it, or disable it. A
// table rather than five near-identical if/else blocks, so adding a service is one row.
//
// `running` is a getter, not a value: the `is*Enabled` exports are live bindings that the
// service modules reassign, and reading them once at module scope would freeze them at false.
export const NETWORK_SERVICES = [
    {
        key: "installer",
        get running() {
            return isInstallerEnabled();
        },
        // The installer is the only one with credentials. The password is applied whether or not
        // it is already listening, since it is checked per request; the port only matters when
        // the server is about to bind.
        whenEnabled: (services) => setPassword(services.password),
        beforeEnable: (services) => setPort(services.webPort),
        enable: (window, localOnly) => enableInstaller(window, { localOnly }),
        setLocalOnly: setInstallerLocalOnly,
        disable: (window) => disableInstaller(window),
    },
    {
        key: "ecp",
        get running() {
            return isECPEnabled();
        },
        enable: (window, localOnly) => enableECP(window, ECP_PORT, { localOnly }),
        setLocalOnly: setECPLocalOnly,
        disable: (window) => disableECP(window),
    },
    {
        key: "telnet",
        get running() {
            return isTelnetEnabled();
        },
        enable: (window, localOnly) => enableTelnet(window, TELNET_PORT, { localOnly }),
        setLocalOnly: setTelnetLocalOnly,
        disable: (window) => disableTelnet(window),
    },
    {
        key: "debug",
        get running() {
            return isDebugEnabled();
        },
        enable: (window, localOnly) => enableDebugServer(window, settings, DEBUG_PORT, { localOnly }),
        setLocalOnly: setDebugLocalOnly,
        disable: () => disableDebugServer(),
    },
    {
        key: "screen",
        get running() {
            return isRemoteScreenEnabled();
        },
        enable: (window, localOnly) => enableRemoteScreen(window, REMOTE_SCREEN_PORT, { localOnly }),
        setLocalOnly: setRemoteScreenLocalOnly,
        disable: () => disableRemoteScreen(),
    },
];

function saveServicesSettings(services, window) {
    if (!services) {
        return;
    }
    const localOnly = !services.remoteAccess?.includes("enabled");
    for (const service of NETWORK_SERVICES) {
        if (!services[service.key]?.includes("enabled")) {
            service.disable(window);
            continue;
        }
        service.whenEnabled?.(services);
        if (service.running) {
            // Already listening, so only the address filter can have changed.
            service.setLocalOnly(localOnly);
        } else {
            service.beforeEnable?.(services);
            service.enable(window, localOnly);
        }
    }
}

export function getRemoteAccessLocalOnly() {
    return !settings.value("services.remoteAccess").includes("enabled");
}

function saveDisplaySettings(window) {
    const oldValue = globalThis.sharedObject.deviceInfo.displayMode;
    const newValue = settings.value("display.displayMode");
    if (newValue && newValue !== oldValue) {
        setDisplayOption("displayMode", undefined, true);
        if (newValue === "480p" || oldValue === "480p") {
            setAspectRatio();
        }
    }
    const overscanMode = settings.value("display.overscanMode");
    checkMenuItem(overscanMode, true);
    window.webContents.send("setOverscan", overscanMode);
    setDeviceInfo("display", "maxFps", true);
    const uiTransitions = !getDisplayOption("disableUiTransitions");
    if (globalThis.sharedObject.deviceInfo.uiTransitions !== uiTransitions) {
        globalThis.sharedObject.deviceInfo.uiTransitions = uiTransitions;
        window.webContents.send("setDeviceInfo", "uiTransitions", uiTransitions);
    }

    // Handle display options (perfStats, keepDisplayOnExit)
    const displayOptions = settings.value("display.options");
    if (displayOptions) {
        const perfStats = displayOptions.includes("perfStats");
        window.webContents.send("setPerfStats", perfStats);
    }
}

function handleExternalVolumeSettings(window, externalVolume, skipPreUnmount = false) {
    if (!externalVolume) {
        return;
    }
    const shouldMount = externalVolume.mount?.includes("enabled") ?? false;
    const zipPath = externalVolume.zipPath ?? "";
    if (shouldMount && externalVolumeState.mounted && externalVolumeState.zipPath === zipPath) {
        // Already mounted, no action needed
        return;
    } else if (!shouldMount || zipPath === "") {
        sendUnmountExternalVolume(window);
        return;
    } else if (!skipPreUnmount && externalVolumeState.mounted) {
        sendUnmountExternalVolume(window, true);
    }
    try {
        if (!fs.existsSync(zipPath)) {
            notifyExternalVolumeError(window, `External volume file not found: ${zipPath}`);
            sendUnmountExternalVolume(window, true);
            return;
        }
        const label = path.basename(zipPath);
        fs.readFile(zipPath, (error, zipBuffer) => {
            if (error) {
                notifyExternalVolumeError(window, `Error loading external volume: ${error.message}`);
                sendUnmountExternalVolume(window, true);
                return;
            }
            sendWhenReady(window, "mountExternalVolume", zipBuffer, label);
            externalVolumeState.mounted = true;
            externalVolumeState.zipPath = zipPath;
            externalVolumeState.label = label;
        });
    } catch (error) {
        notifyExternalVolumeError(window, `Error loading external volume: ${error.message}`);
        sendUnmountExternalVolume(window, true);
    }
}

function sendUnmountExternalVolume(window, force = false) {
    if (!force && !externalVolumeState.mounted) {
        return;
    }
    sendWhenReady(window, "unmountExternalVolume");
    externalVolumeState.mounted = false;
}

function notifyExternalVolumeError(window, message) {
    if (window && !window.isDestroyed()) {
        window.webContents.send("console", message, true);
    } else {
        console.warn(message);
    }
}

function sendWhenReady(window, channel, ...args) {
    if (!window || window.isDestroyed()) {
        return;
    }
    const sendAction = () => {
        if (!window.isDestroyed()) {
            window.webContents.send(channel, ...args);
        }
    };
    if (window.webContents.isLoadingMainFrame()) {
        window.webContents.once("dom-ready", sendAction);
    } else {
        sendAction();
    }
}

// Title Overlay Theme

export function getTitleOverlayTheme(userTheme) {
    if (userTheme === "purple") {
        return { color: "#3d1b56", symbolColor: "#dac7ea", height: 28 };
    } else if (userTheme === "dark") {
        return { color: "#252526", symbolColor: "#cccccc", height: 28 };
    } else {
        return { color: "#dddddd", symbolColor: "#333333", height: 28 };
    }
}

// Data Arrays

export function getRokuModelArray() {
    const modelArray = [];
    if (globalThis.sharedObject.deviceInfo?.models?.size) {
        for (const [key, value] of globalThis.sharedObject.deviceInfo.models) {
            modelArray.push({ label: `${value[0]} - ${key}`, value: key });
        }
    }
    return modelArray;
}

function getTimezoneArray() {
    const dt = DateTime.now().setZone("system");
    const tzArray = [
        { label: `System: ${dt.zoneName}`, value: "system" },
        { label: "US/Puerto Rico-Virgin Islands", value: "America/Antigua" },
        { label: "US/Guam", value: "Pacific/Truk" },
        { label: "US/Samoa ", value: "Pacific/Pago_Pago" },
        { label: "US/Hawaii" },
        { label: "US/Aleutian" },
        { label: "US/Alaska" },
        { label: "US/Pacific" },
        { label: "US/Arizona", value: "America/Phoenix" },
        { label: "US/Mountain" },
        { label: "US/Central" },
        { label: "US/Eastern" },
        { label: "Canada/Pacific" },
        { label: "Canada/Mountain" },
        { label: "Canada/Central" },
        { label: "Canada/Eastern" },
        { label: "Canada/Mountain Standard", value: "America/Creston" },
        { label: "Canada/Central Standard", value: "America/Regina" },
        { label: "Canada/Atlantic" },
        { label: "Canada/Newfoundland" },
        { label: "Mexico/Pacific", value: "America/Santa_Isabel" },
        { label: "Mexico/Mountain", value: "America/Chihuahua" },
        { label: "Mexico/Central", value: "America/Bahia_Banderas" },
        { label: "Mexico/Eastern", value: "America/Cancun" },
        { label: "America/Argentina/Buenos_Aires" },
        { label: "America/Santiago" },
        { label: "America/Bogota" },
        { label: "America/Costa_Rica" },
        { label: "America/El_Salvador" },
        { label: "America/Guatemala" },
        { label: "America/Tegucigalpa" },
        { label: "America/Managua" },
        { label: "America/Panama" },
        { label: "America/Lima" },
        { label: "America/Campo_Grande" },
        { label: "America/Fortaleza" },
        { label: "America/Manaus" },
        { label: "America/Noronha" },
        { label: "America/Rio_Branco" },
        { label: "America/Sao_Paulo" },
        { label: "Europe/Iceland", value: "Atlantic/Reykjavik" },
        { label: "Europe/Ireland", value: "Europe/Dublin" },
        { label: "Europe/United Kingdom", value: "Europe/Guernsey" },
        { label: "Europe/Portugal", value: "Europe/Lisbon" },
        { label: "Europe/Central European Time", value: "Europe/Amsterdam" },
        { label: "Europe/France", value: "Europe/Paris" },
        { label: "Europe/Greece/Finland", value: "Europe/Athens" },
        { label: "Australia/WA", value: "Australia/Perth" },
        { label: "Australia/Eucla" },
        { label: "Australia/NT", value: "Australia/Darwin" },
        { label: "Australia/SA", value: "Australia/Adelaide" },
        { label: "Australia/QLD", value: "Australia/Brisbane" },
        { label: "Australia/Lord Howe", value: "Australia/LHI" },
        { label: "Australia/NSW" },
        { label: "Australia/VIC", value: "Australia/Melbourne" },
        { label: "Australia/TAS", value: "Australia/Currie" },
        { label: "Australia/ACT" },
        { label: "Africa/CAT", value: "Africa/Bujumbura" },
        { label: "Africa/CET", value: "Africa/Algiers" },
        //{ label: "Africa/CVT" },
        { label: "Africa/EAT", value: "Africa/Asmera" },
        { label: "Africa/EET", value: "Africa/Cairo" },
        { label: "Africa/GMT", value: "Africa/Abidjan" },
        { label: "Africa/MUT", value: "Indian/Mauritius" },
        { label: "Africa/RET", value: "Indian/Reunion" },
        { label: "Africa/SAST", value: "Africa/Johannesburg" },
        // { label: "Africa/SCT" },
        // { label: "Africa/WAST" },
        { label: "Africa/WAT", value: "Africa/Bangui" },
        { label: "Africa/WEST", value: "Atlantic/Madeira" },
        { label: "Africa/WET", value: "Africa/Casablanca" },
        // { label: "Africa/WST" },
        // { label: "Africa/WT" },
        { label: "Asia/Arabia", value: "Asia/Aden" },
        { label: "Asia/Afghanistan", value: "Asia/Kabul" },
        { label: "Asia/Alma-Ata", value: "Asia/Almaty" },
        { label: "Asia/Anadyr" },
        { label: "Asia/Aqtobe" },
        { label: "Asia/Armenia", value: "Asia/Yerevan" },
        { label: "Asia/Azerbaijan", value: "Asia/Baku" },
        { label: "Asia/Bangladesh", value: "Asia/Dhaka" },
        { label: "Asia/Bhutan", value: "Asia/Thimphu" },
        { label: "Asia/Brunei" },
        { label: "Asia/China", value: "Asia/Chongqing" },
        { label: "Asia/Choibalsan" },
        { label: "Asia/EastTimor", value: "Asia/Dili" },
        { label: "Asia/Georgia", value: "Asia/Tbilisi" },
        { label: "Asia/Gulf", value: "Asia/Dubai" },
        { label: "Asia/Hong_Kong" },
        { label: "Asia/Hovd" },
        { label: "Asia/India", value: "Asia/Calcutta" },
        { label: "Asia/Indochina", value: "Asia/Bangkok" },
        { label: "Asia/Irkutsk" },
        { label: "Asia/Japan", value: "Asia/Tokyo" },
        { label: "Asia/Kamchatka" },
        { label: "Asia/Korea", value: "Asia/Pyongyang" },
        { label: "Asia/Krasnoyarsk" },
        { label: "Asia/Kyrgyzstan", value: "Asia/Bishkek" },
        { label: "Asia/Malaysia", value: "Asia/Kuala_Lumpur" },
        { label: "Asia/Magadan" },
        { label: "Asia/Myanmar", value: "Asia/Rangoon" },
        { label: "Asia/Nepal", value: "Asia/Kathmandu" },
        { label: "Asia/Novosibirsk" },
        { label: "Asia/Omsk" },
        { label: "Asia/Oral" },
        { label: "Asia/Pakistan", value: "Asia/Karachi" },
        { label: "Asia/Philippines", value: "Asia/Manila" },
        { label: "Asia/Qyzylorda" },
        { label: "Asia/Sakhalin" },
        { label: "Asia/Singapore" },
        { label: "Asia/Tajikistan", value: "Asia/Dushanbe" },
        { label: "Asia/Turkmenistan", value: "Asia/Ashgabat" },
        { label: "Asia/Uzbekistan", value: "Asia/Samarkand" },
        { label: "Asia/Ulaanbaatar" },
        { label: "Asia/Vladivostok" },
        { label: "Asia/Yakutsk" },
        { label: "Asia/Yekaterinburg" },
        { label: "Asia/Eastern Indonesia", value: "Asia/Jayapura" },
        { label: "Asia/Central Indonesia", value: "Asia/Makassar" },
        { label: "Asia/Western Indonesia", value: "Asia/Jakarta" },
        { label: "Asia/Beirut" },
        { label: "Asia/Damascus" },
        { label: "Asia/Gaza" },
        { label: "Asia/Nicosia" },
        { label: "Other/UTC-11" },
        { label: "Other/UTC-10" },
        { label: "Other/UTC-9" },
        { label: "Other/UTC-8" },
        { label: "Other/UTC-7" },
        { label: "Other/UTC-6" },
        { label: "Other/UTC-5" },
        { label: "Other/UTC-4" },
        { label: "Other/UTC-3" },
        { label: "Other/UTC-2" },
        { label: "Other/UTC-1" },
        { label: "Other/UTC+0" },
        { label: "Other/UTC+1" },
        { label: "Other/UTC+2" },
        { label: "Other/UTC+3" },
        { label: "Other/UTC+4" },
        { label: "Other/UTC+5" },
        { label: "Other/UTC+6" },
        { label: "Other/UTC+7" },
        { label: "Other/UTC+8" },
        { label: "Other/UTC+9" },
        { label: "Other/UTC+10" },
        { label: "Other/UTC+11" },
        { label: "Other/UTC+12" },
        { label: "Other/UTC+13" },
        { label: "Other/UTC+14" },
    ];
    for (const item of tzArray) {
        timeZoneLabels.set(item.value || item.label, item.label);
    }
    return tzArray;
}

// Peer Roku Device Discovery
function updatePeerRokuFieldOptions() {
    if (peerRokuOptionsTimer) {
        return;
    }
    peerRokuOptionsTimer = setTimeout(() => {
        peerRokuOptionsTimer = null;
        applyPeerRokuFieldOptions();
    }, 50);
}

function applyPeerRokuFieldOptions() {
    const targetField = findSettingsField("peerRoku", "ip");
    if (targetField) {
        const newOptions = getRokuDeviceOptions();
        const previousOptions = targetField.options || [];
        const optionsChanged = JSON.stringify(previousOptions) !== JSON.stringify(newOptions);
        targetField.options = newOptions;
        if (optionsChanged && typeof settings?.broadcastSections === "function") {
            settings.broadcastSections();
        }
    }
}

// SSDP discovery helpers
export function getRokuDeviceOptions() {
    const options = [{ label: "Manual Entry", value: "manual" }];

    for (const [ip, device] of discoveredDevices) {
        const friendlyName = device.friendlyName?.trim();
        const primaryName = (friendlyName || device.modelName || "Roku Device").trim();
        const detailParts = [];
        if (device.modelNumber) {
            const modelNumber = device.modelNumber.trim();
            if (modelNumber) {
                detailParts.push(modelNumber);
            }
        }
        if (device.firmware) {
            const firmwareTrimmed = device.firmware.trim();
            if (firmwareTrimmed) {
                detailParts.push(`OS ${firmwareTrimmed}`);
            }
        }
        if (device.serialNumber) {
            const serialTrimmed = device.serialNumber.trim();
            if (serialTrimmed) {
                detailParts.push(serialTrimmed);
            }
        }

        const detailSuffix = detailParts.length ? ` · ${detailParts.join(" · ")}` : "";
        const label = `${primaryName}${detailSuffix} (${ip})`;
        if (!app.isPackaged) {
            console.log(`Discovered Roku device: ${label}`);
        }
        options.push({ label, value: ip });
    }

    return options;
}

function stopSsdpClient(client) {
    if (!client) {
        return;
    }
    try {
        client.stop();
    } catch (error) {
        console.warn(`Unable to stop SSDP client: ${error.message}`);
    }
}

async function discoverRokuDevices() {
    return new Promise((resolve) => {
        const metadataFetches = [];
        try {
            localIps = getLocalIps()
                .map((entry) => entry.split(",")[1])
                .filter(Boolean);
        } catch (error) {
            console.error(`Unable to read local IP addresses: ${error.message}`);
            localIps = [];
        }

        discoveredDevices.clear();
        pendingMetadataRequests.clear();
        if (!app.isPackaged) {
            console.log("Searching for Roku devices on the local network...");
        }

        if (ssdpClient) {
            stopSsdpClient(ssdpClient);
            ssdpClient = undefined;
        }

        const client = new SSDPClient({ explicitSocketBind: true });
        ssdpClient = client;

        client.on("response", (headers, _statusCode, rinfo) => {
            if (!headers?.LOCATION || !isRokuDiscoveryResponse(headers)) {
                return;
            }
            const deviceIP = normalizeIpAddress(rinfo.address);
            if (!deviceIP) {
                return;
            }
            if (localIps.includes(deviceIP)) {
                return;
            }

            const previousDevice = discoveredDevices.get(deviceIP);
            const hadMetadata = Boolean(previousDevice?.metadataFetched);
            const serialNumber = extractSerialNumberFromUSN(headers.USN);
            const firmwareFromServer = extractFirmwareFromServer(headers.SERVER);

            const mergedDevice = {
                ...previousDevice,
                ip: deviceIP,
                location: headers.LOCATION ?? previousDevice?.location,
                server: headers.SERVER ?? previousDevice?.server,
                usn: headers.USN ?? previousDevice?.usn,
                serialNumber: serialNumber || previousDevice?.serialNumber,
                firmware: firmwareFromServer,
                metadataFetched: hadMetadata,
            };

            discoveredDevices.set(deviceIP, mergedDevice);

            if (!previousDevice && !mergedDevice.metadataFetched && !pendingMetadataRequests.has(deviceIP)) {
                pendingMetadataRequests.add(deviceIP);
                const metadataPromise = getDeviceMetadata(deviceIP, serialNumber)
                    .then((details) => {
                        updateDeviceMetadata(deviceIP, mergedDevice, details);
                    })
                    .finally(() => {
                        pendingMetadataRequests.delete(deviceIP);
                    });
                metadataFetches.push(metadataPromise);
            }
        });

        client.on("error", (error) => {
            const message = `SSDP discovery error: ${error.message}`;
            console.error(message);
        });

        client.search("roku:ecp");
        setTimeout(() => {
            try {
                client.search("urn:roku-com:device:player:1");
            } catch (error) {
                console.error(`SSDP discovery retry failed: ${error.message}`);
            }
        }, 1000);

        setTimeout(() => {
            stopSsdpClient(client);
            if (ssdpClient === client) {
                ssdpClient = undefined;
            }
            const finalize = () => {
                if (peerRokuOptionsTimer) {
                    clearTimeout(peerRokuOptionsTimer);
                    peerRokuOptionsTimer = null;
                }
                applyPeerRokuFieldOptions();
                if (discoveredDevices.size === 0 && !app.isPackaged) {
                    console.warn("No Roku devices found on the local network.");
                }
                resolve(discoveredDevices.size);
                saveDeviceCache();
            };
            if (metadataFetches.length > 0) {
                Promise.allSettled(metadataFetches).then(finalize).catch(finalize);
            } else {
                finalize();
            }
        }, 5000);
    });
}

export async function initRokuDeviceDiscovery() {
    try {
        return await discoverRokuDevices();
    } catch (error) {
        console.error(`Failed to discover Roku devices: ${error.message}`);
        return 0;
    }
}

export function loadDeviceCache() {
    try {
        const cached = readJsonFile(deviceCacheFile);
        if (Array.isArray(cached)) {
            for (const entry of cached) {
                if (entry.ip) {
                    discoveredDevices.set(entry.ip, entry);
                }
            }
        }
    } catch (error) {
        // Cache missing or corrupt — not a problem, discovery will populate it.
    }
}

function saveDeviceCache() {
    try {
        const entries = Array.from(discoveredDevices.values());
        writeJsonFile(deviceCacheFile, entries);
    } catch (error) {
        console.warn(`Unable to save Roku device cache: ${error.message}`);
    }
}

// Update the stored device metadata with new details
export function updateDeviceMetadata(deviceIP, mergedDevice, details) {
    const normalizedDetailsIp = normalizeIpAddress(details?.ipAddr);
    const deviceKey =
        normalizedDetailsIp && discoveredDevices.has(normalizedDetailsIp) ? normalizedDetailsIp : deviceIP;
    const baseDevice = discoveredDevices.get(deviceKey) || mergedDevice;
    const nextFriendly = details?.friendlyName?.trim();
    const nextModel = details?.modelName?.trim();
    const nextModelNumber = details?.modelNumber?.trim();
    const storedDevice = {
        ...baseDevice,
        ip: normalizedDetailsIp || deviceKey,
        modelName: nextModel || baseDevice.modelName,
        modelNumber: nextModelNumber || baseDevice.modelNumber,
        friendlyName: nextFriendly || baseDevice.friendlyName || baseDevice.modelName,
        metadataFetched: Boolean(nextModel || nextModelNumber || nextFriendly),
    };
    discoveredDevices.set(deviceKey, storedDevice);
}

// Send an ECP request to the device to get its details and return a promise with the metadata
function getDeviceMetadata(ipAddr, serialNumber) {
    let host = ipAddr;
    let port = 8060;
    const deviceEntry = discoveredDevices.get(ipAddr);
    if (deviceEntry?.location) {
        try {
            const locationUrl = new URL(deviceEntry.location);
            host = locationUrl.hostname || host;
            port = Number(locationUrl.port) || port;
        } catch (error) {
            console.warn(`Unable to parse Roku device location ${deviceEntry.location}: ${error.message}`);
        }
    }
    const options = {
        host,
        port,
        path: "/query/device-info",
        method: "GET",
        timeout: 2000,
    };
    const bufferList = [];
    return new Promise((resolve) => {
        const request = http.request(options, (res) => {
            res.on("data", (chunk) => {
                bufferList.push(chunk);
            });
            res.on("end", () => {
                const response = Buffer.concat(bufferList).toString("utf8");
                const resolvedIp = normalizeIpAddress(res.socket?.remoteAddress) || ipAddr;
                const details = parseDeviceMetadata(resolvedIp, serialNumber, response);
                resolve(details);
            });
        });

        request.on("timeout", () => {
            request.destroy(new Error("Request timeout"));
        });

        request.on("error", (error) => {
            const message = `Failed to retrieve Roku device details from ${ipAddr}: ${error.message}`;
            console.error(message);
            resolve({
                ipAddr,
                serialNumber: serialNumber || "",
                friendlyName: "",
                modelNumber: "",
                modelName: "",
            });
        });

        request.end();
    });
}
