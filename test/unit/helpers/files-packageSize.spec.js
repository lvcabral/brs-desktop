/*---------------------------------------------------------------------------------------------
 *  BrightScript Simulation Desktop Application (https://github.com/lvcabral/brs-desktop)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { createFakeWindow, __registerWindow } from "../../mocks/electron.js";
import { getTestUserData } from "../../setup/global.js";
import { getSettings, getMaxPackageSizeMB, setSimulatorOption } from "../../../src/helpers/settings";
import { loadFile } from "../../../src/helpers/files";
import { MAX_PACKAGE_SIZE_MB } from "../../../src/constants";

/**
 * `executeFile()` in src/helpers/files.js refuses packages larger than a size limit, mirroring a
 * real Roku's sideload cap. Every package source (file dialog, drag-and-drop, web installer upload,
 * ECP/URL launch) ends up there, so this is the single place the limit applies.
 *
 * The limit is configurable (`simulator.maxPackageSize`) and can be switched off with the
 * `disablePackageSizeLimit` option. That option is phrased negatively for the same reason as
 * `disableFocusOnLaunch`: @lvcabral/electron-preferences merges a persisted section over the
 * defaults key by key, so a default-on checkbox id would never reach an existing brs-settings.json.
 */

const MB = 1024 * 1024;
let bigZip;
let smallZip;

beforeAll(() => {
    bigZip = path.join(getTestUserData(), "package-size-big.zip");
    smallZip = path.join(getTestUserData(), "package-size-small.zip");
    fs.writeFileSync(bigZip, Buffer.alloc(8 * MB));
    fs.writeFileSync(smallZip, Buffer.alloc(16));
});

let settings;

beforeEach(() => {
    settings = getSettings(__registerWindow(createFakeWindow(1)));
    setSimulatorOption("disablePackageSizeLimit", false);
    settings.value("simulator.maxPackageSize", MAX_PACKAGE_SIZE_MB);
    // See files-focus.spec.js: the home-screen fallback recurses forever under vite-node.
    setSimulatorOption("disableHomeScreen", true);
    setSimulatorOption("disableFocusOnLaunch", true);
});

function consoleErrors(window) {
    return window.sentOn("console").map(({ args }) => args[0]);
}

describe("package size limit", () => {
    it("rejects a package over the default 7MB limit", () => {
        const window = __registerWindow(createFakeWindow(1));

        loadFile([bigZip]);

        expect(window.sentOn("executeFile")).toHaveLength(0);
        expect(consoleErrors(window)).toContain("Package size (8.00MB) exceeds the maximum limit of 7MB");
    });

    it("runs a package under the limit", () => {
        const window = __registerWindow(createFakeWindow(1));

        loadFile([smallZip]);

        expect(window.sentOn("executeFile")).toHaveLength(1);
    });

    it("uses the configured maximum size", () => {
        settings.value("simulator.maxPackageSize", 10);
        const window = __registerWindow(createFakeWindow(1));

        loadFile([bigZip]);

        expect(window.sentOn("executeFile")).toHaveLength(1);
    });

    it("applies a configured limit smaller than the default", () => {
        settings.value("simulator.maxPackageSize", 4);
        const window = __registerWindow(createFakeWindow(1));

        loadFile([bigZip]);

        expect(window.sentOn("executeFile")).toHaveLength(0);
        expect(consoleErrors(window)).toContain("Package size (8.00MB) exceeds the maximum limit of 4MB");
    });

    it("runs any package size when disablePackageSizeLimit is set", () => {
        setSimulatorOption("disablePackageSizeLimit", true);
        const window = __registerWindow(createFakeWindow(1));

        loadFile([bigZip]);

        expect(window.sentOn("executeFile")).toHaveLength(1);
    });
});

describe("getMaxPackageSizeMB", () => {
    it("returns the default when nothing is configured", () => {
        settings.value("simulator.maxPackageSize", undefined);
        expect(getMaxPackageSizeMB()).toBe(MAX_PACKAGE_SIZE_MB);
    });

    it("accepts the numeric string a settings form field may store", () => {
        settings.value("simulator.maxPackageSize", "12.5");
        expect(getMaxPackageSizeMB()).toBe(12.5);
    });

    it.each([0, -3, "abc", ""])("falls back to the default for the invalid value %j", (value) => {
        settings.value("simulator.maxPackageSize", value);
        expect(getMaxPackageSizeMB()).toBe(MAX_PACKAGE_SIZE_MB);
    });

    it("returns Infinity when the limit is disabled", () => {
        setSimulatorOption("disablePackageSizeLimit", true);
        expect(getMaxPackageSizeMB()).toBe(Infinity);
    });
});

describe("package size preferences", () => {
    function simulatorFields() {
        return settings.getSectionByName("simulator").form.groups.flatMap((group) => group.fields);
    }

    it("offers disablePackageSizeLimit as a General checkbox option, off by default", () => {
        const options = simulatorFields().find((field) => field.key === "options" && field.type === "checkbox");
        expect(options.options.map((option) => option.value)).toContain("disablePackageSizeLimit");
        expect(settings.defaults.simulator.options).not.toContain("disablePackageSizeLimit");
    });

    it("offers maxPackageSize as a number field defaulting to the Roku limit", () => {
        const field = simulatorFields().find((f) => f.key === "maxPackageSize");
        expect(field.type).toBe("number");
        expect(settings.defaults.simulator.maxPackageSize).toBe(MAX_PACKAGE_SIZE_MB);
    });
});
