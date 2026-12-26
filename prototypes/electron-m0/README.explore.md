# Grid Explore · 搜索、读原文、按需分支

这是独立于 Grid Preview 0.2.3 的 Grid Explore 0.3.0 预览；不是旧工作台的升级替换。不会迁移旧版资料。在当前开发分支，`npm start` 和 `npm run start:explore` 都进入 Explore；此前发布的标签请使用其对应文档。使用源码需要 Node.js 22.12+。

```sh
cd prototypes/electron-m0
npm ci
GRID_EXPLORE_SAMPLE=1 npm run start:explore
```

1. 空白标签的正文只有输入框。输入「SQLite 和 PostgreSQL 有什么不同？」并回车。输入框会停在资料来源上方，顶栏仍用来管理问题。
2. 点来源打开原网页，点「返回」回到刚才的资料及滚动位置。
3. 点「继续查」展开方向；点方向直接查，点铅笔只编辑。点方向下方的编号只定位到已有资料，不发起搜索。点「返回上次检索」可回到父查询；已有的下级查询也能在面板中重开。
4. 点工具栏的 `＋` 新建问题标签；试第二个查询「PostgreSQL 备份 手册」，再切回第一个标签。已有检索时在上方输入新问题会创建标签，旧问题和分支保留；当前检索词不变时按回车仍停在同一轮（包括刷新轮），不会重复调用搜索。每个标签分别维护检索词、草稿、分支和阅读位置。原网页也保留在自己的标签中；读原文时可前进、后退、刷新，切换标签不会把网页串到别的问题里。
5. 顶栏「记录」分为「最近关闭」和「本次访问」。本次访问以每次成功检索的标签和轮次区分相同检索词，已有记录可以直接返回，不必重新检索。本次访问可清空且不写盘。清空不会取消正在进行的检索或网页加载，也不会清除收藏与网页的前进、后退。顶栏星标收纳检索问题；打开原网页后用阅读工具栏的星标收藏当前网页。收藏可直接从列表移除，不必打开网页。收藏和「减少动效」保存在本机。收藏文件无法读取时会保留原文件，收藏操作停用，但搜索仍可继续。
6. 退出后可恢复问题标签、已执行的探索分支和来源摘录。顶部输入和「继续查」里尚未发送的文字分别保存在各自的分支；切去父分支、其他问题或重新打开「最近关闭」时不会覆盖。返回原分支再打开对应编辑框即可继续；恢复不会重新请求搜索、模型或原网页。写盘失败不会把标签关掉。
7. 如果探索记录读不出来，原文件不会被自动覆盖。新输入不能保存时，退出会提示；选「继续使用」并可复制当前草稿，或用「导出全部草稿」将多个标签里的未保存输入带走。

## 从上一个 Explore 预览版升级

先退出 Grid Explore，并备份当前资料目录，至少保留工作区 `explore-workspace.json` 和收藏 `explore-favorites.json`（样例档使用带 `sample` 的文件名）。新预览可以读取旧工作区，新检索时间、分方向草稿或精确轮次收藏写入后，旧预览可能读不了更新后的资料。要退回旧预览，先退出新版、保留新版资料副本，再使用升级前的备份；不要混用同一份资料目录。旧 Grid Preview 的资料不会迁移。

收藏问题时绑定的是当时的检索轮次；回到可用记录不联网。记录不存在时会提供单独的「重新检索」入口。资料区的「重新查」会新开一轮，不覆盖上一次的结果。搜索摘要与原文不是同一份材料。

## 接实际搜索

不带 `GRID_EXPLORE_SAMPLE=1` 运行 `npm run start:explore`。在右上角「设置 → 连接搜索和模型」填写 DeepSeek Search 和可选的 DeepSeek 模型 API 密钥；也可使用 `GRID_SEARCH_API_KEY` 和 `GRID_MODEL_API_KEY`。可不配置模型：搜索与读原文不受影响，可以自己写下一步。直接打开网址不需要 API 密钥。密钥只在内存，搜索和模型可单独断开。模型仅接收问题和有限的搜索摘录，不读取浏览网页或登录内容，不自动选择分支，不给结论。

固定样例不调用搜索或模型 API，但来源链接会打开原网页。原网页在独立 WebContentsView 中；预览没有开放弹窗、下载或网站权限，不替代日常使用的完整浏览器。关闭标签会关掉对应的原网页视图。原文打不开时，可以重试、返回资料，或主动交给系统浏览器。不会在重启时恢复网页历史、重开原文阅读窗口、重放登录或重发表单。独立网页空间可能保留站点 Cookie 和本地站点数据；清除探索记录不会清除这些数据。原文入口只允许以 GET/HEAD 加载顶层网页，如要提交表单，请先打开系统浏览器并在网站上自行操作。此入口不支持下载、弹窗或网页自动操作。

## 复测

```sh
npm run test:explore
npm run test:explore:e2e
GRID_NO_KEYS=1 npm run test:explore:e2e
npm run test:explore:reader
npm run test:explore:release
npm run test:explore:close
npm run test:explore:drafts
npm run test:explore:refresh
```

Electron 集成测试用临时资料档和拦截的原网页夹具，覆盖多标签、来源返回、迟到模型响应、失败分支、收藏与偏好读回，以及网页导航、标签恢复、历史清空和单独断开模型。Linux 无显示器时可在构建后以 Electron 参数 `--ozone-platform=headless --disable-gpu` 运行 E2E 脚本。固定样例测试不代表已联调实际 API。


## macOS 候选包

在 macOS 上用已安装的 Electron 构建独立的候选应用，不覆盖 `Grid Preview.app`：

```sh
npm ci
npm run package:mac
npm run test:package:mac
```

输出在 `.local/explore/`。本地打包只做临时签名，不做 Apple 公证。此预览仅面向愿意测试的 Apple Silicon Mac 用户，不作为稳定版或系统安全提示的替代。归档检查读取 ZIP 的 SHA-256 清单，解压后核对版本、架构、Bundle ID 与签名，再从临时资料档启动。也可把实际交付的 ZIP 路径传给 `npm run test:package:mac -- /path/to/Grid-Explore.zip`；对应的同名 `.sha256` 或发版用的 `SHA256SUMS.txt` 应放在旁边。打开已经构建的本地应用但不验 ZIP，可用 `npm run test:bundle:explore`。

新版 CI 将共享契约与 Explore 检查作为门禁。旧 Preview 的 DOM、原生回归与 Swift 样机检查留在独立归档工作流；它不会在 Explore 提交上自动运行。需要调查旧工具时，可在 `archive-check/**` 分支运行该工作流，或从本地显式执行 `npm run start:legacy`、`npm run test:legacy`、`npm run package:legacy:mac` 和 `npm run test:package:legacy`。旧版已发布包和资料保持原样。候选包、日志和源码均不包含 API 密钥。
