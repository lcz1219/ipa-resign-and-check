#!/bin/bash
set -euo pipefail

# ========================== 验签脚本 ==========================
# 对 resign.sh 输出的 IPA 进行全面签名验证
# 用法: ./checkResign.sh [IPA路径]
#       不传参数则使用 resign.sh 中的 OUTPUT_IPA 默认路径
# ==============================================================

# ---------- 配置 ----------
# 默认读取 resign.sh 中输出的 IPA（与 resign.sh 保持一致）
OUTPUT_IPA="${1:-/Users/linlinchengzhong/freemix/admin/freemix/output/FreemixApp.ipa}"

# 颜色
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

divider() { echo -e "\n${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}\n"; }
title() { echo -e "${BOLD}${GREEN}▶ $1${NC}"; }
warn() { echo -e "${YELLOW}⚠  $1${NC}"; }
error() { echo -e "${RED}✗ $1${NC}"; }
ok() { echo -e "${GREEN}✓ $1${NC}"; }
info() { echo -e "  ${CYAN}$1${NC}"; }

# ====================== 1. 前置检查与解压 ======================
divider
echo -e "${BOLD}${GREEN}🔍 iOS IPA 签名全面验证报告${NC}"
divider

# 检查 IPA 是否存在
if [ ! -f "$OUTPUT_IPA" ]; then
    error "找不到 IPA 文件: $OUTPUT_IPA"
    error "用法: $0 [IPA路径]"
    exit 1
fi
ok "找到 IPA: $OUTPUT_IPA"

# 文件大小
IPA_SIZE=$(du -h "$OUTPUT_IPA" | awk '{print $1}')
info "文件大小: $IPA_SIZE"

# 创建临时目录
WORK_DIR=$(mktemp -d)
cleanup() { rm -rf "$WORK_DIR"; }
trap cleanup EXIT

# 解压 IPA（IPA 本质就是 zip 包，内含 Payload/xxx.app/）
unzip -q "$OUTPUT_IPA" -d "$WORK_DIR" || { error "解压 IPA 失败，文件可能已损坏"; exit 1; }

# 定位 .app 包
APP_PATH=$(find "$WORK_DIR/Payload" -maxdepth 1 -name "*.app" -type d | head -1)
if [ -z "$APP_PATH" ]; then
    error "IPA 中找不到 .app 包，Payload 结构异常"
    exit 1
fi
APP_NAME=$(basename "$APP_PATH" .app)
ok "解压成功，应用名: $APP_NAME"
info "App 路径: $APP_PATH"


# ====================== 2. 签名验证（最核心） ======================
divider
title "核心签名验证（codesign --verify）"
divider

# --verify: 验证签名完整性
# --verbose=4: 最详细的输出级别，包括证书链、权限、时间戳等
echo ""

# 2a. 主 App 深度验证
echo -e "${BOLD}▶ 主应用 ($APP_NAME.app) 深度验证:${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
VERIFY_OUTPUT=$(codesign --verify --verbose=4 "$APP_PATH" 2>&1)
echo "$VERIFY_OUTPUT"

# 判断验证结果
if echo "$VERIFY_OUTPUT" | grep -q "valid on disk"; then
    ok "主应用签名验证: 通过 (valid on disk)"
else
    error "主应用签名验证: 失败！"
fi
if echo "$VERIFY_OUTPUT" | grep -q "satisfies its Designated Requirement"; then
    ok "指定要求验证: 通过 (satisfies its Designated Requirement)"
else
    error "指定要求验证: 失败！"
fi


# ====================== 3. 签名详细信息 ======================
divider
title "签名详细信息（codesign -dvvv）"
divider

# -d: --display 显示签名信息
# -vvv: 最详细的输出
echo -e "${BOLD}▶ 主应用签名元数据:${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
codesign -dvvv "$APP_PATH" 2>&1

divider
title "签名信息逐字段解析"
divider

# 3a. 签名身份（谁签的）
echo -e "${BOLD}▶ 签名身份（证书名称）:${NC}"
codesign -dvvv "$APP_PATH" 2>&1 | grep -E "^Authority|^TeamIdentifier" || echo "  (未找到)"

# 3b. 时间戳
echo ""
echo -e "${BOLD}▶ 签名时间戳:${NC}"
codesign -dvvv "$APP_PATH" 2>&1 | grep -E "Signed Time|Timestamp" || echo "  (未找到/未启用时间戳)"

# 3c. 签名标志
echo ""
echo -e "${BOLD}▶ 签名标志（Flags）:${NC}"
codesign -dvvv "$APP_PATH" 2>&1 | grep -E "^Flags|^Sealed Resources" || echo "  (未找到)"

# 3d. 内部要求
echo ""
echo -e "${BOLD}▶ 内部签名要求（Designated Requirement）:${NC}"
codesign -d -r- "$APP_PATH" 2>&1

# 3e. 权限文件
echo ""
echo -e "${BOLD}▶ 嵌入的权限（Entitlements）:${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
codesign -d --entitlements - "$APP_PATH" 2>&1 | grep -v "^Executable"

# 3f. 区分 Ad-hoc 签名 vs 证书签名
echo ""
echo -e "${BOLD}▶ 签名类型判断:${NC}"
ADHOC_CHECK=$(codesign -dvvv "$APP_PATH" 2>&1 | grep -c "adhoc" || true)
if [ "$ADHOC_CHECK" -gt 0 ]; then
    warn "检测到 Ad-hoc 签名（本地自动签名，无法分发到其他设备）"
else
    ok "证书签名（可用于分发）"
fi


# ====================== 4. 证书链分析 ======================
divider
title "证书链分析"
divider

# 提取证书文件到当前目录
CERT_DIR="$WORK_DIR/certs"
mkdir -p "$CERT_DIR"
cd "$CERT_DIR"

# --extract-certificates: 从签名中提取证书链
# codesign0 = 叶子证书（你的开发者/分发证书）
# codesign1 = 中间 CA
# codesign2 = Apple 根 CA
codesign -d --extract-certificates "$APP_PATH" 2>/dev/null

CERT_COUNT=$(find . -name "codesign*" 2>/dev/null | wc -l | tr -d ' ')
info "提取到 $CERT_COUNT 个证书 (codesign0/1/2...)"

# 遍历每个证书，显示详细信息
for cert_file in codesign0 codesign1 codesign2 codesign3 codesign4; do
    if [ -f "$cert_file" ]; then
        echo ""
        echo -e "${BOLD}── ${cert_file} ───────────────────────────────${NC}"
        
        # 显示证书主题（谁签发的给谁）
        echo -e "${CYAN}主题 (Subject):${NC}"
        openssl x509 -inform der -in "$cert_file" -subject -noout 2>/dev/null | sed 's/^/  /'
        
        # 显示签发者
        echo -e "${CYAN}签发者 (Issuer):${NC}"
        openssl x509 -inform der -in "$cert_file" -issuer -noout 2>/dev/null | sed 's/^/  /'
        
        # 有效期
        echo -e "${CYAN}有效期:${NC}"
        START=$(openssl x509 -inform der -in "$cert_file" -startdate -noout 2>/dev/null | cut -d= -f2)
        END=$(openssl x509 -inform der -in "$cert_file" -enddate -noout 2>/dev/null | cut -d= -f2)
        echo "  开始: $START"
        
        # 检查是否过期
        END_EPOCH=$(date -j -f "%b %d %T %Y %Z" "$END" +%s 2>/dev/null || date -j -f "%b %d %H:%M:%S %Y %Z" "$END" +%s 2>/dev/null || echo "0")
        NOW_EPOCH=$(date +%s)
        if [ "$END_EPOCH" != "0" ] && [ "$END_EPOCH" -lt "$NOW_EPOCH" ]; then
            error "  到期时间: $END ❌ 已过期！"
        else
            ok "  到期时间: $END ✅ 有效"
        fi
        
        # 序列号
        echo -e "${CYAN}序列号:${NC}"
        openssl x509 -inform der -in "$cert_file" -serial -noout 2>/dev/null | sed 's/^/  /'
    fi
done
cd - > /dev/null


# ====================== 5. 描述文件分析 ======================
divider
title "描述文件（mobileprovision）分析"
divider

EMBEDDED_PROFILE="$APP_PATH/embedded.mobileprovision"

if [ -f "$EMBEDDED_PROFILE" ]; then
    ok "找到嵌入描述文件"
    
    # 解码描述文件到临时 plist
    security cms -D -i "$EMBEDDED_PROFILE" > "$WORK_DIR/profile.plist" 2>/dev/null
    
    # 5a. 基本信息
    echo ""
    echo -e "${BOLD}▶ 描述文件基本信息:${NC}"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    
    # 名称
    NAME=$(/usr/libexec/PlistBuddy -c "Print :Name" "$WORK_DIR/profile.plist" 2>/dev/null || echo "未知")
    echo "  名称 (Name):           $NAME"
    
    # Team 名称
    TEAM=$(/usr/libexec/PlistBuddy -c "Print :TeamName" "$WORK_DIR/profile.plist" 2>/dev/null || echo "未知")
    echo "  团队 (TeamName):       $TEAM"
    
    # Team ID
    TEAM_ID=$(/usr/libexec/PlistBuddy -c "Print :TeamIdentifier:0" "$WORK_DIR/profile.plist" 2>/dev/null || echo "未知")
    echo "  Team ID:               $TEAM_ID"
    
    # App ID
    APP_ID=$(/usr/libexec/PlistBuddy -c "Print :Entitlements:application-identifier" "$WORK_DIR/profile.plist" 2>/dev/null || echo "未知")
    echo "  App ID:                $APP_ID"
    
    # 描述文件 UUID
    UUID=$(/usr/libexec/PlistBuddy -c "Print :UUID" "$WORK_DIR/profile.plist" 2>/dev/null || echo "未知")
    echo "  UUID:                  $UUID"
    
    # 5b. 有效期
    echo ""
    echo -e "${BOLD}▶ 描述文件有效期:${NC}"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    EXPIRATION=$(/usr/libexec/PlistBuddy -c "Print :ExpirationDate" "$WORK_DIR/profile.plist" 2>/dev/null || echo "未知")
    CREATION=$(/usr/libexec/PlistBuddy -c "Print :CreationDate" "$WORK_DIR/profile.plist" 2>/dev/null || echo "未知")
    echo "  创建时间: $CREATION"
    
    # 检查是否过期
    EXP_EPOCH=$(date -j -f "%a %b %d %T %Z %Y" "$EXPIRATION" +%s 2>/dev/null || echo "0")
    NOW_EPOCH=$(date +%s)
    if [ "$EXP_EPOCH" != "0" ] && [ "$EXP_EPOCH" -lt "$NOW_EPOCH" ]; then
        error "  到期时间: $EXPIRATION ❌ 已过期！"
    else
        ok "  到期时间: $EXPIRATION ✅ 有效"
    fi
    
    # 5c. 描述文件类型
    echo ""
    echo -e "${BOLD}▶ 描述文件类型:${NC}"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    PROFILE_TYPE="未知"
    
    if /usr/libexec/PlistBuddy -c "Print :ProvisionsAllDevices" "$WORK_DIR/profile.plist" &>/dev/null; then
        PROFILE_TYPE="企业版 (In-House / Enterprise) - 不限设备数"
        ok "类型: $PROFILE_TYPE"
    elif /usr/libexec/PlistBuddy -c "Print :ProvisionedDevices" "$WORK_DIR/profile.plist" &>/dev/null; then
        PROFILE_TYPE="开发者版 (Ad-Hoc / Development)"
        DEVICE_COUNT=$(/usr/libexec/PlistBuddy -c "Print :ProvisionedDevices" "$WORK_DIR/profile.plist" 2>/dev/null | grep -c "dict" || echo "0")
        echo "  类型: $PROFILE_TYPE"
        echo "  授权设备数: $DEVICE_COUNT 台"
        
        # 列出设备 UDID
        echo ""
        echo -e "${BOLD}▶ 授权设备 UDID 列表:${NC}"
        echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
        /usr/libexec/PlistBuddy -c "Print :ProvisionedDevices" "$WORK_DIR/profile.plist" 2>/dev/null
    else
        PROFILE_TYPE="App Store 版 (Distribution)"
        echo "  类型: $PROFILE_TYPE"
    fi
    
    # 5d. 权限对比
    echo ""
    echo -e "${BOLD}▶ 描述文件中的完整权限 (Entitlements):${NC}"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    /usr/libexec/PlistBuddy -x -c "Print :Entitlements" "$WORK_DIR/profile.plist" 2>/dev/null || warn "无法读取 Entitlements"
    
    # 5e. 证书列表
    echo ""
    echo -e "${BOLD}▶ 描述文件中关联的开发者证书:${NC}"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    CERT_COUNT=$(/usr/libexec/PlistBuddy -c "Print :DeveloperCertificates" "$WORK_DIR/profile.plist" 2>/dev/null | grep -c "data" || echo "0")
    echo "  关联证书数: $CERT_COUNT 个"
else
    error "App 中没有嵌入描述文件 (embedded.mobileprovision)！签名可能不完整。"
fi


# ====================== 6. 嵌套组件签名检查 ======================
divider
title "嵌套组件签名检查"
divider

# 6a. Frameworks
echo -e "${BOLD}▶ Frameworks:${NC}"
if [ -d "$APP_PATH/Frameworks" ]; then
    FRAMEWORK_COUNT=$(find "$APP_PATH/Frameworks" -name "*.framework" -o -name "*.dylib" 2>/dev/null | wc -l | tr -d ' ')
    echo "  数量: $FRAMEWORK_COUNT"
    
    find "$APP_PATH/Frameworks" -name "*.framework" -type d 2>/dev/null | while read framework; do
        FW_NAME=$(basename "$framework")
        # 检查该 framework 是否有签名
        if codesign -dvvv "$framework" &>/dev/null 2>&1; then
            FW_ID=$(codesign -dvvv "$framework" 2>&1 | grep "^Authority" | head -1 | sed 's/Authority=//')
            echo "  ✓ $FW_NAME — 已签名 ($FW_ID)"
        else
            echo "  ✗ $FW_NAME — 未签名或签名损坏"
        fi
    done
    
    find "$APP_PATH/Frameworks" -name "*.dylib" -type f 2>/dev/null | while read dylib; do
        DYLIB_NAME=$(basename "$dylib")
        if codesign -dvvv "$dylib" &>/dev/null 2>&1; then
            echo "  ✓ $DYLIB_NAME — 已签名"
        else
            echo "  ✗ $DYLIB_NAME — 未签名"
        fi
    done
else
    info "  (无 Frameworks 目录)"
fi

# 6b. PlugIns
echo ""
echo -e "${BOLD}▶ PlugIns（应用扩展）:${NC}"
if [ -d "$APP_PATH/PlugIns" ]; then
    PLUGIN_COUNT=$(find "$APP_PATH/PlugIns" -name "*.appex" -type d 2>/dev/null | wc -l | tr -d ' ')
    echo "  数量: $PLUGIN_COUNT"
    
    find "$APP_PATH/PlugIns" -name "*.appex" -type d 2>/dev/null | while read appex; do
        APPEX_NAME=$(basename "$appex")
        if codesign -dvvv "$appex" &>/dev/null 2>&1; then
            APPEX_ID=$(codesign -dvvv "$appex" 2>&1 | grep "^Authority" | head -1 | sed 's/Authority=//')
            echo "  ✓ $APPEX_NAME — 已签名 ($APPEX_ID)"
        else
            echo "  ✗ $APPEX_NAME — 未签名"
        fi
    done
else
    info "  (无 PlugIns 目录)"
fi


# ====================== 7. 签名一致性检查 ======================
divider
title "签名一致性检查"
divider

# 获取主 App 签名身份
MAIN_IDENTITY=$(codesign -dvvv "$APP_PATH" 2>&1 | grep "^Authority" | head -1 | sed 's/Authority=//')

# 检查所有嵌套组件是否使用相同证书签名
echo "▶ 交叉验证（所有组件应使用相同证书）:"
echo "  主 App 签名: $MAIN_IDENTITY"

MISMATCH=0
if [ -d "$APP_PATH/Frameworks" ]; then
    find "$APP_PATH/Frameworks" -name "*.framework" -type d 2>/dev/null | while read framework; do
        FW_ID=$(codesign -dvvv "$framework" 2>&1 | grep "^Authority" | head -1 | sed 's/Authority=//')
        if [ "$FW_ID" != "$MAIN_IDENTITY" ] && [ -n "$FW_ID" ]; then
            warn "签名不一致: $(basename "$framework") 使用 $FW_ID"
        fi
    done
fi
if [ -d "$APP_PATH/PlugIns" ]; then
    find "$APP_PATH/PlugIns" -name "*.appex" -type d 2>/dev/null | while read appex; do
        APPEX_ID=$(codesign -dvvv "$appex" 2>&1 | grep "^Authority" | head -1 | sed 's/Authority=//')
        if [ "$APPEX_ID" != "$MAIN_IDENTITY" ] && [ -n "$APPEX_ID" ]; then
            warn "签名不一致: $(basename "$appex") 使用 $APPEX_ID"
        fi
    done
fi


# ====================== 8. Info.plist 关键字段 ======================
divider
title "App 基本信息 (Info.plist)"
divider

echo -e "${BOLD}▶ 关键字段:${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Bundle ID
BUNDLE_ID=$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$APP_PATH/Info.plist" 2>/dev/null || echo "未知")
echo "  Bundle ID:            $BUNDLE_ID"

# App 版本
APP_VERSION=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$APP_PATH/Info.plist" 2>/dev/null || echo "未知")
echo "  版本号:               $APP_VERSION"

# Build 号
BUILD_NUM=$(/usr/libexec/PlistBuddy -c "Print :CFBundleVersion" "$APP_PATH/Info.plist" 2>/dev/null || echo "未知")
echo "  Build 号:             $BUILD_NUM"

# 最低系统版本
MIN_OS=$(/usr/libexec/PlistBuddy -c "Print :MinimumOSVersion" "$APP_PATH/Info.plist" 2>/dev/null || echo "未知")
echo "  最低 iOS 版本:        $MIN_OS"

# 显示名称
DISPLAY_NAME=$(/usr/libexec/PlistBuddy -c "Print :CFBundleDisplayName" "$APP_PATH/Info.plist" 2>/dev/null || echo "未知")
echo "  显示名称:             $DISPLAY_NAME"

# 支持的平台
echo ""
echo "  支持的设备:"
DEVICE_FAMILY=$(/usr/libexec/PlistBuddy -c "Print :UIDeviceFamily" "$APP_PATH/Info.plist" 2>/dev/null || echo "未知")
if echo "$DEVICE_FAMILY" | grep -q "1"; then echo "  ✓ iPhone"; fi
if echo "$DEVICE_FAMILY" | grep -q "2"; then echo "  ✓ iPad"; fi


# ====================== 9. 签名验证总结 ======================
divider
echo -e "${BOLD}${GREEN}══════════════════ 验签总结 ══════════════════${NC}"
divider

PASS=0
FAIL=0

# 最终判定
FINAL_VERIFY=$(codesign --verify --verbose=2 "$APP_PATH" 2>&1 || true)
if echo "$FINAL_VERIFY" | grep -q "valid on disk"; then
    ok "✓ 签名完整性: 通过"
    ((PASS++)) || true
else
    error "✗ 签名完整性: 失败"
    ((FAIL++)) || true
fi

if echo "$FINAL_VERIFY" | grep -q "satisfies its Designated Requirement"; then
    ok "✓ 指定要求: 通过"
else
    error "✗ 指定要求: 失败"
    ((FAIL++)) || true
fi

if [ -f "$EMBEDDED_PROFILE" ]; then
    ok "✓ 描述文件: 已嵌入"
else
    error "✗ 描述文件: 缺失"
    ((FAIL++)) || true
fi

if [ "$PROFILE_TYPE" != "未知" ]; then
    ok "✓ 描述文件类型: $PROFILE_TYPE"
else
    warn "⚠ 描述文件类型: 无法识别"
fi

echo ""
echo -e "${BOLD}证书链:${NC}"
AUTH_COUNT=$(codesign -dvvv "$APP_PATH" 2>&1 | grep -c "^Authority" || echo "0")
echo "  证书链深度: $AUTH_COUNT 级"

echo ""
echo -e "${BOLD}IPA 输出路径:${NC}"
echo "  $OUTPUT_IPA"
echo ""
echo -e "${GREEN}${BOLD}✅ 验签完成！${NC}"
echo ""
echo "──────────────────────────────────────────────────────"
echo "  如果 App 安装后仍然闪退，可能原因："
echo "  1. 证书过期 → 看上面证书有效期"
echo "  2. 描述文件过期 → 看上面描述文件有效期"
echo "  3. 设备 UDID 不在描述文件中 → 看上面设备列表"
echo "  4. 权限不匹配 → 对比 resign 时用的 entitlements"
echo "  5. 非企业版证书有设备数限制"
echo "──────────────────────────────────────────────────────"

# 清理
cd /
