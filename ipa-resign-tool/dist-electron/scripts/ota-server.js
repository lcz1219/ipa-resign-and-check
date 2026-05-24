"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startOtaServer = startOtaServer;
exports.stopOtaServer = stopOtaServer;
exports.startHttpsTunnel = startHttpsTunnel;
exports.stopHttpsTunnel = stopHttpsTunnel;
exports.exportHttpsOta = exportHttpsOta;
const http_1 = __importDefault(require("http"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const os_1 = __importDefault(require("os"));
const qrcode_1 = __importDefault(require("qrcode"));
const child_process_1 = require("child_process");
let server = null;
let serverPort = 0;
let tunnelBaseUrl = null;
let ngrokProcess = null;
function getNgrokBin() {
    const ngrokBin = path_1.default.join(__dirname, '..', '..', 'node_modules', 'ngrok', 'bin', 'ngrok');
    if (fs_1.default.existsSync(ngrokBin))
        return ngrokBin;
    const altPath = path_1.default.join(process.cwd(), 'node_modules', 'ngrok', 'bin', 'ngrok');
    if (fs_1.default.existsSync(altPath))
        return altPath;
    return ngrokBin;
}
function getLocalIp() {
    const interfaces = os_1.default.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        const iface = interfaces[name];
        if (!iface)
            continue;
        for (const addr of iface) {
            if (addr.family === 'IPv4' && !addr.internal) {
                return addr.address;
            }
        }
    }
    return '127.0.0.1';
}
function getIpaInfo(ipaPath) {
    const workDir = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'otainfo-'));
    try {
        execSyncUnzip(ipaPath, workDir);
        const appPath = findApp(workDir);
        if (!appPath) {
            return { bundleId: 'com.example.app', version: '1.0', title: 'App' };
        }
        const infoPlist = path_1.default.join(appPath, 'Info.plist');
        const getVal = (key) => {
            try {
                return require('child_process').execSync(`/usr/libexec/PlistBuddy -c "Print :${key}" "${infoPlist}" 2>/dev/null`, { encoding: 'utf8', stdio: 'pipe' }).trim();
            }
            catch {
                return '';
            }
        };
        return {
            bundleId: getVal('CFBundleIdentifier') || 'com.example.app',
            version: getVal('CFBundleShortVersionString') || '1.0',
            title: getVal('CFBundleDisplayName') || getVal('CFBundleName') || path_1.default.basename(appPath, '.app'),
        };
    }
    finally {
        try {
            fs_1.default.rmSync(workDir, { recursive: true, force: true });
        }
        catch { /* ignore */ }
    }
}
function execSyncUnzip(ipaPath, workDir) {
    require('child_process').execSync(`unzip -q "${ipaPath}" -d "${workDir}"`, { stdio: 'pipe' });
}
function findApp(workDir) {
    const payloadDir = path_1.default.join(workDir, 'Payload');
    if (!fs_1.default.existsSync(payloadDir))
        return null;
    const entries = fs_1.default.readdirSync(payloadDir, { withFileTypes: true });
    for (const entry of entries) {
        if (entry.isDirectory() && entry.name.endsWith('.app')) {
            return path_1.default.join(payloadDir, entry.name);
        }
    }
    return null;
}
async function startOtaServer(ipaPath) {
    stopOtaServer();
    if (!fs_1.default.existsSync(ipaPath)) {
        return { running: false, url: '', port: 0, qrCodeDataUrl: '', pageUrl: '', error: `找不到 IPA 文件: ${ipaPath}` };
    }
    const localIp = getLocalIp();
    const ipaInfo = getIpaInfo(ipaPath);
    const ipaFileName = path_1.default.basename(ipaPath);
    return new Promise((resolve) => {
        server = http_1.default.createServer((req, res) => {
            try {
                res.setHeader('Access-Control-Allow-Origin', '*');
                const urlPath = req.url || '/';
                const baseUrl = tunnelBaseUrl || `http://${localIp}:${serverPort}/`;
                const remoteAddr = req.socket.remoteAddress;
                console.log(`[OTA] ${new Date().toLocaleTimeString()} ${remoteAddr} -> ${req.method} ${urlPath}`);
                if (urlPath === '/manifest.plist') {
                    const manifest = generateManifest(ipaInfo, baseUrl, ipaFileName);
                    console.log(`[OTA] 返回 manifest.plist, ipa URL: ${baseUrl}${ipaFileName}`);
                    res.writeHead(200, { 'Content-Type': 'application/xml' });
                    res.end(manifest);
                }
                else if (urlPath === `/${ipaFileName}`) {
                    try {
                        if (!fs_1.default.existsSync(ipaPath)) {
                            console.log(`[OTA] IPA 文件不存在: ${ipaPath}`);
                            res.writeHead(404);
                            res.end('IPA file not found');
                            return;
                        }
                        const stat = fs_1.default.statSync(ipaPath);
                        if (!stat.isFile()) {
                            console.log(`[OTA] 路径不是文件: ${ipaPath}`);
                            res.writeHead(500);
                            res.end('Invalid IPA path');
                            return;
                        }
                        const fileSizeMB = (stat.size / (1024 * 1024)).toFixed(2);
                        console.log(`[OTA] 开始传输 IPA (${fileSizeMB}MB) to ${remoteAddr}`);
                        res.writeHead(200, {
                            'Content-Type': 'application/octet-stream',
                            'Content-Length': stat.size,
                            'Content-Disposition': `attachment; filename="${ipaFileName}"`,
                        });
                        const readStream = fs_1.default.createReadStream(ipaPath);
                        readStream.on('error', (err) => {
                            console.log(`[OTA] IPA 读取错误: ${err.message}`);
                        });
                        readStream.on('end', () => {
                            console.log(`[OTA] IPA 传输完成 to ${remoteAddr}`);
                        });
                        readStream.pipe(res);
                    }
                    catch (err) {
                        console.log(`[OTA] IPA 服务异常: ${err.message}`);
                        if (!res.headersSent) {
                            res.writeHead(500);
                        }
                        res.end('Internal Server Error');
                    }
                }
                else if (urlPath === '/' || urlPath === '/index.html') {
                    const installUrl = `itms-services://?action=download-manifest&url=${encodeURIComponent(baseUrl + 'manifest.plist')}`;
                    console.log(`[OTA] 安装页面 -> installUrl: ${installUrl}`);
                    const html = generateInstallPage(ipaInfo.title, installUrl, baseUrl + 'manifest.plist', baseUrl);
                    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                    res.end(html);
                }
                else {
                    console.log(`[OTA] 404 未知路径: ${urlPath}`);
                    res.writeHead(404);
                    res.end('Not Found');
                }
            }
            catch (err) {
                console.log(`[OTA] 请求处理异常: ${err.message}`);
                try {
                    res.writeHead(500);
                    res.end('Internal Server Error');
                }
                catch { /* ignore */ }
            }
        });
        server.listen(0, '0.0.0.0', async () => {
            const addr = server.address();
            if (addr && typeof addr === 'object') {
                serverPort = addr.port;
            }
            const baseUrl = tunnelBaseUrl || `http://${localIp}:${serverPort}/`;
            const manifestUrl = baseUrl + 'manifest.plist';
            const installUrl = `itms-services://?action=download-manifest&url=${encodeURIComponent(manifestUrl)}`;
            const pageUrl = baseUrl;
            const qrCodeDataUrl = await qrcode_1.default.toDataURL(installUrl, {
                width: 400,
                margin: 2,
                color: { dark: '#00c9a7', light: '#1e1e1e' },
            });
            resolve({
                running: true,
                url: installUrl,
                port: serverPort,
                qrCodeDataUrl,
                pageUrl,
            });
        });
        server.on('error', (err) => {
            resolve({
                running: false,
                url: '',
                port: 0,
                qrCodeDataUrl: '',
                pageUrl: '',
                error: `服务器启动失败: ${err.message}`,
            });
        });
    });
}
function stopOtaServer() {
    stopHttpsTunnel();
    if (server) {
        server.close();
        server = null;
        serverPort = 0;
    }
}
async function startHttpsTunnel(port, authtoken) {
    return new Promise((resolve) => {
        try {
            const token = authtoken || '3E6omIdijp3Voj6RpCYbhTBwR9Q_6pc9jFKk11oVWJ9ztcHkF';
            const bin = getNgrokBin();
            if (!fs_1.default.existsSync(bin) || !fs_1.default.statSync(bin).isFile()) {
                resolve({ success: false, url: '', pageUrl: '', qrCodeDataUrl: '', error: `找不到 ngrok 二进制文件: ${bin}` });
                return;
            }
            console.log(`[OTA] 启动 ngrok: ${bin} http ${port}`);
            ngrokProcess = (0, child_process_1.spawn)(bin, ['http', String(port), '--log=stdout', '--log-format=json', '--authtoken', token, '--request-header-add', 'ngrok-skip-browser-warning:true'], {
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            let resolved = false;
            ngrokProcess.stdout.on('data', (data) => {
                const lines = data.toString().split('\n').filter(Boolean);
                for (const line of lines) {
                    if (resolved)
                        return;
                    try {
                        const parsed = JSON.parse(line);
                        if (parsed.url && parsed.url.startsWith('https://')) {
                            resolved = true;
                            tunnelBaseUrl = parsed.url.replace(/\/+$/, '') + '/';
                            console.log(`[OTA] HTTPS 隧道已建立: ${tunnelBaseUrl}`);
                            const installUrl = `itms-services://?action=download-manifest&url=${encodeURIComponent(tunnelBaseUrl + 'manifest.plist')}`;
                            qrcode_1.default.toDataURL(installUrl, {
                                width: 400,
                                margin: 2,
                                color: { dark: '#00c9a7', light: '#1e1e1e' },
                            }).then(qrCodeDataUrl => {
                                resolve({ success: true, url: installUrl, pageUrl: tunnelBaseUrl, qrCodeDataUrl });
                            });
                        }
                    }
                    catch { /* skip non-JSON */ }
                }
            });
            ngrokProcess.stderr.on('data', (data) => {
                console.log(`[OTA] ngrok stderr: ${data.toString().trim()}`);
            });
            ngrokProcess.on('close', (code) => {
                if (!resolved) {
                    resolved = true;
                    console.log(`[OTA] ngrok 进程退出, code=${code}`);
                    resolve({ success: false, url: '', pageUrl: '', qrCodeDataUrl: '', error: `隧道建立失败: ngrok 进程意外退出 (exit code ${code})` });
                }
            });
            ngrokProcess.on('error', (err) => {
                if (!resolved) {
                    resolved = true;
                    console.log(`[OTA] ngrok 进程错误: ${err.message}`);
                    resolve({ success: false, url: '', pageUrl: '', qrCodeDataUrl: '', error: `隧道建立失败: ${err.message}` });
                }
            });
            setTimeout(() => {
                if (!resolved) {
                    resolved = true;
                    resolve({ success: false, url: '', pageUrl: '', qrCodeDataUrl: '', error: '隧道建立超时 (10秒)，请检查网络连接' });
                }
            }, 10000);
        }
        catch (err) {
            resolve({ success: false, url: '', pageUrl: '', qrCodeDataUrl: '', error: `隧道建立失败: ${err.message}` });
        }
    });
}
function stopHttpsTunnel() {
    if (ngrokProcess) {
        ngrokProcess.kill();
        ngrokProcess = null;
    }
    tunnelBaseUrl = null;
}
async function exportHttpsOta(ipaPath, httpsBaseUrl, exportDir) {
    if (!fs_1.default.existsSync(ipaPath)) {
        return { success: false, error: `找不到 IPA 文件: ${ipaPath}` };
    }
    const normalizedBase = httpsBaseUrl.replace(/\/+$/, '') + '/';
    const ipaFileName = path_1.default.basename(ipaPath);
    const ipaInfo = getIpaInfo(ipaPath);
    const destIpaPath = path_1.default.join(exportDir, ipaFileName);
    const manifestPath = path_1.default.join(exportDir, 'manifest.plist');
    const installHtmlPath = path_1.default.join(exportDir, 'install.html');
    try {
        fs_1.default.copyFileSync(ipaPath, destIpaPath);
        const ipaUrl = normalizedBase + encodeURIComponent(ipaFileName);
        const manifestUrl = normalizedBase + 'manifest.plist';
        const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>items</key>
    <array>
        <dict>
            <key>assets</key>
            <array>
                <dict>
                    <key>kind</key>
                    <string>software-package</string>
                    <key>url</key>
                    <string>${ipaUrl}</string>
                </dict>
            </array>
            <key>metadata</key>
            <dict>
                <key>bundle-identifier</key>
                <string>${ipaInfo.bundleId}</string>
                <key>bundle-version</key>
                <string>${ipaInfo.version}</string>
                <key>kind</key>
                <string>software</string>
                <key>title</key>
                <string>${ipaInfo.title}</string>
            </dict>
        </dict>
    </array>
</dict>
</plist>`;
        fs_1.default.writeFileSync(manifestPath, manifest, 'utf8');
        const installUrl = `itms-services://?action=download-manifest&url=${encodeURIComponent(manifestUrl)}`;
        const pageUrl = normalizedBase + 'install.html';
        const installHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>安装 ${ipaInfo.title}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    min-height: 100vh;
    display: flex;
    justify-content: center;
    align-items: center;
  }
  .card {
    background: white;
    border-radius: 20px;
    padding: 40px;
    text-align: center;
    box-shadow: 0 20px 60px rgba(0,0,0,0.3);
    max-width: 400px;
    width: 90%;
  }
  .icon { font-size: 60px; margin-bottom: 20px; }
  h1 { font-size: 24px; color: #333; margin-bottom: 8px; }
  .subtitle { color: #666; margin-bottom: 30px; font-size: 14px; }
  .install-btn {
    display: inline-block;
    background: #00c9a7;
    color: white;
    padding: 14px 40px;
    border-radius: 30px;
    text-decoration: none;
    font-size: 18px;
    font-weight: 600;
    transition: transform 0.2s, box-shadow 0.2s;
    box-shadow: 0 4px 15px rgba(0,201,167,0.4);
  }
  .install-btn:active { transform: scale(0.95); }
  .tip {
    margin-top: 20px;
    color: #999;
    font-size: 12px;
  }
</style>
</head>
<body>
<div class="card">
  <div class="icon">📱</div>
  <h1>${ipaInfo.title}</h1>
  <p class="subtitle">点击下方按钮安装应用到你的 iPhone</p>
  <a class="install-btn" href="${installUrl}">点击安装</a>
  <p class="tip">请确保已信任企业证书：设置 → 通用 → VPN与设备管理</p>
</div>
</body>
</html>`;
        fs_1.default.writeFileSync(installHtmlPath, installHtml, 'utf8');
        const qrCodeDataUrl = await qrcode_1.default.toDataURL(installUrl, {
            width: 400,
            margin: 2,
            color: { dark: '#00c9a7', light: '#1e1e1e' },
        });
        return {
            success: true,
            installUrl,
            pageUrl,
            qrCodeDataUrl,
            exportedFiles: [destIpaPath, manifestPath, installHtmlPath],
        };
    }
    catch (err) {
        return { success: false, error: `导出失败: ${err.message}` };
    }
}
function generateManifest(info, baseUrl, ipaFileName) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>items</key>
    <array>
        <dict>
            <key>assets</key>
            <array>
                <dict>
                    <key>kind</key>
                    <string>software-package</string>
                    <key>url</key>
                    <string>${baseUrl}${ipaFileName}</string>
                </dict>
            </array>
            <key>metadata</key>
            <dict>
                <key>bundle-identifier</key>
                <string>${info.bundleId}</string>
                <key>bundle-version</key>
                <string>${info.version}</string>
                <key>kind</key>
                <string>software</string>
                <key>title</key>
                <string>${info.title}</string>
            </dict>
        </dict>
    </array>
</dict>
</plist>`;
}
function generateInstallPage(title, installUrl, manifestUrl, baseUrl) {
    const displayUrl = baseUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>安装 ${title}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: #121212;
    min-height: 100vh;
    display: flex;
    justify-content: center;
    align-items: center;
  }
  .card {
    background: #1e1e1e;
    border: 1px solid #333;
    border-radius: 20px;
    padding: 40px;
    text-align: center;
    box-shadow: 0 20px 60px rgba(0,0,0,0.5);
    max-width: 400px;
    width: 90%;
  }
  .icon { font-size: 60px; margin-bottom: 20px; }
  h1 { font-size: 24px; color: #fff; margin-bottom: 8px; }
  .subtitle { color: #888; margin-bottom: 30px; font-size: 14px; }
  .install-btn {
    display: inline-block;
    background: #00c9a7;
    color: #121212;
    padding: 14px 40px;
    border-radius: 30px;
    text-decoration: none;
    font-size: 18px;
    font-weight: 700;
    transition: transform 0.2s, box-shadow 0.2s;
    box-shadow: 0 4px 15px rgba(0,201,167,0.3);
  }
  .install-btn:active { transform: scale(0.95); }
  .tip {
    margin-top: 20px;
    color: #666;
    font-size: 12px;
  }
  .debug {
    margin-top: 16px;
    padding: 12px;
    background: #121212;
    border: 1px solid #333;
    border-radius: 10px;
    text-align: left;
    font-size: 11px;
    color: #888;
    word-break: break-all;
    line-height: 1.6;
  }
  .debug strong { color: #00c9a7; }
</style>
</head>
<body>
<div class="card">
  <div class="icon">
    <svg viewBox="0 0 24 24" width="60" height="60" fill="none" stroke="#00c9a7" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
  </div>
  <h1>${title}</h1>
  <p class="subtitle">点击下方按钮安装应用到你的 iPhone</p>
  <a class="install-btn" href="${installUrl}">一键安装</a>
  <p class="tip">如遇失败，请确保已在设置中信任企业证书或注册了设备 UDID</p>
  <div class="debug">
    <strong>🔍 调试信息：</strong><br>
    安装链接: ${installUrl.replace(/</g, '&lt;').replace(/>/g, '&gt;')}<br>
    Manifest: ${manifestUrl}<br>
    服务器: ${displayUrl}
  </div>
</div>
</body>
</html>`;
}
