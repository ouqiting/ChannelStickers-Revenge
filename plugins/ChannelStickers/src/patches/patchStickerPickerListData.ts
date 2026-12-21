import { findByName, findByProps } from "@vendetta/metro";
import { after } from "@vendetta/patcher";

import { CHANNEL_STICKERS_CATEGORY_ID, CHANNEL_STICKERS_CATEGORY_TYPE } from "@lib/constants";
import { type ChannelStickerItem, getCategoryName, useChannelStickers } from "@lib/store";

const RECENT_TYPES = new Set(["RECENT", "FREQUENTLY_USED", "FREQUENT"]);
const FAVORITE_TYPES = new Set(["FAVORITE", "FAVORITES"]);

function findInsertIndex(list: any[]): number {
    const recentIdx = list.findIndex(item => RECENT_TYPES.has(String(item?.type ?? item?.id ?? "").toUpperCase()));
    if (recentIdx !== -1) return recentIdx + 1;

    const favIdx = list.findIndex(item => FAVORITE_TYPES.has(String(item?.type ?? item?.id ?? "").toUpperCase()));
    if (favIdx !== -1) return favIdx + 1;

    return 0;
}

function makeCustomEntry(sample: any, stickers: ChannelStickerItem[], name: string) {
    const entry: Record<string, any> = {
        type: CHANNEL_STICKERS_CATEGORY_TYPE,
        id: CHANNEL_STICKERS_CATEGORY_ID,
        name,
        title: name,
        isNitroLocked: false,
        stickers
    };

    // Match React Native SectionList/FlashList shapes if Discord uses `data` or `items`
    if (sample && Array.isArray(sample.data) && !Array.isArray(sample.stickers)) {
        entry.data = stickers;
    } else if (sample && Array.isArray(sample.items) && !Array.isArray(sample.stickers)) {
        entry.items = stickers;
    }

    return entry;
}

function injectIntoList(list: any[], stickers: ChannelStickerItem[], name: string): any[] {
    if (!Array.isArray(list) || !stickers.length) return list;
    if (list.some(item => item?.id === CHANNEL_STICKERS_CATEGORY_ID)) return list;

    const next = list.slice();
    const insertIdx = findInsertIndex(next);
    const sample = next.find(item => item && typeof item === "object");
    next.splice(insertIdx, 0, makeCustomEntry(sample, stickers, name));
    return next;
}

function patchHookResult(res: any, stickers: ChannelStickerItem[], name: string) {
    if (!res || !stickers.length) return res;

    if (Array.isArray(res)) {
        return injectIntoList(res, stickers, name);
    }

    if (typeof res === "object") {
        let changed = false;
        const next = { ...res };

        for (const key of ["categories", "stickersCategories", "sections"]) {
            if (Array.isArray(res[key])) {
                next[key] = injectIntoList(res[key], stickers, name);
                changed = true;
            }
        }

        return changed ? next : res;
    }

    return res;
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
                    return patchHookResult(res, customStickers, getCategoryName());
                })
            );
        }
    }

    const categoriesMod = findByProps("useStickerPickerCategories") as any;
    if (categoriesMod && categoriesMod !== listDataMod && typeof categoriesMod.useStickerPickerCategories === "function") {
        unpatches.push(
            after("useStickerPickerCategories", categoriesMod, (_args: any[], res: any) => {
                const customStickers = useChannelStickers();
                return patchHookResult(res, customStickers, getCategoryName());
            })
        );
    }

    return unpatches;
}
