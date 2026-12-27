# 校验器与错误码

## TBox 审查范围

模型目录包含 `tbox.yaml`、`abox.pg` 及可选的 `tbox.dl`。

1. 检查 YAML 原文的重复键、标量、标签及别名，再按 [Schema](../assets/tbox.schema.json) 检查结构。
2. 展开默认继承，检查父类型、环路、成员及约束冲突，再检查每台设备的多类型组合。
3. 检查 PG 结构和关系，按有效定义验证静态值、必填项、多值、绑定前缀、目标变量和模板展开结果。外部数据源的可用性与换算另行核查。
4. 按[映射约定](mapping.md)检查数值与基础事实，执行公共及项目规则。执行不完整应报告未完成。

### ABox 连通性

TBox 可用且 PG 结构有效后，校验器检查 ABox 中设备的弱连通性（排除分组节点），无需 Soufflé。物理组成和所有专业连接均参与检查，有向边按无向边处理，自环无法连到其他设备。

- 至少有两台设备时，每个没有连到其他设备的节点报告 EO-030。
- 存在多个连通分量时，每个含两台及以上设备的分量报告 EO-031。报告以该分量中最早声明的设备作为定位点，JSON 的 `member_ids` 列出该分量的全部设备 ID。
- 空 ABox 或单设备 ABox 无连通性警告。警告用于人工核对工程边界和事实依据，允许有依据的独立设备和独立系统。

### 外部引用

校验范围限于当前目录的模型，目标目录和页面的可用性不影响校验。声明字段或路径格式错误报告 EO-022。继承外部引用类型、混用具体标签、将引用设备作为组成父节点均报告 EO-032。引用设备的越界属性和变量绑定分别报告 EO-025、EO-026。

### 步进电机示例

可基于[步进电机示例](../assets/examples/stepper-motor/abox.pg)逐项独立变更，核对预期结果。

| 单项变更 | 预期结果 |
|---|---|
| 保留原样，告警未绑定 | 允许 |
| 增加 `rated_power:0.75` | 允许，继承自 Motor，单位 kW |
| 将 `full_step_angle` 删除、改为 `"1.8"` 或改为 `0` | 分别违反必填、类型或开区间下界要求 |
| 增加 `shaft_speed_actual:30` | 禁止将变量值直接写入实例 |
| 增加 `binding_rated_power:"p1"` | 额定功率是属性，不能绑定 |
| 将 `binding_shaft_speed_actual` 改为 `"plc_02.motor_001.shaft_speed_actual"` | 与有效模板不符，报告 EO-026（`BINDING_TEMPLATE_MISMATCH`） |
| 将 Motor 的父类型改为 StepperMotor | 继承成环 |

## 前置条件与安装

需要 Python 3.9+ 和 64 位 Soufflé 2.5。在技能根目录安装解析及结构校验依赖。

```sh
python3 -m pip install -r requirements.txt
```

macOS（Homebrew）：

```sh
brew install souffle
```

Windows（x64，使用 WSL；管理员 PowerShell）：

```powershell
wsl --install -d Ubuntu-24.04
```

进入 Ubuntu 后安装 [Soufflé 2.5](https://github.com/souffle-lang/souffle/releases/tag/2.5)，校验脚本也在 WSL 内运行：

```sh
wget https://github.com/souffle-lang/souffle/releases/download/2.5/x86_64-ubuntu-2404-souffle-2.5-Linux.deb -O /tmp/souffle.deb
sudo apt install /tmp/souffle.deb
```

## 运行方式

在技能根目录执行：

```sh
python3 scripts/validate.py /path/to/model
python3 scripts/validate.py /path/to/model --format text
python3 scripts/validate.py /path/to/model --engine /path/to/souffle --timeout 30
```

默认输出 JSON；保存报告时重定向到独立文件。模型只读，公共规则来自 `assets/core.dl`，临时文件自动清理。每次引擎调用默认限时 30 秒，包括配置探针和公共规则求值，最多调用两次。

## 结果与覆盖范围

| status | 退出码 | 含义 |
|---|---|---|
| `passed` | 0 | 适用的形式化检查全部完成且无错误，允许警告 |
| `failed` | 1 | 发现语法、结构、映射或规则违规；前置错误阻止求值 |
| `incomplete` | 2 | 文件读取/解码或引擎执行失败，或存在未支持的领域规则；保留已发现的违规 |

工具状态仅表示形式化检查结果。按[符合性判定](specification.md#44-符合性判定)结合人工核查验收。已确认违规时，即使其他检查未完成，模型仍不符合。无已知违规但多父组成尚未核实时，模型待判定。

JSON 报告的 `model_version` 和文本报告的 `Model version` 取自 `tbox.yaml` 顶层的 `version`。缺失时报告 EO-033，格式错误报告 EO-022。已确认的版本不因其他字段的结构错误或继承冲突而丢弃。无法取得唯一有效的版本时分别输出 `null` 和 `unavailable`。

JSON 报告的 `skill_version` 及文本报告的 `Skill version` 取自 `SKILL.md` 的 `metadata.version`。无法读取技能版本时报告 EO-027。复核时应使用同一技能发布版本。

`checks` 记录结构、映射、公共规则和领域规则阶段。`completed` 表示检查已执行，不表示无错误；未执行为 `not_run`，公共规则执行失败为 `failed`。

校验器支持无函数、无新值生成的领域规则子集。可用 `.decl` 声明标量谓词，使用合取、分层否定、比较和正向递归，并用普通 `.output` 输出派生谓词。规则头、规则体和 `.output` 均可引用文件中后续声明的谓词。每个自定义谓词须声明且仅声明一次，不得重定义公共谓词。引擎统一执行公共和领域规则，输出表保存在 JSON 的 `derived` 字段中，单元格为字符串。校验工具使用 RFC 4180 引号规则读取诊断和派生表，保留字符串中的逗号、制表符、引号及换行。输出列数与谓词签名不符时报告 EO-019，丢弃本次求值的全部结果。

复合类型、算术生成、析取、转义字符串、自定义 I/O 等当前不执行。无法确认规则合规时返回 `incomplete`，在 `limitations` 和 EO-028 中说明受阻原因，能定位时给出文件、行列和相关字符或规则特性，不执行部分程序。无领域文件时为 `not_applicable`。

POSIX 下引擎单个输出文件上限为 16 MiB，Linux 另限制数据段为 256 MiB。未限制进程总内存和所有文件的合计大小。外部测点、操作执行、单位换算及工程语义需要另行核查。

## 诊断字段

编号永久保留，新增项从 `EO-021` 追加，不复用。`id` 为编号，`code` 为错误码，`message` 为固定英文描述，`severity` 为 `error` 或 `warning`；`reason` 为具体原因，`reason_code` 为下列原因分类。

`file`、`line`、`column` 定位输入文件，行列从 1 开始；`object_id` 标识相关对象，`constraint_id` 记录公共或领域约束 ID。无法确定的字段为 `null`。结构问题通常定位声明，数值问题定位属性值。节点与边的 ID 分别唯一。

## 错误码注册表

| 编号 | 错误码 | 固定英文描述 | 级别 | 原因 | 技术实现 |
|---|---|---|---|---|---|
| EO-001 | `FILE_READ_ERROR` | Model file could not be read. | 错误 | 文件缺失或读取失败 | 捕获文件系统异常 |
| EO-002 | `INVALID_ENCODING` | Model file must use UTF-8 encoding. | 错误 | UTF-8 解码失败 | 严格 UTF-8 解码 |
| EO-003 | `PG_SYNTAX_ERROR` | Invalid PG syntax. | 错误 | 输入不符合 PG 语法 | 游标语法解析，保留行列位置 |
| EO-004 | `DUPLICATE_NODE_ID` | Node ID must be unique within the model. | 错误 | 同一模型重复声明节点 ID | 对未合并的声明建立节点索引 |
| EO-005 | `DUPLICATE_EDGE_ID` | Edge ID must be unique within the model. | 错误 | 同一模型重复声明边 ID | 建立独立边 ID 集合 |
| EO-006 | `UNDECLARED_ENDPOINT` | Relationship endpoint must be explicitly declared. | 错误 | 边端点未在所属模型显式声明 | 完成解析后比对节点索引 |
| EO-007 | `MISSING_EDGE_ID` | ABox relationship ID is required. | 错误 | ABox 边缺少原生边 ID | 检查边声明 ID 字段 |
| EO-008 | `DUPLICATE_LABEL` | Label must not be declared more than once. | 错误 | 同一声明重复使用标签 | 检查原始标签列表 |
| EO-009 | `DUPLICATE_PROPERTY_KEY` | Property key must not be declared more than once. | 错误 | 同一声明重复使用属性键 | 检查原始属性列表；合法多值不算重复键 |
| EO-010 | `INVALID_MODEL_STRUCTURE` | Model structure does not conform to the specification. | 错误 | 模型结构不符合下列固定条件 | 按 ABox 要求检查节点、关系标签与方向 |
| EO-011 | `NUMBER_MAPPING_ERROR` | Numeric value cannot be mapped to binary64. | 错误 | 数值无法按约定映射到 binary64 | 使用 Decimal 和 float 比对原始数值与转换结果 |
| EO-012 | `MISSING_ROOT` | Root equipment type is missing. | 错误 | 根类型 Equipment 缺失 | 读取 core.dl 的 MISSING_ROOT |
| EO-013 | `TYPE_CYCLE` | Type inheritance contains a cycle. | 错误 | 类型继承存在环 | 检查继承图及公共规则 TYPE_CYCLE |
| EO-014 | `TYPE_ROOT` | Equipment type must inherit from Equipment. | 错误 | 非根类型未继承 Equipment | 读取 core.dl 的 TYPE_ROOT |
| EO-015 | `INVALID_TYPE` | Equipment references an undeclared type. | 错误 | 设备引用未声明类型 | 检查类型引用及公共规则 INVALID_TYPE |
| EO-016 | `CONTAINS_CYCLE` | Physical composition contains a cycle. | 错误 | 物理组成存在环 | 读取 core.dl 的 CONTAINS_CYCLE |
| EO-017 | `MULTIPLE_PARENTS` | Equipment has multiple direct composition parents. | 警告 | 设备有多个直接组成父节点 | 读取 core.dl 的 MULTIPLE_PARENTS，交人工核查 |
| EO-018 | `ENGINE_UNAVAILABLE` | Required rule engine is unavailable. | 错误 | 引擎未找到或未通过 binary64 配置自检 | 定位可执行程序并运行浮点比较探针 |
| EO-019 | `ENGINE_EXECUTION_FAILED` | Rule engine execution failed. | 错误 | 引擎异常退出或输出缺失、格式错误 | 检查退出状态和公共诊断输出；丢弃部分结果 |
| EO-020 | `EVALUATION_TIMEOUT` | Rule evaluation exceeded the time limit. | 错误 | 引擎运行超时 | 子进程超时控制；POSIX 终止进程组，其他平台终止直接子进程 |
| EO-021 | `INVALID_YAML` | Invalid YAML syntax or scalar. | 错误 | 标量、键或语法不合规 | TBox 校验 |
| EO-022 | `INVALID_SCHEMA` | Invalid TBox structure. | 错误 | 类型声明不符合 Schema | TBox 校验 |
| EO-023 | `UNKNOWN_PARENT` | Unknown parent type. | 错误 | 父类型不存在 | TBox 校验 |
| EO-024 | `MEMBER_CONFLICT` | Incompatible member definitions. | 错误 | 成员、参数或值域冲突 | TBox 校验 |
| EO-025 | `INVALID_ATTRIBUTE` | Invalid instance property or label. | 错误 | 实例属性或命名不合规 | TBox 校验 |
| EO-026 | `INVALID_BINDING` | Invalid variable binding. | 错误 | 变量未声明、绑定无效或标识与模板展开结果不符 | TBox 校验 |
| EO-027 | `DEPENDENCY_ERROR` | Install requirements.txt or restore schema. | 错误 | 缺少解析或校验依赖，或无法读取技能版本 | 检查依赖文件及 `SKILL.md` |
| EO-028 | `UNSUPPORTED_RULE` | Domain rules could not be verified. | 错误 | 规则不在可验证范围 | TBox 校验 |
| EO-029 | `DOMAIN_CONSTRAINT` | Domain constraint triggered. | 错误或警告 | 领域约束触发 | Soufflé |
| EO-030 | `ISOLATED_EQUIPMENT` | Equipment has no relationship with another equipment node. | 警告 | 多设备 ABox 中，设备与其他节点无边 | 检查设备的不同节点邻居 |
| EO-031 | `DISCONNECTED_COMPONENT` | Equipment component is disconnected from the rest of the ABox. | 警告 | 多个连通分量中含两台及以上设备的分量 | 遍历弱连通分量 |
| EO-032 | `INVALID_MODEL_REFERENCE` | Invalid use of an external model type. | 错误 | 引用类型的继承、标签组合或组成方向违规 | TBox 与 ABox 校验 |
| EO-033 | `MISSING_MODEL_VERSION` | Model version is not specified. | 警告 | 未声明整套模型版本 | 在 tbox.yaml 顶层补充 version |
| EO-034 | `INVALID_RELATION_DEFINITION` | Invalid relationship type definition. | 错误 | 端点类型未知、标签冲突或属性约束矛盾 | 检查 YAML 关系声明 |
| EO-035 | `UNDECLARED_RELATION` | Relationship type is not declared. | 错误 | 内置或自定义关系未声明 | 核对拼写或补充关系声明 |
| EO-036 | `INVALID_RELATION` | Relationship violates its type declaration. | 错误 | 使用抽象根、方向或端点不匹配 | 核对 PG 边和关系声明 |

## 关系校验

[关系类型声明](specification.md#212-关系类型声明)缺少根类型、声明 `extends` 或根类型带方向或端点均报 EO-022。继承属性冲突报 EO-034，主位置指向具体关系的属性，`related_location` 的 `file`、`line`、`column` 指向 `RELATIONSHIP` 中的同名属性。直接使用 `RELATIONSHIP` 作边标签报 EO-036（`ABSTRACT_RELATION`）。缺失端点先报 EO-006，端点类型未定义先报 EO-015，跳过该边的声明匹配。EO-035 的 `UNKNOWN_RELATION` 指向标签，EO-036 的 `INVALID_RELATION_DIRECTION` 和 `INVALID_RELATION_ENDPOINTS` 指向边起点。属性违规沿用 EO-025，未声明属性（`UNDECLARED_ATTRIBUTE`）定位到属性键，缺失必填项定位到边，值错误定位到对应值。以上关系实例诊断包含边 ID 和 `object_kind: edge`。

方向和类型匹配不能验证真实工程接口。检测设备是否另接电气或通信线路仍需人工核查或领域规则。

## 结构与数值原因分类

| 编号 | reason_code | 触发条件 |
|---|---|---|
| EO-010 | `INVALID_ABOX_DECLARATION` | ABox 声明 EquipmentType 节点、IS_A 或已废弃的 LOCATED_IN 关系 |
| EO-010 | `MISSING_TYPE_LABEL` | 设备节点未标注任何类型 |
| EO-010 | `INVALID_RELATION_LABEL_COUNT` | 关系语义标签数量不为 1 |
| EO-010 | `INVALID_RELATION_DIRECTION` | CONTAINS 或 DETECTION 使用无向边 |
| EO-010 | `UNKNOWN_GROUP_TYPE` | 使用隐式 Group 或未声明的分组类型 |
| EO-010 | `INVALID_GROUP` | 混用标签、含额外属性或缺少有效的单值名称 |
| EO-010 | `INVALID_GROUP_ENDPOINT` | 关系端点涉及分组 |
| EO-010 | `INVALID_GROUP_MEMBER` | 成员不是引用本模型设备的字符串 |
| EO-010 | `DUPLICATE_GROUP_MEMBER` | 同一分组内重复引用设备 |
| EO-010 | `GROUP_LIMIT_EXCEEDED` | 设备在该类型下的归属数量超过上限 |
| EO-011 | `INTEGER_PRECISION_LOSS` | 数学整数无法精确映射；包括数值为整数的小数及科学记数形式 |
| EO-011 | `NON_FINITE_NUMBER` | 非有限数值；PG 数值语法不接受 NaN/Infinity，该原因作为映射层防御检查保留 |
| EO-011 | `NUMBER_OVERFLOW` | binary64 溢出或无法完成数值转换 |
| EO-011 | `NUMBER_UNDERFLOW` | 非零原始值转换为零 |

非整数正常舍入不报错；TBox 类型描述属性不映射为设备属性。数值原文不修改。原生 PG 多值属性按集合映射，无向边不生成反向基础事实并保持声明端点顺序。

EO-025 的 `REDUNDANT_TYPE` 表示显式标注了可推导的祖先类型（包括 `Equipment`），定位到冗余标签。问题码 `BLANK_NAME` 表示设备名称为空或仅含空白，`RESERVED_EDGE_KEY` 表示使用了禁止用作边属性的 `relationship_id`，`MIXED_TYPES` 表示同键多值类型不一致。名称必填但未提供时报告 `MISSING_REQUIRED`。

## 回归检查

```sh
python3 -m unittest discover -s tests -v
```

包含解析、映射、错误处理和真实 Soufflé 公共规则测试；未安装引擎时，真实集成测试跳过。
