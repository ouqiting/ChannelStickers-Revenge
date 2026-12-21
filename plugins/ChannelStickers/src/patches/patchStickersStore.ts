import { findByStoreName } from "@vendetta/metro";
import { after } from "@vendetta/patcher";

import { getChannelStickerById } from "@lib/store";

const StickersStore = findByStoreName("StickersStore");

export function patchStickersStore() {
    if (!StickersStore?.getStickerById) return () => false;

    return after("getStickerById", StickersStore, (args: any[], res: any) => {
        if (res != null) return res;
        return getChannelStickerById(args[0]);
    });
}
