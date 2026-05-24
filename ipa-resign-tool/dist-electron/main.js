"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path_1 = __importDefault(require("path"));
const resign_1 = require("./scripts/resign");
const check_1 = require("./scripts/check");
const ota_server_1 = require("./scripts/ota-server");
const idevice_bridge_1 = require("./scripts/idevice-bridge");
let mainWindow = null;
function createWindow() {
    mainWindow = new electron_1.BrowserWindow({
        width: 900,
        height: 700,
        minWidth: 800,
        minHeight: 600,
        title: 'IPA 重签名工具',
        webPreferences: {
            preload: path_1.default.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });
    if (process.env.NODE_ENV === 'development' || process.env.VITE_DEV_SERVER_URL) {
        mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173');
    }
    else {
        mainWindow.loadFile(path_1.default.join(__dirname, '../dist/index.html'));
    }
}
electron_1.app.whenReady().then(() => {
    createWindow();
    electron_1.app.on('activate', () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});
electron_1.app.on('window-all-closed', () => {
    (0, ota_server_1.stopOtaServer)();
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
electron_1.ipcMain.handle('select-file', async (_event, options) => {
    const result = await electron_1.dialog.showOpenDialog(mainWindow, {
        title: options.title,
        filters: options.filters,
        properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) {
        return null;
    }
    return result.filePaths[0];
});
electron_1.ipcMain.handle('select-output-dir', async () => {
    const result = await electron_1.dialog.showOpenDialog(mainWindow, {
        title: '选择输出目录',
        properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) {
        return null;
    }
    return result.filePaths[0];
});
electron_1.ipcMain.handle('resign', async (_event, config) => {
    return (0, resign_1.runResign)(config);
});
electron_1.ipcMain.handle('check', async (_event, ipaPath) => {
    return (0, check_1.runCheck)(ipaPath);
});
electron_1.ipcMain.handle('start-ota-server', async (_event, ipaPath) => {
    return (0, ota_server_1.startOtaServer)(ipaPath);
});
electron_1.ipcMain.handle('stop-ota-server', async () => {
    (0, ota_server_1.stopOtaServer)();
    return { success: true };
});
electron_1.ipcMain.handle('export-https-ota', async (_event, config) => {
    return (0, ota_server_1.exportHttpsOta)(config.ipaPath, config.httpsBaseUrl, config.exportDir);
});
electron_1.ipcMain.handle('start-https-tunnel', async (_event, config) => {
    return (0, ota_server_1.startHttpsTunnel)(config.port, config.authtoken);
});
electron_1.ipcMain.handle('stop-https-tunnel', async () => {
    (0, ota_server_1.stopHttpsTunnel)();
    return { success: true };
});
electron_1.ipcMain.handle('list-ios-devices', async () => {
    return (0, idevice_bridge_1.listIosDevices)();
});
electron_1.ipcMain.handle('install-ipa-direct', async (_event, config) => {
    return (0, idevice_bridge_1.installIpaDirect)(config.udid, config.ipaPath);
});
