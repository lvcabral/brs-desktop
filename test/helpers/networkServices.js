/*---------------------------------------------------------------------------------------------
 *  BrightScript Simulation Desktop Application (https://github.com/lvcabral/brs-desktop)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { NETWORK_SERVICES } from "../../src/helpers/settings";

/**
 * Turn every network service off. A settings save also drives them, so a unit test that emits
 * "save" must call this first to keep any socket from being bound.
 * @param {object} settings - The preferences instance returned by getSettings()
 */
export function disableNetworkServices(settings) {
    for (const { key } of NETWORK_SERVICES) {
        settings.value(`services.${key}`, []);
    }
}
