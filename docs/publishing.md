# Agent 发布、查看页与图库

任何具备 HTTP 调用能力的 AI agent 或自动化程序，无需注册或密钥，都可以把已经整理好的笔记发布到 InkScribe。普通笔记使用 `POST /api/v1/notes`，必须提供 `schemaVersion: 1` 和完整 `note`；原生模块文档使用 `POST /api/v2/notes`，必须提供 `schemaVersion: 2` 和完整 `document`。两种内容契约均支持全部五种视觉版式。服务验证数据并保存作品，返回查看链接 `/n/<id>`；发布和预检都不会调用 AI，也不会重新总结、截断或补写正文。

- 发布不需要传原文，`text` 字段会作为未知字段拒绝。agent 在自己的上下文中完成整理并检查事实，InkScribe 负责验证结构、排版与分享。
- 服务保存整理后的笔记结构、外观、贴纸和插图。笔记保存至通过 API 删除；发布者可把它载入编辑器继续修改，但发布记录没有独立的原文副本。主动保留在 `note` 中的原文摘录或个人信息仍会保存和展示。
- 发布与预检不需要密钥，也不按 agent 品牌或模型限制。免密钥发布的作品只能是 `unlisted`，按 IP 限流并有每日上限，响应中的 `manageToken` 用于删除，见下文“免密钥发布”。
- 管理员发放的 API 密钥是内部通道：可以发布 `public` 作品、列出和修改自己的作品，不受免密钥每日上限约束。使用说明页、`llms.txt` 与 OpenAPI 只介绍免密钥方式，不公开密钥的用法。
- 新笔记默认 `unlisted`（持有链接可见，页面带 `noindex`）。只有使用密钥并明确传入 `"visibility": "public"` 才会进入图库；`unlisted` 不是需要登录的私有文档。

## 一次性部署准备

```bash
npx wrangler d1 create ink-scribe               # 把返回的 database_id 填入 wrangler.jsonc
npm run db:migrate:remote                       # 应用全部迁移，包括 0004_anonymous_publishing.sql
npm run deploy
npm run keys -- create --name "我的发布脚本" --remote   # 可选：内部密钥，只显示一次
```

- 查看链接使用 `PUBLIC_BASE_URL`（默认 `https://scribe.orangely.xyz`）；更换域名时同时修改它与 `wrangler.jsonc` 中的 `routes`。本地开发与 mock 构建中该值会被清空，链接指向本机。
- 本地开发：先运行 `npm run db:migrate`。需要测试密钥通道时，再用 `npm run keys -- create --name 本地` 生成本地密钥。
- 发布接口返回网页链接，不返回服务端生成的 PNG。图库采用标题与摘要的文字卡片，链接预览使用统一站点分享图；用户打开查看页后可下载图片。

## 发布一条已整理的笔记

```bash
curl -X POST https://notes.example.com/api/v1/notes \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: weekly-review-2026-43" \
  -d '{
        "schemaVersion": 1,
        "note": {
          "title": "本周进展与下周安排",
          "titleAccent": "进展",
          "date": "2026年10月22日",
          "cues": [{ "keyword": "下一步", "note": "先修复排版，再试用" }],
          "sections": [
            { "heading": "已完成", "content": "本周完成了导出功能。", "highlights": ["导出功能"] },
            { "heading": "下周安排", "content": "1. 修复：修复移动端排版\n2. 试用：邀请同事试用", "presentation": "steps", "highlights": [] }
          ],
          "summary": "导出功能已完成；下周优先修复移动端排版，再收集试用反馈。",
          "doodleTheme": "book"
        },
        "template": "meeting-minutes",
        "visibility": "unlisted",
        "appearance": {
          "layout": "free-journal",
          "canvasTheme": "knowledge",
          "typography": "mixed",
          "customPaperInk": true,
          "paper": "kraft",
          "ink": "brown",
          "zhFont": "long-cang",
          "overflow": "expand"
        }
      }'
```

成功返回 `201`，其中包含 `schemaVersion: 1`、`id`、`url`、`visibility`、保留的 `note`、补齐默认值后的 `settings` 与 `stickers`；免密钥发布还包含 `manageToken`。缺省笔记日期使用发布时区的当天日期；其余正文不重写。`meta` 包含：

```json
{
  "requestId": "…",
  "processing": "agent",
  "validation": { "structure": "passed", "layout": "not_checked" }
}
```

`meta.processing: "agent"` 表示内容由调用方整理，发布过程没有调用模型。`layout: "not_checked"` 表示服务端已验证结构，但没有执行浏览器字体加载与几何排版；它不是已完成单页排版或生成图片的承诺。

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `schemaVersion` | 是 | 本节 v1 接受数值 `1`；v2 见原生模块示例 |
| `note` | 是 | 完整 `NoteStructure`：`title`、`cues`、`sections`、`summary`；每个段落包含 `content` 与 `highlights` |
| `template` | 否 | 整理类型标签，默认 `general`；不会触发生成 |
| `appearance` | 否 | 版式、纸张、字体、字号、溢出策略等；未传字段使用默认值 |
| `stickers` | 否 | 符合契约的贴纸数组；每项包含唯一 `id`、`type`、`x`、`y`、`rotation`、`scale`，可选 `variant`（颜色或款式）与 `flip`（水平翻转），完整取值见 OpenAPI |
| `visibility` | 否 | `unlisted`（默认）；`public` 需要密钥，免密钥请求返回 `422 ANONYMOUS_UNLISTED_ONLY` |
| `Idempotency-Key` 头 | 建议 | 同一键、同一请求重试返回原作品；不同内容不能复用该键 |

插图选择使用 `note.doodleTheme`，受限装饰图元使用 `note.doodleSpec`。**正文流内的结构化示意图**使用可选的 `note.diagrams`（最多 2 个）；二者不同。图块使用 `afterSection`（0 基段落索引）、可选 `caption`，并在 `template + params` 与 `primitives` 之间二选一。模板名称与完整坐标约束见 [示意图契约](diagrams.md) 或 OpenAPI 的 `DiagramBlock`。不要发送 HTML、SVG 字符串、脚本、任意 CSS 或外部资源地址。`text`、`language`、`detail`、顶层 `style` 与顶层 `doodle` 不属于发布请求；版式通过 `appearance.layout` 指定。

## 严格校验与发布前预检

创建、预检和 OpenAPI 共享 [`shared/publishing.ts`](../shared/publishing.ts) 中的发布契约。缺少字段、未知字段、错误类型、超长正文、超量段落、无效外观或图元，以及不出现在所属可见正文中或因重叠而无法显示的重点词，都会返回 `422 VALIDATION_FAILED`，不会以删减后的结果发布。

`note` 中的文本应直接适合排版：不要带需要剥离的 HTML、Markdown 强调/代码标记、控制字符或首尾空白。`summary` 与线索的 `note` 必须提供，但允许空字符串；`title`、段落 `content`、线索 `keyword` 不得为空。

重点词使用与浏览器相同的 Unicode 大小写匹配及重叠处理规则：先移除列表标记，逐行匹配，数组中先出现的重点词优先。每一项都必须至少保留一次不与前项重叠的完整匹配。例如，正文 `Alpha beta gamma.` 与重点词 `["Alpha beta", "beta gamma"]` 会拒绝第二项；如果正文另有一次未重叠的 `beta gamma`，则可通过校验。

错误包含可供 agent 修正的字段路径与错误码，消息不回显用户正文。例如，重点词错误的 `issues[].path` 会定位到 `note.sections[0].highlights[0]`。每项包含 `path`、`code`、`message`；调用方应使用 `error.code: "VALIDATION_FAILED"` 与 `issues` 处理错误，不要匹配整句文案。

先向 `POST /api/v1/notes/validate` 提交与发布完全相同的 JSON（使用密钥时带同样的认证头），可得到：

```json
{
  "valid": true,
  "schemaVersion": 1,
  "validation": { "structure": "passed", "layout": "not_checked" }
}
```

预检不创建笔记、不占用幂等键、不调用 AI、不回显笔记正文。它只检查数据契约（免密钥请求同样拒绝 `public`），不进行事实核查、浏览器排版或图像生成。认证与限流仍正常执行。

## 页面适配与导出

查看页等待所需字体就绪后，按实际文字尺寸检测页面。`appearance.overflow` 决定固定尺寸容纳不了内容时的处理：

| 策略 | 行为 |
| --- | --- |
| `expand`（默认） | 先在可读范围内缩小字号与行距；仍无法容纳时，以原定文字样式展开为长图，完整保留正文、线索与总结 |
| `error` | 尝试适配固定尺寸；仍然溢出时明确提示并禁用图片导出，调用方应缩短内容或改用长图 |

字体尚未准备好或排版仍在计算时，导出保持不可用。预览与导出共用已经完成适配的页面；不会把被固定页高裁掉的内容导出为一张“成功”的图片。四种版式均适用，选择 `pageSize: "long"` 时直接采用长图。长图也会重新测量；如果文字仍越过纸张边界，导出继续禁用并提示调整内容或样式。

## 其他接口

| 方法与路径 | 认证 | 说明 |
| --- | --- | --- |
| `POST /api/v1/notes` | 无或密钥 | 发布；免密钥时只能 `unlisted` |
| `POST /api/v1/notes/validate` | 无或密钥 | 预检完整发布数据，不保存 |
| `GET /api/v1/notes?cursor=&limit=` | 密钥 | 列出当前密钥发布的笔记 |
| `GET /api/v1/notes/:id` | 密钥 | 查询当前密钥发布的作品，不包含独立原文字段 |
| `PATCH /api/v1/notes/:id` | 密钥 | 修改 `visibility` |
| `DELETE /api/v1/notes/:id` | 密钥或 `X-Manage-Token` | 删除笔记，返回 `204` |
| `GET /api/notes/:id` | 公开 | 查看页使用的笔记数据；`public` 与 `unlisted` 均可按 ID 读取，不包含独立原文字段 |
| `GET /api/gallery?cursor=&template=&language=` | 公开 | 图库中的公开笔记 |
| `GET /api/v1/openapi.json`、`GET /llms.txt` | 公开 | 完整契约与 agent 使用说明 |

## 给 AI agent 的工作流程

1. 读取 `https://<你的域名>/llms.txt` 与 `/api/v1/openapi.json`。按照契约整理原文，生成完整 `note`，自主检查事实与重点词。
2. 不需要密钥。`visibility` 省略或使用 `unlisted`。
3. 使用 `/api/v1/notes/validate` 预检。若收到 `422`，根据字段路径修正数据，再次预检。
4. 向 `/api/v1/notes` 发送同一份完整数据，并为这次逻辑发布设置唯一 `Idempotency-Key`。网络重试保留原键和请求体；修改内容后使用新键。
5. 把成功响应的 `url` 和 `manageToken` 交给用户。`url` 是查看页链接；需要验证固定尺寸效果时打开页面检查实际排版。服务端不返回 PNG 下载地址。

需要 InkScribe 代为整理原文时，使用单独的 `/api/structure` 生成接口，再把返回结构放入 `note`，连同 `schemaVersion: 1` 提交发布。生成接口保留自身来源检查与限流规则；发布密钥不会绕过这些规则。agent 也可以完全使用自己的模型；发布时不再次传输原文。

## 免密钥发布

不带 `Authorization` 头的发布与预检按免密钥请求处理；带了该头就必须是有效密钥，无效时返回 `401`，不会退回免密钥处理。

| 规则 | 说明 |
| --- | --- |
| 可见性 | 只能 `unlisted`；`public` 返回 `422`，`issues[].code` 为 `ANONYMOUS_UNLISTED_ONLY` |
| 每分钟限流 | 按客户端 IP 计数（IPv6 按 /64 网段，下同），与密钥调用使用同一个 Rate Limiting 绑定（当前每分钟 12 次） |
| 每日上限 | 24 小时滚动窗口内每个 IP `ANON_PUBLISH_DAILY_LIMIT_PER_CLIENT`（默认 20）篇、全站 `ANON_PUBLISH_DAILY_LIMIT`（默认 500）篇，超出返回 `429` 与 `Retry-After: 3600`。这是软上限，同一客户端的并发请求可能略微超出；已删除的作品不计入 |
| 关闭 | 任一上限设为 `0`，免密钥发布与预检返回 `403 FEATURE_DISABLED` |
| 删除 | `DELETE /api/v1/notes/:id`，请求头 `X-Manage-Token: <manageToken>`；缺少令牌返回 `401`，令牌错误或作品不存在返回 `404`。发布时也可以用同一请求头提供自己的令牌 |
| 其他操作 | 列出、查询和修改可见性需要密钥，免密钥调用返回 `401` |

免密钥作品属于保留的 `anonymous` 发布者（由迁移 `0004` 创建，它的 `key_hash` 不是 SHA-256 摘要，任何 Bearer 令牌都无法认证为它）。每篇作品保存 `client_hash` 与 `manage_token_hash`，不保存 IP 或 `manageToken` 明文。`client_hash` 是以 `CLIENT_HASH_SECRET` 为密钥的客户端 IP 的 HMAC-SHA256；没有设置该 Secret 时是不带密钥的 SHA-256，拿到数据库的人可以遍历 IPv4 地址还原，因此建议设置，见 [deployment.md](deployment.md#secret)。

每日任务清除发布满 30 天的 `client_hash`，并删除同样满 30 天的免密钥幂等记录（其作用域含有该哈希）。作品本身继续在线，仍可用 `manageToken` 删除。

幂等键按客户端区分：占用记录的作用域是 `anonymous:<client_hash>`，不同 IP 使用相同的键互不影响；换了 IP 的重试会被当作新请求。重放已完成的请求只返回原笔记，不返回也不替换 `manageToken`：IP 和请求体都不能证明调用方就是原发布者，共用出口 IP 的其他客户端也可能发出同样的重放。发布时可以在 `X-Manage-Token` 头中提供自己生成的令牌（32–200 个字母、数字或 `. _ ~ -`），这样即使响应丢失也能删除；省略时由服务端生成。

新请求先校验内容与每日上限，通过后才占用幂等键，被拒绝的请求不会留下占用记录。

## 密钥与公开内容

```bash
npm run keys -- list --remote
npm run keys -- revoke --id key_xxxxxxxxxxxx --remote
```

密钥只保存 SHA-256 哈希；吊销后立即返回 `401`。有 Rate Limiting 绑定时以绑定阈值为准：当前 `wrangler.jsonc` 为每个密钥（免密钥调用按 IP）每分钟 12 次，预检与其他 `/api/v1` 操作共享该额度。没有绑定时使用 `API_RATE_LIMIT_PER_MINUTE`，默认每分钟 30 次。`/api/v1/*` 面向服务端调用，不开放浏览器 CORS。

笔记 ID 使用 128 位随机数。`unlisted` 不列入图库或站点地图，并通过 `noindex` 请求搜索引擎不要收录，但持有链接者可以读取内容。查看页、SEO 正文和公开 JSON 包含发布的笔记，不包含独立原文副本；你保留在笔记中的摘录仍会展示。删除或修改可见性后应用的公开读取不使用旧缓存，但无法收回第三方已下载或缓存的副本。

## 并发、重试与删除语义

发布前在 D1 原子占用 `(api_key_id, Idempotency-Key)`（免密钥请求的 `api_key_id` 为 `anonymous:<client_hash>`），笔记与完成状态在同一个事务中提交。相同键、相同 JSON 请求体的并发请求返回 `409 IDEMPOTENCY_CONFLICT` 与 `Retry-After: 2`；保留原键稍后重试，完成后返回原笔记（`200` 与 `Idempotent-Replayed: true`）。

同一键用于不同请求体始终返回 `409`。结构、契约版本和外观均参与请求哈希。请求体按 JSON 序列化内容比较，重试时应保留字段顺序。

已知失败释放占用，Worker 意外终止后可在 120 秒租约到期时接管。旧 Worker 不能提交或释放新请求，数据库写入失败不会留下半完成的笔记。使用密钥发布时，已完成键永久保留；免密钥发布时保留 30 天，之后相同的键会被当作新请求。保留期内删除作品后重放返回 `410 NOT_FOUND`，不会复活笔记。确实要创建新作品时使用新键。

## 从原发布接口升级

接口路径继续使用 `/api/v1/notes`，创建请求统一升级为 `schemaVersion: 1` 与 `note` 两项必填。原先仅传 `note` 的调用方应补充版本号并遵守完整契约；仅传 `text` 的调用方应先完成整理，再提交结构。服务不会自动猜测或代为生成缺少的数据，附带 `text` 的新建请求也会返回 `422`。升级前已经完成的幂等请求仍按原键和原请求体重放历史作品，不重新生成或套用新建契约。

部署前执行全部 D1 迁移：`0002_publish_reservations.sql` 提供发布占用与删除后重放保护，`0003_publication_schema.sql` 记录作品契约版本。已有作品标为 `schemaVersion: 0` 并继续可查看，新作品为 `1`；`0` 不是可提交的新发布版本。之后新增的外观设置在读取旧快照时取默认值；若契约收紧后某个已存快照不再通过严格校验，读取时按 `schemaVersion: 0` 规范化返回，库中内容不变，并记录 `note.snapshot_fallback` 日志。升级没有新增云服务绑定，也不会把原文加入存储。

## Agent 创作建议（v1 / v2）

短笔记、复习总结优先 v1；需要独立模块、复杂标题、双栏或更丰富内容时用 v2。两者都可选择 hybrid-cornell、classic-cornell、free-journal、minimal、editorial。v1 默认 hybrid-cornell，v2 默认 editorial。

| 外观字段 | 取值及建议 |
| --- | --- |
| `canvasTheme` | original、classic、modern、academic、oriental、technology、knowledge、custom；研究用 academic，知识卡片用 knowledge，科技用 technology，文化用 oriental，长文用 modern/classic |
| `typography` | auto（版式推荐）、handwriting、print、mixed（手写标题 + 印刷正文） |
| `customPaperInk` | true 时可用 paper、ink 覆盖主题预设；custom 使用自选纸墨，original 恢复版式默认；旧 editorialTheme 在未指定 canvasTheme 的海报中生效 |
| `accent` / `multiHighlight` | 独立控制荧光笔颜色，不是主题强调色 |
| `pageSize` / `overflow` | 长文可用 long；expand 保留完整内容，error 在固定尺寸溢出时禁止导出 |

v1 的可选 titleAccent 为标题中唯一出现且非整个标题的子串；段落 presentation 使用已有正文，不另写一份卡片内容。

| 版式 | 支持的 presentation |
| --- | --- |
| hybrid-cornell / classic-cornell | paragraph、steps、metrics、callout、quote |
| free-journal | 上述 + card-grid、comparison |
| minimal | 上述 + columns、columns-1-2、columns-2-1 |
| editorial | 上述 + intro |

特殊模块 highlights 必须为空；steps 使用 2–8 行连续编号的标题：正文，card-grid 使用 2–8 行、comparison 恰好两行标题：正文，metrics 使用 2–4 行原文标签：数值，quote 使用单行逐字摘录，callout 为一行观点，columns/intro 为两个以空行分隔的完整段落。cardColumns 只用于 card-grid（2–4）。有效但与版式不兼容的标注按原文段落显示。发布只验证结构，不能替代事实校验：不要为美观虚构数字、引语、比较或流程。

## 原生模块文档（v2）完整示例

`POST /api/v2/notes/validate` 和 `POST /api/v2/notes` 接受 `schemaVersion: 2` 与原生 `document`。首块 hero，模块 ID 全局唯一，最多 24 个顶层模块、64 个总模块、24,000 字符与两个示意图；双栏只能包含叶模块。v2 不提交 note，也不使用 v1 presentation；装饰 doodleSpec 位于请求顶层。所有版式均保留原生块树。参见 [原生文档契约](editorial.md) 和 OpenAPI。

```json
{
  "schemaVersion": 2,
  "document": {
    "kind": "editorial",
    "schemaVersion": 1,
    "language": "zh",
    "blocks": [
      {"id": "hero", "type": "hero", "title": [{"text": "阅读"}, {"text": "方法", "tone": "accent"}], "subtitle": "从理解到复述"},
      {"id": "steps", "type": "steps", "items": [{"title": "提问", "body": "先带着问题阅读。"}, {"title": "复述", "body": "用自己的话说出重点。"}]},
      {"id": "closing", "type": "callout", "title": "自我检查", "text": "检查复述是否回答了最初的问题。", "tone": "accent"}
    ]
  },
  "appearance": {"layout": "free-journal", "canvasTheme": "oriental", "typography": "mixed", "pageSize": "long", "overflow": "expand"},
  "visibility": "unlisted"
}
```

将 JSON 保存为 native.json；设置一个新的 INKSCRIBE_IDEMPOTENCY_KEY，再执行：

```bash
set -eu
: "${INKSCRIBE_IDEMPOTENCY_KEY:?Set a key for this publication}"
BASE=https://scribe.orangely.xyz
curl --fail-with-body --silent --show-error -X POST "$BASE/api/v2/notes/validate" \
  -H 'Content-Type: application/json' --data-binary @native.json
curl --fail-with-body --silent --show-error -X POST "$BASE/api/v2/notes" \
  -H 'Content-Type: application/json' -H "Idempotency-Key: $INKSCRIBE_IDEMPOTENCY_KEY" --data-binary @native.json
```

v1 请求使用对应 v1 预检与发布路径；不要混用版本。两者的读取、删除和幂等保护相同。成功后交付 url 与 manageToken，请用户保存删除凭据；实际字体、分页与导出质量以浏览器查看页为准。网页 [Agent 指南](https://scribe.orangely.xyz/guide#agents) 提供中英文可复制 JSON 与预检发布命令。
