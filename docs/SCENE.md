# 星愿浮岛美术记录

现用场景以 Gemini、Claude、DeepSeek 和 GPT 的 CrossPet 默认立绘作画风参考。楼体和家具使用棕紫细描边、圆角、浅色分层阴影。屋顶的猫耳和翼星呼应角色配饰。人物、姿势和衣服在运行时叠加，未画入底图。

| 图层 | 白天 | 夜晚 |
| --- | --- | --- |
| 楼体及九间办公室 | [starhouse.png](../packages/web/public/scenes/starhouse.png) | [starhouse-night.png](../packages/web/public/scenes/starhouse-night.png) |
| 云海远景 | [sky.png](../packages/web/public/scenes/sky.png) | [sky-night.png](../packages/web/public/scenes/sky-night.png) |
| 天台花园 | [roof.png](../packages/web/public/scenes/roof.png) | [roof-night.png](../packages/web/public/scenes/roof-night.png) |
| B1 潮玩会所 | [日景](../packages/web/public/scenes/club.png) | [夜景](../packages/web/public/scenes/club-night.png) |
| B2 星梦宿舍 | [dorm.png](../packages/web/public/scenes/dorm.png) | [dorm-night.png](../packages/web/public/scenes/dorm-night.png) |

楼体两张图都是 1536 × 1024。坐标保存在 `packages/web/src/studio/Lakeside.tsx`，底图和员工按相同比例缩放，留白由独立天空填充。总指挥桌面高度为 345，三层地毯约在 405、642 和 887。为兼容已保存的设置，场景配置值保留 `lakeside`。

## 楼层和互动

天台和宿舍以星愿浮岛日景为参考生成。B1 会所以宿舍的猫耳屋顶、金边和星灯为参考重绘，夜景沿用日景的家具落点。场景、拖放、角色与特效共用 1536 × 1024 的左上角原点坐标。球网在 x=1079，蓝色球桌反弹高度为 419，绿色台球桌的两个后袋位于 (377,749) 和 (590,749)。八只宠物和会所对局规则沿用本仓库 v1.0.5。活动和对局均在浏览器本地模拟。只有真实绑定的活动实例才计入实况工作人数。总指挥有任务时回主楼，空闲时与其他员工一起休息，桌上会显示去向。项目筛选隐藏的绑定不能参加休闲互动。

- 拖动空闲员工到房间或楼层按钮，安排保留五分钟。新任务会立即取消该员工的安排。点名只让空闲员工回工位待命一分钟。选择「自由活动」可解除手动安排。
- 在 B1 选择「一起来玩」「换对手」或「加油」。B2 的换装按钮打开原衣柜，收藏柜记录本地休闲纪念章。演示模式不写入纪念章。
- 点击休息中的员工打开小剧场。以当前服装显示角色，按员工本身的身份匹配本机图片。Codex 版仅在请求对应动作时读取用户图片目录下的 `AI Agent` 文件夹，可用 `STUDIO_STICKER_DIR` 指定其他位置。文件名可用 `敲打Claude.gif`、`GPT鞭策大肥鱼.gif`、`摸头Gemini.png`。未匹配时使用立绘演出。
- 桌面右侧网页通过本机同源接口读取表情图。外部嵌入页面无法读取时会使用立绘演出。拖放、对局与位置安排随页面刷新重置。

## 旧版湖畔工作室美术记录

两张无人物场景由内置 image_gen 生成。夜景以白天背景作为编辑参考，共用楼层和工位坐标。所有人物立绘、姿态和服饰直接使用原仓库的 CrossPet 文件，沿用 [素材授权](../THIRD_PARTY_NOTICES.md)。

## [白天](../packages/web/public/scenes/lakeside.png)

Create a stunning high-end hand-painted 2D anime background plate for a cozy virtual software studio desktop app. Landscape wide 16:10 image, full bleed. This is ONLY an empty architectural environment illustration. Straight-on orthographic FRONT ELEVATION dollhouse cutaway of ONE wonderful broad modern Japanese wood-and-glass creative office building, in a lush hillside town above a glimmering lake, during a beautiful bright blue-sky late summer day with peach cumulus clouds. The big open-front building dominates, centered, precisely symmetrical in framing; both left and right exterior edges fully visible near x=9% and x=91%; it fills about 82% of canvas width and 79% height. Thin terracotta and teal flat roof trim with rooftop garden, little antenna, small flowers and trailing vines, no big roof. Show EXACTLY THREE full uninterrupted horizontal storeys stacked one directly above the other, all the same height, perfectly straight level horizontal floors. Each level divided into three broad open room bays by slim wood beams, the middle bay a little wider. Entire fourth wall removed so interiors are unobstructed. Broad warm honey wood floor strip along the front of each level, empty foreground on every floor where I will later place chibi employee sprites. Thin solid honey beams between floors. No front railings, no stairs covering rooms, no glass across front. Richly furnished at the BACK of the rooms, moderate detail, generous empty space in front. Top floor from left to right: an architecture workshop with model buildings and blueprints, a sunny executive office with huge elegant arched panorama window and walnut desk, a cozy research library with books. Middle floor: a dusty pink illustration atelier with an easel and canvases, a wide mint and sky-blue development lab with two tidy wood computer desks and teal screens, a golden reading nook with bookshelves and plants. Ground floor: cool blue engineering test lab with tools, center an inviting airy cafe lounge with ochre sofa, coffee machine and round table, right a darker teal electronics workshop with compact server racks. In each room use distinct elegant pendant lamps, colorful chairs, plants and window light. Frame the building with a little scenic town showing on either side, fluffy green trees, bushes and wildflowers, blue mountains, sky, a simple sidewalk along bottom. Stylish, crisp thin colored linework, nuanced cel shading, sunbeams and tiny painterly highlights, fresh mint, turquoise, cream, warm oak, gentle pastels and deep teal shadows. Polished commercial Japanese animation background art, charming and light, visually clean. Absolutely NO people or animals, NO text, NO typography, NO signs, NO logos, NO labels, NO buttons, NO UI, no border. No isometric angle, no perspective tilt, no cropping the sides.

## [夜晚](../packages/web/public/scenes/lakeside-night.png)

Edit the same original empty building illustration to create its MATCHING NIGHT lighting state. Keep the EXACT same dimensions, framing, camera, horizontal beams, all three floors, nine rooms, floor heights, left and right margins, furniture and composition unchanged. The only change is the time of day. Outside is deep luminous cobalt blue night in the lakeside town, stars and a small crescent moon in the sky, glowing tiny distant windows and reflections on the lake. Through all windows show night, remove the direct daytime sunlight. Inside light up the existing hanging lamps and desk lights in pools of warm golden peach light, turquoise monitor glow, soft amber reflections and cozy brown shadows. Make this a gorgeous atmospheric Japanese anime night scene, rich in contrast yet clear with luminous rather than overly dark interior rooms. NO people, NO animals, NO signs, NO text, NO UI. Do not zoom or crop.
