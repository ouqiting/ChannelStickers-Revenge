import { logger } from "@vendetta";
import { findByName, findByProps } from "@vendetta/metro";
import { after } from "@vendetta/patcher";

import { type ChannelStickerItem, getCategoryName, useChannelStickers } from "@lib/store";

const RECENT_LABEL_HINTS = ["常用", "frequently used", "recent", "最近"];
const FAVORITE_LABEL_HINTS = ["收藏", "favorites", "favorite"];

function chunkArray<T>(arr: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
        out.push(arr.slice(i, i + size));
    }
    return out;
}

function findInsertIndexByLabels(labels: unknown[]): number {
    const lower = labels.map(l => String(l ?? "").toLowerCase());

    const recentIdx = lower.findIndex(l => RECENT_LABEL_HINTS.some(h => l.includes(h)));
    if (recentIdx !== -1) return recentIdx + 1;

    const favIdx = lower.findIndex(l => FAVORITE_LABEL_HINTS.some(h => l.includes(h)));
    if (favIdx !== -1) return favIdx + 1;

    return labels.length > 0 ? 1 : 0;
}

function insertAt<T>(arr: T[], index: number, value: T): T[] {
    const next = arr.slice();
    next.splice(index, 0, value);
    return next;
}

function patchListDataResult(res: any, customStickers: ChannelStickerItem[], categoryName: string) {
    try {
        if (!res || typeof res !== "object" || !customStickers.length) return res;
        if (!Array.isArray(res.sections) || !Array.isArray(res.rowsBySection) || !Array.isArray(res.sectionLabels)) {
            return res;
        }

        // Avoid double insertion if already injected
        if (res.sectionLabels.includes(categoryName)) return res;

        const rowSize = typeof res.rowSize === "number" && res.rowSize > 0 ? res.rowSize : 4;
        const rowHeight = typeof res.rowHeight === "number" && res.rowHeight > 0 ? res.rowHeight : 72;
        const sectionSize = typeof res.sectionSize === "number" ? res.sectionSize : 24;
        const sectionFooterSize = typeof res.sectionFooterSize === "number" ? res.sectionFooterSize : 12;

        const stickersByRow = chunkArray(customStickers, rowSize);
        const rowCount = stickersByRow.length;
        const sectionHeight = sectionSize + rowCount * rowHeight + sectionFooterSize;
        const insertIdx = findInsertIndexByLabels(res.sectionLabels);

        const next: Record<string, any> = {
            ...res,
            sections: insertAt(res.sections, insertIdx, rowCount),
            sectionLabels: insertAt(res.sectionLabels, insertIdx, categoryName),
            rowsBySection: insertAt(res.rowsBySection, insertIdx, {
                type: 0,
                stickersByRow
            })
        };

        if (Array.isArray(res.sectionHeights)) {
            next.sectionHeights = insertAt(res.sectionHeights, insertIdx, sectionHeight);
        }
        if (Array.isArray(res.sectionFooterSizes)) {
            next.sectionFooterSizes = insertAt(res.sectionFooterSizes, insertIdx, sectionFooterSize);
        }
        if (Array.isArray(res.sectionDividerPositions)) {
            next.sectionDividerPositions = insertAt(res.sectionDividerPositions, insertIdx, null);
        }
        if (Array.isArray(res.sectionNitroLocked)) {
            next.sectionNitroLocked = insertAt(res.sectionNitroLocked, insertIdx, false);
        }

        return next;
    } catch (err) {
        logger.error("[ChannelStickers] Failed to inject custom section into useStickerPickerListData", err);
        return res;
    }
}

export function patchStickerPickerListData(): (() => boolean)[] {
    const listDataMod = findByProps("useStickerPickerListData") ?? findByName("useStickerPickerListData", false);
    if (!listDataMod) return [];

    const key = typeof listDataMod.useStickerPickerListData === "function"
        ? "useStickerPickerListData"
        : typeof listDataMod.default === "function"
            ? "default"
            : null;

    if (!key) return [];

    return [
        after(key, listDataMod, (_args: any[], res: any) => {
            const customStickers = useChannelStickers();
            return patchListDataResult(res, customStickers, getCategoryName());
        })
    ];
}
