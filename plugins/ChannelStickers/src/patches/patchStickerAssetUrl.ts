import { findByProps } from "@vendetta/metro";
import { instead } from "@vendetta/patcher";

import { type ChannelStickerItem, getChannelStickerById, getStickerPreviewUrl } from "@lib/store";

const StickerAssetModule = findByProps("getStickerAssetUrl");

export function patchStickerAssetUrl() {
    if (!StickerAssetModule?.getStickerAssetUrl) return () => false;

    return instead("getStickerAssetUrl", StickerAssetModule, (args: any[], orig: (...a: any[]) => any) => {
        const sticker = args[0] as (ChannelStickerItem | { id?: string; isChannelSticker?: boolean; } | undefined);
        const options = args[1] as { size?: number; } | undefined;

        if (sticker?.isChannelSticker) {
            return getStickerPreviewUrl(sticker as ChannelStickerItem, options?.size ?? 160);
        }

        if (sticker?.id) {
            const custom = getChannelStickerById(sticker.id);
            if (custom) {
                return getStickerPreviewUrl(custom, options?.size ?? 160);
            }
        }

        return orig(...args);
    });
}
