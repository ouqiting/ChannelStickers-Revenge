import Clipboard from "@react-native-clipboard/clipboard";
import { storage } from "@vendetta/plugin";
import { useProxy } from "@vendetta/storage";
import { Forms } from "@vendetta/ui/components";
import { showToast } from "@vendetta/ui/toasts";
import React from "react";
import { ScrollView } from "react-native";

import { DEFAULT_CATEGORY_NAME, DEFAULT_STICKER_SIZE, MEDIA_SIZES } from "@lib/constants";
import { clearStickerFileCache } from "@lib/file";
import { pluginStorage, syncChannelStickers, useSyncState } from "@lib/store";

const { FormDivider, FormInput, FormRadioRow, FormRow, FormSection } = Forms;

export function Settings() {
    useProxy(storage);
    const { isSyncing, lastError, count } = useSyncState();

    const channelId = pluginStorage.channelId ?? "";
    const categoryName = pluginStorage.categoryName ?? DEFAULT_CATEGORY_NAME;
    const stickerSize = typeof pluginStorage.stickerSize === "number" ? pluginStorage.stickerSize : DEFAULT_STICKER_SIZE;

    return (
        <ScrollView>
            <FormSection title="贴纸仓库频道">
                <FormInput
                    title="文字频道 ID"
                    placeholder="例如: 1234567890123456789"
                    value={channelId}
                    onChange={(value: string) => {
                        pluginStorage.channelId = value.trim();
                    }}
                />
                <FormDivider />
                <FormRow
                    label="从剪贴板粘贴频道 ID"
                    onPress={async () => {
                        const text = (await Clipboard.getString()).trim();
                        if (!/^\d{15,22}$/.test(text)) {
                            showToast("剪贴板内容不是有效的频道 ID");
                            return;
                        }
                        pluginStorage.channelId = text;
                        showToast("已粘贴频道 ID，开始同步...");
                        syncChannelStickers(text, false);
                    }}
                />
                <FormDivider />
                <FormInput
                    title="分类显示名称"
                    placeholder={DEFAULT_CATEGORY_NAME}
                    value={categoryName}
                    onChange={(value: string) => {
                        pluginStorage.categoryName = value;
                    }}
                />
            </FormSection>

            <FormSection title="同步与缓存">
                <FormRow
                    label={isSyncing ? "正在同步频道贴纸..." : "重新同步频道贴纸"}
                    subLabel={
                        lastError
                            ? `同步失败: ${lastError}`
                            : channelId
                                ? `当前已加载 ${count} 张贴纸`
                                : "请先填写存放贴纸的文字频道 ID"
                    }
                    disabled={!channelId || isSyncing}
                    onPress={() => {
                        if (!channelId) return;
                        syncChannelStickers(channelId, true);
                    }}
                />
                <FormDivider />
                <FormRow
                    label="清理本地图片缓存"
                    subLabel="清理下载到手机缓存目录的贴纸临时文件"
                    onPress={async () => {
                        await clearStickerFileCache();
                        showToast("已清理本地贴纸缓存");
                    }}
                />
            </FormSection>

            <FormSection title="贴纸尺寸 (Size)">
                <FormRadioRow
                    label="原图 (不缩放)"
                    selected={stickerSize === 0}
                    onPress={() => {
                        pluginStorage.stickerSize = 0;
                    }}
                />
                {MEDIA_SIZES.map(size => (
                    <FormRadioRow
                        key={size}
                        label={`${size}px`}
                        selected={stickerSize === size}
                        onPress={() => {
                            pluginStorage.stickerSize = size;
                        }}
                    />
                ))}
            </FormSection>
        </ScrollView>
    );
}
