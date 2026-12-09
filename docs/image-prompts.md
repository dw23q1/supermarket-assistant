# 菜品图片：写实、统一画风

画风（Daniel 2026-12-10 定）：写实照片感，45° 角，米色纯色背景 #FFF1D6，白色碗盘，自然光，和番茄红界面搭配。

## 现在用的：免费图库（Daniel 2026-12-10 定，先不花钱）
`pipeline/stock_images.json` 里给 15 道菜各配了一张 Unsplash 的免费图（Unsplash License：可免费商用，不用申请，不强制署名；详情页仍写「图片来自 Unsplash」并链接原图）。肉末四季豆暂时没找到合适的，用图标。图片是按标题挑的，要在预览里逐张核对，不对的换掉 `photo` 和 `page` 两个值即可。图库图画风不可能完全统一；以后有收入了再用下面的方法统一生成，生成的图会自动替换图库图。

## 自动生成（以后用）
描述词在 `pipeline/image_prompts.json`：一段固定的风格前缀 + 每道菜一句。`scripts/generate_images.py` 调用 OpenAI 图片接口，一次生成所有还没有图的菜，存成 `web/images/<菜的 id>.webp`，`pipeline/generate.py` 会自动接上。

第一次设置（只做一次）：
1. 在 https://platform.openai.com/api-keys 新建一个 API key（需要先在 Billing 里充值，最低 5 美元）。
2. 打开仓库 GitHub 页面 → Settings → Secrets and variables → Actions → New repository secret。Name 填 `OPENAI_API_KEY`，Secret 填刚才的 key，保存。不要把 key 发到聊天里。

生成：仓库页面 → Actions → 左边选 “Generate dish images” → Run workflow → Run。几分钟后图片会推到 `auto/dish-images` 分支，再开 PR 合并。

以后加新菜：在 `image_prompts.json` 里加一句描述，再运行一次，已经有图的菜不会重新生成。

## 手动生成（备用）
在 ChatGPT 同一个对话里，第一条发「风格前缀 + Dish: 第 1 道菜」，之后每张发「同样的风格、角度、背景和光线，换成：……」。比例横版 3:2。

## 风格前缀
```
Realistic, appetizing editorial food photograph for a recipe app. One home-cooked serving in a plain matte white ceramic bowl or plate, shot from a 45-degree angle, the dish slightly right of centre and filling about 60% of the frame. Plain warm cream background (#FFF1D6) filling the whole frame, no table texture. Soft natural daylight from the upper left, crisp but gentle shadow, true-to-life colours, sharp focus on the food. Realistic portion, only the listed ingredients, no garnish that is not listed. One simple utensil at most. No text, no letters, no logo, no brand, no packaging, no people, no hands. Keep the top-left and bottom-left corners plain. Landscape 3:2.
```

## 每道菜的描述（只写菜谱里真有的食材）
| 菜的 id | 描述 |
|---|---|
| chicken-broccoli-rice | Chinese egg fried rice with diced chicken breast and small broccoli florets, golden scrambled egg pieces, light soy sauce colour. |
| beef-bolognese | Spaghetti topped with a rich beef mince and tomato sauce with tiny diced carrot. |
| salmon-traybake | A roasted salmon fillet with crispy edges beside roasted sweet potato cubes and roasted broccoli florets. |
| chickpea-spinach-curry | Chickpea and spinach curry in a tomato curry sauce with a swirl of Greek yoghurt, steamed white rice on the side of the same plate. |
| tomato-egg-rice | Chinese stir-fried tomato and scrambled egg, red-orange sauce, served over a bowl of steamed white rice. |
| pork-green-beans | Chinese dry-fried green beans with pork mince, blistered beans, a small bowl of steamed white rice beside it. |
| cumin-lamb | Chinese cumin lamb stir-fry with sliced red and green capsicum and onion, cumin seeds visible, a small bowl of steamed white rice beside it. |
| beef-tofu | Chinese braised soft tofu cubes with beef mince in a glossy reddish bean sauce, a small bowl of steamed white rice beside it. |
| tuna-pasta | Short pasta with flaked tuna, tomato sauce and wilted baby spinach. |
| garlic-prawn-noodles | Chinese stir-fried egg noodles with garlic prawns and sliced zucchini, soy sauce. |
| chicken-potato-traybake | Roasted chicken thighs with golden roasted potato chunks, carrots and green peas, a sprig of rosemary. |
| lentil-soup | A bowl of thick lentil and vegetable soup with carrot, tomato and spinach, a little grated cheese on top. |
| bacon-mushroom-pasta | Creamy pasta with crispy bacon pieces and sliced mushrooms, light grated cheese, cracked black pepper. |
| beef-broccoli | Chinese beef and broccoli stir-fry with thin beef strips in a glossy oyster sauce, a small bowl of steamed white rice beside it. |
| overnight-oats | Overnight oats in a clear glass jar layered with Greek yoghurt, topped with sliced banana. |
| chicken-noodle-soup | A bowl of clear chicken noodle soup with sliced chicken breast, noodles, carrot and spinach, a few spring onion slices. |

## 规则
- 图里只出现菜谱里有的食材，否则用户会以为买得到、做得出。App 里标注「图片为示意」。
- 描述词里不写任何品牌、摄影师、艺术家或角色的名字。不上传别人的作品当参考图。

## 版权
- 按 OpenAI 使用条款（2026-01-01 生效，适用于欧盟、英国、瑞士以外的个人用户），生成的图归使用者所有，OpenAI 把它对输出的权利转让给使用者；条款也写明别的用户可能得到相似的图。https://openai.com/policies/terms-of-use/ 。用 API 时适用的是 OpenAI 的商业条款，上线前再核对一次。
- 在澳洲，没有人类作者的纯 AI 图片可能不受版权保护，即别人也能用相似的图；这不影响自己使用。一般信息，不是法律意见。
