import { logger } from "@vendetta";
import { findByProps, findByStoreName } from "@vendetta/metro";
import { storage } from "@vendetta/plugin";
import React from "react";

import { DEFAULT_CATEGORY_NAME, DEFAULT_STICKER_SIZE, STICKER_FORMAT_GIF, STICKER_FORMAT_PNG, STICKER_TYPE_GUILD } from "./constants";
import { buildMediaProxyUrl } from "./file";

const MAX_FETCH_PAGES = 10;
const PAGE_LIMIT = 100;
const PAGE_DELAY_MS = 250;
const URL_EXPIRY_BUFFER_MS = 5 * 60 * 1000;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif)$/i;

const RestAPI = findByProps("get", "post", "patch", "del");
const ChannelStore = findByStoreName("ChannelStore");

export interface ChannelStickerRecord {
    id: string;
    messageId: string;
    attachmentIndex?: number;
    caption?: string;
    name: string;
    url: string;
    contentType: string;
    filename: string;
    isAnimated: boolean;
    width?: number;
    height?: number;
}

export interface ChannelStickerItem {
    id: string;
    messageId: string;
    name: string;
    format_type: number;
    type: number;
    available: true;
    description: string;
    tags: string;
    guild_id: string;
    isChannelSticker: true;
    url: string;
    contentType: string;
    filename: string;
    isAnimated: boolean;
    width?: number;
    height?: number;
}

interface RawAttachment {
    id: string;
    url: string;
    filename: string;
    content_type?: string;
    width?: number;
    height?: number;
}

interface RawMessage {
    id: string;
    channel_id?: string;
    content?: string;
    attachments?: RawAttachment[];
}

interface StoredCache {
    channelId?: string;
    lastMessageId?: string;
    records?: ChannelStickerRecord[];
}

export interface PluginStorage {
    channelId?: string;
    categoryName?: string;
    stickerSize?: number;
    cache?: StoredCache;
}

export const pluginStorage = storage as PluginStorage;

let activeChannelId = "";
let currentRecords: ChannelStickerRecord[] = [];
let currentStickers: ChannelStickerItem[] = [];
let stickerById = new Map<string, ChannelStickerItem>();
let isSyncing = false;
let lastError: string | null = null;
let syncVersion = 0;

const listeners = new Set<() => void>();
const inflightRefresh = new Map<string, Promise<string>>();

function notify() {
    for (const listener of listeners) {
        try {
            listener();
        } catch (err) {
            logger.error("[ChannelStickers] Listener failed", err);
        }
    }
}

export function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getChannelStickers(): ChannelStickerItem[] {
    return currentStickers;
}

export function getChannelStickerById(id: string | undefined): ChannelStickerItem | undefined {
    if (!id) return undefined;
    return stickerById.get(id);
}

export function getCategoryName(): string {
    return pluginStorage.categoryName?.trim() || DEFAULT_CATEGORY_NAME;
}

export function getStickerSize(): number {
    return typeof pluginStorage.stickerSize === "number" ? pluginStorage.stickerSize : DEFAULT_STICKER_SIZE;
}

export function getSyncState() {
    return {
        isSyncing,
        lastError,
        count: currentStickers.length,
        channelId: activeChannelId
    };
}

export function useChannelStickers(): ChannelStickerItem[] {
    const [, forceUpdate] = React.useReducer((x: number) => x + 1, 0);
    React.useEffect(() => subscribe(forceUpdate), []);
    return currentStickers;
}

export function useSyncState() {
    const [, forceUpdate] = React.useReducer((x: number) => x + 1, 0);
    React.useEffect(() => subscribe(forceUpdate), []);
    return getSyncState();
}

function compareSnowflakes(a: string, b: string): number {
    if (a.length !== b.length) return a.length - b.length;
    if (a === b) return 0;
    return a < b ? -1 : 1;
}

function compareChronological(a: ChannelStickerRecord, b: ChannelStickerRecord): number {
    const cmp = compareSnowflakes(a.messageId, b.messageId);
    if (cmp !== 0) return cmp;
    return (a.attachmentIndex ?? 0) - (b.attachmentIndex ?? 0);
}

function compareDisplayOrder(a: ChannelStickerRecord, b: ChannelStickerRecord): number {
    const cmp = compareSnowflakes(b.messageId, a.messageId);
    if (cmp !== 0) return cmp;
    return (a.attachmentIndex ?? 0) - (b.attachmentIndex ?? 0);
}

function isImageAttachment(att: RawAttachment): boolean {
    if (att.content_type?.startsWith("image/")) return true;
    return IMAGE_EXTENSIONS.test(att.filename);
}

function isAnimatedAttachment(att: RawAttachment): boolean {
    if (att.content_type === "image/gif") return true;
    return /\.gif$/i.test(att.filename);
}

function normalizeAndNameRecords(records: ChannelStickerRecord[]): ChannelStickerRecord[] {
    const chronological = records.slice().sort(compareChronological);

    const msgCounts = new Map<string, number>();
    for (const r of chronological) {
        msgCounts.set(r.messageId, (msgCounts.get(r.messageId) ?? 0) + 1);
    }

    const msgSeen = new Map<string, number>();
    let unnamedIndex = 0;

    const named = chronological.map(r => {
        const indexInMsg = msgSeen.get(r.messageId) ?? 0;
        msgSeen.set(r.messageId, indexInMsg + 1);

        const caption = (r.caption ?? "").trim();
        const totalInMsg = msgCounts.get(r.messageId) ?? 1;

        let name: string;
        if (caption) {
            name = totalInMsg > 1 ? `${caption} (${indexInMsg + 1})` : caption;
        } else {
            unnamedIndex++;
            name = `自定义贴纸${unnamedIndex}`;
        }

        return {
            ...r,
            attachmentIndex: r.attachmentIndex ?? indexInMsg,
            caption,
            name
        };
    });

    return named.sort(compareDisplayOrder);
}

function getActiveGuildId(): string {
    if (!activeChannelId) return "";
    return ChannelStore?.getChannel?.(activeChannelId)?.guild_id ?? "";
}

function toStickerItem(record: ChannelStickerRecord): ChannelStickerItem {
    return {
        id: record.id,
        messageId: record.messageId,
        name: record.name,
        format_type: record.isAnimated ? STICKER_FORMAT_GIF : STICKER_FORMAT_PNG,
        type: STICKER_TYPE_GUILD,
        available: true,
        description: record.name,
        tags: record.name,
        guild_id: getActiveGuildId(),
        isChannelSticker: true,
        url: record.url,
        contentType: record.contentType,
        filename: record.filename,
        isAnimated: record.isAnimated,
        width: record.width,
        height: record.height
    };
}

function parseMessageToRecords(msg: RawMessage): ChannelStickerRecord[] {
    const attachments = msg.attachments?.filter(isImageAttachment);
    if (!attachments?.length) return [];

    const caption = msg.content?.trim() ?? "";
    return attachments.map((att, index) => ({
        id: att.id,
        messageId: msg.id,
        attachmentIndex: index,
        caption,
        name: caption,
        url: att.url,
        contentType: att.content_type ?? "",
        filename: att.filename,
        isAnimated: isAnimatedAttachment(att),
        width: att.width,
        height: att.height
    }));
}

function setRecords(records: ChannelStickerRecord[]) {
    currentRecords = normalizeAndNameRecords(records);
    currentStickers = currentRecords.map(toStickerItem);
    stickerById = new Map(currentStickers.map(s => [s.id, s]));
}

function saveCache(channelId: string) {
    let lastMessageId: string | undefined;
    for (const r of currentRecords) {
        if (!lastMessageId || compareSnowflakes(r.messageId, lastMessageId) > 0) {
            lastMessageId = r.messageId;
        }
    }
    pluginStorage.cache = {
        channelId,
        lastMessageId,
        records: currentRecords
    };
}

function mergeRecords(existing: ChannelStickerRecord[], incoming: ChannelStickerRecord[]): ChannelStickerRecord[] {
    const map = new Map<string, ChannelStickerRecord>();
    for (const r of existing) map.set(r.id, r);
    for (const r of incoming) map.set(r.id, r);
    return normalizeAndNameRecords(Array.from(map.values()));
}

export function isAttachmentUrlExpired(url: string): boolean {
    const match = url.match(/[?&]ex=([0-9a-fA-F]+)/);
    if (!match?.[1]) return false;
    const expiryMs = parseInt(match[1], 16) * 1000;
    if (Number.isNaN(expiryMs)) return false;
    return Date.now() + URL_EXPIRY_BUFFER_MS >= expiryMs;
}

export async function refreshStickerUrl(sticker: ChannelStickerItem): Promise<string> {
    const existing = inflightRefresh.get(sticker.id);
    if (existing) return existing;

    const promise = (async () => {
        try {
            const res = await RestAPI.post({
                url: "/attachments/refresh-urls",
                body: { attachment_urls: [sticker.url] }
            });
            const refreshed = res?.body?.refreshed_urls?.[0]?.refreshed;
            if (typeof refreshed === "string" && refreshed.length > 0) {
                sticker.url = refreshed;
                const rec = currentRecords.find(r => r.id === sticker.id);
                if (rec) rec.url = refreshed;
                if (activeChannelId) saveCache(activeChannelId);
                notify();
                return refreshed;
            }
        } catch (err) {
            logger.warn(`[ChannelStickers] Failed to refresh URL for ${sticker.id}`, err);
        } finally {
            inflightRefresh.delete(sticker.id);
        }
        return sticker.url;
    })();

    inflightRefresh.set(sticker.id, promise);
    return promise;
}

export function getStickerPreviewUrl(sticker: ChannelStickerItem, previewSize = 160): string {
    if (isAttachmentUrlExpired(sticker.url)) {
        refreshStickerUrl(sticker);
    }
    if (sticker.isAnimated) return sticker.url;
    return buildMediaProxyUrl(sticker.url, previewSize, false, sticker.width, sticker.height).url;
}

function delay(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export async function syncChannelStickers(channelId: string, forceFull = false) {
    const trimmed = channelId.trim();
    const version = ++syncVersion;

    if (!trimmed) {
        activeChannelId = "";
        currentRecords = [];
        currentStickers = [];
        stickerById = new Map();
        isSyncing = false;
        lastError = null;
        notify();
        return;
    }

    if (trimmed !== activeChannelId) {
        activeChannelId = trimmed;
        currentRecords = [];
        currentStickers = [];
        stickerById = new Map();
    }

    isSyncing = true;
    lastError = null;
    notify();

    try {
        const cached = !forceFull && pluginStorage.cache?.channelId === trimmed ? pluginStorage.cache : undefined;
        if (cached?.records?.length) {
            setRecords(cached.records);
            notify();
        }

        const fetchedRecords: ChannelStickerRecord[] = [];
        let cursor: string | undefined;
        const incrementalAfter = !forceFull ? cached?.lastMessageId : undefined;

        for (let page = 0; page < MAX_FETCH_PAGES; page++) {
            if (version !== syncVersion) return;

            const query: Record<string, string | number> = { limit: PAGE_LIMIT };
            if (incrementalAfter) {
                query.after = cursor ?? incrementalAfter;
            } else if (cursor) {
                query.before = cursor;
            }

            const res = await RestAPI.get({
                url: `/channels/${trimmed}/messages`,
                query
            });

            if (version !== syncVersion) return;

            const messages: RawMessage[] = Array.isArray(res?.body) ? res.body : [];
            if (messages.length === 0) break;

            for (const msg of messages) {
                fetchedRecords.push(...parseMessageToRecords(msg));
            }

            if (messages.length < PAGE_LIMIT) break;

            cursor = incrementalAfter ? messages[0]!.id : messages[messages.length - 1]!.id;
            await delay(PAGE_DELAY_MS);
        }

        if (version !== syncVersion) return;

        const finalRecords = forceFull
            ? mergeRecords([], fetchedRecords)
            : mergeRecords(cached?.records ?? [], fetchedRecords);

        setRecords(finalRecords);
        saveCache(trimmed);
    } catch (err: any) {
        if (version !== syncVersion) return;
        logger.error("[ChannelStickers] Failed to sync channel stickers", err);
        lastError = err?.body?.message ?? err?.message ?? "拉取频道消息失败";
    } finally {
        if (version === syncVersion) {
            isSyncing = false;
            notify();
        }
    }
}

export function handleChannelMessageCreate(msg: RawMessage) {
    if (!activeChannelId || msg.channel_id !== activeChannelId) return;
    const records = parseMessageToRecords(msg);
    if (!records.length) return;

    setRecords(mergeRecords(currentRecords, records));
    saveCache(activeChannelId);
    notify();
}

export function handleChannelMessageUpdate(msg: RawMessage) {
    if (!activeChannelId || msg.channel_id !== activeChannelId) return;
    const hasMessage = currentRecords.some(r => r.messageId === msg.id);
    if (!hasMessage && !msg.attachments?.length) return;

    const others = currentRecords.filter(r => r.messageId !== msg.id);
    let updated: ChannelStickerRecord[];

    if (Array.isArray(msg.attachments)) {
        updated = [...others, ...parseMessageToRecords(msg)];
    } else {
        const caption = msg.content?.trim() ?? "";
        updated = currentRecords.map(r => (r.messageId === msg.id ? { ...r, caption } : r));
    }

    setRecords(updated);
    saveCache(activeChannelId);
    notify();
}

export function handleChannelMessagesDelete(channelId: string, messageIds: string[]) {
    if (!activeChannelId || channelId !== activeChannelId) return;
    const idSet = new Set(messageIds);
    const remaining = currentRecords.filter(r => !idSet.has(r.messageId));
    if (remaining.length === currentRecords.length) return;

    setRecords(remaining);
    saveCache(activeChannelId);
    notify();
}

export function searchChannelStickers(query: string): ChannelStickerItem[] {
    const q = query.trim().toLowerCase();
    if (!q || !currentStickers.length) return [];
    return currentStickers.filter(s => s.name.toLowerCase().includes(q));
}

export function resetStore() {
    syncVersion++;
    activeChannelId = "";
    currentRecords = [];
    currentStickers = [];
    stickerById = new Map();
    isSyncing = false;
    lastError = null;
    notify();
}
