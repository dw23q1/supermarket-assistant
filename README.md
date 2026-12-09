# 超市助手 Supermarket Assistant

每天根据 Coles（悉尼 CBD）的真实打折商品，生成又便宜又健康的菜单。筛选人数、蛋白质、清真、打折宽松度，加入「备选」后自动合并成采购清单，做完可以评价。

计划书见 [docs/PLAN.md](docs/PLAN.md)。

## 快速开始
```bash
python3 pipeline/generate.py        # 用示例数据生成 web/data/today.json
python3 -m http.server 8000 -d web  # 打开 http://localhost:8000
npm test                            # JS + Python 测试
python3 scripts/build_demo.py       # 打包成单文件 dist/demo.html
```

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
