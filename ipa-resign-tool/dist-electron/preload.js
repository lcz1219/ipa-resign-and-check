"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('electronAPI', {
    selectFile: (options) => electron_1.ipcRenderer.invoke('select-file', options),
    selectOutputDir: () => electron_1.ipcRenderer.invoke('select-output-dir'),
    resign: (config) => electron_1.ipcRenderer.invoke('resign', config),
    check: (ipaPath) => electron_1.ipcRenderer.invoke('check', ipaPath),
    startOtaServer: (ipaPath) => electron_1.ipcRenderer.invoke('start-ota-server', ipaPath),
    stopOtaServer: () => electron_1.ipcRenderer.invoke('stop-ota-server'),
    exportHttpsOta: (config) => electron_1.ipcRenderer.invoke('export-https-ota', config),
    startHttpsTunnel: (config) => electron_1.ipcRenderer.invoke('start-https-tunnel', config),
    stopHttpsTunnel: () => electron_1.ipcRenderer.invoke('stop-https-tunnel'),
    listIosDevices: () => electron_1.ipcRenderer.invoke('list-ios-devices'),
    installIpaDirect: (config) => electron_1.ipcRenderer.invoke('install-ipa-direct', config),
});
