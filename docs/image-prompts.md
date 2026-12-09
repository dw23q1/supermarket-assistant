# 菜品图片：统一画风的描述词

## 怎么用（ChatGPT 为例）
1. 打开 ChatGPT，新建**一个**对话，16 张图都在这个对话里生成，画风最稳定。
2. 第一条消息：把下面「风格前缀」整段复制进去，后面接第 1 道菜的描述，发送。
3. 第一张满意以后，后面每道菜只发一句：`同样的风格、角度、背景和光线，换成：` + 这道菜的描述。
4. 某张跑偏了（背景变色、角度变了），就说「背景和角度要和第一张完全一样」，重新生成。
5. 图片比例选横版 3:2。下载后把 16 张图直接发到对话里，并说明每张是哪道菜（或者按下面的文件名改名）。转换格式、压缩、放进代码都由 Claude 来做。

## 风格前缀（每次都一样，不要改）
```
Realistic, appetizing food photograph for a recipe app. One serving in a plain matte white ceramic bowl or plate, shot from a 45-degree angle, the dish placed slightly right of centre. Plain warm sand-coloured background (#F3E3D6) filling the whole frame, no table texture. Soft natural daylight from the upper left, gentle soft shadow. Home-cooked, generous but realistic portion, visible ingredients, light steam where the food is hot. No text, no logo, no hands, no people, no other props except one simple utensil. Keep the top-left and bottom-left corners clear and plain. Landscape 3:2.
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
| 15 | overnight-oats.jpg | 酸奶燕麦杯（早餐） | Overnight oats in a clear glass jar layered with Greek yoghurt, topped with sliced banana. Breakfast, no steam. |
| 16 | chicken-noodle-soup.jpg | 鸡肉蔬菜汤面 | A bowl of clear chicken noodle soup with sliced chicken breast, noodles, carrot and spinach, a few spring onion slices. |

## 规则
- 图里只能出现菜谱里有的食材，不要加菜谱没有的配料，否则用户会以为买得到、做得出。
- App 里会标注“图片为示意”。
- 以后新增菜谱时，沿用同一个风格前缀，并且在同一个对话里继续生成。
