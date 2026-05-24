<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ defaultIpa: string }>()

const ipaPath = ref(props.defaultIpa || '')
const serverRunning = ref(false)
const installUrl = ref('')
const pageUrl = ref('')
const qrCodeUrl = ref('')
const error = ref('')
const tunnelRunning = ref(false)
const tunnelUrl = ref('')
const tunnelPageUrl = ref('')
const tunnelQrUrl = ref('')
const serverPort = ref(0)

async function browseFile() {
  const file = await window.electronAPI.selectFile({
    title: '选择已签名的 IPA 文件',
    filters: [{ name: 'IPA 文件', extensions: ['ipa'] }],
  })
  if (file) ipaPath.value = file
}

async function handleStartServer() {
  if (!ipaPath.value) return
  error.value = ''

  const res = await window.electronAPI.startOtaServer(ipaPath.value)
  if (res.running) {
    serverRunning.value = true
    installUrl.value = res.url
    pageUrl.value = res.pageUrl
    qrCodeUrl.value = res.qrCodeDataUrl
    serverPort.value = res.port
  } else {
    error.value = res.error || '服务器启动失败'
  }
}

async function handleStopServer() {
  await window.electronAPI.stopOtaServer()
  serverRunning.value = false
  installUrl.value = ''
  pageUrl.value = ''
  qrCodeUrl.value = ''
  serverPort.value = 0
  tunnelRunning.value = false
  tunnelUrl.value = ''
  tunnelPageUrl.value = ''
  tunnelQrUrl.value = ''
}

async function handleStartTunnel() {
  if (!serverPort.value) return
  error.value = ''

  const res = await window.electronAPI.startHttpsTunnel({
    port: serverPort.value,
  })
  if (res.success) {
    tunnelRunning.value = true
    tunnelUrl.value = res.url
    tunnelPageUrl.value = res.pageUrl
    tunnelQrUrl.value = res.qrCodeDataUrl
  } else {
    error.value = res.error || '隧道启动失败'
  }
}

async function handleStopTunnel() {
  await window.electronAPI.stopHttpsTunnel()
  tunnelRunning.value = false
  tunnelUrl.value = ''
  tunnelPageUrl.value = ''
  tunnelQrUrl.value = ''
}
</script>

<template>
  <div class="panel">
    <h2 class="panel-title">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 8px; vertical-align: -4px;"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
      OTA 分发到 iPhone
    </h2>

    <div class="form-group">
      <label class="form-label">已签名的 IPA 文件</label>
      <div class="file-input-row">
        <input type="text" readonly :value="ipaPath" placeholder="选择已重签名的 .ipa 文件..." />
        <button class="btn btn-browse" @click="browseFile">浏览</button>
      </div>
    </div>

    <div style="display: flex; gap: 12px">
      <button v-if="!serverRunning" class="btn btn-primary" :disabled="!ipaPath" @click="handleStartServer">
        启动 OTA 服务器
      </button>
      <button v-else class="btn btn-primary btn-danger" @click="handleStopServer">
        停止服务器
      </button>
    </div>

    <div v-if="error" class="ota-tips error-box">
      {{ error }}
    </div>

    <div v-if="serverRunning" class="ota-server-info">
      <h3>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; vertical-align: -4px;"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>
        OTA 服务器已启动
      </h3>
      <p style="font-size: 13px; color: #888; margin-top: 8px">请确保 iPhone 和 Mac 在同一局域网下</p>

      <div class="qr-container">
        <img :src="qrCodeUrl" alt="OTA QR Code" />
      </div>

      <p style="font-size: 13px; color: #888; margin-bottom: 8px">用 iPhone 相机扫描二维码直接安装</p>
    </div>

    <div class="section-divider">
      <span>HTTPS 隧道（ngrok · 一键穿透）</span>
    </div>

    <div v-if="serverRunning && !tunnelRunning" style="display: flex; gap: 12px">
      <button class="btn btn-primary" @click="handleStartTunnel">
        开启 HTTPS 隧道
      </button>
    </div>

    <div v-if="serverRunning && tunnelRunning" style="display: flex; gap: 12px">
      <button class="btn btn-primary btn-danger" @click="handleStopTunnel">
        关闭隧道
      </button>
    </div>

    <p v-if="serverRunning && !tunnelRunning" style="font-size: 12px; color: #888; margin-top: 8px">
      通过 ngrok 创建 HTTPS 公网地址，IPA 直接从本机传输，无需上传
    </p>

    <div v-if="tunnelRunning" class="ota-server-info" style="margin-top: 20px">
      <h3>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; vertical-align: -4px;"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
        HTTPS 隧道已建立
      </h3>
      <p style="font-size: 13px; color: #888; margin-top: 8px">IPA 通过 HTTPS 直接从你本机传输到 iPhone，全程零上传</p>

      <div class="qr-container">
        <img :src="tunnelQrUrl" alt="HTTPS OTA QR Code" />
      </div>

      <p style="font-size: 13px; color: #888; margin-bottom: 8px">用 iPhone 相机扫描二维码直接安装 (已跳过警告页)</p>
    </div>

    <div class="ota-tips">
      <strong>注意事项：</strong><br />
      1. iOS 7.1+ 要求 OTA 安装使用 HTTPS 连接，本地 HTTP 可能被阻止。<br />
      2. 企业版证书签名的 IPA 可以直接安装。<br />
      3. 开发版/Ad-Hoc 证书签名的 IPA 需要在描述文件中注册设备的 UDID。<br />
      4. 如果安装失败，请到 iPhone 的「设置 → 通用 → VPN与设备管理」中信任证书。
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

.file-input-row {
  display: flex;
  gap: 12px;
  align-items: center;
}

.file-input-row input[type="text"] {
  flex: 1;
  padding: 12px 16px;
  border: 1px solid #333;
  border-radius: 8px;
  font-size: 14px;
  background: #1e1e1e;
  color: #fff;
  outline: none;
  transition: border-color 0.2s;
}

.file-input-row input:focus {
  border-color: #00c9a7;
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

.btn-browse {
  background: #2a2a2a;
  color: #b3b3b3;
  border: 1px solid #333;
}

.btn-browse:hover {
  background: #333;
  color: #fff;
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

.btn-danger {
  background: rgba(255, 94, 87, 0.1);
  color: #ff5e57;
  border: 1px solid rgba(255, 94, 87, 0.3);
}

.btn-danger:hover {
  background: #ff5e57;
  color: #fff;
}

.ota-server-info {
  background: #1a1a1a;
  border: 1px solid #00c9a7;
  border-radius: 12px;
  padding: 24px;
  text-align: center;
  margin-top: 24px;
}

.ota-server-info h3 {
  color: #00c9a7;
  margin-bottom: 12px;
  font-size: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.qr-container {
  background: #1e1e1e;
  padding: 16px;
  border-radius: 12px;
  margin: 20px auto;
  display: inline-block;
}

.qr-container img {
  width: 160px;
  height: 160px;
  display: block;
}

.ota-tips {
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 8px;
  padding: 16px;
  font-size: 13px;
  color: #888;
  line-height: 1.6;
  margin-top: 24px;
}

.ota-tips strong {
  color: #00c9a7;
}

.error-box {
  background: rgba(255, 94, 87, 0.1);
  color: #ff5e57;
  border-color: rgba(255, 94, 87, 0.3);
}

.section-divider {
  display: flex;
  align-items: center;
  margin: 32px 0 20px;
  color: #666;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
}

.section-divider::before,
.section-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: #333;
}

.section-divider span {
  padding: 0 16px;
}
</style>
