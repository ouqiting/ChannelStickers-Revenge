import { logger } from "@vendetta";
import { findByName, findByProps } from "@vendetta/metro";
import { after } from "@vendetta/patcher";

import { CHANNEL_STICKERS_CATEGORY_ID } from "@lib/constants";
import { type ChannelStickerItem, getCategoryName, getStickerPreviewUrl, useChannelStickers } from "@lib/store";

const RECENT_TYPES = new Set(["RECENT", "FREQUENTLY_USED", "FREQUENT"]);
const FAVORITE_TYPES = new Set(["FAVORITE", "FAVORITES"]);

let loggedShape = false;

function isRecentLike(item: any): boolean {
    const t = String(item?.type ?? item?.id ?? "").toUpperCase();
    return RECENT_TYPES.has(t);
}

function isFavoriteLike(item: any): boolean {
    const t = String(item?.type ?? item?.id ?? "").toUpperCase();
    return FAVORITE_TYPES.has(t);
}

function findInsertIndex(list: any[]): number {
    const recentIdx = list.findIndex(isRecentLike);
    if (recentIdx !== -1) return recentIdx + 1;

    const favIdx = list.findIndex(isFavoriteLike);
    if (favIdx !== -1) return favIdx + 1;

    return 0;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
        out.push(arr.slice(i, i + size));
    }
    return out;
}

function toNativeStickerCell(sticker: ChannelStickerItem, sampleCell: any) {
    return {
        ...(sampleCell && typeof sampleCell === "object" ? sampleCell : {}),
        stickerId: sticker.id,
        stickerName: sticker.name,
        stickerType: sticker.isAnimated ? "GIF" : "PNG",
        stickerUrl: getStickerPreviewUrl(sticker, 160),
        stickerAnimated: sticker.isAnimated,
        stickerDisabled: false,
        stickerOpaque: false,
        stickerLocked: false
    };
}

function buildMatchingRowData(sampleItems: any[], stickers: ChannelStickerItem[]): any[] {
    if (!sampleItems.length) return stickers;

    const first = sampleItems[0];

    // Case 1: 2D array of stickers (rows of N stickers)
    if (Array.isArray(first)) {
        const rowSize = Math.max(1, first.length || 4);
        const firstCell = first[0];
        if (firstCell && typeof firstCell === "object" && "stickerId" in firstCell) {
            return chunkArray(stickers.map(s => toNativeStickerCell(s, firstCell)), rowSize);
        }
        return chunkArray(stickers, rowSize);
    }

    // Case 2: Pre-built StickerPickerRowView rowData objects ({ rowContentWidth, itemSize, items: [...] })
    if (first && typeof first === "object" && Array.isArray(first.items) && ("rowContentWidth" in first || "itemSize" in first)) {
        const rowSize = Math.max(1, first.items.length || 4);
        const sampleCell = first.items[0];
        return chunkArray(stickers, rowSize).map(row => ({
            ...first,
            items: row.map(s => toNativeStickerCell(s, sampleCell))
        }));
    }

    // Case 3: Wrapper row object containing `stickers: [...]`
    if (first && typeof first === "object" && Array.isArray(first.stickers)) {
        const rowSize = Math.max(1, first.stickers.length || 4);
        return chunkArray(stickers, rowSize).map((row, idx) => ({
            ...first,
            key: `${CHANNEL_STICKERS_CATEGORY_ID}-row-${idx}`,
            stickers: row
        }));
    }

    // Case 4: Native cell objects directly
    if (first && typeof first === "object" && "stickerId" in first) {
        return stickers.map(s => toNativeStickerCell(s, first));
    }

    // Case 5: Flat sticker objects
    return stickers;
}

function findSampleWithItems(list: any[]): { section: any; arrayKey: "data" | "stickers" | "items"; } | null {
    // Prefer RECENT or FAVORITE section so `type` is a safe built-in non-guild/non-pack type
    const preferred = [
        ...list.filter(isRecentLike),
        ...list.filter(isFavoriteLike),
        ...list
    ];

    for (const sec of preferred) {
        if (!sec || typeof sec !== "object") continue;
        for (const key of ["data", "stickers", "items"] as const) {
            if (Array.isArray(sec[key]) && sec[key].length > 0) {
                return { section: sec, arrayKey: key };
            }
        }
    }

    return null;
}

function buildSectionFromSample(list: any[], stickers: ChannelStickerItem[], name: string): any | null {
    const found = findSampleWithItems(list);
    if (!found) return null;

    const { section: sample, arrayKey } = found;
    const safeTypeSection = list.find(isRecentLike) ?? list.find(isFavoriteLike) ?? sample;
    const builtItems = buildMatchingRowData(sample[arrayKey], stickers);

    const entry: Record<string, any> = {
        ...safeTypeSection,
        id: CHANNEL_STICKERS_CATEGORY_ID,
        name,
        title: name,
        isNitroLocked: false,
        [arrayKey]: builtItems
    };

    if ("key" in safeTypeSection) {
        entry.key = CHANNEL_STICKERS_CATEGORY_ID;
    }
    if ("guildId" in entry) {
        delete entry.guildId;
    }
    if ("packId" in entry) {
        delete entry.packId;
    }

    return entry;
}

function injectIntoList(list: any[], stickers: ChannelStickerItem[], name: string): any[] {
    if (!Array.isArray(list) || !stickers.length) return list;
    if (list.some(item => item?.id === CHANNEL_STICKERS_CATEGORY_ID)) return list;

    const entry = buildSectionFromSample(list, stickers, name);
    if (!entry) return list;

    const next = list.slice();
    next.splice(findInsertIndex(next), 0, entry);
    return next;
}

function logStructureOnce(source: string, res: any) {
    if (loggedShape) return;
    loggedShape = true;
    try {
        if (Array.isArray(res)) {
            const sample = res[0];
            logger.log(`[ChannelStickers] ${source} returned Array(${res.length}), first keys:`, sample ? Object.keys(sample) : "empty");
        } else if (res && typeof res === "object") {
            const summary: Record<string, any> = {};
            for (const k of Object.keys(res)) {
                const v = res[k];
                if (Array.isArray(v)) {
                    const first = v[0];
                    const firstItem = first?.data?.[0] ?? first?.stickers?.[0] ?? first?.items?.[0];
                    summary[k] = {
                        len: v.length,
                        firstKeys: first && typeof first === "object" ? Object.keys(first) : typeof first,
                        firstType: first?.type,
                        firstItemKeys: Array.isArray(firstItem)
                            ? `Array(${firstItem.length})`
                            : firstItem && typeof firstItem === "object"
                                ? Object.keys(firstItem)
                                : typeof firstItem
                    };
                } else {
                    summary[k] = typeof v;
                }
            }
            logger.log(`[ChannelStickers] ${source} shape:`, JSON.stringify(summary));
        }
    } catch { }
}

function patchHookResult(source: string, res: any, stickers: ChannelStickerItem[], name: string) {
    try {
        if (!res || !stickers.length) return res;
        logStructureOnce(source, res);

        if (Array.isArray(res)) {
            return injectIntoList(res, stickers, name);
        }

        if (typeof res === "object") {
            let changed = false;
            const next = { ...res };

            // Only inject into list/section arrays (avoid injecting unsafe category entries if category bar expects Guild/Pack IDs)
            for (const key of ["sections", "stickersCategories", "categories"]) {
                if (Array.isArray(res[key]) && res[key].length > 0) {
                    const updated = injectIntoList(res[key], stickers, name);
                    if (updated !== res[key]) {
                        next[key] = updated;
                        changed = true;
                    }
                }
            }

            return changed ? next : res;
        }

        return res;
    } catch (err) {
        logger.error(`[ChannelStickers] Error in ${source} patch`, err);
        return res;
    }
}

export function patchStickerPickerListData(): (() => boolean)[] {
    const unpatches: (() => boolean)[] = [];

    const listDataMod = findByProps("useStickerPickerListData") ?? findByName("useStickerPickerListData", false);
    if (listDataMod) {
        const key = typeof listDataMod.useStickerPickerListData === "function"
            ? "useStickerPickerListData"
            : typeof listDataMod.default === "function"
                ? "default"
                : null;

        if (key) {
            unpatches.push(
                after(key, listDataMod, (_args: any[], res: any) => {
                    const customStickers = useChannelStickers();
                    return patchHookResult("useStickerPickerListData", res, customStickers, getCategoryName());
                })
            );
        }
    }

    const categoriesMod = findByProps("useStickerPickerCategories") as any;
    if (categoriesMod && categoriesMod !== listDataMod && typeof categoriesMod.useStickerPickerCategories === "function") {
        unpatches.push(
            after("useStickerPickerCategories", categoriesMod, (_args: any[], res: any) => {
                const customStickers = useChannelStickers();
                return patchHookResult("useStickerPickerCategories", res, customStickers, getCategoryName());
            })
        );
    }

    return unpatches;
}
