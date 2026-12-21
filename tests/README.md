# 验证

按[校验说明](../references/validation.md)安装依赖后，测试校验器与 HTML 生成器：

```sh
python3 -m unittest discover -s tests -v
```

运行 `node tests/layout.cjs` 检查多源分层、汇合、环路、关联排序和 20～200 节点的布局与路由。交叉指标按相邻层端点顺序的逆序数计算，基准为测试输入顺序。

设备连线的纯几何回归检查（仅需 Node.js）：

```sh
node tests/routing.cjs
```

覆盖水平／垂直直线、四个象限的正交折线、平行／反向边分离、绕开节点、自环及拥挤回退，并校验坐标转换和输入不变性；另覆盖相向边中点连接、平行线连接点分离，以及不同端点的分支间不共用长线段；对四个方向、2／3／5 条连接及混合正反向关系检查平行弧线的空间次序不发生翻转。

生成三套示例（预期退出码均为 0）：

```sh
python3 scripts/visualize.py assets/examples/stepper-motor
python3 scripts/visualize.py assets/examples/hydraulic-hoist
python3 scripts/visualize.py assets/examples/sluice-gate
```

可选的前端 DOM／图数据回归检查需要 Node.js 20.19+ 和开发依赖 happy-dom 21.0.4。依赖可以安装到任意临时目录；不需要修改项目运行环境：

```sh
npm install --prefix /tmp/equipment-viewer-tests --ignore-scripts --no-audit --no-fund happy-dom@21.0.4
node tests/viewer_dom.mjs /tmp/equipment-viewer-tests/node_modules/happy-dom/lib/index.js
```

此检查使用真实 Cytoscape.js 图与样式引擎，验证页面选择、源属性、多值、筛选、平行边、搜索、类型图标、规则分组、原文、视图状态、树折叠、诊断弹窗和移动抽屉。挂载、动画使用替身，不覆盖原生浏览器布局、Canvas 绘制或 PNG 像素输出。

浏览器复核应包括：

- 离线双击 HTML，确认没有外部请求或脚本错误。
- 320、390、768、1366、1920、2560px 等宽度下无整页横向溢出，统计栏保持单行。
- 缩放、拖动、切换页签后图位置与选择合理，类型连线保持正交，平行边和端口可分别查看。
- 从画布“更多”菜单导出的 PNG 可打开，节点图标、中文、过滤结果和图例颜色正确。规则页隐藏画布和导出入口。
- 通过、违规、引擎缺失、领域规则不支持及结构损坏的页面状态与报告一致。

三套教学示例的离线浏览器回归需要本机 Chrome 和开发依赖 playwright-core。先生成页面，再执行以下命令。若模块在项目中可解析，可省略模块路径。

```sh
node tests/example_browser.cjs /absolute/path/to/node_modules/playwright-core
```

检查类型分支、物理组成折叠、关系多选、一跳与二跳、退出聚焦后保留关系，以及窄屏筛选计数、画布菜单和页面异常。

运行 `node tests/aggregate.cjs` 检查同类型串并联识别、分叉和环路排除、原始记录保留及展开。

三空间、55 台设备的三峡模型可通过环境变量 `THREE_SPACE_HTML` 指定本地生成页面，运行 `tests/example_browser.cjs` 时会额外检查空间分组开关、首层、测点、机泵层级与节点重叠。
