# Grid Browser

Grid 是一个用来查资料、核对原文的实验浏览器。打开真实网页，按需展开总结；需要比较时，选两份资料、保存引文，写下自己的判断。下次再开，可以接着上次的任务走。

**[下载 Grid 0.2.2 开发者预览（macOS · Apple Silicon）→](https://github.com/Ethereal-Space-one/grid-browser/releases/tag/v0.2.2)**

## 第一次试用：先选版本

1. 在发布页下载 `Grid-0.2.2-mac-arm64.zip` 和同名的 `.sha256` 文件。**不要选 GitHub 自动生成的 Source code。** 在下载目录运行：
   ```sh
   shasum -a 256 -c Grid-0.2.2-mac-arm64.zip.sha256
   ```
2. 看到 `OK` 后，完整解压并打开 **Grid Preview.app**。如果已有旧版，先备份重要任务，再用 ⌘Q 退出旧应用。预览包只有临时签名，未经 Apple 公证；不要为试用关闭系统安全保护。
3. **不用配 key，先走一趟网页。** 在地址栏输入你熟悉的完整 HTTPS 网址，打开网页中的一个普通链接，再用后退或路径地图回到上一页。你看到的是网站原页，不是模型生成的摘要。

想试总结？在首页「搜索服务设置」为本次会话启用自己的 DeepSeek API key。打开一篇公开长文，滚到中段，展开总结，再按 Enter 收起：应该仍然是刚才的网页和阅读位置，键盘焦点回到总结入口。没有 key、取不到正文或服务失败，不算总结成功。[完整试用步骤](https://github.com/Ethereal-Space-one/grid-browser/blob/v0.2.2/docs/TRY_GRID_0.2.2.md)

## 这个预览能做什么

| 想做的事 | Grid 怎么处理 |
| --- | --- |
| 对照两个来源 | 明确选定 A、B 两份资料，再开始对照。引文快照保留取得时的文字；点「打开网站原页」看到的是网站现在的内容。 |
| 留下自己的判断 | 把引文和待核事项记进「我的判断」，保存后可从首页继续上一次有内容的探索。不会自动重放旧网页操作。 |
| 原有任务文件不能读取 | 保留原文件。你可以取消，或确认后启用新的任务空间；这不等于修好了旧文件，也不会迁移网站 Cookie 或 Agent 授权。 |

## 当前限制与下一步

**0.2.2 是 Electron/Chromium 开发者预览，不是日用浏览器。** 直接访问网址不需要 key；搜索、公开正文提取和模型问答需要服务配置。总结使用公开可取得的文本，不代表能读到登录后所见的正文。原生流程用隔离配置和合成网页验收过，不能据此保证真实模型的回答质量。Windows、Linux 安装和跨机器 Gatekeeper 放行均未验收。

## 文档与版本

- **从源码运行同一版：**请用 [v0.2.2 标签及启动命令](https://github.com/Ethereal-Space-one/grid-browser/blob/v0.2.2/README.md#开始使用当前-electron-原型)，不要从默认分支构建来对照预览包。
- **了解设计与限制：**[产品方向](PLAN.md) · [技术路线](TECHNICAL_PLAN.md) · [0.2.2 发布验证与边界](https://github.com/Ethereal-Space-one/grid-browser/blob/v0.2.2/docs/releases/0.2.2.md)。
- **回看历史：**[0.2.0 安装包](https://github.com/Ethereal-Space-one/grid-browser/releases/tag/v0.2.0) · [0.2.1 源码阶段](https://github.com/Ethereal-Space-one/grid-browser/tree/release/v0.2.1)。当前 `main` 保留早期对照实验，Swift/WebKit 样机已冻结，不是当前应用。

<details>
<summary>复现早期实验</summary>

`main` 的 [Electron 首个切片](prototypes/electron-m0/README.md)、[本地夹具](fixtures/web/README.md)与 [Chromium 构建说明](docs/BUILD_CHROMIUM.md) 供开发者复现使用。搜索设计原型使用录制数据，不能拿来测实时检索质量。Grid 早期代号为 Lattice。

</details>
