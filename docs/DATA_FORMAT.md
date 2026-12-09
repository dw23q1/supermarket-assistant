# 价格数据格式（给任何抓取工具用）

管道不关心价格是谁抓的。Hermes agent、Apify 或手动整理都可以，只要按下面的格式输出一个文件，放进 `data/raw/`，文件名以 `coles_` 开头，例如 `data/raw/coles_2026-12-10.csv`。`scripts/daily.sh` 会自动选最新的那个。

支持 **CSV**（第一行是表头）或 **JSON**（一个对象数组，或 `{"items": [...]}`）。字段名用 snake_case 或 camelCase 都行。

## 字段

| 字段 | 必填 | 示例 | 说明 |
|---|---|---|---|
| `name` | ✅ | `RSPCA Approved Chicken Breast Fillets` | Coles 网站上的商品名，原样照抄（用来匹配食材） |
| `price` | ✅ | `11.00` | 当前售价，澳元，可以带 `$` |
| `size` | ✅ | `1kg`、`500g`、`2L`、`12 pack`、`each ~350g` | 包装规格，用来算单价；缺了这一项，这件商品会被跳过 |
| `was_price` | 打折时填 | `14.50` | 网站标的原价；没打折就留空 |
| `is_on_special` | 建议填 | `true` / `false` | 留空时，有 `was_price` 就算特价 |
| `url` | 建议填 | `https://www.coles.com.au/product/...` | 商品页链接，App 里的「在 Coles 查看」用它 |
| `id` | 建议填 | `8150288` | Coles 商品编号（商品页链接末尾的数字）。用来连续追踪同一件商品的价格历史；不填会用名称+规格自动生成 |
| `date` | 建议填 | `2026-12-10` | 抓取日期，写入价格历史 |
| `store` | 可选 | `Coles Sydney Central` | 门店名 |
| `brand` | 可选 | `Coles` | |
| `unit_price` | 可选 | `11.00` | 网站显示的单价；管道会根据 `price` 和 `size` 自己算 |
| `offer` | 可选 | `Save $3.50` | 促销文案 |

缺 `name` 或 `price` 的行会被跳过，并在运行时提示跳过了几行。`was_price` 不高于 `price` 的会被当成没打折。

## 要抓哪些商品

不需要抓全站，只要能覆盖食谱用到的食材就行。搜索词清单可以用下面的命令打印出来：

```bash
python3 pipeline/fetch_specials.py --dry-run   # 输出里的 searchTerms 就是要搜的关键词
```

每个关键词抓 10–15 个结果，**特价和不打折的都要**。食谱成本需要每样食材的价格，而真打折的判断需要平时的价格历史。

## 给 Hermes 的提示词示例

> 打开 coles.com.au，把门店设为悉尼 CBD（邮编 2000）。对下面每个关键词搜索，记录前 15 个商品的 name、price、was_price、size、is_on_special、url、id（商品链接末尾的数字），以及今天的日期 date，保存为 CSV：`data/raw/coles_YYYY-MM-DD.csv`，第一行是表头 `id,name,brand,size,price,was_price,is_on_special,url,store,date`。关键词：……（粘贴 searchTerms）

示例文件：[`pipeline/sample/coles_specials_sample.csv`](../pipeline/sample/coles_specials_sample.csv)（价格是演示用的）。

## 每周流程

1. 周三早上（Coles 特价周三更新），Hermes 抓价，保存到 `data/raw/`。
2. 运行 `scripts/daily.sh`。它会生成 `web/data/today.json`，并把这次的价格追加进 `data/price_history.json`。
3. 攒满 4 周历史后，「真打折 / 虚标原价」的判断才会完全生效。

Apify 依然可以用：`APIFY_TOKEN=... scripts/daily.sh fetch`。
