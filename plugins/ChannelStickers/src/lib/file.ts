import { logger } from "@vendetta";
import { findByProps } from "@vendetta/metro";

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const CACHE_SUBDIR = "channel-stickers";

interface NativeFileModule {
    writeFile(storageDir: string, path: string, data: string, encoding: string): Promise<string>;
    fileExists?(path: string): Promise<boolean>;
    clearFolder?(storageDir: string, path: string): Promise<boolean>;
    removeFile?(storageDir: string, path: string): Promise<boolean>;
    CacheDirPath?: string;
    getConstants?(): { CacheDirPath?: string; DocumentsDirPath?: string; };
}

function getFileModule(): NativeFileModule | undefined {
    const g = globalThis as any;
    return (
        g.nativeModuleProxy?.RTNFileManager
        ?? g.nativeModuleProxy?.DCDFileManager
        ?? g.nativeModuleProxy?.FileModule
        ?? g.__turboModuleProxy?.("NativeFileModule")
        ?? findByProps("writeFile", "readFile")
    );
}

function getCacheDirPath(mod: NativeFileModule): string | undefined {
    return mod.CacheDirPath ?? mod.getConstants?.()?.CacheDirPath;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    const len = bytes.length;
    let out = "";

    for (let i = 0; i < len; i += 3) {
        const b0 = bytes[i]!;
        const b1 = i + 1 < len ? bytes[i + 1]! : 0;
        const b2 = i + 2 < len ? bytes[i + 2]! : 0;

        out += BASE64_CHARS[b0 >> 2];
        out += BASE64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
        out += i + 1 < len ? BASE64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : "=";
        out += i + 2 < len ? BASE64_CHARS[b2 & 63] : "=";
    }

    return out;
}

export function sanitizeFileName(name: string): string {
    const cleaned = name.replace(/[\\/:*?"<>|\r\n]+/g, "_").trim();
    return cleaned.slice(0, 64) || "sticker";
}

export function getImageExtension(contentType: string, filename: string, isAnimated: boolean): string {
    if (isAnimated) return "gif";
    if (contentType === "image/webp" || /\.webp$/i.test(filename)) return "webp";
    if (contentType === "image/jpeg" || /\.jpe?g$/i.test(filename)) return "jpg";
    return "png";
}

export function getImageMimeType(contentType: string, ext: string, isAnimated: boolean): string {
    if (isAnimated) return "image/gif";
    if (contentType?.startsWith("image/")) return contentType;
    if (ext === "jpg") return "image/jpeg";
    if (ext === "webp") return "image/webp";
    return "image/png";
}

export function buildMediaProxyUrl(
    rawUrl: string,
    targetSize: number,
    isAnimated: boolean,
    origWidth?: number,
    origHeight?: number
): { url: string; width?: number; height?: number; } {
    if (isAnimated || targetSize <= 0) {
        return { url: rawUrl, width: origWidth, height: origHeight };
    }

    let targetWidth = targetSize;
    let targetHeight = targetSize;

    if (origWidth && origHeight && origWidth > 0 && origHeight > 0) {
        const longest = Math.max(origWidth, origHeight);
        if (longest <= targetSize) {
            return { url: rawUrl, width: origWidth, height: origHeight };
        }
        const scale = targetSize / longest;
        targetWidth = Math.max(1, Math.round(origWidth * scale));
        targetHeight = Math.max(1, Math.round(origHeight * scale));
    }

    let proxyUrl = rawUrl.replace(/^https?:\/\/cdn\.discordapp\.com\//i, "https://media.discordapp.net/");
    const sep = proxyUrl.includes("?") ? (proxyUrl.endsWith("&") || proxyUrl.endsWith("?") ? "" : "&") : "?";
    proxyUrl = `${proxyUrl}${sep}width=${targetWidth}&height=${targetHeight}&format=png`;

    return { url: proxyUrl, width: targetWidth, height: targetHeight };
}

export interface CachedStickerFile {
    uri: string;
    size?: number;
}

export async function downloadStickerToCache(
    stickerId: string,
    url: string,
    ext: string,
    sizeTag: number
): Promise<CachedStickerFile | null> {
    const fileMod = getFileModule();
    if (!fileMod?.writeFile) {
        logger.error("[ChannelStickers] Native FileModule.writeFile is unavailable");
        return null;
    }

    const relPath = `${CACHE_SUBDIR}/${stickerId}_${sizeTag}.${ext}`;
    const cacheDir = getCacheDirPath(fileMod);

    if (cacheDir && fileMod.fileExists) {
        const fullPath = `${cacheDir.replace(/\/$/, "")}/${relPath}`;
        try {
            if (await fileMod.fileExists(fullPath)) {
                const uri = fullPath.startsWith("file://") ? fullPath : `file://${fullPath}`;
                let size: number | undefined;
                try {
                    const stat = await (fileMod as any).getSize?.(fullPath);
                    if (typeof stat === "number" && stat > 0) size = stat;
                } catch { }
                return { uri, size };
            }
        } catch { }
    }

    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }

    const buffer = await res.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    const writtenPath = await fileMod.writeFile("cache", relPath, base64, "base64");

    if (typeof writtenPath === "string" && writtenPath.length > 0) {
        return {
            uri: writtenPath.startsWith("file://") ? writtenPath : `file://${writtenPath}`,
            size: buffer.byteLength
        };
    }

    if (cacheDir) {
        const fallbackPath = `${cacheDir.replace(/\/$/, "")}/${relPath}`;
        return {
            uri: fallbackPath.startsWith("file://") ? fallbackPath : `file://${fallbackPath}`,
            size: buffer.byteLength
        };
    }

    return null;
}

export async function clearStickerFileCache(): Promise<void> {
    const fileMod = getFileModule();
    if (!fileMod?.clearFolder) return;
    try {
        await fileMod.clearFolder("cache", CACHE_SUBDIR);
    } catch (err) {
        logger.warn("[ChannelStickers] Failed to clear cache folder", err);
    }
}

export async function writeDebugDump(filename: string, payload: unknown): Promise<void> {
    const fileMod = getFileModule();
    if (!fileMod?.writeFile) return;
    try {
        const text = JSON.stringify(payload, null, 2);
        await fileMod.writeFile("cache", `${CACHE_SUBDIR}/${filename}`, text, "utf8");
    } catch { }
}
