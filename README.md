# Grid Explore

**让 AI 帮你找资料，判断留给你。** Grid Explore 是一个以搜索和阅读原文为主的浏览器式工作台。每轮搜索后，你可以自己选择、改写下一条查询，把看到的资料和未发送的草稿留到下次。

[下载 Apple Silicon 预览包](https://github.com/Ethereal-Space-one/grid-browser/releases/download/v0.3.0-explore.1/Grid-Explore-0.3.0-preview.1-mac-arm64.zip) · [Release 与校验文件](https://github.com/Ethereal-Space-one/grid-browser/releases/tag/v0.3.0-explore.1) · [源码试用指南](https://github.com/Ethereal-Space-one/grid-browser/blob/v0.3.0-explore.1/prototypes/electron-m0/README.explore.md) · [开发分支](https://github.com/Ethereal-Space-one/grid-browser/tree/explore)

## 快速开始

当前版本 **0.3.0 · 预览 1**（`v0.3.0-explore.1`）。安装包适用于 Apple Silicon Mac，采用临时签名，**未经 Apple 公证**。如系统阻止打开，按下面的源码方式试用。

需要 Node.js 22.12+。固定样例不需要 API key：

```sh
git clone --branch v0.3.0-explore.1 https://github.com/Ethereal-Space-one/grid-browser.git
cd grid-browser/prototypes/electron-m0
npm ci
GRID_EXPLORE_SAMPLE=1 npm run start:explore
```

要搜索真实资料，去掉 `GRID_EXPLORE_SAMPLE=1`，在设置里配置自己的 Search API key。模型 API key 可选，只用于整理可选的继续检索方向；不会替你选择路径或下结论。恢复工作区不会自动重新检索或重开原网页。

开发分支 `explore` 上也可以用 `GRID_EXPLORE_SAMPLE=1 npm start` 运行新版；上面的公开预览标签继续用 `start:explore`。

## 维护与历史版本

**Grid Explore 是唯一维护中的版本。** 新功能和后续发布从 [`explore`](https://github.com/Ethereal-Space-one/grid-browser/tree/explore) 继续。旧 [Grid Preview 0.2.3](https://github.com/Ethereal-Space-one/grid-browser/releases/tag/v0.2.3) 已归档，不再更新；原下载和旧版资料仍保留。新版使用独立的应用资料档，不会迁移或覆盖旧 Preview 数据。

旧工作台、Swift/WebKit 样机和历史设计说明见[原 README](https://github.com/Ethereal-Space-one/grid-browser/blob/3dbd2d7fc82292ec02bd470c76bd8f8ff2bec7a7/README.md)；它们不是 Explore 的功能说明。
