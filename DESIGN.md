---
name: 巫师牌 · 暗夜书房 · 铜金秘仪
description: 深绿毡面、黑檀铭牌与烛光黄铜构成牌桌，卡面、花色与行动状态清晰可辨。
colors:
  text: '#f5efe2'
  muted: '#a8b2aa'
  paper: '#0e1412'
  surface: 'rgba(14, 20, 18, .90)'
  control: 'rgba(23, 34, 30, .88)'
  controlHover: '#22332d'
  controlActive: '#2b4038'
  line: 'rgba(216, 186, 128, .24)'
  controlLine: 'rgba(216, 186, 128, .34)'
  primary: '#e6c486'
  goldBright: '#f5dfaf'
  goldInk: '#221b10'
  goldEdge: '#8a6d3b'
  focus: '#fff4b8'
  accent: '#c8aef0'
  scorePlus: '#7ccba0'
  scoreMinus: '#e08272'
  selection: '#a9d6ce'
  backdrop: 'rgba(0, 0, 0, .70)'
  suitBlue: '#7ab6e6'
  suitRed: '#e07368'
  suitGreen: '#7ec498'
  suitYellow: '#ecc66c'
  suitArcane: '#c8aef0'
  hudSurface: 'rgba(12, 18, 16, .78)'
  hudChip: 'rgba(12, 18, 16, .84)'
  toolbarIdle: 'rgba(14, 20, 18, .44)'
  toolbarIdleBorder: 'rgba(216, 186, 128, .18)'
typography:
  body:
    fontFamily: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei",
      "Noto Sans SC", system-ui, sans-serif
    fontSize: 14px
    lineHeight: 1.5
  title:
    fontFamily: '"Noto Serif SC", "Songti SC", serif'
    fontSize: 24px
    fontWeight: 700
  card:
    fontFamily: Georgia, "Noto Serif SC", serif
  weights: [400, 500, 600, 700, 800]
rounded:
  control: 12px
  panel: 14px
  pill: 999px
  circle: 50%
focus:
  outline: 3px solid var(--ui-focus)
  outlineOffset: 3px
  width: 3px
  offset: 3px
spacing:
  sm: 8px
  md: 16px
  lg: 24px
components:
  button-primary:
    backgroundColor: '#e6c486'
    textColor: '#221b10'
    rounded: 12px
    padding: 10px 18px
---

# 巫师牌 · 暗夜书房 · 铜金秘仪

## Overview
深绿毡面、烛光、纸牌与黄铜色共同构成游戏身份。文字与控件用稳定的语义色，卡面、材质、渐变和灯光保留各自的美术表达。桌面场景承载氛围，手牌、已出牌和当前行动承载操作。

## Colors
| 用途 | Token | 当前值 |
| --- | --- | --- |
| 正文 | `--ui-text` | `#f5efe2` |
| 次级文字 | `--ui-text-muted` | `#a8b2aa` |
| 不透明底色 | `--ui-paper` | `#0e1412` |
| 面板 | `--ui-surface` | `rgba(14, 20, 18, .90)` |
| 普通控件 | `--ui-control` | `rgba(23, 34, 30, .88)` |
| 悬停控件 | `--ui-control-hover` | `#22332d` |
| 激活控件 | `--ui-control-active` | `#2b4038` |
| 面板边框 | `--ui-border` | `rgba(216, 186, 128, .24)` |
| 控件边框 | `--ui-control-border` | `rgba(216, 186, 128, .34)` |
| 金色主操作 | `--gold` | `#e6c486` |
| 亮金 | `--gold-bright` | `#f5dfaf` |
| 金色上文字 | `--gold-ink` | `#221b10` |
| 金色边缘 | `--gold-edge` | `#8a6d3b` |
| 焦点 | `--ui-focus` | `#fff4b8` |
| 强调 | `--accent` | `#c8aef0` |
| 增加/正向 | `--score-plus` | `#7ccba0` |
| 减少/负向 | `--score-minus` | `#e08272` |
| 选中 | `--table-selection` | `#a9d6ce` |
| 遮罩 | `--ui-backdrop` | `rgba(0, 0, 0, .70)` |
| 蓝色花色 | `--suit-blue` | `#7ab6e6` |
| 红色花色 | `--suit-red` | `#e07368` |
| 绿色花色 | `--suit-green` | `#7ec498` |
| 黄色花色 | `--suit-yellow` | `#ecc66c` |
| 奥术色 | `--suit-arcane` | `#c8aef0` |
| 牌桌 HUD 底色 | `--ui-hud-surface` | `rgba(12, 18, 16, .78)` |
| 出牌归属签底色 | `--ui-hud-chip` | `rgba(12, 18, 16, .84)` |
| 工具按钮静默底色 | `--ui-toolbar-idle` | `rgba(14, 20, 18, .44)` |
| 工具按钮静默边框 | `--ui-toolbar-idle-border` | `rgba(216, 186, 128, .18)` |

`--table-panel` 引用 `--ui-surface`，`--table-brass` 引用 `--gold`，`--table-danger` 引用 `--score-minus`。毡面、羊皮纸和卡纸分别使用 `--felt-*`、`--table-felt`、`--table-parchment`、`--card-paper`。正负反馈表面由 `--ui-positive-surface`、`--ui-negative-surface` 混色生成。

## Typography
正文与控件使用 `--ui-font`。弹窗与结算标题使用 `--font-display`。卡面、轮次与墩数、预测与实赢、结算得分使用 `--font-card`，界面数字采用等宽数字排列。Noto Serif SC 的 600、800 字重由本地字体文件加载，采用 swap。

字阶为 11、12、13、14、16、18、20、24、32px，对应同名 `--font-size-*`。字体栈不限定所有组件为同一字号或行高。`src/styles/tokens.css` 中玩家姓名为 600 / 14px / 20px，预测说明为 500 / 14px / 18px，预测数字为 700 / 18px / 22px，自己的指标数字为 700 / 20px / 24px。菜单正文为 400 / 14px / 1.5。

## Layout
首页由背景牌桌、顶部品牌与工具、昵称和三列入口、恢复入口及折叠房间目录组成；加入房间使用独立弹窗。房间及对局保持场景、状态、手牌和操作的分层。

以 `src/breakpoints.js` 为准。宽度 ≤359px 时压缩徽章间距，≤640px 使用手机布局，641–1024px 使用平板布局，≥1025px 的候场区左侧排座位、右侧排规则。开局检查和主操作在两栏下方。横屏高度 ≤600px 且宽度 ≥480px 时优先用条带布局。其余宽度 ≤640px、高度 ≤700px 的牌桌使用竖屏网格，其他牌桌采用环形座位。

## Stage & Camera

首页首帧用 WebP 书房、CSS 烛光、SVG 黄铜星盘和小丑、巫师、蓝 13 三张牌。昵称、主菜单、顶部工具和房间目录可立即使用。短横屏让牌桌与菜单并排。首帧绘制后才按需加载 Three.js，首次绘制成功后用 420 毫秒淡入实时牌桌。右下角的 3D / 2D 按钮会记住上次三维画质。纯 2D 跳过三维加载，WebGL 不可用时保留书房背景。

首页只加载当前精度的桌框、绿毡、符文镶嵌、水晶球座、牌匣、烛台和书卷七种模型。三张牌微微朝镜头抬起，背后的黄铜星盘每 72 秒转一圈。斜视镜头按画布比例取景，随鼠标轻移，拖动松手后自动回正。加入、规则、设置、确认、房间目录等浮层打开或页面进入后台时暂停绘制和资源队列。系统要求减少动态时采用固定机位与静态姿态，按需重绘。

进入候场或对局时复用同一个画布和已加载的模型，按画质补齐房间资源。镜头用 420 毫秒滑向目标机位，出牌位置、星盘和读数始终按最终机位投影。进入房间后可在标准 3D、流畅 3D 和纯 2D 之间切换。流畅 3D 在手机上的像素比上限为 1.5。三维牌桌的毡面宽深比约为 1.30，圆形配件保持原比例。环形出牌位按星盘的屏幕投影留出 8 CSS 像素，空间不足时优先保证牌面可读。

局内房间码收在菜单。顶部中间排列轮次、主牌、领出花色和计时胶囊，左右保留归航键与工具栏的位置。布局根据顶栏、手牌和操作区的实际边界安排席位与出牌。

## In-Game Feedback

轮到自己时，单行提示显示公开叫墩进度或跟色与当前最大牌。暗叫和秘密预测只显示提交人数。毡面按相对座位显示赢／估与即时估分，预测公开前以问号占位。空间不足时优先保留出牌。牌堆余量跟随实体牌堆投影。

阶段切换显示 1.1 秒斜线横幅。顶栏下方最多保留三条公开动态，每条 3.5 秒。结算时头像旁显示 1.8 秒得分胶囊。三者都不截获点击，仅用变换与透明度动画。减少动态效果时静态显示，按时移除。首次同步、暂停与重连不补播。

计时胶囊用等宽数字显示服务器校时后的剩余秒数。最后十秒转为赤陶色，断线保护改用琥珀色并对应到离线席位，暂停和本地重连使用低饱和铜色。房间状态横幅与临时提示分开。

选主和叫墩都先预选、再用金色按钮确认。大轮次的快捷数字只更新草稿。等待时操作区收起，手牌露出 36px。记分簿的总分榜、记牌矩阵、逐轮明细和对局记录保留页签与滚动位置。终局独立展示获胜者与五列榜单，收起榜单后可回看最后一墩。

黑檀铭牌容纳昵称和赢／估两项数值。头像使用固定座号，四角分别标记庄家、先手、预测状态和座号。公开预测达标采用翡翠边，爆墩采用赤陶边。顶栏在主牌旁显示本墩公开的领出花色。出牌归属签保留玩家色点，领先与赢墩用独立金边标记。

出牌、预测和选主以本人当前可操作的底部区域为准，使用金色边缘与一次 1.2s 的柔和到达脉冲。减少动态效果时保留静态边缘。行动提示音可关闭，在同一行动机会只播放一次。首次同步、观战、暂停、重连和续赛投票期间保持静音。

续赛投票可暂收并从对局工具栏恢复。倒计时使用服务器的原截止时间，恢复时显示已投状态。复制成功提示由 `#notice` 播报并在 3 秒后消退。

## Elevation & Depth
- `--shadow-1`：`0 2px 8px rgba(0, 0, 0, .18)`。
- `--shadow-2`：`0 8px 24px rgba(0, 0, 0, .28)`。
- `--shadow-3`：`0 18px 54px rgba(0, 0, 0, .42)`。

确认出牌按钮使用 `--shadow-1`，菜单与通用弹窗通过 `--ui-shadow` 引用 `--effect-panel-highlight`，在 `--shadow-2` 上叠加淡烛光内沿。`--shadow-3` 是较深层级的阴影 token。

卡片厚度、主牌光晕、烛光、胜出牌与选中牌效果分别记录在 `--effect-*` 和 `--glow-candle`，不与普通面板阴影混为一类。完整值见 Tokens 表和 JSON 镜像。

## Shapes & Icons
圆形座号和归属点使用 `--radius-circle`。花色图标配文字，按钮使用线性图标，图形之外保留 44px 触控范围。

`--radius-sm` 为 8px，`--radius-md` 为 12px，`--radius-lg` 为 14px，`--radius-pill` 为 999px。首页入口使用 md；`--ui-radius` 引用 lg，供通用弹窗、菜单和确认出牌按钮使用。卡片、扇形手牌、桌沿和场景道具保留专用几何。

## Tokens
数值源为 `src/styles/tokens.css`。下表完整记录根级默认 token，别名保留原始 `var()` 表达式；`.impeccable/design.json` 的 `extensions.tokens` 与此逐项镜像。frontmatter 的颜色分别对应 Colors 表中的角色；字体对应 `--ui-font`、`--font-display`、`--font-card`；control/panel/pill 对应 `--radius-md`/`--radius-lg`/`--radius-pill`；sm/md/lg 间距对应 `--space-2`/`--space-4`/`--space-6`；主按钮对应 `--gold`、`--gold-ink`、`--radius-md`。

| Token | 默认值 |
| --- | --- |
| `--ui-font` | `-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif` |
| `--font-display` | `"Noto Serif SC", "Songti SC", serif` |
| `--font-card` | `Georgia, "Noto Serif SC", serif` |
| `--ui-text` | `#f5efe2` |
| `--ui-text-muted` | `#a8b2aa` |
| `--felt-1` | `#254d49` |
| `--felt-2` | `#183933` |
| `--night` | `#111c25` |
| `--ui-paper` | `#0e1412` |
| `--ui-surface` | `rgba(14, 20, 18, .90)` |
| `--ui-control` | `rgba(23, 34, 30, .88)` |
| `--ui-control-hover` | `#22332d` |
| `--ui-control-active` | `#2b4038` |
| `--ui-border` | `rgba(216, 186, 128, .24)` |
| `--ui-control-border` | `rgba(216, 186, 128, .34)` |
| `--gold` | `#e6c486` |
| `--gold-bright` | `#f5dfaf` |
| `--gold-ink` | `#221b10` |
| `--gold-edge` | `#8a6d3b` |
| `--cream` | `#fff0cb` |
| `--accent` | `#c8aef0` |
| `--card-paper` | `#e8deca` |
| `--ui-focus` | `#fff4b8` |
| `--radius-sm` | `8px` |
| `--radius-md` | `12px` |
| `--radius-lg` | `14px` |
| `--radius-circle` | `50%` |
| `--radius-pill` | `999px` |
| `--shadow-1` | `0 2px 8px rgba(0, 0, 0, .18)` |
| `--shadow-2` | `0 8px 24px rgba(0, 0, 0, .28)` |
| `--shadow-3` | `0 18px 54px rgba(0, 0, 0, .42)` |
| `--z-base` | `0` |
| `--z-sticky` | `10` |
| `--z-dock` | `20` |
| `--z-banner` | `30` |
| `--z-menu` | `40` |
| `--z-modal` | `50` |
| `--z-toast` | `60` |
| `--duration-1` | `120ms` |
| `--duration-2` | `180ms` |
| `--duration-3` | `240ms` |
| `--ui-easing` | `cubic-bezier(.2, .7, .3, 1)` |
| `--ui-touch-size` | `44px` |
| `--font-size-11` | `11px` |
| `--font-size-12` | `12px` |
| `--font-size-13` | `13px` |
| `--font-size-14` | `14px` |
| `--font-size-16` | `16px` |
| `--font-size-18` | `18px` |
| `--font-size-20` | `20px` |
| `--font-size-24` | `24px` |
| `--font-size-32` | `32px` |
| `--font-weight-400` | `400` |
| `--font-weight-500` | `500` |
| `--font-weight-600` | `600` |
| `--font-weight-700` | `700` |
| `--font-weight-800` | `800` |
| `--space-1` | `4px` |
| `--space-2` | `8px` |
| `--space-3` | `12px` |
| `--space-4` | `16px` |
| `--space-6` | `24px` |
| `--space-8` | `32px` |
| `--ui-radius` | `var(--radius-lg)` |
| `--ui-space` | `var(--space-1)` |
| `--ui-space-2` | `var(--space-2)` |
| `--ui-space-3` | `var(--space-3)` |
| `--ui-shadow` | `var(--effect-panel-highlight)` |
| `--ui-duration` | `var(--duration-2)` |
| `--table-felt` | `#08231c` |
| `--table-panel` | `var(--ui-surface)` |
| `--table-brass` | `var(--gold)` |
| `--table-parchment` | `#f3ead6` |
| `--table-selection` | `#a9d6ce` |
| `--table-danger` | `var(--score-minus)` |
| `--ui-backdrop` | `rgba(0, 0, 0, .70)` |
| `--score-plus` | `#7ccba0` |
| `--score-minus` | `#e08272` |
| `--score-stripe` | `rgba(255, 255, 255, .03)` |
| `--suit-blue` | `#7ab6e6` |
| `--suit-red` | `#e07368` |
| `--suit-green` | `#7ec498` |
| `--suit-yellow` | `#ecc66c` |
| `--suit-arcane` | `#c8aef0` |
| `--ui-hud-surface` | `rgba(12, 18, 16, .78)` |
| `--ui-hud-chip` | `rgba(12, 18, 16, .84)` |
| `--phase-band` | `linear-gradient(105deg, transparent, var(--ui-hud-surface) 22%, var(--ui-paper) 50%, var(--ui-hud-surface) 78%, transparent)` |
| `--matrix-seen-paper` | `#858780` |
| `--matrix-seen-ink` | `#141b18` |
| `--ui-toolbar-idle` | `rgba(14, 20, 18, .44)` |
| `--ui-toolbar-idle-border` | `rgba(216, 186, 128, .18)` |
| `--effect-panel-highlight` | `var(--shadow-2), inset 0 1px 0 rgba(255, 240, 203, .10)` |
| `--effect-avatar-brass` | `0 2px 8px rgba(0, 0, 0, .42), inset 0 1px 0 rgba(245, 223, 175, .36), inset 0 -1px 2px rgba(0, 0, 0, .45)` |
| `--effect-avatar-candle-min` | `0 0 0 2px color-mix(in srgb, var(--gold) 52%, transparent), 0 0 12px color-mix(in srgb, var(--gold) 28%, transparent)` |
| `--effect-avatar-candle-max` | `0 0 0 3px color-mix(in srgb, var(--gold-bright) 78%, transparent), 0 0 20px color-mix(in srgb, var(--gold) 44%, transparent)` |
| `--effect-played-winner-gold` | `0 0 0 2px var(--gold), 0 0 18px color-mix(in srgb, var(--gold) 48%, transparent), 0 4px 12px rgba(0, 0, 0, .45)` |
| `--effect-played-winner-badge` | `0 2px 6px rgba(0, 0, 0, .55), inset 0 1px 0 rgba(255, 240, 203, .22)` |
| `--effect-target-matched` | `0 0 0 1px color-mix(in srgb, var(--score-plus) 48%, transparent), 0 0 10px color-mix(in srgb, var(--score-plus) 18%, transparent)` |
| `--effect-target-over` | `0 0 0 1px color-mix(in srgb, var(--score-minus) 52%, transparent), 0 0 10px color-mix(in srgb, var(--score-minus) 20%, transparent)` |
| `--effect-trump-halo` | `var(--shadow-2), 0 0 16px color-mix(in srgb, currentColor 35%, transparent)` |
| `--effect-bid-medallion` | `0 2px 0 var(--gold-edge), 0 4px 10px rgba(0, 0, 0, .34), inset 0 1px 0 rgba(245, 223, 175, .28)` |
| `--effect-bid-medallion-hover` | `0 2px 0 var(--gold-edge), 0 6px 14px rgba(0, 0, 0, .42), 0 0 12px color-mix(in srgb, var(--gold) 26%, transparent), inset 0 1px 0 rgba(255, 240, 203, .42)` |
| `--effect-bid-medallion-pressed` | `0 1px 0 var(--gold-edge), inset 0 1px 2px rgba(0, 0, 0, .30)` |
| `--effect-confirm-play` | `0 3px 0 var(--gold-edge), 0 8px 18px rgba(0, 0, 0, .38), inset 0 1px 0 rgba(255, 250, 232, .55)` |
| `--effect-confirm-play-pressed` | `0 1px 0 var(--gold-edge), 0 3px 8px rgba(0, 0, 0, .32)` |
| `--effect-hand-card-legal` | `0 -2px 10px color-mix(in srgb, var(--gold) 38%, transparent), 0 0 0 1px var(--gold), 0 4px 12px rgba(0, 0, 0, .32)` |
| `--effect-home-title` | `0 4px 24px #0006` |
| `--ui-positive-surface` | `color-mix(in srgb, var(--score-plus) 12%, var(--ui-surface))` |
| `--ui-negative-surface` | `color-mix(in srgb, var(--score-minus) 12%, var(--ui-surface))` |
| `--effect-cinematic-panel-1` | `0 20px 55px #0005,inset 0 1px #e0c4820e` |
| `--effect-cinematic-primary-2` | `0 3px 0 #604a2b,0 8px 22px #0005` |
| `--effect-cinematic-primary-3` | `0 3px 0 #604a2b,0 8px 28px #c39b4a30` |
| `--effect-cinematic-table-4` | `inset 0 0 70px #0009,0 15px 60px #0004` |
| `--effect-cinematic-has-webgl-table-5` | `0 20px 50px #0005` |
| `--effect-cinematic-player-active-6` | `0 0 0 1px var(--gold),0 0 23px color-mix(in srgb, var(--gold) 12.54902%, transparent)` |
| `--effect-cinematic-has-webgl-played-winner-7` | `0 0 16px color-mix(in srgb, var(--gold) 20%, transparent)` |
| `--effect-cinematic-played-card-8` | `3px 4px 0 #443c2c,8px 15px 16px #0007` |
| `--effect-cinematic-played-winner-card-9` | `0 0 0 2px #f1c46c,0 0 40px #f9ba6055` |
| `--effect-cinematic-bid-10` | `0 0 14px color-mix(in srgb, var(--gold) 20%, transparent)` |
| `--effect-cinematic-wizard-card-jester-11` | `1px 2px 0 #8d7854,2px 4px 0 #514830,3px 6px 0 #332d24,6px 15px 20px #0009` |
| `--effect-cinematic-hand-card-playable-12` | `0 0 0 1px #ddbd7b,1px 3px 0 #897451,3px 6px 0 #3c3324,4px 14px 25px #0008,0 0 16px #e6ba5c1a` |
| `--effect-cinematic-card-hand-card-13` | `0 0 0 1px #f4d890,2px 5px 0 #695332,9px 25px 35px #000b,0 0 26px #e6ba5c33` |
| `--effect-clarity-hand-card-playable-14` | `0 0 0 2px #f5d58c, 0 0 18px #e4ba6f55` |
| `--effect-clarity-played-winner-card-15` | `0 0 0 3px #fff0af, 0 0 0 6px #d29b27, 0 0 32px #ffd35b88` |
| `--effect-clarity-has-webgl-played-winner-16` | `0 0 0 2px var(--gold), 0 3px 18px color-mix(in srgb, var(--gold) 43.92157%, transparent)` |
| `--effect-fullscreen-player-active-17` | `0 0 18px color-mix(in srgb, var(--gold) 12.54902%, transparent)` |
| `--effect-fullscreen-effect-18` | `0 0 8px color-mix(in srgb, var(--score-plus) 25.09804%, transparent)` |
| `--effect-home-menu-menu-options-menu-primary-19` | `0 3px 0 var(--gold-edge)` |
| `--effect-lobby-lobby-felt-20` | `0 0 0 2px #8b7046,inset 0 0 60px #0009` |
| `--effect-round-summary-player-lead-seat-21` | `0 0 0 1px color-mix(in srgb, var(--table-selection) 26.66667%, transparent)` |
| `--effect-round-summary-player-lead-seat-active-22` | `0 0 0 2px var(--table-selection)` |
| `--effect-round-summary-prop-book-23` | `3px 5px 7px #0007` |
| `--effect-round-summary-prop-orb-24` | `0 11px 0 -3px #997c45,0 0 14px #7ad1cf44` |
| `--effect-round-summary-prop-deck-25` | `2px 2px 0 #d0c09a,4px 4px 0 #29413b,5px 6px 0 #c1ae88` |
| `--effect-round-summary-prop-coins-26` | `-7px 4px 0 #b28a48,-2px 8px 0 #73572d` |
| `--effect-round-summary-prop-candle-27` | `0 7px 0 3px #9a7a40` |
| `--glow-candle` | `0 0 15px 8px color-mix(in srgb, var(--gold) 18.82353%, transparent)` |
| `--effect-social-table-trump-29` | `0 0 14px currentColor` |
| `--effect-social-table-ring-30` | `0 0 24px color-mix(in srgb, var(--trump-color) 20%, transparent)` |
| `--effect-spectator-room-directory-31` | `0 14px 45px #0008, inset 0 1px #f7dfab16` |
| `--effect-style-hero-cards-card-32` | `0 12px 30px #0008` |
| `--effect-style-player-active-33` | `inset 0 0 0 1px color-mix(in srgb, var(--gold) 46.67%, transparent)` |
| `--effect-style-played-winner-card-34` | `0 0 0 2px var(--gold),0 0 25px #d7be6244` |
| `--effect-style-card-35` | `0 5px 12px #0004` |
| `--effect-style-card-playable-36` | `0 0 0 1px #e6c780,0 5px 15px #0004` |
| `--effect-table-clarity-own-status-active-avatar-37` | `var(--effect-avatar-candle-min)` |
| `--effect-table-clarity-played-cards-played-winner-38` | `0 1px 4px #0005` |
| `--effect-table-clarity-bid-options-bid-39` | `inset 0 0 0 1px color-mix(in srgb, var(--gold) 30.19608%, transparent)` |
| `--effect-table-play-played-cards-played-card-40` | `0 1px 0 1px #d1be91,1px 3px 3px #020d0960` |
| `--effect-table-play-played-winner-played-state-41` | `0 0 0 1px #031421,0 2px 4px #0009` |
| `--effect-table-polish-bid-state-mark-42` | `0 1px 3px #06130f40` |
| `--effect-table-polish-effect-43` | `0 0 0 2px color-mix(in srgb, var(--gold) 16.86275%, transparent),0 0 8px color-mix(in srgb, var(--gold) 12.54902%, transparent)` |
| `--effect-table-polish-effect-44` | `0 0 0 3px color-mix(in srgb, var(--gold) 41.96078%, transparent),0 0 18px color-mix(in srgb, var(--gold) 25.09804%, transparent)` |
| `--effect-table-polish-played-card-45` | `1px 2px 2px #0c191c20,0 3px 7px #07171124` |
| `--effect-table-polish-played-cards-played-card-contact-shadow-46` | `1px 2px 3px #07171124,0 3px 8px #07171120` |
| `--effect-table-polish-avatar-action-panel-bid-attention-47` | `0 0 0 2px color-mix(in srgb, var(--gold) 30.19608%, transparent),0 0 10px color-mix(in srgb, var(--gold) 16.86275%, transparent)` |
| `--effect-table-ui-player-active-48` | `0 0 22px color-mix(in srgb, var(--gold) 31.37255%, transparent)` |
| `--effect-table-ui-own-status-active-49` | `0 0 19px color-mix(in srgb, var(--gold) 18.82353%, transparent)` |
| `--effect-table-ui-hand-card-playable-50` | `inset 0 0 0 1px var(--gold),0 0 0 1px var(--gold)` |
| `--effect-table-ui-hand-card-selected-51` | `0 0 0 3px var(--table-selection), 0 0 16px color-mix(in srgb, var(--table-selection) 45%, transparent)` |
| `--effect-table-ui-selected-preview-card-52` | `0 0 0 2px var(--table-selection), 0 8px 30px rgba(0, 0, 0, .53)` |
| `--effect-table-ui-continuation-panel-53` | `0 0 0 100vmax #00130bd9` |
| `--effect-table-ui-effect-54` | `0 0 30px color-mix(in srgb, var(--gold) 53.33333%, transparent)` |
| `--effect-table-ui-hand-card-selected-55` | `0 0 0 3px var(--table-selection), 0 0 16px color-mix(in srgb, var(--table-selection) 35%, transparent)` |
| `--effect-table-ui-desktop-fan-card-hovered-56` | `0 0 0 2px #f0e6ca,0 8px 20px #0008` |
| `--effect-table-ui-desktop-fan-card-selected-57` | `0 0 0 3px var(--table-selection), 0 0 18px color-mix(in srgb, var(--table-selection) 35%, transparent)` |
| `--effect-table-ui-hover-preview-card-58` | `0 0 0 1px var(--table-parchment),0 8px 30px #0008` |
| `--effect-trump-display-trump-reveal-trump-card-face-trump-reveal-back-59` | `0 6px 20px #00130d66` |
| `--art-night-fall` | `#121014` |
| `--art-return-surface` | `rgba(12, 20, 17, .88)` |
| `--art-family-sage` | `#9acbaf` |
| `--art-family-jade` | `#4e8a7c` |
| `--art-brand-halo` | `#e1a74888` |
| `--art-brand-etch` | `#b6a37a80` |
| `--art-lobby-wall` | `#101715` |
| `--art-lobby-wood` | `#493a29` |
| `--art-lobby-inlay` | `#b7a27655` |
| `--art-lobby-seat` | `#23392e` |
| `--art-lobby-seat-ink` | `#dfd4b7` |
| `--art-lobby-bot-ink` | `#d0be8d` |
| `--art-lobby-bot` | `#26352b` |
| `--art-lobby-etch` | `#94866b` |
| `--art-lobby-desk` | `#141c1b` |
| `--art-study-wall` | `#101516` |
| `--art-card-hover-back` | `#262922` |
| `--art-card-hover-paper` | `#eee3c4` |
| `--art-hand-preview-edge` | `#fff1c466` |
| `--art-chip-blue` | `#78c5fa` |
| `--art-chip-red` | `#f68d85` |
| `--art-chip-green` | `#82d7a0` |
| `--art-chip-yellow` | `#f2d071` |
| `--art-card-trim` | `#d7d0b5` |
| `--art-own-plate` | `rgba(10, 17, 15, .58)` |
| `--art-seat-plate` | `rgba(10, 17, 15, .56)` |
| `--art-seat-line` | `rgba(216, 186, 128, .22)` |
| `--art-rank-silver` | `#c6d3d1` |
| `--art-rank-bronze` | `#d29670` |
| `--art-table-depth` | `#071d18` |
| `--art-table-rail` | `#73958955` |
| `--art-table-etch` | `#9cba8740` |
| `--art-table-etch-ink` | `#638083` |
| `--art-card-base` | `#ede7d7` |
| `--art-card-edge` | `#dcd4bc` |
| `--art-card-ink` | `#3b6c86` |
| `--art-card-rule` | `#a18b565e` |
| `--art-card-foil` | `#e1c58c` |
| `--art-card-keyline` | `#957a453a` |
| `--art-card-lit` | `#fff8df` |
| `--art-table-gilt` | `#e0c992` |
| `--art-candle-flame` | `#ffdda1` |
| `--art-book-binding` | `#7f573e` |
| `--art-book-spine` | `#402127` |
| `--art-book-lettering` | `#c4a66e` |
| `--art-orb-rim` | `#b49c62` |
| `--art-coin-rim` | `#d3b96a` |
| `--art-coin-face` | `#987437` |
| `--art-table-ink` | `#0b1518` |
| `--art-seal-rim` | `#c7b27c` |
| `--art-seal-ink` | `#e3cc92` |
| `--art-seal-shade` | `#00150e` |
| `--art-table-shadow` | `#0b1518f5` |
| `--art-seat-matched` | `rgba(124, 203, 160, .52)` |
| `--art-seat-over` | `rgba(224, 130, 114, .56)` |
| `--effect-return-edge` | `var(--shadow-1), inset 0 1px 0 rgba(255, 240, 203, .12)` |
| `--effect-turn-ring` | `inset 0 0 0 1px var(--gold)` |
| `--effect-turn-arrival` | `inset 0 0 0 1px var(--gold), 0 0 16px color-mix(in srgb, var(--gold) 24%, transparent)` |
| `--effect-active-seat` | `0 0 7px rgba(230, 196, 134, .4)` |
| `--effect-reconnect-seat` | `0 0 0 2px color-mix(in srgb, var(--suit-yellow) 25%, transparent)` |
| `--effect-choice-inset` | `inset 0 0 0 1px var(--gold), inset 0 1px 8px color-mix(in srgb, var(--gold) 16%, transparent)` |
| `--effect-podium` | `var(--shadow-3), inset 0 0 0 3px var(--ui-paper), inset 0 0 0 4px var(--ui-border)` |
| `--ui-text-shadow-color` | `#000` |
| `--effect-home-primary-foil` | `0 3px 0 var(--gold-edge), 0 8px 20px rgba(0, 0, 0, .38), inset 0 1px 0 rgba(255, 250, 232, .52)` |
| `--effect-home-primary-foil-hover` | `0 3px 0 var(--gold-edge), 0 10px 26px rgba(0, 0, 0, .44), 0 0 18px color-mix(in srgb, var(--gold) 28%, transparent), inset 0 1px 0 rgba(255, 250, 232, .68)` |
| `--effect-rule-chip-selected` | `inset 0 0 0 1px color-mix(in srgb, var(--gold) 52%, transparent), 0 2px 10px rgba(0, 0, 0, .28)` |
| `--effect-salon-card` | `0 12px 32px rgba(0, 0, 0, .36), inset 0 1px 0 rgba(255, 240, 203, .10)` |
| `--effect-chat-turn-banner` | `0 4px 14px rgba(0, 0, 0, .32), inset 0 1px 0 rgba(255, 250, 232, .35)` |

### 减弱动态效果
当 `(prefers-reduced-motion: reduce)` 生效时，`--duration-1`、`--duration-2`、`--duration-3` 均为 `0ms`，JSON 的 `extensions.reducedMotion` 单独记录这些覆盖值。

## Components & Craft
记分簿在宽度 ≥769px 时固定左栏排名，右栏展示详情。≤768px 时切换为单栏四页签。命中率只统计已结算轮次。矩阵只标记本轮公开的出牌和翻牌，灰色折角表示已现，金框跟随所选玩家。标准牌库共 60 张，单色牌库按每位玩家 15 张计算。

黑曜石面板用细铜框区分层级。主按钮采用 10px 18px 内边距与金色实边，紧凑选择控件保留触控下限。

- 首页主入口使用金色背景与深色文字，其余入口使用控件表面和正文色；悬停、禁用与焦点状态仍由对应语义色表达。
- 菜单和弹窗使用面板边框、lg 圆角及二级阴影；滚动内容位于手牌与行动区域上方的可用空间。
- 普通交互控件的触控尺寸基准为 `--ui-touch-size`（44px）；卡牌保留自己的交互几何。
- 焦点轮廓为 `3px solid var(--ui-focus)`，outline-offset 为 `3px`。赢墩、预测和选牌保留各自的游戏状态描边。
- 返回游戏大厅使用 44×44px 的左箭头芯片，四格徽记在悬停或键盘聚焦时提高不透明度。房间码使用有虚线内框的牌券芯片，复制值带线路前缀。
- 弹窗支持遮罩、右上角 44×44px 关闭键和 Esc。Tab 在弹窗内循环，关闭后焦点回到触发控件或当前页面的对应入口。
- 常规按钮的背景、边框和阴影过渡使用 `--ui-duration`（引用 `--duration-2`，180ms）与 `--ui-easing`。三级时长 token 为 120/180/240ms；场景演出独立处理。
- 层级由 `--z-base`、`--z-sticky`、`--z-dock`、`--z-banner`、`--z-menu`、`--z-modal`、`--z-toast` 表达，对应 0/10/20/30/40/50/60。

## Do's and Don'ts
- 用语义 token 表达文字、表面、控件、边框、金色和焦点；同一用途复用同一 token。
- 保留卡面、毡面、烛光、渐变、纸张和道具的装饰色与质感。
- 用字体层级与数字对齐区分姓名、预测、分数和当前行动。
- 不把卡片几何当成普通按钮，不用普通面板阴影替代牌桌专用效果。
- 不让面板、灯光装饰和标题抢占手牌及当前行动的阅读空间。
