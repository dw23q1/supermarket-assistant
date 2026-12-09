# 超市助手 Supermarket Assistant

每天根据 Coles（悉尼 CBD）的真实打折商品，生成又便宜又健康的菜单。筛选人数、蛋白质、清真、特价优先或不看特价，加入「清单」后自动合并成采购清单，做完可以评价。

计划书见 [docs/PLAN.md](docs/PLAN.md)。

## 快速开始
```bash
python3 pipeline/generate.py        # 用示例数据生成 web/data/today.json
python3 -m http.server 8000 -d web  # 打开 http://localhost:8000
npm test                            # JS + Python 测试
python3 scripts/build_demo.py       # 打包成单文件 dist/demo.html
```

## 开发流程
每个改动都走 PR，Daniel 审核后合并到 `main`。规则见 [CLAUDE.md](CLAUDE.md)，新功能先按 [docs/specs/TEMPLATE.md](docs/specs/TEMPLATE.md) 写 SPEC。

- **自动测试**：每个 PR 都会跑 `npm test` 和数据一致性检查，PR 页面底部显示 ✅ 或 ❌。
- **预览网址**：每个 PR 自动发布到 `https://dw23q1.github.io/supermarket-assistant/pr-preview/pr-<编号>/`，机器人会在 PR 里留言附二维码，手机扫码即可验收。PR 关闭后预览自动删除。
- **正式网址**：合并到 `main` 后发布到 `https://dw23q1.github.io/supermarket-assistant/`。

## 接真实数据
用自己的抓取工具（例如 Hermes agent）按 [docs/DATA_FORMAT.md](docs/DATA_FORMAT.md) 的格式输出 `data/raw/coles_YYYY-MM-DD.csv`，然后运行 `scripts/daily.sh`。也可以用 Apify：`APIFY_TOKEN=... scripts/daily.sh fetch`。前 4 周价格历史不足，特价会显示「未核实」。

> 示例数据（`pipeline/sample/`）的价格是演示用的，不是 Coles 真实价格。营养值为估算，上线前需用 AFCD 原始数据核对。

## 目录
| 路径 | 作用 |
|---|---|
| `pipeline/sources.py` | 读取任何抓取工具输出的 CSV/JSON（格式见 [docs/DATA_FORMAT.md](docs/DATA_FORMAT.md)） |
| `pipeline/fetch_specials.py` | 可选：调 Apify actor `clearpath/coles-scraper` 抓价格 |
| `pipeline/generate.py` | 匹配食材、判断真打折、算营养与成本、排序，输出 today.json |
| `pipeline/ingredients.json` | 食材 → 商品匹配规则 + 营养值 |
| `pipeline/recipes_library.json` | 预设食谱模板 |
| `web/` | 无构建步骤的静态网页（手机优先） |
| `scripts/daily.sh` | 每天/每周的定时任务入口 |
