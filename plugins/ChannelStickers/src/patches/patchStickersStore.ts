import { findByStoreName } from "@vendetta/metro";
import { after } from "@vendetta/patcher";

import { CHANNEL_STICKERS_CATEGORY_ID } from "@lib/constants";
import { getCategoryName, getChannelStickerById, getChannelStickers } from "@lib/store";

const StickersStore = findByStoreName("StickersStore");

export function patchStickersStore(): (() => boolean)[] {
    if (!StickersStore) return [];

    const unpatches: (() => boolean)[] = [];

    if (typeof StickersStore.getStickerById === "function") {
        unpatches.push(
            after("getStickerById", StickersStore, (args: any[], res: any) => {
                if (res != null) return res;
                return getChannelStickerById(args[0]);
            })
        );
    }

    if (typeof StickersStore.getStickerPack === "function") {
        unpatches.push(
            after("getStickerPack", StickersStore, (args: any[], res: any) => {
                if (res != null) return res;
                if (args[0] !== CHANNEL_STICKERS_CATEGORY_ID) return res;

                const stickers = getChannelStickers();
                if (!stickers.length) return res;

                const name = getCategoryName();
                return {
                    id: CHANNEL_STICKERS_CATEGORY_ID,
                    name,
                    description: name,
                    cover_sticker_id: stickers[0]!.id,
                    stickers,
                    sku_id: "0"
                };
            })
        );
    }

    return unpatches;
}
