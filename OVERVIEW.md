# Mask · 本地 AI 角色扮演系统 — 交付概览

一个本地优先、模型无关的 AI 角色扮演聊天系统（类 SillyTavern），数据全部存于本机，可在 macOS 与 iPhone 上运行。

## 已完成功能

**1. 角色管理（增删改查 + 搜索）**
- 角色库网格展示头像 / 名称 / 描述 / 标签
- 表单新建 / 编辑（名称、描述、性格、场景、开场白、示例对话、标签、话痨程度）
- 删除二次确认（级联清除该角色全部聊天、记忆、世界书）
- 按名称 / 描述 / 标签实时筛选

**2. 角色卡导入 / 导出**
- 导入：PNG（tEXt/zTXt/iTXt 内嵌 JSON 元数据）、JSON；兼容 SillyTavern / TavernAI **V1 + V2**；自动解析名称/性格/场景/开场白/示例；**批量导入**多文件
- 手机端可直接粘贴 AI 输出的 JSON，识别后在角色编辑器里核对并保存，无需先创建文件；系统提示词、备用开场白等字段随卡片保留
- 导出：单角色导出 PNG（头像内嵌元数据）或 JSON（V2 规范）

**3. 长期记忆系统**
- 对话后**自动抽取**事实 / 偏好 / 事件 / 关系（LLM 抽取 → 向量化存储）
- **RRF 融合检索**（向量相似度 + FTS5 关键词），跨会话自动注入上下文
- 记忆管理页：查看 / 手动删除 / **核心记忆锚定**（始终注入）/ 手动添加（`@记住：xxx` 速记）
- 对话过长时**自动摘要**压缩上下文

**4. 聊天交互**
- 一对一多轮对话，**流式逐字响应**
- **停止生成**（中止上游后把已写出的内容照常保存）
- **重新生成**：可对任意一条回复「从这条重新生成」，后续消息作废
- **Swipe 版本栈**：重生成保留旧版本（`‹ 2/3 ›` 左右切换），不再物理删除
- **消息编辑**：任何消息可内联编辑；改用户消息可「保存并重新回复」
- **自动续写**：模型被 `max_tokens` 截断时自动接着写（最多 2 段）
- **拒答自动重试**：模型跳出角色道歉时自动重试最多 3 次
- **朗读**：任意助手回复可 TTS 朗读（长文本自动分段）
- 聊天中**随时切换角色**（角色切换弹窗）
- 每个角色可选择气泡/剧情/视觉小说模式；文本回复按原文保留，语音合成单独分句
- 支持角色背景图、表情立绘，以及有限标签的状态栏、数值进度条（不会执行角色回复里的 HTML）
- 可在角色编辑中选择「沉浸式双栏」：桌面显示角色封面档案与剧情聊天，手机通过聊天顶部「角色资料」打开档案面板
- **备用开场白可选**：新建会话时从 first_mes + alternate_greetings 里挑一条

**5. 世界书（Lorebook）**
- 关键词触发条目，对话命中时自动注入背景设定；启用/停用/优先级/深度/区分大小写
- **常驻条目**（不看关键词始终注入）、**次级关键词**（必须同时命中）、**触发概率**、注入位置
- 支持批量导入 SillyTavern 世界书 JSON（`POST /api/lorebook/:id/import`）

**6. 界面风格（PC / 手机两套）**
- **电脑端（macOS / Windows App）**：使用 **Electron 桌面应用**（`npm run desktop`），左侧为角色栏、右侧为聊天页，类似 Telegram Desktop。窗口为原生 macOS 风格（隐藏标题栏 + 红绿灯）。
- **手机端（iPhone 浏览器 / 添加到主屏）**：微信 / WeChat 风格消息列表首页（顶部「消息」标题 + 搜索 + 列表 + 底部 Tab：消息 / 角色 / 我），点击角色进入聊天页。
- **PWA / 主屏模式**：`manifest.webmanifest` + `apple-mobile-web-app-*`，standalone 下用 `visualViewport` 驱动 `--app-height`，输入区不会被软键盘顶出屏幕；输入框字号锁 16px，避免 iOS 聚焦时自动放大把发送按钮挤出屏幕。
- 支持明暗主题切换（设置 → 外观）。

**7. 用户人设（Persona，可选）**
- **不需要也能用**：关系由角色卡决定，卡片里的 `{{char}}` / `{{user}}` 会自动展开（角色名 / 你的昵称）
- 想固定身份时：多套人设（名字 / 称呼代词 / 设定），一套标默认；会话级可覆盖
- 有设定时写进提示词 `【你的对话对象】` 段，避免模型瞎编名字
- 通话链路同样生效

**8. 成人向（NSFW）**
- 仅对 `nsfw=1` 且 `minor=0` 的成年角色生效；`minor=1` 一律不放开（含生图 403），这是硬护栏
- 四档强度：轻（暧昧张力）/ 中（挑逗不直白）/ 高（直白描写）/ 极限（完全露骨 + 反审查规则）
- 全局称呼、词库（prefer / require，可一键载入内置表达包）、全局行为指令；角色可另加自己的成人设定
- 反软化：禁止用时间跳跃、场景切换、事后概述、省略号替代正在发生的描写
- 字数下限兜底（默认 280 字，可调/关闭）+ 截断自动续写 + 拒答自动重试，见「聊天交互」

**9. 非功能**
- 数据本地存储（SQLite 文件），角色间数据完全隔离
- 首次升级既有数据库前自动保存 `mask.db.pre-migrations.bak`，随后应用版本化迁移
- 模型无关：OpenAI 兼容（OpenAI / DeepSeek / 通义 / 本地等）+ Gemini，API Key 仅存本机
- 启动时终端自动打印欢迎语与 **iPhone 局域网访问地址**（电脑端走 App，无需浏览器地址）
- 设置页可 **测试对话连接 / 测试 Embedding**，并导出全部数据（JSON）或整库文件（mask.db）
- 聊天记录只做摘要压缩，**不会删除任何历史消息**（prompt 侧按 token 预算裁剪窗口）

## 默认模型参数（需自行填写 API Key）

项目启动时自动写入以下不含密钥的模型参数（仅补全缺失字段，不覆盖你已填的有效值）：

**对话模型 — DeepSeek**
- Provider：`openai`（OpenAI 兼容）
- Base URL：`https://api.deepseek.com/v1`
- Model：`deepseek-chat`

**Embedding 模型 — 硅基流动（SiliconFlow）**，用于语义向量记忆
- Base URL：`https://api.siliconflow.cn/v1`
- Model：`BAAI/bge-large-zh-v1.5`

> 项目不再内置 API Key。首次使用需在「设置」中填写对话与 Embedding 的 Key；已有本地数据库中的配置不会被覆盖。

可在「设置」中修改或替换为其它服务商 / 模型。

## 技术决策（关键说明）

- **数据库**：采用 Node 内置 `node:sqlite`（需 `--experimental-sqlite` 标志）。原计划用 `better-sqlite3`，但在本机（macOS 12 / Intel x64）原生编译产物缺失、预编译二进制下载失败，故改用零依赖、随 Node 22 自带、且完整支持 **FTS5** 的 `node:sqlite`，彻底规避原生编译风险。
- **桌面 App 与 node:sqlite 兼容**：当前 Electron 30 内置 Node 20 不含 `node:sqlite`，因此桌面端由 Electron 主进程**另起一个独立 Node 22 子进程**运行 Express 服务，Electron 仅负责窗口渲染，规避版本不兼容。桌面主入口为 `desktop/main.cjs`。
- **向量检索**：向量以 `Float32Array` 二进制存入 SQLite BLOB，JS 内做余弦相似度；与 FTS5 关键词结果用 **RRF（k=60）** 融合。未配置 Embedding 时自动降级为仅关键词检索。
- **PNG 元数据**：自实现 tEXt 块读写 + CRC32，无第三方依赖；占位 PNG 用 zlib 现生成，避免手写 base64 出错。

## 如何运行

```bash
cd mask
npm run install:all      # 首次：安装后端 + 前端 + Electron 依赖
```

**电脑端（推荐，桌面 App）**
```bash
npm run desktop          # 启动 Electron 桌面应用（左侧角色栏 + 右侧聊天）
```
> 桌面 App 会在内部自动拉起本地服务（独立 Node 22 进程，使用 node:sqlite），无需手动起服务。

**手机端（iPhone 浏览器）**
```bash
npm start                # 生产：单端口 http://localhost:3000
# 或 npm run dev          # 开发：前端 :5173 + 后端 :3000
```
然后在 iPhone 浏览器打开启动日志里打印的局域网配对链接。首次访问会保存本站 Cookie，后续可直接从书签进入。

> 注意：后端服务使用 `node:sqlite`，相关脚本已带 `--experimental-sqlite` 标志，不要直接 `node server/index.js`（桌面 App 由 Electron 内部正确处理）。

启动后终端会打印类似下面的欢迎语与移动端配对链接：

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  欢迎使用 Mask 本地 AI 角色扮演系统
━━━━━━━━━━━━━━━━━━━━━━━━━━

  移动端浏览器访问地址
    [en1] 普通 http://192.168.1.7:3000/pair?token=<本机生成的配对令牌>
```

首次使用：
1. 电脑端打开桌面 App，在「设置」中配置模型 API Key 后即可聊天。
2. 「新建角色」或到「角色」页导入角色卡。
3. 手机端用 iPhone 浏览器打开启动日志中的配对链接，在微信风格消息列表里点击角色聊天。语音功能需先信任本机 CA，再打开日志中的 HTTPS 配对链接。

## 文件结构

```
mask/
├── package.json            # 后端 + Electron 依赖 / 启动脚本
├── desktop/
│   ├── main.cjs           # Electron 主进程（CommonJS）：拉起 Node 22 子进程跑服务 + 创建窗口
│   ├── preload.cjs        # 预加载脚本：暴露 maskDesktop 标记
│   └── assets/
│       ├── icon.png       # 应用图标（PNG，窗口与 dock 使用）
│       └── icon.icns      # 应用图标（ICNS，macOS 打包使用）
├── server/
│   ├── flags.js           # 启动参数 → 环境变量（--dev / --no-listen，跨平台脚本用）
│   ├── index.js           # 入口：路由聚合 / 静态托管 / 监听 / 启动横幅 / 默认配置落库
│   ├── config.js          # 路径与数据目录
│   ├── db.js              # node:sqlite 连接与事务
│   ├── db/migrations.js   # 版本化迁移（v1–v10，含 FTS5 trigram 触发器）
│   ├── db/repositories/   # 角色、会话消息、记忆、世界书、媒体数据访问
│   ├── chat/              # 对话编排（续写/拒答重试/预算裁剪）、上下文构建、文本切分
│   ├── llm.js             # OpenAI/Gemini 流式对话 + 补全 + 默认配置 + 超时/中止
│   ├── embeddings.js      # OpenAI/Gemini 向量化 + 余弦
│   ├── memoryEngine.js    # 抽取 / RRF 检索 / 锚定 / 摘要 / 去重编辑
│   ├── adultStyle.js      # 全局成人风格（四档强度 + 反软化规则）
│   ├── card.js            # V1/V2/V3 角色卡解析与构建
│   ├── cardFlags.js       # nsfw / minor 标记识别（导入与 AI 建档共用）
│   ├── cardGenerator.js   # AI 生成 / 增量修改 / 扩写
│   ├── png.js             # tEXt 读写 + CRC32 + 占位 PNG
│   └── routes/            # characters / chat / memory / lorebook / settings / cards / cardAI / images / voice / data
└── client/                # React + Vite + Tailwind 前端
    ├── public/manifest.webmanifest  # PWA（添加到主屏）
    └── src/
        ├── api.js, App.jsx, index.css (设计系统)
        ├── hooks/useMediaQuery.js
        ├── components/    # Avatar / Modal / Toast / Icons / Sidebar
        └── pages/         # ChatsPage / Characters / Chat / Editor / Memory / Lorebook / Import / Settings
```

## 已知限制 / 后续可扩展
- 记忆抽取与摘要依赖 LLM，未配 Key 时不工作（属预期）。
- 当前为单机本地使用，局域网客户端需要一次性配对；配对令牌保存在本机数据目录。局域网 HTTP 无传输加密，使用语音及私密数据时请走 HTTPS 并先信任本机 CA。
- Embedding 暂以 OpenAI 兼容 / Gemini / 硅基流动为主；可后续接入本地向量模型实现完全离线语义检索。
- 世界书目前按最新用户消息匹配，可扩展为对最近若干轮上下文扫描。
- 桌面 App 打包：`npm run pack:mac`（`desktop/assets/icon.icns`）/ `npm run pack:win`（`desktop/assets/icon.png`）；`npm run desktop` 开发模式使用 `desktop/assets/icon.png`。
- 尚未实现：分支树（同一节点分叉成独立时间线）、群聊 / 多角色同场、上下文预算可视化、人设 Persona、多 provider 抽象（TTS/ASR/识图/生图仍固定硅基流动）。
