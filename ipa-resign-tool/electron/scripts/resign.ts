import { execSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import os from 'os'

function log(msg: string): string {
  const timestamp = new Date().toLocaleTimeString()
  return `[${timestamp}] ${msg}`
}

export async function runResign(config: {
  inputIpa: string
  p12Cert: string
  p12Password: string
  mobileProvision: string
  outputIpa: string
}): Promise<{ success: boolean; outputIpa: string; log: string; error?: string }> {
  const logs: string[] = []
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resign-'))

  try {
    logs.push(log('========== 开始重签名 =========='))
    logs.push(log(`输入 IPA: ${config.inputIpa}`))
    logs.push(log(`P12 证书: ${config.p12Cert}`))
    logs.push(log(`描述文件: ${config.mobileProvision}`))
    logs.push(log(`输出 IPA: ${config.outputIpa}`))
    logs.push(log(`临时目录: ${workDir}`))

    // 1. 解压 IPA
    logs.push(log('解压 IPA...'))
    execSync(`unzip -q "${config.inputIpa}" -d "${workDir}"`, { stdio: 'pipe' })

    const appPath = findAppPath(workDir)
    if (!appPath) {
      throw new Error('IPA 中找不到 .app 包')
    }
    const appName = path.basename(appPath, '.app')
    logs.push(log(`检测到应用: ${appName}`))

    // 2. 复制描述文件
    logs.push(log('嵌入描述文件...'))
    const provisionDest = path.join(appPath, 'embedded.mobileprovision')
    fs.copyFileSync(config.mobileProvision, provisionDest)

    // 3. 提取权限文件
    logs.push(log('提取权限文件...'))
    const profilePlist = path.join(workDir, 'profile.plist')
    const entitlementsPlist = path.join(workDir, 'entitlements.plist')

    execSync(`security cms -D -i "${provisionDest}" > "${profilePlist}" 2>/dev/null`, { stdio: 'pipe' })

    try {
      execSync(`/usr/libexec/PlistBuddy -x -c 'Print :Entitlements' "${profilePlist}" > "${entitlementsPlist}"`, { stdio: 'pipe' })
    } catch {
      const appId = execSync(`/usr/libexec/PlistBuddy -c 'Print :Entitlements:application-identifier' "${profilePlist}" 2>/dev/null`, { encoding: 'utf8', stdio: 'pipe' }).trim()
      const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>application-identifier</key>
    <string>${appId}</string>
    <key>get-task-allow</key>
    <false/>
</dict>
</plist>`
      fs.writeFileSync(entitlementsPlist, plist)
      logs.push(log('已生成基本权限文件'))
    }

    // 4. 导入 P12 证书
    logs.push(log('导入 P12 证书...'))
    const keychain = `${os.homedir()}/Library/Keychains/login.keychain-db`
    if (config.p12Password) {
      execSync(`security import "${config.p12Cert}" -k "${keychain}" -P "${config.p12Password}" -T /usr/bin/codesign -T /usr/bin/security 2>/dev/null`, { stdio: 'pipe' })
    } else {
      execSync(`security import "${config.p12Cert}" -k "${keychain}" -P "" -T /usr/bin/codesign -T /usr/bin/security 2>/dev/null`, { stdio: 'pipe' })
    }

    // 5. 查找签名身份
    logs.push(log('查找签名身份...'))
    let identity = ''
    try {
      identity = execSync(`security find-identity -v -p codesigning "${keychain}" | grep "iPhone Distribution" | head -1 | awk -F'"' '{print $2}'`, { encoding: 'utf8', stdio: 'pipe' }).trim()
    } catch { /* ignore */ }

    if (!identity) {
      try {
        identity = execSync(`security find-identity -v -p codesigning "${keychain}" | grep "iPhone Developer" | head -1 | awk -F'"' '{print $2}'`, { encoding: 'utf8', stdio: 'pipe' }).trim()
      } catch { /* ignore */ }
    }

    if (!identity) {
      try {
        identity = execSync(`security find-identity -v -p codesigning "${keychain}" | grep "Apple Distribution" | head -1 | awk -F'"' '{print $2}'`, { encoding: 'utf8', stdio: 'pipe' }).trim()
      } catch { /* ignore */ }
    }

    if (!identity) {
      throw new Error('找不到有效的签名身份，请确认 P12 证书包含私钥且已正确导入')
    }
    logs.push(log(`签名身份: ${identity}`))

    // 6. 签名 Frameworks
    const frameworksDir = path.join(appPath, 'Frameworks')
    if (fs.existsSync(frameworksDir)) {
      logs.push(log('签名 Frameworks...'))
      signComponents(frameworksDir, identity, logs, '*.framework', '*.dylib')
    }

    // 7. 签名 PlugIns
    const pluginsDir = path.join(appPath, 'PlugIns')
    if (fs.existsSync(pluginsDir)) {
      logs.push(log('签名 PlugIns...'))
      signComponents(pluginsDir, identity, logs, '*.appex')
    }

    // 8. 签名主应用
    logs.push(log('签名主应用...'))
    execSync(`codesign -f -s "${identity}" --entitlements "${entitlementsPlist}" "${appPath}" 2>&1`, {
      encoding: 'utf8',
      stdio: 'pipe',
    })
    logs.push(log('主应用签名完成'))

    // 9. 验证签名
    logs.push(log('验证签名...'))
    const verifyOutput = execSync(`codesign --verify --verbose=2 "${appPath}" 2>&1`, {
      encoding: 'utf8',
      stdio: 'pipe',
    })

    if (verifyOutput.includes('valid on disk') && verifyOutput.includes('satisfies its Designated Requirement')) {
      logs.push(log('✅ 签名验证通过'))
    } else {
      logs.push(log(`⚠️ 签名验证警告: ${verifyOutput}`))
    }

    // 10. 重新打包
    logs.push(log('重新打包 IPA...'))
    const outputDir = path.dirname(config.outputIpa)
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true })
    }

    const cwd = process.cwd()
    process.chdir(workDir)
    execSync(`zip -qr "${config.outputIpa}" Payload/`, { stdio: 'pipe' })
    process.chdir(cwd)

    logs.push(log(`✅ 重签名完成！输出: ${config.outputIpa}`))

    return {
      success: true,
      outputIpa: config.outputIpa,
      log: logs.join('\n'),
    }
  } catch (err: any) {
    const errorMsg = err.stderr || err.message || String(err)
    logs.push(log(`❌ 错误: ${errorMsg}`))
    return {
      success: false,
      outputIpa: config.outputIpa,
      log: logs.join('\n'),
      error: errorMsg,
    }
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true })
    } catch { /* ignore */ }
  }
}

function findAppPath(workDir: string): string | null {
  const payloadDir = path.join(workDir, 'Payload')
  if (!fs.existsSync(payloadDir)) return null

  const entries = fs.readdirSync(payloadDir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.endsWith('.app')) {
      return path.join(payloadDir, entry.name)
    }
  }
  return null
}

function signComponents(
  dir: string,
  identity: string,
  logs: string[],
  ...patterns: string[]
) {
  const files: string[] = []

  for (const pattern of patterns) {
    const ext = pattern.replace('*', '')
    findFiles(dir, ext, files)
  }

  for (const file of files) {
    const name = path.basename(file)
    logs.push(log(`  签名: ${name}`))
    try {
      execSync(`codesign -f -s "${identity}" "${file}" 2>&1`, {
        encoding: 'utf8',
        stdio: 'pipe',
      })
    } catch (err: any) {
      logs.push(log(`  ⚠️ 签名 ${name} 警告: ${err.stderr || err.message}`))
    }
  }
}

function findFiles(dir: string, ext: string, results: string[]) {
  if (!fs.existsSync(dir)) return
  const entries = fs.readdirSync(dir, { withFileTypes: true })

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name.endsWith(ext)) {
        results.push(fullPath)
      } else {
        findFiles(fullPath, ext, results)
      }
    } else if (entry.name.endsWith(ext)) {
      results.push(fullPath)
    }
  }
}
