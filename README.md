# ChannelStickers (Revenge)

将指定 Discord 文字频道里的「图片 + 附带文字」作为自定义贴纸包，显示在手机端贴纸选择器（Sticker Picker）的「常用」分类下方，点击后按设定的 `Size` 作为附件放入聊天输入框。

## 特性
- **文字频道当贴纸库**：支持 PNG / JPG / WebP / GIF，突破 5 个贴纸数量限制，无需 Nitro / FakeNitro。
- **多图与无文字兜底**：兼容单条消息多张图片；无文字纯图自动按顺序命名为 `自定义贴纸1`、`自定义贴纸2`……。
- **实时同步与防过期**：自动监听频道发图/改字/删图；自动刷新 24h 签名过期的附件 URL。
- **Size 尺寸调节**：支持 `原图` 与 `16px ~ 1024px`（默认 `160px`，静态图缩放，GIF 保持原样）。
- **附件放入输入框**：点击贴纸后下载到本地缓存并插入聊天输入框，可配文字一起发送，发出后永不过期。

## 安装（GitHub Pages）
1. 将本仓库推送到 GitHub，并在仓库 **Settings → Pages** 中将 Source 设为 `gh-pages` 分支。
2. 等待 GitHub Actions 自动构建完成。
3. 在 Revenge 插件页面中粘贴插件地址：
   `https://<你的用户名>.github.io/<仓库名>/ChannelStickers/`

## 本地构建
```bash
pnpm install
pnpm test-ts
pnpm build
```
