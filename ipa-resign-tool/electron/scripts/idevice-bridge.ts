import path from 'path'
import fs from 'fs'
import { spawn } from 'child_process'

let idevice: any = null

async function getIdevice() {
  if (idevice) return idevice
  try {
    idevice = await import('@xcodekit/idevice')
    return idevice
  } catch (err: any) {
    throw new Error(`无法加载 @xcodekit/idevice: ${err.message}`)
  }
}

export async function listIosDevices(): Promise<{
  success: boolean
  devices: Array<{ udid: string; connectionType: string; deviceId: number; name: string; version: string }>
  error?: string
}> {
  try {
    const lib = await getIdevice()
    const rawDevices = await lib.listDevices()
    if (!rawDevices || rawDevices.length === 0) {
      return { success: true, devices: [] }
    }

    const devices = await Promise.all(
      rawDevices.map(async (d: any) => {
        let name = 'Unknown'
        let version = 'Unknown'
        try {
          const lockdown = await lib.Lockdown.connect(d.udid)
          name = await lockdown.getValue('DeviceName')
          version = await lockdown.getValue('ProductVersion')
          await lockdown.close()
        } catch { /* ignore */ }
        return {
          udid: d.udid,
          connectionType: d.connectionType || 'usb',
          deviceId: d.deviceId,
          name,
          version,
        }
      })
    )

    return { success: true, devices }
  } catch (err: any) {
    const msg = err.message || String(err)
    if (msg.includes('Cannot find module')) {
      return { success: false, devices: [], error: 'idevice 模块未安装，请运行 npm install @xcodekit/idevice' }
    }
    return { success: false, devices: [], error: `设备发现失败: ${msg}` }
  }
}

function spawnInstall(udid: string, ipaPath: string, network: boolean): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const args = network ? ['-u', udid, '-n', 'install', ipaPath] : ['-u', udid, 'install', ipaPath]
    const child = spawn('ideviceinstaller', args)

    child.stdout.on('data', (data: Buffer) => {
      console.log(`[ideviceinstaller] ${data.toString().trim()}`)
    })
    child.stderr.on('data', (data: Buffer) => {
      console.log(`[ideviceinstaller] ${data.toString().trim()}`)
    })

    child.on('close', (code) => {
      resolve(code === 0 ? { success: true } : { success: false, error: `ideviceinstaller 退出码: ${code}` })
    })

    child.on('error', (err) => {
      resolve({ success: false, error: `无法启动 ideviceinstaller: ${err.message}` })
    })
  })
}

async function installWithIdeviceinstaller(udid: string, ipaPath: string): Promise<{ success: boolean; error?: string }> {
  const usbResult = await spawnInstall(udid, ipaPath, false)
  if (usbResult.success) return usbResult

  console.log(`[ideviceinstaller] USB 模式失败，尝试 WiFi 模式...`)
  return spawnInstall(udid, ipaPath, true)
}

export async function installIpaDirect(udid: string, ipaPath: string): Promise<{
  success: boolean
  error?: string
}> {
  try {
    if (!fs.existsSync(ipaPath)) {
      return { success: false, error: `IPA 文件不存在: ${ipaPath}` }
    }

    const ipaStat = fs.statSync(ipaPath)
    const fileSizeMB = (ipaStat.size / (1024 * 1024)).toFixed(1)
    console.log(`[DirectInstall] 开始安装 IPA (${fileSizeMB}MB) → 设备 ${udid}`)

    const cliResult = await installWithIdeviceinstaller(udid, ipaPath)
    if (cliResult.success) {
      console.log(`[DirectInstall] 安装完成`)
      return { success: true }
    }

    console.log(`[DirectInstall] ideviceinstaller 失败: ${cliResult.error}, 回退到 AFC 方式...`)

    const lib = await getIdevice()
    const ipaFileName = path.basename(ipaPath)
    const devicePath = '/' + ipaFileName

    console.log(`[DirectInstall] 开始上传 IPA → 设备 /${ipaFileName}`)
    const afc = await lib.Afc.connect(udid)
    const ipaData = fs.readFileSync(ipaPath)
    await afc.writeFile(devicePath, ipaData)
    await afc.close()

    console.log(`[DirectInstall] 上传完成，开始安装...`)
    const installer = await lib.InstallationProxy.connect(udid)
    await installer.install(devicePath)
    await installer.close()
    console.log(`[DirectInstall] 安装完成`)

    try {
      const afc2 = await lib.Afc.connect(udid)
      await afc2.remove(devicePath)
      await afc2.close()
    } catch { /* 清理失败不影响结果 */ }

    return { success: true }
  } catch (err: any) {
    return { success: false, error: `直接安装失败: ${err.message || String(err)}` }
  }
}
