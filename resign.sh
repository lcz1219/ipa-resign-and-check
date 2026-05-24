#!/bin/bash
set -euo pipefail

# ========================== 配置区域（请根据实际情况修改）==========================
# 未签名的IPA文件路径
INPUT_IPA="/Users/linlinchengzhong/freemix/admin/freemix/output/App.ipa"
# P12证书文件路径
P12_CERT="/Users/linlinchengzhong/Desktop/cert.p12"
# P12证书的密码（如果没有密码，留空）
P12_PASSWORD="1"
# 描述文件路径
MOBILEPROVISION="/Users/linlinchengzhong/Desktop/embed.mobileprovision"
# 输出的重签名IPA路径
OUTPUT_IPA="/Users/linlinchengzhong/freemix/admin/freemix/output/FreemixApp.ipa"
# ================================================================================

# 颜色输出（可选，用于提示）
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log() { echo -e "${GREEN}[$(date +'%T')]${NC} $1"; }
warn() { echo -e "${YELLOW}[$(date +'%T')] 警告${NC}: $1"; }
error() { echo -e "${RED}[$(date +'%T')] 错误${NC}: $1"; exit 1; }

# 1. 准备工作：检查文件是否存在
log "开始检查输入文件..."
for file in "$INPUT_IPA" "$P12_CERT" "$MOBILEPROVISION"; do
    if [ ! -f "$file" ]; then
        error "找不到文件: $file"
    fi
done

# 2. 创建临时工作目录
WORK_DIR=$(mktemp -d)
log "创建临时目录: $WORK_DIR"

# 确保退出时清理临时文件
cleanup() {
    log "清理临时文件..."
    rm -rf "$WORK_DIR"
}
trap cleanup EXIT

# 3. 解压IPA
log "解压IPA..."
unzip -q "$INPUT_IPA" -d "$WORK_DIR" || error "解压IPA失败"

# 自动查找 .app 包
APP_PATH=$(find "$WORK_DIR/Payload" -maxdepth 1 -name "*.app" -type d | head -1)
if [ -z "$APP_PATH" ]; then
    error "在 IPA 中找不到 .app 文件，请检查 Payload 目录结构"
fi
APP_NAME=$(basename "$APP_PATH" .app)
log "检测到应用: $APP_NAME"

# 4. 替换描述文件
log "嵌入描述文件..."
cp "$MOBILEPROVISION" "$APP_PATH/embedded.mobileprovision" || error "复制描述文件失败"

# 5. 提取权限文件 (entitlements.plist)
log "提取权限文件..."
security cms -D -i "$APP_PATH/embedded.mobileprovision" > "$WORK_DIR/profile.plist" 2>/dev/null || error "解码描述文件失败"
/usr/libexec/PlistBuddy -x -c 'Print :Entitlements' "$WORK_DIR/profile.plist" > "$WORK_DIR/entitlements.plist" 2>/dev/null
if [ $? -ne 0 ] || [ ! -s "$WORK_DIR/entitlements.plist" ]; then
    warn "直接从描述文件提取权限失败，尝试生成基本权限文件..."
    # 一些描述文件可能没有 Entitlements 字段，可以手动生成一个最小的
    cat > "$WORK_DIR/entitlements.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>application-identifier</key>
    <string>$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:application-identifier' "$WORK_DIR/profile.plist" 2>/dev/null || echo "")</string>
    <key>get-task-allow</key>
    <false/>
</dict>
</plist>
EOF
    log "已生成基本权限文件（可能缺少部分权限，请注意）"
fi

# 6. 导入P12证书并获取签名身份
log "导入P12证书..."
if [ -n "$P12_PASSWORD" ]; then
    security import "$P12_CERT" -k "$HOME/Library/Keychains/login.keychain-db" -P "$P12_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security 2>/dev/null || error "导入P12失败，请检查密码是否正确"
else
    security import "$P12_CERT" -k "$HOME/Library/Keychains/login.keychain-db" -P "" -T /usr/bin/codesign -T /usr/bin/security 2>/dev/null || error "导入P12失败"
fi

# 从P12文件名或描述文件中推断证书名称，这里用security查找分发证书
IDENTITY=$(security find-identity -v -p codesigning "$HOME/Library/Keychains/login.keychain-db" | grep "iPhone Distribution" | head -1 | awk -F'"' '{print $2}')
if [ -z "$IDENTITY" ]; then
    # 如果找不到分发证书，尝试寻找开发证书（当使用开发证书测试时）
    IDENTITY=$(security find-identity -v -p codesigning "$HOME/Library/Keychains/login.keychain-db" | grep "iPhone Developer" | head -1 | awk -F'"' '{print $2}')
    if [ -z "$IDENTITY" ]; then
        error "找不到有效的签名身份，请确认P12证书包含私钥且已正确导入"
    fi
fi
log "签名身份: $IDENTITY"

# 7. 签名嵌套包：Frameworks 和 PlugIns
log "开始签名嵌套包..."
for component in "Frameworks" "PlugIns"; do
    COMPONENT_DIR="$APP_PATH/$component"
    if [ -d "$COMPONENT_DIR" ]; then
        log "正在签名 $component ..."
        if [ "$component" = "Frameworks" ]; then
            find "$COMPONENT_DIR" -name "*.framework" -o -name "*.dylib" -type f 2>/dev/null | while read -r file; do
                log "  签名: $(basename "$file")"
                codesign -f -s "$IDENTITY" "$file" 2>&1 | sed 's/^/    /' || warn "签名 $file 失败"
            done
        elif [ "$component" = "PlugIns" ]; then
            find "$COMPONENT_DIR" -name "*.appex" -type d | while read -r file; do
                log "  签名: $(basename "$file")"
                codesign -f -s "$IDENTITY" "$file" 2>&1 | sed 's/^/    /' || warn "签名 $file 失败"
            done
        fi
    fi
done

# 8. 签名主应用包
log "签名主应用..."
codesign -f -s "$IDENTITY" --entitlements "$WORK_DIR/entitlements.plist" "$APP_PATH" 2>&1 | sed 's/^/    /' || error "签名主应用失败"

# 9. 验证签名
log "验证签名..."
VERIFY_OUTPUT=$(codesign --verify --verbose=2 "$APP_PATH" 2>&1)
if [[ "$VERIFY_OUTPUT" == *"valid on disk"* ]] && [[ "$VERIFY_OUTPUT" == *"satisfies its Designated Requirement"* ]]; then
    log "签名验证成功！"
else
    error "签名验证失败，输出: $VERIFY_OUTPUT"
fi

# 10. 重新打包为IPA
log "重新打包IPA..."
cd "$WORK_DIR"
zip -qr "$OUTPUT_IPA" Payload/ || error "打包IPA失败"
log "重签名成功！输出文件: $OUTPUT_IPA"

# 11. 清理导入的证书（可选，建议保留，也可以注释掉）
# 如果不想在钥匙串里残留证书，可以手动删除，这里省略

# cleanup函数会自动删除临时目录