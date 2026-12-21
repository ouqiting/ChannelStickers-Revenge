import { logger } from "@vendetta";
import { findByProps, findByStoreName } from "@vendetta/metro";
import { showToast } from "@vendetta/ui/toasts";

import {
    buildMediaProxyUrl,
    type CachedStickerFile,
    downloadStickerToCache,
    getImageExtension,
    getImageMimeType,
    sanitizeFileName,
    writeDebugDump
} from "./file";
import {
    type ChannelStickerItem,
    getStickerSize,
    isAttachmentUrlExpired,
    refreshStickerUrl
} from "./store";

const UploadManager = findByProps("addFiles", "clearAll") ?? findByProps("addFile", "clearAll");
const UploadAttachmentStore = findByStoreName("UploadAttachmentStore");
const SelectedChannelStore = findByStoreName("SelectedChannelStore");
const ExpressionPickerStore = findByProps("closeExpressionPicker");

function closePickerIfOpen() {
    try {
        ExpressionPickerStore?.closeExpressionPicker?.();
    } catch { }
}

export async function insertStickerIntoChatbox(sticker: ChannelStickerItem, channelId?: string): Promise<void> {
    const targetChannelId = channelId ?? SelectedChannelStore?.getChannelId?.();
    if (!targetChannelId) {
        showToast("无法获取当前聊天频道");
        return;
    }

    if (!UploadManager?.addFiles && !UploadManager?.addFile) {
        showToast("无法找到上传管理器，请检查 Discord 版本兼容性");
        return;
    }

    closePickerIfOpen();

    try {
        let baseUrl = sticker.url;
        if (isAttachmentUrlExpired(baseUrl)) {
            baseUrl = await refreshStickerUrl(sticker);
        }

        const targetSize = getStickerSize();
        const isResizedStatic = !sticker.isAnimated && targetSize > 0;
        const { url: downloadUrl, width, height } = buildMediaProxyUrl(
            baseUrl,
            targetSize,
            sticker.isAnimated,
            sticker.width,
            sticker.height
        );

        const ext = isResizedStatic ? "png" : getImageExtension(sticker.contentType, sticker.filename, sticker.isAnimated);
        const mimeType = isResizedStatic ? "image/png" : getImageMimeType(sticker.contentType, ext, sticker.isAnimated);
        const safeName = `${sanitizeFileName(sticker.name)}.${ext}`;

        let cachedFile: CachedStickerFile | null = null;
        try {
            cachedFile = await downloadStickerToCache(sticker.id, downloadUrl, ext, sticker.isAnimated ? 0 : targetSize);
        } catch {
            // Retry once after refreshing attachment URL signature
            const refreshed = await refreshStickerUrl(sticker);
            const retryInfo = buildMediaProxyUrl(refreshed, targetSize, sticker.isAnimated, sticker.width, sticker.height);
            cachedFile = await downloadStickerToCache(sticker.id, retryInfo.url, ext, sticker.isAnimated ? 0 : targetSize);
        }

        if (!cachedFile?.uri) {
            showToast(`贴纸 "${sticker.name}" 下载失败，请尝试重新同步`);
            return;
        }

        const uploadId = `${sticker.id}_${Date.now()}`;
        const filePayload = {
            platform: 0,
            id: uploadId,
            uri: cachedFile.uri,
            originalUri: cachedFile.uri,
            filename: safeName,
            mimeType,
            origin: 0,
            isImage: true,
            classification: "image",
            fileSize: cachedFile.size,
            width,
            height
        };

        if (typeof UploadManager.addFiles === "function") {
            UploadManager.addFiles({
                files: [filePayload],
                channelId: targetChannelId,
                draftType: 0
            });
        } else {
            UploadManager.addFile({
                file: filePayload,
                channelId: targetChannelId,
                draftType: 0
            });
        }

        // Capture upload error details if CloudUpload fails on mobile
        setTimeout(() => {
            try {
                const uploads: any[] = UploadAttachmentStore?.getUploads?.(targetChannelId, 0) ?? [];
                const u = uploads.find(item => item?.id === uploadId) ?? uploads[uploads.length - 1];
                if (!u) return;
                const dumpErr = (err: any) => {
                    writeDebugDump("upload_err.json", {
                        uploadId,
                        status: u.status,
                        currentSize: u.currentSize,
                        filename: u.filename,
                        mimeType: u.mimeType,
                        uri: u.item?.uri,
                        error: err ? (err.message ?? String(err)) : u.error ? String(u.error) : null
                    });
                };
                if (u.status === "ERROR" || u.error) {
                    dumpErr(u.error);
                } else if (typeof u.on === "function") {
                    u.on("error", dumpErr);
                }
            } catch { }
        }, 50);
    } catch (err) {
        logger.error("[ChannelStickers] Failed to insert sticker into chatbox", err);
        showToast("放入贴纸失败，请重试或重新同步");
    }
}
