import { findByProps } from "@vendetta/metro";
import { instead } from "@vendetta/patcher";

import { getChannelStickerById } from "@lib/store";
import { insertStickerIntoChatbox } from "@lib/upload";

const MessageActions = findByProps("sendMessage", "receiveMessage");
const StickerActionCreators = findByProps("addStickerPreview");

export function patchSendStickers(): (() => boolean)[] {
    const unpatches: (() => boolean)[] = [];

    if (MessageActions?.sendStickers) {
        unpatches.push(
            instead("sendStickers", MessageActions, (args: any[], orig: (...a: any[]) => any) => {
                const [channelId, stickerIds] = args as [string, string[]];
                if (!Array.isArray(stickerIds) || !stickerIds.length) {
                    return orig(...args);
                }

                const customStickers = stickerIds
                    .map(id => getChannelStickerById(id))
                    .filter((s): s is NonNullable<typeof s> => Boolean(s));

                if (!customStickers.length) {
                    return orig(...args);
                }

                for (const sticker of customStickers) {
                    insertStickerIntoChatbox(sticker, channelId);
                }

                const remainingIds = stickerIds.filter(id => !getChannelStickerById(id));
                if (remainingIds.length) {
                    const nextArgs = args.slice();
                    nextArgs[1] = remainingIds;
                    return orig(...nextArgs);
                }
            })
        );
    }

    if (StickerActionCreators?.addStickerPreview) {
        unpatches.push(
            instead("addStickerPreview", StickerActionCreators, (args: any[], orig: (...a: any[]) => any) => {
                const [channelId, sticker] = args as [string, { id?: string; isChannelSticker?: boolean; }?];
                const custom = sticker?.isChannelSticker
                    ? getChannelStickerById(sticker.id)
                    : sticker?.id
                        ? getChannelStickerById(sticker.id)
                        : undefined;

                if (custom) {
                    insertStickerIntoChatbox(custom, channelId);
                    return;
                }

                return orig(...args);
            })
        );
    }

    return unpatches;
}
