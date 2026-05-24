export { }

declare global {
  interface Window {
    electronAPI: {
      selectFile: (options: {
        title: string
        filters: { name: string; extensions: string[] }[]
      }) => Promise<string | null>

      selectOutputDir: () => Promise<string | null>

      resign: (config: {
        inputIpa: string
        p12Cert: string
        p12Password: string
        mobileProvision: string
        outputIpa: string
      }) => Promise<{ success: boolean; outputIpa: string; log: string; error?: string }>

      check: (ipaPath: string) => Promise<{ success: boolean; report: string; error?: string }>

      startOtaServer: (ipaPath: string) => Promise<{
        running: boolean
        url: string
        port: number
        qrCodeDataUrl: string
        pageUrl: string
        error?: string
      }>

      stopOtaServer: () => Promise<{ success: boolean }>

      exportHttpsOta: (config: {
        ipaPath: string
        httpsBaseUrl: string
        exportDir: string
      }) => Promise<{
        success: boolean
        installUrl?: string
        pageUrl?: string
        qrCodeDataUrl?: string
        exportedFiles?: string[]
        error?: string
      }>

      startHttpsTunnel: (config: { port: number; authtoken?: string }) => Promise<{
        success: boolean
        url: string
        pageUrl: string
        qrCodeDataUrl: string
        error?: string
      }>

      stopHttpsTunnel: () => Promise<{ success: boolean }>

      listIosDevices: () => Promise<{
        success: boolean
        devices: Array<{ udid: string; connectionType: string; deviceId: number; name: string; version: string }>
        error?: string
      }>

      installIpaDirect: (config: { udid: string; ipaPath: string }) => Promise<{
        success: boolean
        error?: string
      }>
    }
  }
}
