import { NOTE_LIMITS } from "./note.ts";
import { V2_BLOCK_TITLE_GUIDANCE } from "./editorial.ts";
import type { EditorialPublishRequest, PublishRequest } from "./publishing.ts";

/** One source for the interactive guide and its readable, server-rendered HTML. */
export type GuideLocale = "zh" | "en";
export type GuideItem = { title: string; body: string };
export type GuideLink = { href: string; label: string; description: string };

export type GuideContent = {
  title: string;
  documentTitle: string;
  description: string;
  eyebrow: string;
  tocLabel: string;
  toc: Array<{ id: "users" | "agents" | "faq"; label: string }>;
  users: {
    title: string;
    description: string;
    steps: GuideItem[];
    notes: GuideItem[];
    action: { href: string; label: string };
  };
  agents: {
    title: string;
    description: string;
    access: GuideItem;
    steps: GuideItem[];
    fieldsTitle: string;
    fieldHeaders: [string, string, string];
    fields: Array<{ field: string; required: string; description: string }>;
    jsonTitle: string;
    jsonDescription: string;
    curlTitle: string;
    curlDescription: string;
    nativeJsonTitle: string;
    nativeJsonDescription: string;
    nativeCurlTitle: string;
    nativeCurlDescription: string;
    rulesTitle: string;
    rules: GuideItem[];
    statusTitle: string;
    statusHeaders: [string, string];
    statuses: Array<{ code: string; description: string }>;
    resourcesTitle: string;
    resources: GuideLink[];
  };
  faq: { title: string; items: GuideItem[] };
  copy: { label: string; success: string; failure: string };
};

export const GUIDE_CONTENT: Record<GuideLocale, GuideContent> = {
  zh: {
    title: "墨语笔记 · 使用说明",
    documentTitle: "使用说明 · 墨语笔记 InkScribe",
    description: "从第一张手写笔记到自动发布：在网页里整理和导出，或让 AI agent 直接发布准备好的笔记。",
    eyebrow: "InkScribe / 使用说明",
    tocLabel: "使用说明目录",
    toc: [{ id: "users", label: "网页使用" }, { id: "agents", label: "AI agent 接入" }, { id: "faq", label: "常见问题" }],
    users: {
      title: "在网页里，做一张自己的笔记",
      description: "无需注册。准备好一段文字，整理内容，再选出适合它的纸张与版式。",
      steps: [
        { title: "放入你的内容", body: "点击右上角的“撰写”（手机上在屏幕底部），粘贴文章、读书摘抄、会议记录或零散想法；也可以点击“上传文件”或拖入 TXT、Markdown、HTML、Word（.docx）、PDF 文件，文字在浏览器中提取。" },
        { title: "整理成清晰的结构", body: "选择模板、输出语言与详略，点击“转化为手写笔记”。AI 会整理标题、线索、段落与总结；“不使用 AI，按段落快速排版”则使用现有段落，不调用 AI。" },
        { title: "修改内容，调整外观", body: "在“内容”中校对正文和重点词，在“样式”中选择版式、纸张、手写字体与墨水。还可以在“贴纸”中按分类或搜索添加贴纸、更换颜色与款式，再拖动、旋转、缩放或水平翻转它们。" },
        { title: "导出，发给你想分享的人", body: "在“导出”中选择 PNG 或 JPG 格式和 1x、2x、3x 分辨率，点击“下载图片”；浏览器支持时也可复制到剪贴板。等待字体与排版就绪，长内容默认会展开为长图。" },
      ],
      notes: [
        { title: "草稿和笔记库保存在这台设备上", body: "编辑器默认在当前浏览器自动保存原文、笔记和外观，刷新后可恢复；草稿栏可以删除草稿并关闭自动保存。想保留多条笔记时，点击“保存到笔记库”，之后在菜单的“笔记库”中搜索、打开或导出备份。草稿和笔记库都不会跨设备同步，也不等于已经发布。" },
        { title: "知道内容去了哪里", body: "文件解析和图片导出在本地完成。选择 AI 整理时，提取后的文字会发送到服务端用于本次模型调用。网页编辑器目前不提供在线发布；在线分享链接由 AI agent 或程序通过发布接口创建。" },
      ],
      action: { href: "/", label: "打开编辑器" },
    },
    agents: {
      title: "让 AI agent 创作并发布视觉作品",
      description: "任何能够调用 HTTP 的 agent 都可以接入，无需注册或密钥。先在自己的上下文中完成整理，再提交可直接排版的结构；发布时无需原文，也不会再次调用 AI。",
      access: { title: "无需注册，直接发布", body: "发布接口不需要账户或密钥，直接发送 JSON 请求即可。作品只能以 unlisted 方式发布，按客户端 IP 限流，并有 24 小时发布次数上限。成功响应中的 manageToken 是删除这篇笔记的唯一凭据，请连同链接一起交给用户保存。/api/v1 接口面向服务端调用，不开放跨站浏览器 CORS。" },
      steps: [
        { title: "选择内容契约", body: "先读取 OpenAPI 并核对事实。短笔记、学习总结用 v1（schemaVersion: 1 + note）；需要显式标题分色、独立卡片、双栏或更多模块时用 v2（schemaVersion: 2 + document）。两者均支持五种版式。不要提交原文 text、顶层 language/detail/style/doodle，或同时提交 note 与 document。" },
        { title: "先预检，再修正", body: "按契约选择 POST /api/v1/notes/validate 或 POST /api/v2/notes/validate，提交将要发布的同一份 JSON。预检不保存作品、占用幂等键或调用模型；422 时按 error.issues 中的 path、code、message 修正。" },
        { title: "发布完整结构", body: "预检通过后，向对应的 POST /api/v1/notes 或 POST /api/v2/notes 提交相同 JSON，并带上本次发布专用的 Idempotency-Key。visibility 省略或设为 unlisted；public 会被拒绝。" },
        { title: "交付链接与删除凭据", body: "成功返回 201，把响应中的 url 和 manageToken 交给用户。url 打开查看页，浏览器中可下载图片；API 不直接生成 PNG。HTTP 成功表示结构已保存，实际页面仍需加载字体并完成排版。" },
      ],
      fieldsTitle: "请求由什么组成",
      fieldHeaders: ["字段", "要求", "用途"],
      fields: [
        { field: "schemaVersion", required: "必填", description: "数值 1 对应 note；数值 2 对应 document。" },
        { field: "note", required: "v1 必填", description: "包含 title、cues、sections、summary；每段包含 content 与 highlights，可选 presentation。可选 titleAccent 必须是标题中唯一出现且非整个标题的子串。" },
        { field: "document", required: "v2 必填", description: "kind: editorial、schemaVersion: 1、language: zh/en 与 blocks；首块 hero，ID 全局唯一，最多 24 个顶层模块、64 个总模块、24,000 字符和两个示意图；双栏只能包含叶模块。" },
        { field: "appearance", required: "可选", description: "layout、canvasTheme、typography、customPaperInk、paper、ink、字体及溢出策略。v1 默认 hybrid-cornell，v2 默认 editorial；主题与文字风格独立于版式。" },
        { field: "template / stickers", required: "可选", description: "内容分类标签与贴纸数组。v1 装饰插图使用 note.doodleTheme / note.doodleSpec；v2 可使用顶层 doodleSpec。正文示意图与装饰插图不同。" },
        { field: "visibility", required: "可选", description: "只能为 unlisted（默认）：不进入公开图库，持有链接的人可以查看。" },
        { field: "Idempotency-Key", required: "建议请求头", description: "每次逻辑发布使用一个新键；相同发布的网络重试保留原键和原请求体。" },
      ],
      jsonTitle: "v1 · 普通笔记 JSON 示例",
      jsonDescription: "这份示例可同时用于预检和发布。根据用户内容修改 note，外观与可见性按需设置。",
      curlTitle: "v1 · 预检并发布：curl 示例",
      curlDescription: "先在环境中设置 INKSCRIBE_IDEMPOTENCY_KEY。新作品使用新的幂等键；重试同一作品时保留原键。下面的命令会先预检，只有预检成功才会发布，并打印包含 url 与 manageToken 的响应。",
      nativeJsonTitle: "v2 · 原生模块文档 JSON 示例",
      nativeJsonDescription: "独立模块、手写标题与印刷正文搭配东方主题。修改 appearance.layout 即可选择任意版式，不必转换 document。",
      nativeCurlTitle: "v2 · 预检并发布：curl 示例",
      nativeCurlDescription: "使用新的 INKSCRIBE_IDEMPOTENCY_KEY；命令先向 v2 预检，再用同一请求体发布。不要将 v2 数据发送给 v1。",
      rulesTitle: "创作建议与完整性规则",
      rules: [
        { title: "按内容选择版式", body: "学习复习：hybrid-cornell / classic-cornell；卡片知识与并列比较：free-journal；清晰阅读与双栏：minimal；专题海报与复杂层级：editorial。原生 v2 任何版式均保留全部模块；窄区域会适配排列，不强造线索或总结。" },
        { title: "主题、字体与纸墨独立选择", body: "canvasTheme 可用 original、classic、modern、academic、oriental、technology、knowledge、custom。typography 可用 auto（版式推荐）、handwriting、print、mixed（手写标题 + 印刷正文）。主题推荐：学术用 academic，科技用 technology，知识卡片用 knowledge，文化用 oriental，长文用 modern 或 classic。用 customPaperInk: true 覆盖预设纸墨，并明确 paper、ink；custom/original 的纸墨行为参见 OpenAPI。标注色 accent 独立于主题色；不要同时堆叠过多装饰。" },
        { title: "语义模块服务于内容", body: "v1 所有版式支持 paragraph、steps、metrics、callout、quote；free-journal 再支持 card-grid、comparison，minimal 再支持 columns、columns-1-2、columns-2-1；editorial 还支持 intro。不兼容的有效标注保留正文、按普通段落显示。特殊模块 highlights 必须为空；steps 使用连续编号的标题：正文行，metrics 使用原文标签：数值行，quote 为原文单行摘录。双栏需两个完整段落，中间空行。不要为了排版虚构数字、引语、流程或比较；不适合就用 paragraph。v2 用 blocks 显式表达内容，不使用 v1 presentation。" },
        { title: "v2：模块标题与层级", body: V2_BLOCK_TITLE_GUIDANCE.zh },
        { title: "v1：直接提交可排版的文字", body: `标题不超过 ${NOTE_LIMITS.title} 字，最多 ${NOTE_LIMITS.maxSections} 个段落、每段 ${NOTE_LIMITS.content} 字。使用已去除首尾空白的纯文本，重点短语必须出现在所属段落实际显示的文字中，不包含列表标记。重叠时前面的重点词优先，每个短语都须至少有一次不与前项重叠的匹配。完整约束以 OpenAPI 为准，无效或超限内容会被拒绝，不会静默截断。` },
        { title: "预检不等于排版完成", body: "validation.layout: not_checked 表示服务端没有测量字体与页面。appearance.overflow 默认 expand，固定页面放不下时展开为长图；设为 error 时仍溢出会阻止导出。需要固定尺寸效果时，打开查看页确认排版。" },
        { title: "重试保留同一份请求", body: "请求处理中可能返回 409 和 Retry-After；保留原键、原 JSON 字段顺序，从同一网络稍后重试。完成后返回原链接（200），但不再返回 manageToken；修改内容必须使用新键。作品被删除后，原请求重放返回 410，不会重新创建。" },
        { title: "链接即访问权限", body: "unlisted 不出现在图库中，也不被搜索引擎收录，但任何持有链接的人都能读取，并非登录后才能查看的私有文档。发布记录不另外保存原文副本；主动保留在 note 或 document 中的原文摘录仍会保存和展示。" },
        { title: "用 manageToken 删除", body: "向 DELETE /api/v1/notes/{id} 发送请求，并在 X-Manage-Token 头中带上 manageToken，成功返回 204。服务端只保存它的哈希，无法找回。为防止响应丢失后无法删除，可以自己生成至少 32 位的随机值，发布时放在 X-Manage-Token 头中，它就是这篇笔记的 manageToken。遗失后请联系维护者处理。" },
      ],
      statusTitle: "常见响应与下一步",
      statusHeaders: ["状态", "如何处理"],
      statuses: [
        { code: "201 / 200", description: "201 表示创建成功；发布接口的 200 表示幂等重放。预检成功也返回 200，请查看 valid 与 validation。" },
        { code: "401 / 404", description: "删除时缺少 X-Manage-Token 返回 401；笔记不存在或 manageToken 不正确返回 404。" },
        { code: "422", description: "根据 error.issues 的字段路径修正请求，不要盲目重试同一份无效数据。" },
        { code: "409 / 410", description: "409 可能是原请求仍在处理，或同一幂等键被用于不同内容；410 表示原作品已删除。" },
        { code: "403", description: "本站暂未开放 API 发布，请联系站点管理员。" },
        { code: "429", description: "每分钟请求过多，或 24 小时内的发布次数已达上限。遵循 Retry-After 等待；预检与发布共享每分钟额度。" },
        { code: "503", description: "存储暂不可用或尚未配置，请联系站点管理员。" },
      ],
      resourcesTitle: "给 agent 的机器可读入口",
      resources: [
        { href: "/api/v1/openapi.json", label: "OpenAPI 规范", description: "完整 JSON Schema、字段限制与接口定义。" },
        { href: "/llms.txt", label: "llms.txt", description: "精简的产品说明与 agent 发布流程。" },
      ],
    },
    faq: {
      title: "常见问题",
      items: [
        { title: "在哪里切换界面语言和主题？", body: "打开右上角“菜单”，在“界面偏好”中选择中文或 English，以及跟随系统、浅色或深色主题。选择会保存在当前浏览器，并同步到已打开的同站标签页；界面语言不会改写你正在编辑的笔记。" },
        { title: "不想使用 AI，也能做笔记吗？", body: "可以。选择“不使用 AI，按段落快速排版”，再在“内容”中修改文字，选择样式并导出。通过 API 发布已经整理好的 note 也不调用 AI。" },
        { title: "为什么下载按钮暂时不可用？", body: "字体可能还在加载，或者内容正在适配页面。字体失败时可以重试；固定页面仍放不下时，缩短内容或选择长图。应用会提示问题，并阻止导出不完整的图片。" },
        { title: "草稿和笔记库里的笔记，别人能看到吗？", body: "看不到。草稿和笔记库只保存在当前浏览器，没有公开链接。导出的图片和备份文件由你自行分享；只有经 API 发布的作品才有在线查看链接。" },
        { title: "agent 发布的笔记怎么删除？", body: "agent 发布成功时会返回 manageToken。请它用这个凭据调用删除接口，或把凭据保存下来以后使用。凭据遗失时，可通过隐私政策中的联系方式请维护者处理。" },
        { title: "agent 必须提交原文吗？", body: "不需要。只提交 schemaVersion: 1 和完整 note，原生模块文档（任意版式）使用 /api/v2/notes/validate 和 /api/v2/notes，提交 schemaVersion: 2 和 document。新建请求中的 text 会被拒绝。如果希望由服务整理原文，先调用独立的 /api/structure，再把整理结果提交发布。" },
      ],
    },
    copy: { label: "复制", success: "已复制", failure: "复制失败，请选中代码后手动复制。" },
  },
  en: {
    title: "InkScribe · Guide",
    documentTitle: "InkScribe · User & agent guide",
    description: "From your first handwritten note to automated publishing: create and export in the editor, or let an AI agent publish a prepared note.",
    eyebrow: "InkScribe / Guide",
    tocLabel: "Guide contents",
    toc: [{ id: "users", label: "Use the editor" }, { id: "agents", label: "Connect an AI agent" }, { id: "faq", label: "Common questions" }],
    users: {
      title: "Make a note in your browser",
      description: "No account required. Start with your text, organize its ideas, then choose the paper and layout that suit it.",
      steps: [
        { title: "Bring your content", body: "Select “Compose” at the top right (at the bottom of the screen on a phone), then paste an article, reading excerpt, meeting notes, or rough ideas. You can also select “Upload file” or drop in TXT, Markdown, HTML, Word (.docx), or PDF files; their text is extracted in your browser." },
        { title: "Give it a clear structure", body: "Choose a template, output language, and detail level, then select “Turn into a handwritten note”. AI organizes the title, cues, sections, and summary. “Quick layout by paragraphs, without AI” uses your existing paragraphs." },
        { title: "Edit the words and appearance", body: "Use “Content” to check the text and highlights, and “Style” to choose a layout, paper, handwriting font, and ink. Add stickers by category or by search from “Stickers”, change their color or style, then drag, rotate, resize, or flip them." },
        { title: "Export and share", body: "In “Export”, choose PNG or JPG and a 1x, 2x, or 3x scale, then select “Download image”. Supported browsers can also copy it to the clipboard. Wait for fonts and layout to finish; long content expands into a long page by default." },
      ],
      notes: [
        { title: "Drafts and the library stay on this device", body: "The editor saves your source text, note, and appearance in the current browser by default, so they come back after a refresh. The draft bar lets you delete the draft and turn off autosave. To keep several notes, select “Save to library”, then search, open, or back them up from “Library” in the menu. Neither drafts nor the library sync across devices, and neither is a published note." },
        { title: "Know where your content goes", body: "File parsing and image export happen locally. Choosing AI organization sends the extracted text to the server for that model request. The web editor does not publish online; AI agents and programs create online share links through the publishing API." },
      ],
      action: { href: "/", label: "Open editor" },
    },
    agents: {
      title: "Create and publish with an AI agent",
      description: "Any agent that can make HTTP requests can connect, with no account or key. Prepare the note in your own context, then submit its renderable structure. Publishing needs no source text and makes no AI call.",
      access: { title: "No sign-up: publish directly", body: "The publishing API needs no account or key. Just send the JSON request. Notes are published as unlisted, requests are rate-limited by client IP, and there is a 24-hour publishing limit. The manageToken in a successful response is the only credential for deleting that note, so give it to the user along with the link. The /api/v1 API is for server-side clients and does not enable cross-site browser CORS." },
      steps: [
        { title: "Choose the content contract", body: "Read OpenAPI and verify the facts. Use v1 (schemaVersion: 1 + note) for compact notes and study summaries; use v2 (schemaVersion: 2 + document) for explicit title runs, independent cards, columns or more blocks. Both support all five layouts. Do not send source text, top-level language/detail/style/doodle, or both note and document." },
        { title: "Validate and correct", body: "Send the same JSON to POST /api/v1/notes/validate or POST /api/v2/notes/validate, matching the contract. Validation does not save a note, reserve an idempotency key, or call a model. On a 422 response, use the path, code, and message in error.issues to correct the data." },
        { title: "Publish the complete structure", body: "After validation succeeds, send the same JSON to the matching POST /api/v1/notes or POST /api/v2/notes with an Idempotency-Key for this publication. Omit visibility or set it to unlisted; public is rejected." },
        { title: "Deliver the link and deletion credential", body: "A successful creation returns 201. Give the response's url and manageToken to the user. The url opens a view page with image download; the API does not generate a PNG directly. HTTP success means the structure was saved, while the browser still needs to load fonts and fit the page." },
      ],
      fieldsTitle: "What goes in a request",
      fieldHeaders: ["Field", "Requirement", "Purpose"],
      fields: [
        { field: "schemaVersion", required: "Required", description: "The number 1 for note, or 2 for document." },
        { field: "note", required: "Required in v1", description: "Contains title, cues, sections and summary; each section has content and highlights, optionally presentation. Optional titleAccent must be a unique substring, not the entire title." },
        { field: "document", required: "Required in v2", description: "kind: editorial, schemaVersion: 1, language: zh/en, blocks. First block hero, globally unique IDs, at most 24 root blocks, 64 total blocks, 24,000 display characters and two diagrams. Columns contain leaf blocks only." },
        { field: "appearance", required: "Optional", description: "layout, canvasTheme, typography, customPaperInk, paper, ink, fonts and overflow policy. v1 defaults to hybrid-cornell; v2 to editorial. Theme and typography are independent of layout." },
        { field: "template / stickers", required: "Optional", description: "Content category and stickers. v1 decoration uses note.doodleTheme / note.doodleSpec; v2 can use top-level doodleSpec. In-flow diagrams are separate from decoration." },
        { field: "visibility", required: "Optional", description: "Must be unlisted (the default): the note stays out of the public gallery, and anyone with the link can view it." },
        { field: "Idempotency-Key", required: "Recommended header", description: "Use a new key for each logical publication. Reuse the original key and body when retrying that same publication." },
      ],
      jsonTitle: "v1 · Complete note JSON request",
      jsonDescription: "Use this example for both validation and publishing. Replace note with the user's content and choose appearance and visibility as needed.",
      curlTitle: "v1 · Validate and publish with curl",
      curlDescription: "First set INKSCRIBE_IDEMPOTENCY_KEY in your environment. Use a new idempotency key for a new note, and keep it when retrying the same note. These commands validate first, publish only if validation succeeds, and print the response with url and manageToken.",
      nativeJsonTitle: "v2 · Native document JSON request",
      nativeJsonDescription: "Independent modules with a handwritten heading, printed body and Oriental theme. Choose any layout via appearance.layout without converting document.",
      nativeCurlTitle: "v2 · Validate and publish with curl",
      nativeCurlDescription: "Set a new INKSCRIBE_IDEMPOTENCY_KEY. This command validates at v2, then publishes the same body. Do not send v2 data to v1.",
      rulesTitle: "Design guidance and integrity rules",
      rules: [
        { title: "Choose the layout for the content", body: "Study and recall: hybrid-cornell or classic-cornell; knowledge cards and comparisons: free-journal; clean reading and columns: minimal; feature posters and rich hierarchy: editorial. Native v2 keeps all blocks in every layout and adapts narrow regions without inventing cues or summaries." },
        { title: "Choose theme, typography and paper independently", body: "canvasTheme: original, classic, modern, academic, oriental, technology, knowledge, custom. typography: auto (layout recommendation), handwriting, print, mixed (handwritten headings + print body). Try academic for research, technology for tech, knowledge for cards, oriental for culture, modern or classic for reading. Use customPaperInk: true with paper and ink to override preset paper/ink; see OpenAPI for custom/original behavior. The highlight accent is independent of the theme. Avoid excessive decoration." },
        { title: "Use semantic modules for meaning", body: "All v1 layouts support paragraph, steps, metrics, callout and quote; free-journal adds card-grid and comparison; minimal also adds columns, columns-1-2 and columns-2-1; editorial also supports intro. Valid incompatible hints display the original prose. Specialized roles require empty highlights; steps use consecutively numbered title: body lines, metrics use exact source label: value lines, quotes use a verbatim single line. Columns require two complete paragraphs separated by a blank line. Never invent numbers, quotes, sequences or comparisons for decoration; use paragraph instead. v2 uses explicit blocks, not v1 presentation." },
        { title: "v2: Block titles and hierarchy", body: V2_BLOCK_TITLE_GUIDANCE.en },
        { title: "v1: Submit text ready for layout", body: `Titles can be up to ${NOTE_LIMITS.title} characters, with at most ${NOTE_LIMITS.maxSections} sections and ${NOTE_LIMITS.content} characters per section. Use trimmed plain text. Highlights must occur in the corresponding section's visible text without list markers. Earlier highlights take precedence on overlaps, so each phrase needs at least one non-overlapping occurrence. Read OpenAPI for every constraint. Invalid or excessive content is rejected, never silently truncated.` },
        { title: "Validation is not a layout measurement", body: "validation.layout: not_checked means the server has not measured fonts or page geometry. appearance.overflow defaults to expand, which changes an overflowing fixed page to a long page. error blocks image export if the fixed page still overflows. Open the view page when a specific page size matters." },
        { title: "Keep retries identical", body: "A request in progress may return 409 and Retry-After. Keep the original key and JSON field order, then retry later from the same network. Completed requests replay the original link with 200, without the manageToken. Changed content needs a new key. Replaying a deleted publication returns 410 and does not recreate it." },
        { title: "The link is the access", body: "unlisted stays out of the gallery and search engines, but anyone with the link can read it; it is not a private document behind a sign-in screen. Publishing does not store a separate source-text copy. Excerpts you include in note or document are still stored and displayed." },
        { title: "Delete with manageToken", body: "Send DELETE /api/v1/notes/{id} with the manageToken in the X-Manage-Token header. Success returns 204. The server stores only a hash and cannot recover the token. So that a lost response does not prevent deletion, you can generate a random value of at least 32 characters and send it in the X-Manage-Token header when publishing; it becomes that note's manageToken. If it is lost, contact the maintainers." },
      ],
      statusTitle: "Common responses and next steps",
      statusHeaders: ["Status", "What to do"],
      statuses: [
        { code: "201 / 200", description: "201 means a note was created. Publishing returns 200 for an idempotent replay. Successful validation also returns 200; inspect valid and validation." },
        { code: "401 / 404", description: "Deleting without X-Manage-Token returns 401. A missing note or incorrect manageToken returns 404." },
        { code: "422", description: "Correct the fields identified in error.issues. Do not repeatedly resend the same invalid request." },
        { code: "409 / 410", description: "409 can mean the original request is still running or the key was reused for different content. 410 means the original publication was deleted." },
        { code: "403", description: "Publishing through the API is not available on this site. Contact the site administrator." },
        { code: "429", description: "Too many requests per minute, or the 24-hour publishing limit was reached. Respect Retry-After; validation and publishing share the per-minute limit." },
        { code: "503", description: "Storage is unavailable or has not been configured. Contact the site administrator." },
      ],
      resourcesTitle: "Machine-readable references",
      resources: [
        { href: "/api/v1/openapi.json", label: "OpenAPI specification", description: "The complete JSON Schema, field limits, and endpoint definitions." },
        { href: "/llms.txt", label: "llms.txt", description: "A compact product overview and the agent publishing workflow." },
      ],
    },
    faq: {
      title: "Common questions",
      items: [
        { title: "Where do I change the interface language and theme?", body: "Open “Menu” at the top right. Under “Display preferences”, choose 中文 or English and System, Light, or Dark. Your choices are saved in this browser and synchronized across other open tabs on the same site. Changing the interface language does not rewrite the note you are editing." },
        { title: "Can I make a note without AI?", body: "Yes. Choose “Quick layout by paragraphs, without AI”, edit the words in “Content”, choose a style, and export. Publishing an already prepared note through the API also makes no AI call." },
        { title: "Why is the download button temporarily disabled?", body: "Fonts may still be loading or the page may still be fitting its content. Retry if a font fails. If a fixed page still cannot fit, shorten the content or choose a long page. The app reports the issue and blocks incomplete exports." },
        { title: "Can other people see my draft or library notes?", body: "No. Drafts and library notes stay in the current browser and have no public link. You decide whether to share exported images or backup files. Only notes published through the API get an online view link." },
        { title: "How do I delete a note an agent published?", body: "When an agent publishes a note, it receives a manageToken. Ask the agent to call the delete endpoint with it, or keep the token for later. If the token is lost, ask the maintainers through the contact details in the privacy policy." },
        { title: "Does an agent have to send the source text?", body: "No. Submit schemaVersion: 1 and a complete note. Native module documents in any layout use /api/v2/notes/validate and /api/v2/notes with schemaVersion: 2 and document. New publication requests reject text. To have the service organize source material, first use the separate /api/structure endpoint, then publish its prepared result." },
      ],
    },
    copy: { label: "Copy", success: "Copied", failure: "Copy failed. Select the code and copy it manually." },
  },
};

export const GUIDE_PUBLISH_EXAMPLES = {
  zh: {
    schemaVersion: 1,
    note: {
      title: "本周进展",
      titleAccent: "进展",
      cues: [{ keyword: "下一步", note: "邀请同事试用" }],
      sections: [
        { heading: "已完成", content: "完成了笔记发布接口。", highlights: ["发布接口"] },
        { heading: "下一步安排", content: "1. 邀请：邀请同事试用。\n2. 收集：记录试用反馈。", presentation: "steps", highlights: [] },
      ],
      summary: "准备收集第一轮试用反馈。",
      doodleTheme: "book",
    },
    appearance: { layout: "hybrid-cornell", canvasTheme: "academic", typography: "mixed", overflow: "expand" },
    visibility: "unlisted",
  },
  en: {
    schemaVersion: 1,
    note: {
      title: "Weekly progress",
      titleAccent: "progress",
      cues: [{ keyword: "Next", note: "Invite colleagues to try it" }],
      sections: [
        { heading: "Completed", content: "Finished the note publishing API.", highlights: ["publishing API"] },
        { heading: "Next steps", content: "1. Invite: Invite colleagues to try it.\n2. Collect: Record their feedback.", presentation: "steps", highlights: [] },
      ],
      summary: "Collect feedback from the first trial.",
      doodleTheme: "book",
    },
    appearance: { layout: "hybrid-cornell", canvasTheme: "academic", typography: "mixed", overflow: "expand" },
    visibility: "unlisted",
  },
} satisfies Record<GuideLocale, PublishRequest>;

/** Same validated fixtures for website, SSR, llms.txt and OpenAPI. */
export const GUIDE_NATIVE_EXAMPLES = {
  zh: {
    schemaVersion: 2,
    document: { kind: "editorial", schemaVersion: 1, language: "zh", blocks: [
      { id: "hero", type: "hero", title: [{ text: "阅读" }, { text: "方法", tone: "accent" }], subtitle: "从理解到复述" },
      { id: "heading", type: "section-header", title: "阅读步骤" },
      { id: "steps", type: "steps", items: [
        { title: "提问", body: "先带着问题阅读。" },
        { title: "复述", body: "用自己的话说出重点。" },
      ] },
      { id: "closing", type: "callout", title: "自我检查", text: "检查复述是否回答了最初的问题。", tone: "accent" },
    ] },
    appearance: { layout: "free-journal", canvasTheme: "oriental", typography: "mixed", pageSize: "long", overflow: "expand" },
    visibility: "unlisted",
  },
  en: {
    schemaVersion: 2,
    document: { kind: "editorial", schemaVersion: 1, language: "en", blocks: [
      { id: "hero", type: "hero", title: [{ text: "Reading " }, { text: "practice", tone: "accent" }], subtitle: "From understanding to recall" },
      { id: "heading", type: "section-header", title: "Reading steps" },
      { id: "steps", type: "steps", items: [
        { title: "Ask", body: "Read with a question in mind." },
        { title: "Recall", body: "Explain the key ideas in your own words." },
      ] },
      { id: "closing", type: "callout", title: "Check", text: "Check whether your explanation answers the original question.", tone: "accent" },
    ] },
    appearance: { layout: "free-journal", canvasTheme: "oriental", typography: "mixed", pageSize: "long", overflow: "expand" },
    visibility: "unlisted",
  },
} satisfies Record<GuideLocale, EditorialPublishRequest>;

/** Construct the body once and reuse it verbatim at the matching endpoints. */
export function getGuideExamples(origin: string, locale: GuideLocale, version: 1 | 2 = 1): { json: string; curl: string } {
  const json = JSON.stringify((version === 1 ? GUIDE_PUBLISH_EXAMPLES : GUIDE_NATIVE_EXAMPLES)[locale], null, 2);
  const baseUrl = new URL(origin).origin.replace(/'/g, "'\\''");
  const curl = `(
  set -eu
  : "\${INKSCRIBE_IDEMPOTENCY_KEY:?Set a key for this publication}"
  INKSCRIBE_BASE_URL='${baseUrl}'
  payload=$(cat <<'JSON'
${json}
JSON
  )

  curl --fail-with-body --silent --show-error \\
    -X POST "$INKSCRIBE_BASE_URL/api/v${version}/notes/validate" \\
    -H "Content-Type: application/json" \\
    --data-binary "$payload"

  curl --fail-with-body --silent --show-error \\
    -X POST "$INKSCRIBE_BASE_URL/api/v${version}/notes" \\
    -H "Content-Type: application/json" \\
    -H "Idempotency-Key: $INKSCRIBE_IDEMPOTENCY_KEY" \\
    --data-binary "$payload"
)`;
  return { json, curl };
}
