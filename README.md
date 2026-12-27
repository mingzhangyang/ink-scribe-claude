# 墨语笔记 · InkScribe

小巧、快捷、有审美的 AI 知识视觉化创作工具。输入文本 → AI 智能编排 → 简单调整 → 导出精美作品。支持手写笔记与杂志海报，不是通用排版或专业图形编辑器。

- **前端**：Vite + React + TypeScript，纯客户端排版、贴纸编辑与图片导出
- **服务端**：Cloudflare Worker（同时托管静态资源与 `/api/*`），不依赖 Node.js / Express 常驻服务
- **站内 AI 整理**：通过 Cloudflare Workers AI binding 调用，模型 ID 与调用参数全部配置化；agent 也可用自己的模型整理，直接发布完整结构

## 功能

| 模块 | 说明 |
| --- | --- |
| 输入 | 点击“撰写”在弹窗中输入（宽屏按钮位于顶栏菜单左侧；手机上按钮固定在屏幕底部，以底部抽屉展开），生成后自动收起，画布占据主区域；⌘ / Ctrl + Enter 直接生成；手机上可按住抽屉标题栏下滑收起，软键盘弹出时抽屉自动抬到键盘上方；中英文文本，模板：通用整理 / 读书摘抄 / 会议纪要 / 课程总结 / 思想碎片；输出语言（跟随原文 / 中文 / English；跟随原文时由模型按原文的语言输出，非中文原文得到中文笔记时会要求模型修复）；详略（精简 / 标准 / 详细） |
| 上传文件 | 支持 TXT / Markdown（自动识别 UTF-8、UTF-16、GBK 编码）、HTML（去除脚本与导航）、Word .docx、文字型 PDF；点击上传，或把文件拖到原文弹窗或编辑页任意位置（自动打开原文弹窗）。文件在浏览器本地解析，只有提取出的文字会用于整理；文字超出上限时可一键截取。扫描件 / 图片 PDF 与旧版 .doc 暂不支持，会给出明确提示 |
| AI 整理 | `POST /api/structure` 返回经过校验的 `NoteStructure`（标题、线索、段落、重点词、总结、插图建议） |
| 版式 | 混合康奈尔手账（默认）、经典康奈尔、自由手账、简约手札、杂志海报（原生文档、AI 智能编排、模块编辑、Agent v2 发布；E6-A 六种印刷主题及自定义纸墨） |
| 纸张 | 方格纸、横线本、点阵纸、象牙白纸、纹理纸、牛皮纸、复古羊皮纸、雾蓝棉纸；页面 A4 / 3:4 / 1:1 / 长图 |
| 字体与墨水 | 5 款中文手写字体 + 4 款英文手写字体（均为 OFL），字号 / 行距 / 字距；碳素黑、钢笔蓝、复古棕、黛绿、波尔多红；三种荧光笔色 |
| 自然手写感 | 逐字基线浮动、墨色深浅、段落微旋转，幅度可调且可复现（同一笔记预览与导出一致）；“换一种笔迹” |
| 插图与贴纸 | 20 个内置手绘插图（受控 SVG 生成器绘制）；126 种装饰贴纸，分为胶带夹子、纸品标签、标注符号、印章痕迹、心情点缀、果蔬、动物、人物、流行语、公式、希腊字母、科学图示、交通工具、宇宙十四类（如和纸胶带、长尾夹、索引贴、邮票、手绘箭头、圈注、朱文印章、墨渍、压花、橙子、葡萄、辣椒，多色线条的小鸟、刺猬、小狗、侦探与公主；“夯”“卷”“赞”“王”“将”“帅”“酷”“给力”“躺平”“正能量”“太牛了”“YYDS”“Y”贴纸字、“完美”“同意”印章与“知行合一”方印；勾股定理、E=mc²、H₂O 等手写公式；α β γ δ ε θ λ μ π σ φ ω Δ Σ Ω 等常用希腊字母；苯环、DNA 双螺旋、抗体、原子模型、凸透镜光路、烧杯、显微镜等图示；汽车、高铁、轮船、飞机、火箭、星舰、卫星等交通工具；太阳、地球、土星、彗星、螺旋星系、黑洞、北斗七星、宇航员等）。公式、希腊字母与流行语都画成路径而不是文字（流行语的字形取自自带的开源字体），不依赖字体加载，预览与导出一致，点预览即可添加，选中后可换颜色与款式，面板记住上次的分类与每种贴纸的款式；可按中英文名称或颜色、款式名搜索（如“火箭”“rocket”“薄荷”），并显示最近使用的 6 种；拖拽、缩放、旋转、水平翻转、删除、层级调整、键盘微调 |
| AI 插图（可选） | `POST /api/doodle` 只返回受限图元规格（线、箭头、圆、矩形、折线），经校验后由本地生成器绘制，默认关闭 |
| 本地草稿 | 自动保存原文、笔记、样式、贴纸与插图，刷新后恢复；存储失败可重试，多标签页冲突暂停保存；可删除并关闭自动保存 |
| 笔记库 | `/library` 页面：在编辑器中“保存到笔记库”可把多条笔记（原文、笔记、样式、贴纸与插图）保存在本机 IndexedDB，不上传；显示是否有未保存到笔记库的修改，可另存为新笔记；换一段原文生成的笔记保存时新建条目，不会覆盖之前保存的笔记（同一原文重新生成仍更新原条目）；删除等操作在页面内确认，不依赖浏览器原生对话框；笔记库支持搜索、打开继续编辑、删除，以及导出 / 导入 JSON 备份。多标签页同时修改同一条笔记时不会互相覆盖，已删除的笔记不会被旧标签页恢复 |
| 内容微调 | 结构化编辑标题、日期、线索、段落、重点短语与总结 |
| 溢出处理 | 字体就绪后按实际尺寸适配页面；默认先缩小字号、再展开长图；固定页模式溢出时提示并阻止导出，保留全文 |
| 导出与分享 | PNG / JPG，1x / 2x / 3x；iPhone / iPad 上“下载图片”改为打开系统分享面板，选“存储图像”即可存入“照片”（不支持时仍下载文件）；复制 PNG 到剪贴板（不支持时提示并保留下载）；画布右下角的浮动分享按钮把笔记渲染为 PNG 并调起系统分享面板（浏览器不支持分享图片时改为下载）；字体按 unicode-range 分片按需内嵌 |
| Agent 发布与分享 | 任意 agent 无需注册或密钥即可调用 `POST /api/v1/notes`（作品为 `unlisted`，按 IP 限流并有每日上限，返回用于删除的 `manageToken`），提交 `schemaVersion: 1` 与已整理的 `note` 结构；不传原文，严格校验后保存，不调用 AI。`POST /api/v1/notes/validate` 可预检，发布返回查看链接 `/n/<id>`。详见 [docs/publishing.md](docs/publishing.md) |
| 图库 | `/gallery` 展示公开笔记，可按模板与语言筛选；可在编辑器中打开任意已发布笔记继续修改 |
| 使用说明 | `/guide` 提供中英文网页使用步骤、AI agent 接入指南、可复制的 JSON / curl 示例和常见问题；不执行 JavaScript 也能读取完整内容 |
| 隐私政策与使用条款 | `/privacy` 说明本地存储、AI 处理、发布、运行记录与删除；`/terms` 说明内容权利、分享与 agent 使用责任。均提供中英双语、可直接阅读的 HTML，并从菜单进入 |
| SEO 与 GEO | 首页、图库、使用说明、政策页面与笔记查看页由 Worker 注入标题、canonical、Open Graph、JSON-LD 和可读正文；提供 `robots.txt`、`sitemap.xml` 与 `llms.txt`；标志、图标与 OG 图由代码生成（`npm run brand`）。详见 [docs/seo.md](docs/seo.md) |
| 兜底 | AI 不可用时可一键“本地快速排版”（基于段落与关键词的抽取式整理，不调用模型） |
| 安装与离线（PWA） | 可安装到桌面或手机主屏幕（浏览器提供安装提示时，菜单中出现“安装应用”），以独立窗口打开，并提供“笔记库”“图库”快捷方式；Service Worker 预缓存应用外壳，离线时仍可打开编辑器与笔记库、编辑本机草稿、使用本地快速排版；用过的字体分片会缓存下来，笔记所需的分片都已缓存时离线也能导出图片，缺少分片时禁止导出、联网后重试；新版本下载完成后提示“刷新”。详见 [docs/pwa.md](docs/pwa.md) |
| 导航、语言与主题 | 右上角菜单集中放置编辑器、图库、使用说明入口与偏好设置，底部提供隐私政策和使用条款。界面支持中文 / English（首次访问按浏览器语言选择），外观支持浅色 / 深色 / 跟随系统，偏好保存在本机。笔记画布上的标签始终跟随笔记本身的语言 |

## 快速开始

需要 Node.js 22.19+。

```bash
npm install

# 无需 Cloudflare 账号：Worker 使用本地启发式整理器和示例插图（AI_MOCK）
npm run dev:mock

# 连接真实 Workers AI（需要先 `npx wrangler login`，AI binding 始终在远端执行并计费）
npm run db:migrate  # 本地 D1 需要 0008、0009 两张配额表
npm run dev
```

打开终端输出的地址（默认 <http://localhost:5173>）。

| 命令 | 作用 |
| --- | --- |
| `npm run dev` / `npm run dev:mock` | 本地开发（Vite + Cloudflare Vite 插件，在 workerd 中运行 Worker） |
| `npm run build` | 构建前端静态资源（`dist/client`）与 Worker（`dist/ink_scribe`） |
| `npm run preview` | 构建后在本地 workerd 中预览生产产物 |
| `npm run deploy` | 构建并通过 `wrangler deploy` 发布 |
| `npm run typecheck` | TypeScript 项目引用全量类型检查 |
| `npm test` | Vitest 单元测试（契约校验、Worker API、AI 输出解析、排版工具等） |
| `npm run test:e2e` | 浏览器验收测试：以 mock 模式构建并在本地 workerd 预览，用 Playwright 验证文件上传、生成、样式、贴纸、导出、iOS 存入照片的分享流程（模拟）、剪贴板、注入防护、错误提示、agent 预检与发布、五种版式长内容、图库、使用说明、政策页面、导航菜单、界面语言与主题、原文弹窗、移动端底部抽屉（软键盘避让、下滑关闭）、拖入文件与快捷键。会覆盖 `dist/`，部署前请重新 `npm run build`；首次运行需 `npx playwright install chromium`，或用 `PLAYWRIGHT_CHROMIUM_PATH` 指定本机 Chromium |
| `npm run test:visual` | 使用运行中的 mock 服务，在 Chromium、Firefox、WebKit 的 390px 中英文页面比较预览与 1x PNG。先运行 `npm run dev:mock`，并用 `npx playwright install chromium firefox webkit` 安装浏览器及其系统依赖；可用 `E2E_BASE_URL` 指定服务，`E2E_OUTPUT_DIR` 保存预览和导出图片 |
| `npm run db:migrate` / `npm run db:migrate:remote` | 应用 D1 迁移（本地 / 线上） |
| `npm run keys -- create --name … [--remote]` | 发放 API 密钥（另有 `list`、`revoke`），见 [docs/publishing.md](docs/publishing.md) |
| `npm run eval:models` | 对候选 Workers AI 模型做质量 / 延迟 / 成本评测，见 [docs/model-evaluation.md](docs/model-evaluation.md) |

> ⚠️ 不要用 `vite build --mode mock` 构建要部署的产物：mock 模式会把 `AI_MOCK=true` 写入生成的 Worker 配置。

## 架构

```text
Browser ── 输入 / 画布 / 样式 / 贴纸 / 导出（客户端完成排版与图片渲染）
   │ HTTPS JSON（同源）
   ▼
Cloudflare Worker ── 静态资源 + SPA 回退；/api/structure、/api/doodle、/api/config；
   │                   发布接口 /api/v1/notes、图库 /api/gallery；
   │                   首页、图库、说明/政策与查看页 /n/:id 注入 SEO 信息与正文，robots.txt、sitemap.xml、llms.txt
   └── D1：已发布的笔记与 API 密钥（哈希）
   │  校验 · 来源检查 · 限流 · 超时 · 修复重试 · 只记录元数据的日志与指标
   ▼ AI binding
Cloudflare Workers AI ── 配置化模型 ID，JSON 模式结构化输出
```

```text
shared/      前后端共享：发布契约与严格校验、NoteStructure / DoodleSpec 规范化、选项枚举、本地整理器
worker/      Worker：路由、配置与模型调用约定、提示词、AI 调用（超时/重试/修复）、限流、日志、
             发布接口与存储（D1）、页面 SEO 信息与站点地图
migrations/  D1 数据库迁移
src/         React 前端：状态（zustand）、版式、手写渲染、贴纸、导出、字体；本机草稿与笔记库（IndexedDB）
scripts/     模型评测脚本与评测集、API 密钥管理、品牌资源生成（scripts/brand）
tests/       Vitest 单元测试
e2e/         Playwright 浏览器验收测试
docs/        API、部署、模型评测、字体与导出说明
```

## 配置

所有配置都在 [`wrangler.jsonc`](wrangler.jsonc) 的 `vars` 中（字符串），修改模型无需改代码：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `AI_MODEL` | `@cf/qwen/qwen3-30b-a3b-fp8` | 结构化整理使用的模型（暂定默认，需按评测结果确认） |
| `AI_DOODLE_MODEL` | 同 `AI_MODEL` | AI 插图使用的模型 |
| `AI_API_STYLE` | 按模型 | `messages`（Chat 风格）或 `responses`（OpenAI Responses 风格） |
| `AI_RESPONSE_FORMAT` | 按模型 | `json_schema` / `openai_json_schema` / `json_object` / `none` |
| `AI_EXTRA_PARAMS` | 按模型 | 合并进模型输入的 JSON，例如 `{"reasoning_effort":"low"}` |
| `AI_TEMPERATURE` | `0.3` | 采样温度 |
| `AI_MAX_OUTPUT_TOKENS` | `2048` | 输出 token 上限（插图接口最多 1200）；输出超出时会要求模型压缩篇幅重新生成一次 |
| `AI_TIMEOUT_MS` | `45000` | 单次模型调用超时 |
| `AI_MAX_RETRIES` | `1` | 输出不合规或上游繁忙时的修复/重试次数（仅在前一半时间预算内重试） |
| `AI_GATEWAY_ID` | 空 | 可选，经 AI Gateway 调用（默认关闭网关正文日志） |
| `AI_DAILY_LIMIT` | `500` | 全站每天（UTC，北京时间早上 8 点起算）最多调用模型的次数，修复重试另计一次；达到后返回 `AI_RATE_LIMITED`，编辑器提供本地快速排版。`0` 停用 AI 调用。无法确认 D1 配额时暂停真实调用，返回 `503 AI_UNAVAILABLE` |
| `AI_DAILY_LIMIT_PER_CLIENT` | `50` | 其中每个客户端 IP（IPv6 按 /64 网段）每天最多调用模型的次数，共用出口 IP 的用户合并计算。`0` 停用 AI 调用；不需要单独限制时设为不小于 `AI_DAILY_LIMIT` 的值 |
| `MAX_INPUT_CHARS` | `12000` | 原文最大字数 |
| `MAX_BODY_BYTES` | `81920` | 请求体字节上限（流式读取时强制执行）；实际取值不低于 `MAX_INPUT_CHARS × 6 + 8KB`，保证转义为 `\uXXXX` 的中文 JSON 也能完整发送 |
| `RATE_LIMIT_PER_MINUTE` | `12` | 未配置 Rate Limiting 绑定时的单实例内存限流阈值 |
| `DOODLE_API_ENABLED` | `false` | 是否启用 `/api/doodle` |
| `DOODLE_CACHE_TTL_SECONDS` | `86400` | AI 插图缓存时长（只缓存校验后的图元，缓存键为哈希） |
| `ALLOWED_ORIGINS` | 空 | 额外允许跨源调用 AI 接口的来源，逗号分隔 |
| `PUBLIC_BASE_URL` | `https://scribe.orangely.xyz` | 分享链接使用的站点地址；为空时使用请求的域名。本地开发与 mock 构建中自动清空 |
| `DEFAULT_TIMEZONE` | `Asia/Shanghai` | 发布时自动补全笔记日期使用的时区 |
| `API_RATE_LIMIT_PER_MINUTE` | `30` | 未配置 Rate Limiting 绑定时，每个 API 密钥（免密钥调用按 IP）每分钟的请求上限 |
| `ANON_PUBLISH_DAILY_LIMIT` | `500` | 24 小时内全站免密钥发布的上限；`0` 关闭免密钥发布 |
| `ANON_PUBLISH_DAILY_LIMIT_PER_CLIENT` | `20` | 24 小时内每个客户端 IP（IPv6 按 /64 网段）免密钥发布的上限；`0` 关闭免密钥发布 |

另有一个建议设置的 Secret `CLIENT_HASH_SECRET`，用于保护客户端 IP 的哈希，见 [docs/deployment.md](docs/deployment.md#secret)。

“按模型”的默认值来自 [`worker/config.ts`](worker/config.ts) 中的 `MODEL_PROFILES`，覆盖了 Qwen、Llama、Mistral、Gemma、GLM、DeepSeek、gpt-oss 等候选模型的调用约定。

## 安全与隐私

- 浏览器从不直接调用模型，也不接触任何凭据。
- 整理接口不把原文和模型输出写入发布数据库，应用日志与 Analytics Engine 指标只记录长度、耗时、token 数、错误码等元数据（有单元测试保证应用日志不含原文）。基础设施的数据处理与保留另见 `/privacy`。
- 网页生成的模型输出经过规范化：只保留契约字段、清理 HTML/控制字符、限制长度与数量，重点词必须逐字出现在正文中。agent 发布采用单独的严格契约；不合规数据返回带字段路径的 `422`，不会静默截断或丢弃内容。
- 插图只接受受限图元规格；SVG 由本地生成器以 React 元素渲染，不使用 `innerHTML`，不允许脚本、事件处理器、外部资源或 URL。
- AI 接口检查 `Origin`，拒绝其他站点借用浏览器调用；按客户端 IP 限流（IPv6 按 /64 网段），并有全站与每个客户端的每日调用上限；静态资源带 CSP 等安全响应头（[`public/_headers`](public/_headers)）。
- 上传的文件只在浏览器内解析（PDF 使用按需加载的 pdf.js，CMap 文件同源提供），文件本身不会发送到服务器。
- 免密钥发布只能 `unlisted`，按 IP 限流并有每日上限；只保存客户端 IP 的哈希（设置 `CLIENT_HASH_SECRET` 后为 HMAC，30 天后清除）与 `manageToken` 的哈希。API 密钥同样只存哈希、可吊销。发布必传契约版本和完整结构，不接收原文。笔记 ID 为 128 位随机数，`unlisted` 笔记不进入图库并带 `noindex`，持有链接者仍可读取；新作品入库与读取均按其契约版本校验。
- 编辑器默认将原文、笔记、样式、贴纸与插图作为草稿保存在本机 IndexedDB，不自动同步服务器；刷新后自动恢复。可随时“删除草稿并停止保存”，移除保存的文档并关闭自动保存；关闭状态、当前画面和 localStorage 偏好仍保留。选择 AI 整理时仍会发送输入文字。

## 文档

- [API 与数据契约](docs/api.md)
- [发布接口、查看页与图库](docs/publishing.md)
- [部署与运维](docs/deployment.md)
- [品牌资源、SEO 与 GEO](docs/seo.md)
- [Workers AI 模型选择与评测](docs/model-evaluation.md)
- [字体、导出与浏览器兼容](docs/fonts-and-export.md)
- [杂志海报：原生文档、E6 主题系统与分阶段路线图](docs/editorial.md)
- [安装与离线（PWA）](docs/pwa.md)
- [首次创作体验、统计口径与报告](docs/first-creation.md)

## 许可证说明

手写字体均使用 SIL Open Font License 1.1（霞鹜文楷屏幕阅读版、龙藏体、马善政楷书、站酷快乐体、志莽行书、Kalam、Caveat、Patrick Hand、Indie Flower），随静态资源一起分发，详见 [docs/fonts-and-export.md](docs/fonts-and-export.md)。

## 本地草稿

编辑器仅保留一份当前工作草稿，保存在本机 IndexedDB，与 API 发布的服务端笔记独立。
关闭页面前请确认状态为“草稿已保存在本机”。这不是云端备份：浏览器清理站点数据、隐私窗口结束或设备损坏仍会丢失草稿，重要作品请及时导出图片。

原文、未完成的内容字段、外观（包括手写随机种子）、贴纸和 AI 插图会一起保存；网络请求状态、错误及选中项不恢复。
多个标签页从同一版本编辑时，只有先提交的一页能保存，另一页显示冲突并保留当前编辑，恢复最新草稿前需要确认。
“删除草稿并停止保存”会删除持久化内容，保留不含内容的关闭标记，阻止旧标签页恢复已删除内容；当前页面仍可编辑和导出。
未知版本或损坏草稿不会被静默覆盖，用户可选择删除并重新开启。初次示例笔记不会自动生成草稿。

E6-B：以作品预览为中心的轻量原生内容编辑：点选、修改、添加、复制、删除、上下移动、撤销重做及导出。E6-C/D 暂停；E6-E 聚焦 AI 智能编排，E6-F 聚焦质量、性能、移动端和创作效率。详见 [路线图](docs/editorial.md)。

### U1 · 统一视觉外观

五种版式共享六套视觉主题与自定义纸墨；显式选择主题后可跨版式保留。新增独立的文字风格（版式推荐、手写、印刷、手写标题 + 印刷正文），复用全部现有字体。主题预设可使用自选纸张和墨水，标注色仍独立。旧笔记、原生海报和已有发布链接缺少 U1 字段时保持旧外观；选择「版式原风格」可恢复原版式默认。预览、适配、分享、PNG/JPG 和 Agent 发布共享外观解析，不增加字体、依赖或文档版本。原生海报的版式锁定不在 U1 修改范围内。

### U2 · 统一轻量内容编辑

五种版式都可直接点击画布上的标题、日期、线索、正文或总结来定位编辑；未转换海报模块映射回原始段落，原生海报仍使用其稳定模块 ID。内容面板提供键盘可操作的定位选择与统一撤销/重做；一次字段输入会话或图示手势占一条历史，段落复制/移动/删除与所属图示一起撤销；复制受原有数量上限保护。贴纸的添加、删除、拖动、换款与清空也在同一份历史中，画布右上角的按钮和 Ctrl/⌘+Z 在任何面板下都能用（文字输入框内仍是浏览器自带的撤销）。历史最多 30 条、不持久化；打开另一份文档或明确转换原生海报时清空。

重新生成同样占一条历史：画布上方会提示可以恢复上一版，撤销时内容、贴纸、笔迹与笔记库条目一起换回。由另一段原文生成的是另一篇笔记，旧贴纸不带过去，但可以一键带回。填入示例或导入文件替换原文时，自己写的文字会留着，可在原文弹窗中切换回来（刷新页面后不保留）。手机点选仅定位，不自动弹键盘；编辑选框不会进入导出图片。没有新文档契约或排版引擎。

### U3 · 内容语义化编排统一

五种版式共享原有语义模块与一次 AI 整理流程。康奈尔在主体笔记内支持编号步骤、真实数字、观点与逐字引语；自由手账增加知识卡片与对比；简约手札再支持双栏；海报保留完整模块库。标题强调贯穿全部版式。不兼容模块以原正文展示，切回兼容版式恢复编排。既有普通段落与本地快速排版不强制转换；数据和引语使用同一套严格原文校验。仅已存在的特殊模块复用原有结构化编辑，不为普通段落增加复杂控件。

### U4 · 内容兼容与架构收敛

原生文档可以切换全部五种视觉版式：康奈尔使用已有章节标题作为左侧栏，自由手账使用卡片，简约手札按单栏阅读；没有可用标题时不虚构线索或总结。保持原模块、ID、嵌套内容、编辑历史与唯一正文来源，不转换为六段笔记。草稿、笔记库、备份、v2 Agent 发布、图片导出保存所选版式；原生 v2 未指定版式仍默认杂志海报。客户端与 Worker 共用一次生成的语义校验，普通笔记不再丢失 AI 返回的有效模块。无新增依赖、存储格式或数据库迁移。保留普通笔记的旧版式和编辑契约。
