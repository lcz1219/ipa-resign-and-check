import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import path from 'path'
import { runResign } from './scripts/resign'
import { runCheck } from './scripts/check'
import { startOtaServer, stopOtaServer, exportHttpsOta, startHttpsTunnel, stopHttpsTunnel } from './scripts/ota-server'
import { listIosDevices, installIpaDirect } from './scripts/idevice-bridge'

let mainWindow: BrowserWindow | null = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    minWidth: 800,
    minHeight: 600,
    title: 'IPA 重签名工具',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (process.env.NODE_ENV === 'development' || process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173')
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  stopOtaServer()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

ipcMain.handle('select-file', async (_event, options: { title: string; filters: Electron.FileFilter[] }) => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: options.title,
    filters: options.filters,
    properties: ['openFile'],
  })
  if (result.canceled || result.filePaths.length === 0) {
    return null
  }
  return result.filePaths[0]
})

ipcMain.handle('select-output-dir', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: '选择输出目录',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) {
    return null
  }
  return result.filePaths[0]
})

ipcMain.handle('resign', async (_event, config: {
  inputIpa: string
  p12Cert: string
  p12Password: string
  mobileProvision: string
  outputIpa: string
}) => {
  return runResign(config)
})

ipcMain.handle('check', async (_event, ipaPath: string) => {
  return runCheck(ipaPath)
})

ipcMain.handle('start-ota-server', async (_event, ipaPath: string) => {
  return startOtaServer(ipaPath)
})

ipcMain.handle('stop-ota-server', async () => {
  stopOtaServer()
  return { success: true }
})

ipcMain.handle('export-https-ota', async (_event, config: {
  ipaPath: string
  httpsBaseUrl: string
  exportDir: string
}) => {
  return exportHttpsOta(config.ipaPath, config.httpsBaseUrl, config.exportDir)
})

ipcMain.handle('start-https-tunnel', async (_event, config: { port: number; authtoken?: string }) => {
  return startHttpsTunnel(config.port, config.authtoken)
})

ipcMain.handle('stop-https-tunnel', async () => {
  stopHttpsTunnel()
  return { success: true }
})

ipcMain.handle('list-ios-devices', async () => {
  return listIosDevices()
})

ipcMain.handle('install-ipa-direct', async (_event, config: { udid: string; ipaPath: string }) => {
  return installIpaDirect(config.udid, config.ipaPath)
})
