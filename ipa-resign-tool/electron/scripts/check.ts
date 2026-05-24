import { execSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import os from 'os'

function log(msg: string): string {
  const timestamp = new Date().toLocaleTimeString()
  return `[${timestamp}] ${msg}`
}

export async function runCheck(ipaPath: string): Promise<{ success: boolean; report: string; error?: string }> {
  const lines: string[] = []
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-'))

  try {
    lines.push('═══════════════════════════════════════')
    lines.push('🔍 iOS IPA 签名全面验证报告')
    lines.push('═══════════════════════════════════════')
    lines.push(log(`IPA 文件: ${ipaPath}`))

    if (!fs.existsSync(ipaPath)) {
      throw new Error(`找不到 IPA 文件: ${ipaPath}`)
    }

    const stat = fs.statSync(ipaPath)
    const sizeMB = (stat.size / (1024 * 1024)).toFixed(2)
    lines.push(log(`文件大小: ${sizeMB} MB`))

    // 解压
    lines.push(log('解压 IPA...'))
    execSync(`unzip -q "${ipaPath}" -d "${workDir}"`, { stdio: 'pipe' })

    const appPath = findAppPath(workDir)
    if (!appPath) {
      throw new Error('IPA 中找不到 .app 包')
    }
    const appName = path.basename(appPath, '.app')
    lines.push(log(`应用名: ${appName}`))

    // 签名验证
    lines.push('')
    lines.push('── 核心签名验证 ──────────────────────')
    const verifyOutput = execSync(`codesign --verify --verbose=4 "${appPath}" 2>&1`, {
      encoding: 'utf8',
      stdio: 'pipe',
    })
    lines.push(verifyOutput)

    if (verifyOutput.includes('valid on disk')) {
      lines.push('✅ 主应用签名验证: 通过')
    } else {
      lines.push('❌ 主应用签名验证: 失败')
    }

    if (verifyOutput.includes('satisfies its Designated Requirement')) {
      lines.push('✅ 指定要求验证: 通过')
    } else {
      lines.push('❌ 指定要求验证: 失败')
    }

    // 签名详细信息
    lines.push('')
    lines.push('── 签名身份 ──────────────────────────')
    const signInfo = execSync(`codesign -dvvv "${appPath}" 2>&1`, {
      encoding: 'utf8',
      stdio: 'pipe',
    })
    const authorities = signInfo.split('\n').filter(l => l.includes('Authority'))
    for (const a of authorities) {
      lines.push(`  ${a.trim()}`)
    }

    // 权限
    lines.push('')
    lines.push('── 嵌入权限 (Entitlements) ───────────')
    const entitlements = execSync(`codesign -d --entitlements - "${appPath}" 2>&1`, {
      encoding: 'utf8',
      stdio: 'pipe',
    })
    lines.push(entitlements.replace(/^Executable=.*$/m, '').trim())

    // 描述文件
    lines.push('')
    lines.push('── 描述文件 ──────────────────────────')
    const profilePath = path.join(appPath, 'embedded.mobileprovision')
    if (fs.existsSync(profilePath)) {
      const profilePlist = path.join(workDir, 'profile.plist')
      execSync(`security cms -D -i "${profilePath}" > "${profilePlist}" 2>/dev/null`, { stdio: 'pipe' })

      const getName = (key: string) => {
        try {
          return execSync(`/usr/libexec/PlistBuddy -c "Print :${key}" "${profilePlist}" 2>/dev/null`, { encoding: 'utf8', stdio: 'pipe' }).trim()
        } catch {
          return '未知'
        }
      }

      lines.push(`  名称:      ${getName('Name')}`)
      lines.push(`  团队:      ${getName('TeamName')}`)
      lines.push(`  Team ID:   ${getName('TeamIdentifier:0')}`)
      lines.push(`  创建时间:  ${getName('CreationDate')}`)
      lines.push(`  过期时间:  ${getName('ExpirationDate')}`)

      // 检查是否过期
      try {
        const expStr = getName('ExpirationDate')
        const expEpoch = execSync(`date -j -f "%a %b %d %T %Z %Y" "${expStr}" +%s 2>/dev/null`, { encoding: 'utf8', stdio: 'pipe' }).trim()
        const nowEpoch = Math.floor(Date.now() / 1000).toString()
        if (parseInt(expEpoch) < parseInt(nowEpoch)) {
          lines.push('  ❌ 描述文件已过期！')
        } else {
          lines.push('  ✅ 描述文件有效')
        }
      } catch {
        lines.push('  ⚠️ 无法判断描述文件有效期')
      }
    } else {
      lines.push('  ❌ 未找到嵌入描述文件')
    }

    // 嵌套组件
    lines.push('')
    lines.push('── 嵌套组件 ──────────────────────────')

    const frameworksDir = path.join(appPath, 'Frameworks')
    if (fs.existsSync(frameworksDir)) {
      const fws = findComponents(frameworksDir, '.framework')
      lines.push(`Frameworks: ${fws.length} 个`)
      for (const fw of fws) {
        const name = path.basename(fw)
        try {
          execSync(`codesign -dvvv "${fw}" 2>/dev/null`, { stdio: 'pipe' })
          lines.push(`  ✅ ${name} — 已签名`)
        } catch {
          lines.push(`  ❌ ${name} — 未签名`)
        }
      }
    } else {
      lines.push('Frameworks: 无')
    }

    const pluginsDir = path.join(appPath, 'PlugIns')
    if (fs.existsSync(pluginsDir)) {
      const pls = findComponents(pluginsDir, '.appex')
      lines.push(`PlugIns: ${pls.length} 个`)
      for (const pl of pls) {
        const name = path.basename(pl)
        try {
          execSync(`codesign -dvvv "${pl}" 2>/dev/null`, { stdio: 'pipe' })
          lines.push(`  ✅ ${name} — 已签名`)
        } catch {
          lines.push(`  ❌ ${name} — 未签名`)
        }
      }
    } else {
      lines.push('PlugIns: 无')
    }

    // 最终判定
    lines.push('')
    lines.push('═══ 验签总结 ══════════════════════════')
    const finalVerify = execSync(`codesign --verify --verbose=2 "${appPath}" 2>&1`, {
      encoding: 'utf8',
      stdio: 'pipe',
    })

    if (finalVerify.includes('valid on disk')) {
      lines.push('✅ 签名完整性: 通过')
    } else {
      lines.push('❌ 签名完整性: 失败')
    }

    if (finalVerify.includes('satisfies its Designated Requirement')) {
      lines.push('✅ 指定要求: 通过')
      return { success: true, report: lines.join('\n') }
    } else {
      lines.push('❌ 指定要求: 失败')
      return { success: false, report: lines.join('\n') }
    }
  } catch (err: any) {
    const errorMsg = err.stderr || err.message || String(err)
    lines.push(log(`❌ 错误: ${errorMsg}`))
    return { success: false, report: lines.join('\n'), error: errorMsg }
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

function findComponents(dir: string, ext: string): string[] {
  const results: string[] = []
  if (!fs.existsSync(dir)) return results

  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop()!
    const entries = fs.readdirSync(current, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name.endsWith(ext)) {
          results.push(fullPath)
        } else {
          stack.push(fullPath)
        }
      }
    }
  }
  return results
}
