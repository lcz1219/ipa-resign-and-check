<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'

interface ProjectConfig {
  name: string
  inputIpa: string
  p12Cert: string
  p12Password: string
  mobileProvision: string
  outputIpa: string
}

const projects: { key: string; config: ProjectConfig }[] = [
  {
    key: 'freemix',
    config: {
      name: 'FreeMix',
      inputIpa: '/Users/linlinchengzhong/freemix/admin/freemix/output/App.ipa',
      p12Cert: '/Users/linlinchengzhong/Desktop/ipaResignAndCheck/cert.p12',
      p12Password: '1',
      mobileProvision: '/Users/linlinchengzhong/Desktop/ipaResignAndCheck/embed.mobileprovision',
      outputIpa: '/Users/linlinchengzhong/freemix/admin/freemix/output/App_resigned.ipa',
    },
  },
]

const selectedProject = ref('freemix')
const deployMode = ref<'ota' | 'direct'>('ota')
const step = ref<'idle' | 'resigning' | 'checking' | 'starting_ota' | 'starting_tunnel' | 'listing_devices' | 'installing' | 'done'>('idle')
const stepLog = ref('')
const resultSuccess = ref(false)
const resultError = ref('')

const currentConfig = computed(() => {
  const p = projects.find(p => p.key === selectedProject.value)
  return p ? p.config : null
})

const tunnelPageUrl = ref('')
const tunnelQrUrl = ref('')

const iosDevices = ref<Array<{ udid: string; connectionType: string; deviceId: number; name: string; version: string }>>([])
const selectedUdid = ref('')

const elapsedSeconds = ref(0)
const finishSeconds = ref(0)
let timerInterval: ReturnType<typeof setInterval> | null = null

watch(step, (val) => {
  if (val === 'idle' || val === 'done') {
    finishSeconds.value = elapsedSeconds.value
    elapsedSeconds.value = 0
    
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null }
    return
  }
  elapsedSeconds.value = 0
  if (timerInterval) clearInterval(timerInterval)
  timerInterval = setInterval(() => { elapsedSeconds.value++ }, 1000)
})

onUnmounted(() => {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null }
})

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

async function refreshDevices() {
  const res = await window.electronAPI.listIosDevices()
  if (res.success) {
    iosDevices.value = res.devices
    if (res.devices.length > 0 && !selectedUdid.value) {
      selectedUdid.value = res.devices[0].udid
    }
  } else {
    resultError.value = res.error || '设备列表获取失败'
  }
}

async function handlePipeline() {
  const cfg = currentConfig.value
  if (!cfg) return

  resultSuccess.value = false
  resultError.value = ''
  stepLog.value = ''
  tunnelPageUrl.value = ''
  tunnelQrUrl.value = ''

  // Step 1: Resign
  step.value = 'resigning'
  stepLog.value = '开始重签名...'
  let actualIpaPath = cfg.outputIpa
  try {
    const resignRes = await window.electronAPI.resign({
      inputIpa: cfg.inputIpa,
      p12Cert: cfg.p12Cert,
      p12Password: cfg.p12Password,
      mobileProvision: cfg.mobileProvision,
      outputIpa: cfg.outputIpa,
    })
    if (!resignRes.success) {
      step.value = 'idle'
      resultError.value = '重签名失败: ' + (resignRes.error || resignRes.log || '未知错误')
      return
    }
    actualIpaPath = resignRes.outputIpa
    stepLog.value = '✅ 重签名完成'
  } catch (err: any) {
    step.value = 'idle'
    resultError.value = `重签名异常: ${err.message}`
    return
  }

  // Step 2: Check
  step.value = 'checking'
  stepLog.value += '\n开始验签...'
  try {
    const checkRes = await window.electronAPI.check(actualIpaPath)
    if (!checkRes.success) {
      step.value = 'idle'
      resultError.value = '验签失败: ' + (checkRes.error || checkRes.report || '未知错误')
      return
    }
    stepLog.value += '\n✅ 验签通过'
  } catch (err: any) {
    step.value = 'idle'
    resultError.value = `验签异常: ${err.message}`
    return
  }

  // Branch: OTA vs Direct
  if (deployMode.value === 'direct') {
    // Direct push via USB/WiFi
    step.value = 'listing_devices'
    stepLog.value += '\n发现设备...'
    try {
      const devRes = await window.electronAPI.listIosDevices()
      if (!devRes.success || devRes.devices.length === 0) {
        step.value = 'idle'
        resultError.value = '未发现 iOS 设备，请用 USB 连接 iPhone 并解锁屏幕后重试'
        return
      }
      iosDevices.value = devRes.devices
      if (!selectedUdid.value || !devRes.devices.find(d => d.udid === selectedUdid.value)) {
        selectedUdid.value = devRes.devices[0].udid
      }
      stepLog.value += `\n✅ 发现设备: ${devRes.devices[0].name} (${devRes.devices[0].version})`

      step.value = 'installing'
      stepLog.value += '\n正在安装 IPA 到设备...'
      const installRes = await window.electronAPI.installIpaDirect({
        udid: selectedUdid.value,
        ipaPath: actualIpaPath,
      })
      if (!installRes.success) {
        step.value = 'idle'
        resultError.value = '直接安装失败: ' + (installRes.error || '未知错误')
        return
      }
      stepLog.value += '\n✅ 安装完成'
    } catch (err: any) {
      step.value = 'idle'
      resultError.value = `直接安装异常: ${err.message}`
      return
    }

    step.value = 'done'
    resultSuccess.value = true
    return
  }

  // OTA mode below
  // Step 3: Start OTA Server
  step.value = 'starting_ota'
  stepLog.value += '\n启动 OTA 服务器...'
  let otaRes: any
  try {
    otaRes = await window.electronAPI.startOtaServer(actualIpaPath)
    if (!otaRes.running) {
      step.value = 'idle'
      resultError.value = 'OTA 服务器启动失败: ' + (otaRes.error || '未知错误')
      return
    }
    stepLog.value += `\n✅ OTA 服务器已启动 (端口 ${otaRes.port})`
  } catch (err: any) {
    step.value = 'idle'
    resultError.value = `OTA 服务器异常: ${err.message}`
    return
  }

  // Step 4: Start ngrok tunnel
  step.value = 'starting_tunnel'
  stepLog.value += '\n开启 HTTPS 隧道...'
  try {
    const tunnelRes = await window.electronAPI.startHttpsTunnel({ port: otaRes.port })
    if (!tunnelRes.success) {
      step.value = 'idle'
      resultError.value = '隧道启动失败: ' + (tunnelRes.error || '未知错误')
      return
    }
    tunnelPageUrl.value = tunnelRes.pageUrl
    tunnelQrUrl.value = tunnelRes.qrCodeDataUrl
    stepLog.value += '\n✅ HTTPS 隧道已建立'
  } catch (err: any) {
    step.value = 'idle'
    resultError.value = `隧道异常: ${err.message}`
    return
  }

  step.value = 'done'
  resultSuccess.value = true
}

function copyTunnelUrl() {
  navigator.clipboard.writeText(tunnelPageUrl.value)
  alert('安装链接已复制！可在 iPhone Safari 中直接粘贴打开')
}
</script>

<template>
  <div class="panel">
    <h2 class="panel-title">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 8px; vertical-align: -4px;"><path d="M5 3v18M19 3v18M5 12h14M9 8l3-3 3 3M9 16l3 3 3-3"/></svg>
      一键重签分发
    </h2>

    <div class="form-group">
      <label class="form-label">选择项目</label>
      <select v-model="selectedProject" class="project-select">
        <option v-for="p in projects" :key="p.key" :value="p.key">{{ p.config.name }}</option>
      </select>
    </div>

    <div v-if="currentConfig" class="config-preview">
      <div class="config-item">
        <span class="config-label">未签名 IPA:</span>
        <span class="config-value">{{ currentConfig.inputIpa }}</span>
      </div>
      <div class="config-item">
        <span class="config-label">P12 证书:</span>
        <span class="config-value">{{ currentConfig.p12Cert }}</span>
      </div>
      <div class="config-item">
        <span class="config-label">描述文件:</span>
        <span class="config-value">{{ currentConfig.mobileProvision }}</span>
      </div>
      <div class="config-item">
        <span class="config-label">输出路径:</span>
        <span class="config-value">{{ currentConfig.outputIpa }}</span>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label">分发方式</label>
      <div class="deploy-toggle">
        <button
          :class="['deploy-btn', { active: deployMode === 'ota' }]"
          :disabled="step !== 'idle'"
          @click="deployMode = 'ota'"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/><line x1="9" y1="6" x2="15" y2="6"/><line x1="9" y1="10" x2="15" y2="10"/><line x1="9" y1="14" x2="12" y2="14"/></svg>
          <div class="deploy-label-wrap">
            <span class="deploy-name">OTA 分发</span>
            <span class="deploy-desc">HTTPS + 二维码</span>
          </div>
        </button>
        <button
          :class="['deploy-btn', { active: deployMode === 'direct' }]"
          :disabled="step !== 'idle'"
          @click="deployMode = 'direct'"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
          <div class="deploy-label-wrap">
            <span class="deploy-name">直接推送</span>
            <span class="deploy-desc">USB / WiFi 直装</span>
          </div>
        </button>
      </div>
    </div>

    <div v-if="deployMode === 'direct'" class="config-preview" style="margin-top: 8px">
      <div style="display: flex; align-items: center; gap: 12px">
        <span class="config-label" style="width: auto">已连接设备:</span>
        <button class="btn btn-browse" @click="refreshDevices" style="padding: 6px 12px; font-size: 12px">刷新</button>
      </div>
      <div v-if="iosDevices.length === 0" style="color: #ff5e57; font-size: 12px; margin-top: 8px">
        未检测到设备，请通过 USB 连接 iPhone 并解锁屏幕
      </div>
      <select v-if="iosDevices.length > 0" v-model="selectedUdid" class="project-select" style="margin-top: 8px">
        <option v-for="d in iosDevices" :key="d.udid" :value="d.udid">
          {{ d.name }} ({{ d.version }}) - {{ d.connectionType === 'usb' ? 'USB' : 'WiFi' }}
        </option>
      </select>
    </div>

    <button
      class="btn btn-primary btn-pipeline"
      :disabled="!currentConfig || step !== 'idle' && step !== 'done'"
      @click="handlePipeline"
    >
      {{ step === 'idle' || step === 'done' ? '一键执行' : '执行中...' }}
    </button>

    <div v-if="resultError" class="log-output error-box">{{ resultError }}</div>

    <div v-if="stepLog" class="log-output">
      <div v-for="(line, i) in stepLog.split('\n')" :key="i"
        :class="{ 'success-line': line.includes('✅'), 'error-line': line.includes('❌') }">
        {{ line }}
      </div>
      <div v-if="step === 'installing'" class="progress-line">
        <span class="spinner"></span>
        已用时 {{ formatElapsed(elapsedSeconds) }}
      </div>
    </div>

    <div v-if="resultSuccess && deployMode === 'ota'" class="ota-server-info" style="margin-top: 20px">
      <h3>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; vertical-align: -4px;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
        分发准备就绪
      </h3>
      
      <div class="ota-action-cards">
        <div class="ota-card">
          <div class="qr-container">
            <img :src="tunnelQrUrl" alt="OTA QR Code" />
          </div>
          <p class="ota-desc">方案一：用 iPhone 相机扫描二维码直接安装 (已跳过警告页)</p>
        </div>
        
        <div class="ota-card">
          <div class="icon-circle">
            <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </div>
          <p class="ota-desc">方案二：利用苹果通用剪贴板，Mac 复制后直接在 iPhone 粘贴</p>
          <button class="btn btn-secondary" @click="copyTunnelUrl">复制安装链接</button>
        </div>
      </div>
    </div>

    <div v-if="resultSuccess && deployMode === 'direct'" class="ota-server-info" style="margin-top: 20px">
      <h3>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; vertical-align: -4px;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
        安装完成（用时：{{ formatElapsed(finishSeconds) }}）
      </h3>
      <p style="font-size: 14px; color: #888; margin-top: 8px">IPA 已直接推送到 iPhone，应用已自动安装</p>
    </div>
  </div>
</template>

<style scoped>
.panel {
  max-width: 700px;
  margin: 0 auto;
  color: #e0e0e0;
}

.panel-title {
  font-size: 18px;
  font-weight: 600;
  color: #00c9a7;
  margin-bottom: 24px;
}

.form-group {
  margin-bottom: 20px;
}

.form-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: #888;
  margin-bottom: 8px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.project-select {
  width: 100%;
  padding: 12px 16px;
  border: 1px solid #333;
  border-radius: 8px;
  font-size: 14px;
  background: #1e1e1e;
  color: #fff;
  outline: none;
  cursor: pointer;
  transition: border-color 0.2s;
}

.project-select:focus {
  border-color: #00c9a7;
}

.config-preview {
  background: #1a1a1a;
  border: 1px solid #333;
  border-radius: 10px;
  padding: 16px;
  margin-bottom: 20px;
}

.config-item {
  display: flex;
  gap: 12px;
  padding: 6px 0;
  font-size: 12px;
  line-height: 1.5;
}

.config-label {
  font-weight: 600;
  color: #888;
  white-space: nowrap;
  width: 70px;
}

.config-value {
  color: #b3b3b3;
  word-break: break-all;
}

.btn {
  padding: 12px 24px;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.btn-primary {
  background: #00c9a7;
  color: #121212;
  width: 100%;
  font-size: 16px;
}

.btn-primary:hover {
  background: #00b894;
  box-shadow: 0 4px 15px rgba(0, 201, 167, 0.2);
}

.btn-primary:disabled {
  background: #333;
  color: #666;
  cursor: not-allowed;
  box-shadow: none;
}

.btn-secondary {
  background: #2a2a2a;
  color: #00c9a7;
  border: 1px solid #00c9a7;
  margin-top: 12px;
}

.btn-secondary:hover {
  background: #00c9a7;
  color: #121212;
}

.btn-pipeline {
  padding: 16px;
}

.log-output {
  background: #0a0a0a;
  color: #b3b3b3;
  border-radius: 8px;
  padding: 16px;
  font-family: 'SF Mono', 'Menlo', 'Monaco', monospace;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  margin-top: 20px;
  max-height: 300px;
  overflow-y: auto;
  border: 1px solid #222;
}

.success-line { color: #00c9a7; }
.error-line { color: #ff5e57; }

.error-box {
  background: rgba(255, 94, 87, 0.1);
  color: #ff5e57;
  border-color: rgba(255, 94, 87, 0.3);
}

.ota-server-info {
  background: #1a1a1a;
  border: 1px solid #00c9a7;
  border-radius: 12px;
  padding: 24px;
  text-align: center;
}

.ota-server-info h3 {
  color: #00c9a7;
  margin-bottom: 24px;
  font-size: 18px;
}

.ota-action-cards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}

.ota-card {
  background: #222;
  border-radius: 10px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.qr-container {
  background: #1e1e1e;
  padding: 10px;
  border-radius: 10px;
  margin-bottom: 16px;
}

.qr-container img {
  width: 140px;
  height: 140px;
  display: block;
}

.icon-circle {
  width: 80px;
  height: 80px;
  border-radius: 50%;
  background: rgba(0, 201, 167, 0.1);
  color: #00c9a7;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;
}

.ota-desc {
  font-size: 13px;
  color: #888;
  line-height: 1.5;
}

.deploy-toggle {
  display: flex;
  gap: 12px;
}

.deploy-btn {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s;
  color: #888;
  text-align: left;
}

.deploy-btn:hover {
  border-color: #555;
  color: #ccc;
}

.deploy-btn.active {
  border-color: #00c9a7;
  color: #00c9a7;
  background: rgba(0, 201, 167, 0.06);
}

.deploy-btn.active svg {
  stroke: #00c9a7;
}

.deploy-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.deploy-label-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.deploy-name {
  font-size: 14px;
  font-weight: 600;
}

.deploy-desc {
  font-size: 11px;
  color: inherit;
  opacity: 0.6;
}

.progress-line {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #00c9a7;
  padding-top: 4px;
}

.spinner {
  display: inline-block;
  width: 12px;
  height: 12px;
  border: 2px solid rgba(0, 201, 167, 0.3);
  border-top-color: #00c9a7;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}
</style>
