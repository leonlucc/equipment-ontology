# 开发路线图

点任务名看开发说明，点编号查找 GitHub Issue，按[协作规约](CONTRIBUTING.md)认领。建单时复制对应任务说明，保留依赖和验收方法。任务编号 EO-Txx 与校验错误码 EO-xxx 分开使用。

## 第一批 · 可同时开工，合并顺序不限

| 任务 | 主要改动范围 | 验收条件 |
|---|---|---|
| [EO-T01](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T01%22) [关系诊断定位](#t01) | `scripts/validate.py`、`tests/test_edge_location.py` | 对液压示例的 R001 触发领域约束，报告指向该边的行列。节点定位保持正确，同名对象不误报位置。 |
| [EO-T02](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T02%22) [规则声明顺序](#t02) | `scripts/domain.py`、`tests/test_rule_order.py`、`references/validation.md` | 交换声明与引用顺序，推理结果相同。未声明、重复声明和覆盖公共谓词仍被拒绝。 |
| [EO-T03](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T03%22) [持续集成](#t03) | `.github/workflows/` | PR 自动运行 Python 测试、两套示例校验和 Node 路由测试。缺少 64 位 Soufflé 2.5 或校验未完成时检查失败。 |
| [EO-T04](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T04%22) [规模基准](#t04) | `benchmarks/` | 固定种子生成 100 和 1,000 台设备的模型，提供复现命令并记录校验耗时、退出状态和环境。生成物不入库。 |
| [EO-T05](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T05%22) [关系定义提案](#t05) | `references/proposals/relations.md` | 用 FLUID 和一条自定义连接说明方向、端点类型、属性、未知标签策略及旧模型兼容性。给出正反例，评审确认后合并。 |
| [EO-T06](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T06%22) [浏览器回归](#t06) | `tests/example_browser.cjs` | 用真实浏览器打开离线液压示例，验证画布、设备选择和 PNG 导出，提供可重复执行的命令。 |

## 第二批 · 依赖合并后开工

| 任务 | 依赖 | 主要改动范围与验收条件 |
|---|---|---|
| [EO-T07](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T07%22) [关系声明解析](#t07) | EO-T05 | 更新 Schema、`scripts/tbox.py` 和建模规范。可读取提案中的合法定义，拒绝非法定义，两套旧示例仍通过。 |
| [EO-T08](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T08%22) [关系实例校验](#t08) | EO-T01、EO-T07 | 在 `scripts/validate.py` 校验方向、端点与属性。按提案处理未知标签，覆盖拼写错误和合法扩展，诊断定位到边。 |
| [EO-T09](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T09%22) [诊断跳转](#t09) | EO-T01、EO-T06 | 在 `assets/topology/viewer.js` 支持从诊断选中并聚焦关系。浏览器测试覆盖目标存在和缺失两种情况。 |
| [EO-T10](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T10%22) [浏览器测试接入 CI](#t10) | EO-T03、EO-T06 | 将浏览器回归加入独立的 CI 作业，失败时保留截图和日志。 |

## 开发说明

在仓库根目录按[校验说明](references/validation.md)准备 Python 和 64 位 Soufflé 2.5。下面是共用回归命令。前端另见[浏览器测试说明](tests/README.md)。修改示例做反例时使用临时副本，避免提交生成物。

```sh
python3 -m unittest discover -s tests
python3 scripts/validate.py assets/examples/stepper-motor --format text
python3 scripts/validate.py assets/examples/hydraulic-hoist --format text
node tests/routing.cjs
```

<a id="t01"></a>
### EO-T01 · 让关系诊断指向正确的源码行

**无依赖。** 液压示例的领域规则若返回关系 ID，报告能显示 R001，却没有行列。复制 `assets/examples/hydraulic-hoist`，在副本的 `tbox.dl` 末尾追加以下规则，再对副本运行 `python3 scripts/validate.py <副本目录> --format json`。

```prolog
warning("CHECK_EDGE",R) :- relationship(R,A,B,C,D), R = "R001".
```

**实现**　在 `scripts/validate.py` 的 `inspect_abox` 保留边的位置，检查 `validate` 中规则结果到 `emit` 的映射。供 T09 使用的定位信息需能区分节点和边。可新增可选字段 `object_kind`，取值 `node` 或 `edge`。同一 ID 同时命中两者且规则未提供类型时，保留 ID，位置和类型留空。保持现有规则签名。

**验收**　在 `tests/test_edge_location.py` 断言 CHECK_EDGE 指向 `abox.pg` 的 R001 声明起点，行列从 1 开始。覆盖节点、同名和未知 ID。PR 附一条实际 JSON 诊断供 T09 对接。

<a id="t02"></a>
### EO-T02 · 允许领域规则先引用后声明

**无依赖。** 在步进电机副本中新建 `tbox.dl`，以下顺序目前触发 EO-028。将声明移到第一行即可作为对照组。

```prolog
mine(X) :- equipment(X).
.decl mine(x:symbol)
.output mine
```

**实现**　在 `scripts/domain.py` 的 `prepare` 中先收集声明，再校验规则头、规则体和输出。复用现有词法分析，保持受限语法和公共谓词保护。同步修订 `references/validation.md` 的“先声明再引用”要求。

**验收**　在 `tests/test_rule_order.py` 比较两组结果，均应通过且 `derived.mine` 仅含 motor_001。增加规则体前向引用、未声明、重复声明、重定义 equipment 和非法 I/O 用例，后四类仍应拒绝。

<a id="t03"></a>
### EO-T03 · 让 PR 自动验证模型和代码

**无依赖。** 目前开发者需手动执行回归命令，环境缺失可能导致规则未执行。新增 `.github/workflows/checks.yml`，在面向 main 的 PR 上运行。

**实现**　使用 Ubuntu 24.04 x86_64、Python 3.12 和 Node 22，按安装说明准备依赖。记录 Soufflé 版本与字长，逐步执行上方四条命令。保留失败日志，仅读取仓库内容。浏览器作业留给 T10。

**验收**　在 PR 的 Actions 页面确认四步均执行成功。临时用不存在的引擎运行一次示例，确认退出码 2 会让步骤失败，恢复正常配置后再合并。退出码 1 同样不得忽略。

<a id="t04"></a>
### EO-T04 · 建立可复现的校验耗时基线

**无依赖。** 现有示例最多只有 8 台设备。新增 `benchmarks/run.py` 和使用说明，测量完整校验流程，暂不设性能门槛。

**实现**　复用步进电机类型及必填属性，生成唯一的设备和边 ID。对每个非根节点从前面的节点中随机选一个父节点，用 CONTAINS 连接。固定种子，在临时目录分别生成 100 和 1,000 个节点。用单调时钟测量校验子进程，排除生成时间。

**验收**　提供入口 `python3 benchmarks/run.py --seed 42 --sizes 100 1000`。两次运行的输入内容一致，各有 99 和 999 条边。打印种子、规模、系统、Python 与引擎版本、耗时和退出码。任一校验未通过时返回非零。PR 附一次实测结果。

<a id="t05"></a>
### EO-T05 · 确定关系声明的写法和兼容策略

**无依赖。** 将液压示例 R001 的 CONTAINS 改成 CONTAINS_WRONG，当前仍可能通过。项目允许扩展标签，需要约定如何区分合法扩展和拼写错误。

**交付**　仅新增 `references/proposals/relations.md`。依据[建模规范第 3.2 节](references/specification.md)，用 FLUID 和一个自定义标签给出完整 YAML 声明和配套 PG。说明方向、无向端点交换、继承与多类型匹配、必填属性和类型。明确内置标签能否覆盖、未声明标签在默认和严格模式下的结果，以及严格模式由哪里开启。

**验收**　列出“输入、预期结果、诊断位置”对照表，覆盖旧模型、合法扩展、拼写错误、端点不匹配和属性缺失。标明哪些错误归 T07、哪些归 T08。评审确认示例可直接转成测试后合并。本任务不修改校验器。

<a id="t06"></a>
### EO-T06 · 补齐离线画布与 PNG 导出回归

**无依赖。** 先按 `tests/README.md` 生成两套页面并运行 `tests/example_browser.cjs`。复用脚本已有的离线 Chrome、页面加载和选择逻辑，保留两个示例原有断言。

**实现**　在液压示例选择 P01，核对详情，并检查画布有可见内容。通过“更多”菜单下载 PNG，解码检查宽高和非空白像素。失败时保存截图和页面错误日志，输出目录可由环境变量指定。避免固定等待和整图逐像素比较。

**验收**　从干净环境按更新后的测试说明可执行，离线通过，下载失败或空白图会使进程非零退出。向 T10 提供浏览器版本、依赖安装命令、测试命令和失败产物路径。

<a id="t07"></a>
### EO-T07 · 解析并校验关系类型声明

**依赖 EO-T05。** 从合并后的提案提取 YAML 正反例。更新 `assets/tbox.schema.json` 和 `scripts/tbox.py`，使关系定义能被实例校验器读取。

**实现**　Schema 校验结构，类型加载阶段核对端点引用及声明冲突。保留 YAML 源码位置。为 T08 提供按标签读取定义的接口，在 PR 中给出调用示例。同步更新 `references/specification.md`。实例边检查交给 T08。

**验收**　新增 `tests/test_relation_types.py`，覆盖合法声明、未知设备类型、错误属性定义、冲突标签和未声明关系区块的旧模型。错误指向对应 YAML 声明，两套内置示例仍通过。

<a id="t08"></a>
### EO-T08 · 按关系声明检查实际连接

**依赖 EO-T01、EO-T07。** 在 `scripts/validate.py` 中，待节点和类型解析成功后，逐边读取 T07 定义并应用 T05 的匹配规则。沿用 T01 的边定位机制。

**实现**　检查方向、端点、属性和未知标签策略。保留 CONTAINS 与 DETECTION 现有约束。缺失端点时优先报告原有引用错误，避免重复报错。按提案实现模式选择并更新 `references/validation.md`。

**验收**　在 `tests/test_relation_instances.py` 逐项实现 T05 对照表。额外验证无向边交换、子类型端点、属性值类型错误及旧模型。检查严重级别、退出码、关系 ID 和 PG 行列。

<a id="t09"></a>
### EO-T09 · 从校验弹窗跳到出错关系

**依赖 EO-T01、EO-T06。** 用 [T01](#t01) 的 CHECK_EDGE 副本生成 HTML，在校验弹窗中找到 R001。目前对象 ID 只能阅读。

**实现**　在 `assets/topology/viewer.js` 渲染诊断时，给能唯一定位的关系增加“定位”按钮。点击后关闭弹窗，切到实例图，选中目标边并展示详情。若筛选或聚合隐藏了边，恢复可见性或给出明确操作提示。无法确定对象时保留原文。

**验收**　扩展浏览器回归，验证 R001 可定位、平行边 R009 与 R010 不混选、缺失或歧义 ID 不误跳、旧报告不抛异常。示例副本在测试时生成。

<a id="t10"></a>
### EO-T10 · 将浏览器回归接入 PR 检查

**依赖 EO-T03、EO-T06。** 在 T03 工作流新增独立浏览器作业，复用 T06 的运行说明。该作业需自行准备环境，不能依赖其他作业的本地文件。

**实现**　安装模型生成依赖、Chrome 和对应 Playwright 依赖，生成两套 HTML，调用现有测试入口。失败时上传 T06 约定目录下的截图和日志，保留测试失败状态。

**验收**　在 PR 中验证正常运行通过。临时让一条浏览器断言失败，确认浏览器作业失败、产物可下载、其他检查仍独立完成。恢复断言后附成功运行链接。与 T09 并行时只改工作流。

## 后续候选

端口与连接基数、公共类型库导入、属性级溯源。待关系模型验证后，再拆成可独立验收的任务。
