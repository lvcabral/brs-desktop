/*---------------------------------------------------------------------------------------------
 *  BrightScript Simulation Desktop Application (https://github.com/lvcabral/brs-desktop)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { describe, it, expect, beforeEach } from "vitest";
import { createFakeWindow, __registerWindow } from "../../mocks/electron.js";
import { getSettings } from "../../../src/helpers/settings";

describe("mouse capture setting", () => {
    let win;
    let settings;

    beforeEach(() => {
        // One window for the whole file: the settings singleton's save listener keeps the first one.
        win = __registerWindow(win ?? createFakeWindow(1));
        settings = getSettings(win);
        // A save also drives every network service; keep them off so no socket is bound here.
        for (const service of ["installer", "ecp", "telnet", "debug", "screen"]) {
            settings.value(`services.${service}`, []);
        }
    });

    it("is off by default and has a checkbox in the Control section", () => {
        const fields = settings.getSectionByName("remote").form.groups.flatMap((group) => group.fields);
        expect(settings.defaults.remote.mouseCapture).toEqual([]);
        expect(fields.find((field) => field.key === "mouseCapture")?.type).toBe("checkbox");
    });

    it.each([
        ["enabled", ["enabled"], true],
        ["disabled", [], false],
        ["missing from an older settings file", undefined, false],
    ])("pushes the value to the renderer on save when %s", (_, stored, expected) => {
        settings.preferences.remote.mouseCapture = stored;
        settings.emit("save", settings.preferences);
        expect(win.sentOn("setMouseCapture").at(-1).args).toEqual([expected]);
    });
});
