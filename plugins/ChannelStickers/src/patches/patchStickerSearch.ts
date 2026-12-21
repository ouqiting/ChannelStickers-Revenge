import { findByProps } from "@vendetta/metro";
import { after } from "@vendetta/patcher";

import { searchChannelStickers } from "@lib/store";

const StickerSearchModule = findByProps("queryStickers");

export function patchStickerSearch() {
    if (!StickerSearchModule?.queryStickers) return () => false;

    return after("queryStickers", StickerSearchModule, (args: any[], res: any) => {
        const queries = args[0];
        const queryStr = Array.isArray(queries) ? String(queries[0] ?? "") : String(queries ?? "");
        const matched = searchChannelStickers(queryStr);
        if (!matched.length) return res;

        if (Array.isArray(res)) {
            const wrapped = matched.map(sticker => ({ sticker, comparator: sticker.name }));
            return [...wrapped, ...res];
        }

        return res;
    });
}
