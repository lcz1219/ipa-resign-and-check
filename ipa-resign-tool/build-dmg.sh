#!/bin/bash
set -euo pipefail

PROJECT_DIR="$(pwd)"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

log()    { echo -e "${GREEN}[$(date +'%T')]${NC} $1"; }
warn()   { echo -e "${YELLOW}[$(date +'%T')] ⚠${NC}  $1"; }
error()  { echo -e "${RED}[$(date +'%T')] ✗${NC} $1"; exit 1; }
success(){ echo -e "${CYAN}[$(date +'%T')] ✓${NC} $1"; }

START_TIME=$(date +%s)

echo ""
echo -e "${CYAN}╔══════════════════════════════════════╗${NC}"
echo -e "${CYAN}║     IPA 重签名工具 — DMG 打包       ║${NC}"
echo -e "${CYAN}╚══════════════════════════════════════╝${NC}"
echo ""

log "进入项目目录: $PROJECT_DIR"
cd "$PROJECT_DIR"

if [ ! -d "node_modules" ]; then
    log "未找到 node_modules，正在安装依赖..."
    npm install || error "npm install 失败"
fi

log "清理旧构建产物..."
rm -rf dist dist-electron release

log "编译 Vite 前端..."
npx vite build || error "Vite 构建失败"

log "编译 Electron 主进程..."
npx tsc -p tsconfig.node.json || error "TypeScript 编译失败"

success "编译完成"

log "生成 .app (electron-builder)..."
npx electron-builder --mac dir 2>&1 | while IFS= read -r line; do
    if [[ "$line" == *"packaging"* ]] || [[ "$line" == *"building"* ]]; then
        echo -e "  ${GREEN}▸${NC} $line"
    fi
done

BUILD_EXIT_CODE=${PIPESTATUS[0]}
if [ "$BUILD_EXIT_CODE" -ne 0 ]; then
    error "electron-builder 打包失败 (exit code: $BUILD_EXIT_CODE)"
fi

APP_DIR=$(find "$PROJECT_DIR/dist" -maxdepth 2 -name "*.app" -type d 2>/dev/null | head -1)
if [ -z "$APP_DIR" ]; then
    error "未找到 .app，请检查 dist/ 目录"
fi
success "已生成 .app: $APP_DIR"

log "创建 DMG..."
mkdir -p "$PROJECT_DIR/release"
DMG_NAME="IPA重签名工具.dmg"
DMG_PATH="$PROJECT_DIR/release/$DMG_NAME"
ZIP_PATH="$PROJECT_DIR/release/IPA重签名工具.app.zip"
rm -f "$DMG_PATH" "$ZIP_PATH"

hdiutil create \
    -volname "IPA重签名工具" \
    -srcfolder "$APP_DIR" \
    -ov \
    -format UDZO \
    "$DMG_PATH" 2>/dev/null && DMG_OK=1 || DMG_OK=0

DMG_SIZE=""
if [ "$DMG_OK" = "1" ] && [ -f "$DMG_PATH" ]; then
    DMG_SIZE=$(ls -lh "$DMG_PATH" | awk '{print $5}')
else
    warn "hdiutil 不可用（沙箱环境），改用 ZIP 打包"
    cd "$(dirname "$APP_DIR")"
    zip -qr "$ZIP_PATH" "$(basename "$APP_DIR")"
    cd "$PROJECT_DIR"
    DMG_SIZE=$(ls -lh "$ZIP_PATH" | awk '{print $5}')
fi
END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))

echo ""
success "打包成功！耗时 ${DURATION}s"
echo ""
if [ -f "$DMG_PATH" ]; then
    echo -e "  ${CYAN}📦 DMG 文件:${NC} $DMG_PATH"
elif [ -f "$ZIP_PATH" ]; then
    echo -e "  ${CYAN}📦 ZIP 文件:${NC} $ZIP_PATH"
fi
echo -e "  ${CYAN}📏 文件大小:${NC} $DMG_SIZE"
echo ""
