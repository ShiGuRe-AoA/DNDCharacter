# Cloudflare Workers 云端存档

Workers Builds 的根目录使用仓库根目录，部署命令继续使用 `npx wrangler deploy`。Wrangler 根据 `wrangler.jsonc` 部署静态页面和同源 `/api/*` 接口。`.assetsignore` 限定公开文件，数据库迁移和 Worker 源码不会作为静态文件上传。

## 配置 D1

- **已有 D1 数据库**：如果之前已经创建了角色卡数据库，请在首次 Workers 部署前编辑 `wrangler.jsonc`，为 `DB` 添加该数据库的 `database_name` 和 `database_id`，以继续使用同一份数据。
- **首次使用 D1**：Wrangler 4.45.0 及以后版本可以在部署时自动为 `DB` 创建并绑定数据库。如果构建凭据缺少 D1 创建权限，可先在 Cloudflare 控制台创建数据库，再按上一步配置名称和 ID。

在 Cloudflare 控制台找到 Worker 绑定的 D1 数据库，并在 D1 Console 执行 `migrations/0001_accounts.sql`。已有这份表结构的数据库无需重新执行。也可以在仓库根目录用 Wrangler 对目标数据库执行初始化：

```sh
npx wrangler d1 execute "<实际数据库名或 UUID>" --remote --file=migrations/0001_accounts.sql
```

## 验证

提交并推送到 Workers Builds 的部署分支。部署和 D1 初始化完成后，访问原网站，打开「账号」，验证注册、退出、重新登录、云端保存和账号间隔离。已有浏览器存档可在「我的角色 → 本机角色」中逐张点击「复制到云端」。

## 初始化测试法术库

`RULES_DB` 是独立的 D1 绑定，和存放账号及角色卡的 `DB` 对应不同数据库。Git 部署成功后，在 Worker 的 **Bindings** 中确认 `RULES_DB` 指向的数据库。如果需要手动指定数据库，在 `wrangler.jsonc` 为该绑定填写对应的 `database_name` 和 `database_id`，再推送部署。

在 Windows 安装 Node.js LTS 后，重新打开 PowerShell，在仓库根目录使用 Wrangler 整文件导入。若之前只导入了部分样例，可以重复执行，已有 ID 会跳过。

```sh
npx wrangler login
npx wrangler d1 execute "<RULES_DB 实际数据库名或 UUID>" --remote --file=rules-migrations/0001_test_spells.sql
npx wrangler d1 execute "<RULES_DB 实际数据库名或 UUID>" --remote --command "SELECT COUNT(*) AS spell_count FROM spells;"
```

在角色卡点「添加法术」，输入「火球」或 `fireball`。应看到 2014 和 2024 两条候选，点击其中一条会填写法术表单。测试库含 24 条记录，法术描述为简短摘要。

## 从 CSV 整批导入法术

在项目根目录运行以下 PowerShell 命令，先生成 SQL 和审核报告，再用 Wrangler 导入。数据库名应为 `RULES_DB` 实际指向的数据库。

```powershell
./scripts/Import-SpellCatalog.ps1 -CsvPath 'C:/path/to/spells.csv' -SqlPath './spells-full.sql' -AuditPath './spell-import-audit.json'
npx.cmd wrangler d1 execute dndcharacter-rules-db --remote --file=./spells-full.sql
npx.cmd wrangler d1 execute dndcharacter-rules-db --remote --command "SELECT COUNT(*) FROM spells;"
```

生成的 SQL 可重复导入。现有测试法术的 ID 和公开摘要会保留。新条目使用来源、规则集、名称、原始页面路径及锚点生成 ID。名称或出处更正涉及已使用的条目时，需要显式保留旧 ID 或建立迁移映射。导入不会删除旧条目。

原始法术正文、材料、职业键、施法时间、距离、来源定位和审核状态保存在 `spell_import_details` 中。搜索接口读取 `spells` 的可公开字段及现有摘要。生成的 SQL 包含完整原文，供数据库导入使用，请勿放入 Git 或静态资源目录。

## 职业与子职业目录

在本地解包 CHM 后，安装 Python 的 lxml 依赖，再执行：

```powershell
python scripts/Extract-ClassCatalog.py <解包目录> <输出目录>
python scripts/Build-ClassCatalogSql.py <输出目录> rules-migrations/0002_classes.sql
npx.cmd wrangler d1 execute <RULES_DB实际名称> --remote --file=<输出目录>/class-catalog-import.sql
```

CSV 和整批 SQL 含原始规则正文。确认对应内容的发布授权后，再导入线上规则库并部署 Worker。API 会向角色卡提供职业及子职业特性的描述。子职业首先按 CHM 的「本书速查 → 职业速查」建立目录。已识别的目录外条目继续保留。目录中部分页面的特性等级无法自动识别，仍保留子职业条目，并在审核清单中记录待补正文。

## 分享只读角色卡

网页端打开本机或云端角色，选择「导出查看链接」，确认内容后选择「生成查看链接」。分享者和查看者均无需额外登录。直接用文件路径打开的本地 HTML 没有同源 Worker，不能生成跨设备链接。

分享使用现有 `DB` 绑定下的独立表 `character_shares`。Worker 首次调用分享接口时会按需创建表和索引。需要预先初始化时，可在该数据库执行 `migrations/0002_character_shares.sql`，无需修改角色表或规则库。

- 每条链接保存生成时的完整可见快照，含玩家名称、立绘、背景故事和备注。之后的修改只在主动选择「更新快照」时同步到同一链接。删除原角色前若要停止分享，请先撤销链接。
- 链接生成或更新后有效期为 30 天。过期后立即拒绝读取，新建链接时分批清理过期数据。撤销会立即删除分享记录，已经打开或另存的副本仍可能保留。
- 分享者应在原浏览器同一站点、同一角色下更新或撤销链接。管理密钥单独保存在此浏览器的网站数据中，清除网站数据会失去管理权限。服务器仅保存两种密钥的摘要。
- 查看密钥放在链接的井号后，转发时要保留完整地址。不要公开发布不打算公开的角色卡。匿名分享沿用角色卡的大小限制，同一来源 IP 最多保有 30 条有效分享。
- 部署后可在无痕窗口中打开链接，确认能够展开特性和法术、不能改写内容。撤销后重新载入应显示链接失效。
