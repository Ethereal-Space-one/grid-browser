# 试用 Grid 0.2.2

**仅提供 Apple Silicon（arm64）的 macOS 开发者预览。** 从 [本版本 GitHub Release](https://github.com/Ethereal-Space-one/grid-browser/releases/tag/v0.2.2) 下载 `Grid-0.2.2-mac-arm64.zip` 和同名 `.sha256` 文件，在下载目录执行：

```sh
shasum -a 256 -c Grid-0.2.2-mac-arm64.zip.sha256
```

看到 `OK` 后用 ⌘Q 完全退出旧版，保留旧应用和重要任务备份，再解压并打开 `Grid Preview.app`。本包为临时签名、未做 Apple 公证；不建议为运行预览而关闭 macOS 的安全保护。不方便安装时可用[源码入口](../README.md#开始使用当前-electron-原型)。

## 试一次：收起总结，回到刚才的位置

1. 直接打开一个长网页，往下滚动，到一段容易认出来的位置。普通浏览不需要服务 key。
2. 开启总结前，在首页「搜索服务设置」启用你自己的 DeepSeek API key，再回到一个可公开获取正文的 HTTPS 网页。也可以从一开始就使用已配置的本次会话。
3. 点击网页上方的总结入口。焦点移到收起按钮，按 Enter 收起，焦点回到原入口；页面不重新加载，阅读位置仍在原处。服务错误、没有 key 与确实生成总结是不同结果。

## 遇到无法读取的任务文件

先查看提示再决定，不要删除旧资料。若选择启用新的任务空间，查看并确认后才会重新启动；取消不会切换。新空间不能把旧 Cookie、网页会话或 Agent 授权带回来。这不是任意格式的通用恢复工具。

[更多无 key 的例子、资料对照与判断流程](TRY_GRID_0.2.1.md#不需要-key本地网页例子) · [发布范围](releases/0.2.2.md)
