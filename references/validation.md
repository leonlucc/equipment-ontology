# 校验器与错误码

## 前置条件与安装

需要 Python 3.9+；公共规则求值需要 64 位 Soufflé。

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

模型目录包含 `tbox.pg`、`abox.pg` 及可选的 `tbox.dl`。默认输出 JSON；保存报告时重定向到独立文件。模型只读，公共规则来自 `assets/core.dl`，临时文件自动清理。每次引擎调用默认限时 30 秒，包括配置探针和公共规则求值，最多调用两次。

## 结果与覆盖范围

| status | 退出码 | 含义 |
|---|---|---|
| `passed` | 0 | 已支持的检查完成且无错误，允许警告 |
| `failed` | 1 | 发现语法、结构、映射或公共语义违规；前置错误阻止求值 |
| `incomplete` | 2 | 文件读取/解码或引擎执行失败，或存在未支持的领域规则；保留已发现的违规 |

`checks` 记录结构、映射、公共规则和领域规则阶段。`completed` 表示检查已执行，不表示无错误；未执行为 `not_run`，公共规则执行失败为 `failed`。

存在 `tbox.dl`（含空文件）时，领域规则不检查、不执行，阶段为 `not_supported`，整体为 `incomplete`；不存在时为 `not_applicable`。

通过仅覆盖下列检查。尚未覆盖命名与名称要求、字符串双引号及多值类型要求、冗余类型标签、领域规则、内存及输出硬限制；工程事实仍需审查。

## 诊断字段

编号永久保留，新增项从 `EO-021` 追加，不复用。`id` 为编号，`code` 为错误码，`message` 为固定英文描述，`severity` 为 `error` 或 `warning`；`reason` 为动态英文原因，`reason_code` 为下列原因分类。

`file`、`line`、`column` 定位输入文件，行列从 1 开始；`object_id` 标识相关对象，`constraint_id` 记录公共约束 ID。无法确定的字段为 `null`。结构问题通常定位声明，数值问题定位属性值。节点与边的 ID 分别唯一。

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
| EO-010 | `INVALID_MODEL_STRUCTURE` | Model structure does not conform to the specification. | 错误 | 模型结构不符合下列固定条件 | 按 TBox/ABox 检查节点、关系标签与方向 |
| EO-011 | `NUMBER_MAPPING_ERROR` | Numeric value cannot be mapped to binary64. | 错误 | 数值无法按约定映射到 binary64 | 使用 Decimal 和 float 比对原始数值与转换结果 |
| EO-012 | `MISSING_ROOT` | Root equipment type is missing. | 错误 | 根类型 Equipment 缺失 | 读取 core.dl 的 MISSING_ROOT |
| EO-013 | `TYPE_CYCLE` | Type inheritance contains a cycle. | 错误 | 类型继承存在环 | 读取 core.dl 的 TYPE_CYCLE |
| EO-014 | `TYPE_ROOT` | Equipment type must inherit from Equipment. | 错误 | 非根类型未继承 Equipment | 读取 core.dl 的 TYPE_ROOT |
| EO-015 | `INVALID_TYPE` | Equipment references an undeclared type. | 错误 | 设备引用未声明类型 | 读取 core.dl 的 INVALID_TYPE |
| EO-016 | `CONTAINS_CYCLE` | Physical composition contains a cycle. | 错误 | 物理组成存在环 | 读取 core.dl 的 CONTAINS_CYCLE |
| EO-017 | `MULTIPLE_PARENTS` | Equipment has multiple direct composition parents. | 警告 | 设备有多个直接组成父节点 | 读取 core.dl 的 MULTIPLE_PARENTS，交人工核查 |
| EO-018 | `ENGINE_UNAVAILABLE` | Required rule engine is unavailable. | 错误 | 引擎未找到或未通过 binary64 配置自检 | 定位可执行程序并运行浮点比较探针 |
| EO-019 | `ENGINE_EXECUTION_FAILED` | Rule engine execution failed. | 错误 | 引擎异常退出或输出缺失、格式错误 | 检查退出状态和公共诊断输出；丢弃部分结果 |
| EO-020 | `EVALUATION_TIMEOUT` | Rule evaluation exceeded the time limit. | 错误 | 引擎运行超时 | 子进程超时控制；POSIX 终止进程组，其他平台终止直接子进程 |

## 结构与数值原因分类

| 编号 | reason_code | 触发条件 |
|---|---|---|
| EO-010 | `MISSING_EQUIPMENT_TYPE_LABEL` | TBox 节点缺少 EquipmentType |
| EO-010 | `RESERVED_TYPE_ID` | 将 EquipmentType 用作类型 ID |
| EO-010 | `INVALID_TBOX_RELATION` | TBox 关系不是 IS_A |
| EO-010 | `INVALID_ABOX_DECLARATION` | ABox 声明 EquipmentType 节点或 IS_A 关系 |
| EO-010 | `MISSING_EQUIPMENT_LABEL` | ABox 节点缺少 Equipment |
| EO-010 | `INVALID_RELATION_LABEL_COUNT` | 关系语义标签数量不为 1 |
| EO-010 | `INVALID_RELATION_DIRECTION` | IS_A 或 CONTAINS 使用无向边 |
| EO-011 | `INTEGER_PRECISION_LOSS` | 数学整数无法精确映射；包括数值为整数的小数及科学记数形式 |
| EO-011 | `NON_FINITE_NUMBER` | 非有限数值；PG 数值语法不接受 NaN/Infinity，该原因作为映射层防御检查保留 |
| EO-011 | `NUMBER_OVERFLOW` | binary64 溢出或无法完成数值转换 |
| EO-011 | `NUMBER_UNDERFLOW` | 非零原始值转换为零 |

非整数正常舍入不报错；TBox 类型描述属性不映射为设备属性。数值原文不修改。原生 PG 多值属性逐值映射，无向边不生成反向基础事实并保持声明端点顺序。

## 回归检查

```sh
python3 -m unittest discover -s tests -v
```

包含解析、映射、错误处理和真实 Soufflé 公共规则测试；未安装引擎时，真实集成测试跳过。
