import { findByName, findByProps } from "@vendetta/metro";
import { before } from "@vendetta/patcher";

import { writeDebugDump } from "@lib/file";

let dumped = false;

function summarize(val: any, depth = 0): any {
    if (val === null || val === undefined) return val;
    if (typeof val === "string") return val.length > 80 ? `${val.slice(0, 80)}...` : val;
    if (typeof val === "number" || typeof val === "boolean") return val;
    if (typeof val === "function") return `[Fn ${val.name || "anon"}]`;
    if (depth >= 3) return Array.isArray(val) ? `[Array(${val.length})]` : "[Object]";
    if (Array.isArray(val)) {
        return {
            __len: val.length,
            first3: val.slice(0, 3).map(v => summarize(v, depth + 1))
        };
    }
    if (typeof val === "object") {
        const out: Record<string, any> = {};
        for (const k of Object.keys(val).slice(0, 25)) {
            out[k] = summarize(val[k], depth + 1);
        }
        return out;
    }
    return String(val);
}

export function patchStickerPickerCategories(): (() => boolean)[] {
    const mod = findByName("StickerPickerCategories", false) ?? findByProps("StickerPickerCategories");
    if (!mod) {
        writeDebugDump("cat_debug.json", { found: false });
        return [];
    }

    const key = typeof mod.default === "function"
        ? "default"
        : typeof mod.StickerPickerCategories === "function"
            ? "StickerPickerCategories"
            : null;

    if (!key) {
        writeDebugDump("cat_debug.json", { found: true, keys: Object.keys(mod) });
        return [];
    }

    return [
        before(key, mod, (args: any[]) => {
            if (dumped) return;
            dumped = true;
            writeDebugDump("cat_debug.json", {
                found: true,
                key,
                props: summarize(args[0], 0)
            });
        })
    ];
}
