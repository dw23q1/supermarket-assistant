# CLAUDE.md — 超市助手

给在这个仓库里工作的 AI（以及人）看的规则。先读这一页，再动代码。

## 项目是什么
每天根据 Coles 悉尼 CBD（邮编 2000）的特价，生成又便宜又健康的菜单。用户筛选人数、每份蛋白质、清真、特价优先或不看特价，把菜加进「清单」，得到合并的采购清单，照教程做完再评价。产品规则见 [docs/PLAN.md](docs/PLAN.md)。

## 架构
```
抓价（Daniel 的 Hermes agent，或可选的 Apify）→ data/raw/coles_YYYY-MM-DD.csv|json
pipeline/generate.py → 匹配食材、判断真打折、算营养与成本、排序 → web/data/today.json
web/（无构建步骤的静态网页）→ 下载 today.json，筛选/喜好/备选都存在手机 localStorage
```
- `pipeline/sources.py`：读任何抓取工具的 CSV/JSON，格式以 [docs/DATA_FORMAT.md](docs/DATA_FORMAT.md) 为准。
- `pipeline/fetch_specials.py`：可选的 Apify 抓取，需要 `APIFY_TOKEN`。
- `web/js/logic.js`：纯函数（筛选、排序、采购清单、分享编码），所有可测逻辑放这里；`web/js/app.js` 只管界面。
- 只有 Python 标准库和浏览器原生 JS，没有第三方运行时依赖。加依赖前先在 PR 里说明理由。

## 命令
```bash
npm test                          # 全部测试：node --test + pytest
python3 pipeline/generate.py      # 用示例数据重新生成 web/data/today.json
python3 scripts/check_feed.py     # CI 用：today.json 是否与管道输出一致
python3 -m http.server 8000 -d web
python3 scripts/build_demo.py     # 单文件 demo → dist/demo.html
```
改了 `pipeline/` 或 `pipeline/*.json` 之后，必须重新运行 `generate.py` 并提交新的 `today.json`，否则 CI 会失败。

## 工作规则
1. **每个改动都走 PR**，目标分支 `main`，由 Daniel 审核后合并。不直接推 main，不改别人的分支历史。
2. **先有 SPEC 再写代码**：功能类改动先按 [docs/specs/TEMPLATE.md](docs/specs/TEMPLATE.md) 写一份 `docs/specs/<功能名>.md`，验收标准写清楚。PR 描述里链接 SPEC，逐条对照验收标准。
3. **小 PR**：一个 PR 只做一件事，尽量控制在几百行以内。
4. **测试**：改逻辑必须加或改测试。关键逻辑（真打折、蛋白质/价格计算、采购清单合并、以后的订阅权限）的测试用例以 Daniel 用中文写的规则为准，不要为了让测试通过而改测试的预期。
5. **预览**：每个 PR 会自动发布到 `https://dw23q1.github.io/supermarket-assistant/pr-preview/pr-<编号>/`，Daniel 用手机验收。网页里的路径必须是相对路径（`data/today.json`，不是 `/data/today.json`），否则预览打不开。
6. **密钥只放 GitHub Secrets**（例如 `APIFY_TOKEN`），不写进代码、提交、PR 描述或聊天。`.env` 已在 `.gitignore`。
7. **数据诚实**：示例数据（`pipeline/sample/`）是演示价格，界面上必须标明；营养值是估算，上线前要用 AFCD 原始数据核对。不要编造价格或营养数据。
8. 不抓 Coles 的登录或购物车接口；只给商品链接。
9. 写给 Daniel 看的文字（README、PR 描述、界面文案）用简体中文；代码、注释、提交信息可以用英文。

## 完成一个任务前自查
- `npm test` 全部通过，`python3 scripts/check_feed.py` 通过。
- 改了界面就在手机宽度（390px）下看一遍。
- PR 描述写：做了什么、对应 SPEC、怎么验收（预览里点哪里）。
