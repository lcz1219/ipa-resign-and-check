"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listIosDevices = listIosDevices;
exports.installIpaDirect = installIpaDirect;
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const child_process_1 = require("child_process");
let idevice = null;
async function getIdevice() {
    if (idevice)
        return idevice;
    try {
        idevice = await Promise.resolve().then(() => __importStar(require('@xcodekit/idevice')));
        return idevice;
    }
    catch (err) {
        throw new Error(`无法加载 @xcodekit/idevice: ${err.message}`);
    }
}
async function listIosDevices() {
    try {
        const lib = await getIdevice();
        const rawDevices = await lib.listDevices();
        if (!rawDevices || rawDevices.length === 0) {
            return { success: true, devices: [] };
        }
        const devices = await Promise.all(rawDevices.map(async (d) => {
            let name = 'Unknown';
            let version = 'Unknown';
            try {
                const lockdown = await lib.Lockdown.connect(d.udid);
                name = await lockdown.getValue('DeviceName');
                version = await lockdown.getValue('ProductVersion');
                await lockdown.close();
            }
            catch { /* ignore */ }
            return {
                udid: d.udid,
                connectionType: d.connectionType || 'usb',
                deviceId: d.deviceId,
                name,
                version,
            };
        }));
        return { success: true, devices };
    }
    catch (err) {
        const msg = err.message || String(err);
        if (msg.includes('Cannot find module')) {
            return { success: false, devices: [], error: 'idevice 模块未安装，请运行 npm install @xcodekit/idevice' };
        }
        return { success: false, devices: [], error: `设备发现失败: ${msg}` };
    }
}
function spawnInstall(udid, ipaPath, network) {
    return new Promise((resolve) => {
        const args = network ? ['-u', udid, '-n', 'install', ipaPath] : ['-u', udid, 'install', ipaPath];
        const child = (0, child_process_1.spawn)('ideviceinstaller', args);
        child.stdout.on('data', (data) => {
            console.log(`[ideviceinstaller] ${data.toString().trim()}`);
        });
        child.stderr.on('data', (data) => {
            console.log(`[ideviceinstaller] ${data.toString().trim()}`);
        });
        child.on('close', (code) => {
            resolve(code === 0 ? { success: true } : { success: false, error: `ideviceinstaller 退出码: ${code}` });
        });
        child.on('error', (err) => {
            resolve({ success: false, error: `无法启动 ideviceinstaller: ${err.message}` });
        });
    });
}
async function installWithIdeviceinstaller(udid, ipaPath) {
    const usbResult = await spawnInstall(udid, ipaPath, false);
    if (usbResult.success)
        return usbResult;
    console.log(`[ideviceinstaller] USB 模式失败，尝试 WiFi 模式...`);
    return spawnInstall(udid, ipaPath, true);
}
async function installIpaDirect(udid, ipaPath) {
    try {
        if (!fs_1.default.existsSync(ipaPath)) {
            return { success: false, error: `IPA 文件不存在: ${ipaPath}` };
        }
        const ipaStat = fs_1.default.statSync(ipaPath);
        const fileSizeMB = (ipaStat.size / (1024 * 1024)).toFixed(1);
        console.log(`[DirectInstall] 开始安装 IPA (${fileSizeMB}MB) → 设备 ${udid}`);
        const cliResult = await installWithIdeviceinstaller(udid, ipaPath);
        if (cliResult.success) {
            console.log(`[DirectInstall] 安装完成`);
            return { success: true };
        }
        console.log(`[DirectInstall] ideviceinstaller 失败: ${cliResult.error}, 回退到 AFC 方式...`);
        const lib = await getIdevice();
        const ipaFileName = path_1.default.basename(ipaPath);
        const devicePath = '/' + ipaFileName;
        console.log(`[DirectInstall] 开始上传 IPA → 设备 /${ipaFileName}`);
        const afc = await lib.Afc.connect(udid);
        const ipaData = fs_1.default.readFileSync(ipaPath);
        await afc.writeFile(devicePath, ipaData);
        await afc.close();
        console.log(`[DirectInstall] 上传完成，开始安装...`);
        const installer = await lib.InstallationProxy.connect(udid);
        await installer.install(devicePath);
        await installer.close();
        console.log(`[DirectInstall] 安装完成`);
        try {
            const afc2 = await lib.Afc.connect(udid);
            await afc2.remove(devicePath);
            await afc2.close();
        }
        catch { /* 清理失败不影响结果 */ }
        return { success: true };
    }
    catch (err) {
        return { success: false, error: `直接安装失败: ${err.message || String(err)}` };
    }
}
