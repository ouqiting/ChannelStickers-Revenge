import { FluxDispatcher } from "@vendetta/metro/common";

import {
    handleChannelMessageCreate,
    handleChannelMessagesDelete,
    handleChannelMessageUpdate,
    pluginStorage,
    resetStore,
    syncChannelStickers
} from "@lib/store";
import {
    patchSendStickers,
    patchStickerAssetUrl,
    patchStickerPickerCategories,
    patchStickerPickerListData,
    patchStickerSearch,
    patchStickerSendability,
    patchStickersStore
} from "@patches";
import { Settings } from "@ui/pages/Settings";

const unpatches: (() => boolean)[] = [];

function onConnectionOpen() {
    const channelId = pluginStorage.channelId?.trim();
    if (channelId) syncChannelStickers(channelId, false);
}

function onMessageCreate(event: { message?: any; }) {
    if (event?.message) handleChannelMessageCreate(event.message);
}

function onMessageUpdate(event: { message?: any; }) {
    if (event?.message) handleChannelMessageUpdate(event.message);
}

function onMessageDelete(event: { channelId?: string; id?: string; }) {
    if (event?.channelId && event?.id) {
        handleChannelMessagesDelete(event.channelId, [event.id]);
    }
}

function onMessageDeleteBulk(event: { channelId?: string; ids?: string[]; }) {
    if (event?.channelId && Array.isArray(event?.ids)) {
        handleChannelMessagesDelete(event.channelId, event.ids);
    }
}

export default {
    onLoad() {
        unpatches.push(
            patchStickersStore(),
            patchStickerAssetUrl(),
            ...patchStickerSendability(),
            ...patchStickerPickerListData(),
            ...patchStickerPickerCategories(),
            patchStickerSearch(),
            ...patchSendStickers()
        );

        FluxDispatcher.subscribe("CONNECTION_OPEN", onConnectionOpen);
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessageCreate);
        FluxDispatcher.subscribe("MESSAGE_UPDATE", onMessageUpdate);
        FluxDispatcher.subscribe("MESSAGE_DELETE", onMessageDelete);
        FluxDispatcher.subscribe("MESSAGE_DELETE_BULK", onMessageDeleteBulk);

        const channelId = pluginStorage.channelId?.trim();
        if (channelId) {
            syncChannelStickers(channelId, false);
        }
    },

    onUnload() {
        while (unpatches.length) {
            try {
                unpatches.pop()?.();
            } catch { }
        }

        FluxDispatcher.unsubscribe("CONNECTION_OPEN", onConnectionOpen);
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessageCreate);
        FluxDispatcher.unsubscribe("MESSAGE_UPDATE", onMessageUpdate);
        FluxDispatcher.unsubscribe("MESSAGE_DELETE", onMessageDelete);
        FluxDispatcher.unsubscribe("MESSAGE_DELETE_BULK", onMessageDeleteBulk);

        resetStore();
    },

    settings: Settings
};
