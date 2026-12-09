# 菜品图片：统一画风的描述词

## 怎么用（ChatGPT 为例）
1. 打开 ChatGPT，新建**一个**对话，16 张图都在这个对话里生成，画风最稳定。第一张满意后，可以把它重新上传，说「以后每张都照这张的画风」。
2. 第一条消息：把下面「风格前缀」整段复制进去，后面接第 1 道菜的描述，发送。
3. 第一张满意以后，后面每道菜只发一句：`同样的风格、角度、背景和光线，换成：` + 这道菜的描述。
4. 某张跑偏了（出现阴影渐变、背景变色、角度变了），就说「线条粗细、配色、背景和角度要和第一张完全一样」，重新生成。
5. 图片比例选横版 3:2。下载后把 16 张图直接发到对话里，并说明每张是哪道菜（或者按下面的文件名改名）。转换格式、压缩、放进代码都由 Claude 来做。

## 风格前缀（扁平插画，每次都一样，不要改）
```
Flat vector illustration of one dish for a food app. Style rules: bold clean shapes, uniform thick dark-brown outlines (#3B2A20), flat colour fills with at most one simple highlight per shape, no gradients, no texture, no shading, no realistic detail. Palette: tomato red #D8261C, mustard yellow #FFC72C, cream #FFF1D6, white, dark brown #3B2A20, plus the natural colours of the food kept bright and simple. Composition: one serving in a plain white bowl or plate seen from a 45-degree angle, slightly right of centre, filling about 60% of the frame, on a plain cream background (#FFF1D6) with one simple soft-edged shadow. Keep the top-left and bottom-left corners plain. Nothing else in the picture except one simple utensil. No text, no letters, no logo, no brand, no packaging, no people, no hands, no faces on the food. Landscape 3:2.
```

## 每道菜的描述（只描述菜谱里真有的食材）
| # | 文件名 | 菜 | 描述 |
|---|---|---|---|
| 1 | chicken-broccoli-rice.jpg | 西兰花鸡胸炒饭 | Chinese egg fried rice with diced chicken breast and small broccoli florets, golden scrambled egg pieces, light soy sauce colour. |
| 2 | beef-bolognese.jpg | 番茄牛肉意面 | Spaghetti topped with a rich beef mince and tomato sauce with tiny diced carrot. |
| 3 | salmon-traybake.jpg | 烤三文鱼配红薯西兰花 | A roasted salmon fillet with crispy edges beside roasted sweet potato cubes and roasted broccoli florets. |
| 4 | chickpea-spinach-curry.jpg | 鹰嘴豆菠菜咖喱 | Chickpea and spinach curry in a tomato curry sauce with a swirl of Greek yoghurt, steamed white rice on the side of the same plate. |
| 5 | tomato-egg-rice.jpg | 番茄炒蛋盖饭 | Chinese stir-fried tomato and scrambled egg, glossy red-orange sauce, served over a bowl of steamed white rice. |
| 6 | pork-green-beans.jpg | 肉末四季豆 | Chinese dry-fried green beans with pork mince, blistered beans, a small bowl of steamed white rice beside it. |
| 7 | cumin-lamb.jpg | 孜然羊肉彩椒 | Chinese cumin lamb stir-fry with sliced red and green capsicum and onion, cumin seeds visible, a small bowl of steamed white rice beside it. |
| 8 | beef-tofu.jpg | 牛肉末烧豆腐 | Chinese braised soft tofu cubes with beef mince in a glossy reddish bean sauce, a small bowl of steamed white rice beside it. |
| 9 | tuna-pasta.jpg | 金枪鱼番茄意面 | Short pasta with flaked tuna, tomato sauce and wilted baby spinach. |
| 10 | garlic-prawn-noodles.jpg | 蒜蓉虾仁炒面 | Chinese stir-fried egg noodles with garlic prawns and sliced zucchini, glossy soy sauce. |
| 11 | chicken-potato-traybake.jpg | 烤鸡腿土豆 | Roasted chicken thighs with golden roasted potato chunks, carrots and green peas, a sprig of rosemary. |
| 12 | lentil-soup.jpg | 扁豆蔬菜汤 | A bowl of thick lentil and vegetable soup with carrot, tomato and spinach, a little grated cheese on top. |
| 13 | bacon-mushroom-pasta.jpg | 培根蘑菇意面 | Creamy pasta with crispy bacon pieces and sliced mushrooms, light grated cheese, cracked black pepper. |
| 14 | beef-broccoli.jpg | 西兰花炒牛肉 | Chinese beef and broccoli stir-fry with thin beef strips in a glossy oyster sauce, a small bowl of steamed white rice beside it. |
| 15 | overnight-oats.jpg | 酸奶燕麦杯（早餐） | Overnight oats in a clear glass jar layered with Greek yoghurt, topped with sliced banana. |
| 16 | chicken-noodle-soup.jpg | 鸡肉蔬菜汤面 | A bowl of clear chicken noodle soup with sliced chicken breast, noodles, carrot and spinach, a few spring onion slices. |

## 规则
- 图里只能出现菜谱里有的食材，不要加菜谱没有的配料，否则用户会以为买得到、做得出。
- 描述词里不要写任何品牌、艺术家、动画工作室或角色的名字，也不要写「某某风格」。只用上面的颜色和形状规则来固定画风。

## 版权
- 用 ChatGPT 生成：按 OpenAI 使用条款（2026-01-01 生效，适用于欧盟、英国、瑞士以外的个人用户，包括澳洲），生成的图归你所有，OpenAI 把它对输出的权利转让给你，可以用在 App 里。条款也写明，别的用户可能得到相似的图。https://openai.com/policies/terms-of-use/
- 在澳洲，没有人类作者的纯 AI 图片可能不受版权保护，也就是说别人也可以用相似的图。这不影响你自己使用。这是一般信息，不是法律意见；上线前如果担心，可以问一下律师。
- 不要用别人的 App、品牌或插画师的作品当参考图上传。
- App 里会标注“图片为示意”。
- 以后新增菜谱时，沿用同一个风格前缀，并且在同一个对话里继续生成。
