import { findByProps } from "@vendetta/metro";
import { instead } from "@vendetta/patcher";

import { getChannelStickerById } from "@lib/store";

const StickerUtils = findByProps("getStickerSendability");
const SENDABLE = StickerUtils?.StickerSendability?.SENDABLE ?? 0;

function isCustomSticker(sticker: any): boolean {
    return Boolean(sticker?.isChannelSticker || (sticker?.id && getChannelStickerById(sticker.id)));
}

export function patchStickerSendability(): (() => boolean)[] {
    if (!StickerUtils) return [];

    const unpatches: (() => boolean)[] = [];

    if (typeof StickerUtils.getStickerSendability === "function") {
        unpatches.push(
            instead("getStickerSendability", StickerUtils, (args: any[], orig: (...a: any[]) => any) => {
                if (isCustomSticker(args[0])) return SENDABLE;
                return orig(...args);
            })
        );
    }

    if (typeof StickerUtils.isSendableSticker === "function") {
        unpatches.push(
            instead("isSendableSticker", StickerUtils, (args: any[], orig: (...a: any[]) => any) => {
                if (isCustomSticker(args[0])) return true;
                return orig(...args);
            })
        );
    }

    return unpatches;
}
