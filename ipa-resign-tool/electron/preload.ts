import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  selectFile: (options: { title: string; filters: { name: string; extensions: string[] }[] }) =>
    ipcRenderer.invoke('select-file', options),

  selectOutputDir: () => ipcRenderer.invoke('select-output-dir'),

  resign: (config: {
    inputIpa: string
    p12Cert: string
    p12Password: string
    mobileProvision: string
    outputIpa: string
  }) => ipcRenderer.invoke('resign', config),

  check: (ipaPath: string) => ipcRenderer.invoke('check', ipaPath),

  startOtaServer: (ipaPath: string) => ipcRenderer.invoke('start-ota-server', ipaPath),

  stopOtaServer: () => ipcRenderer.invoke('stop-ota-server'),

  exportHttpsOta: (config: { ipaPath: string; httpsBaseUrl: string; exportDir: string }) =>
    ipcRenderer.invoke('export-https-ota', config),

  startHttpsTunnel: (config: { port: number; authtoken?: string }) => ipcRenderer.invoke('start-https-tunnel', config),

  stopHttpsTunnel: () => ipcRenderer.invoke('stop-https-tunnel'),

  listIosDevices: () => ipcRenderer.invoke('list-ios-devices'),

  installIpaDirect: (config: { udid: string; ipaPath: string }) => ipcRenderer.invoke('install-ipa-direct', config),
})
