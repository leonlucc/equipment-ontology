---
name: equipment-ontology
description: 创建、修改和审查设备静态本体模型，适用于基于工程资料的设备本体建模及已有模型的符合性检查。
metadata:
  version: "0.2.0"
---

# 设备本体建模

模型分为 TBox（类型与规则层）和 ABox（实例层）。TBox 由 `tbox.yaml`、可选的 `tbox.dl` 及公共规则库 `core.dl` 组成；ABox 使用 `abox.pg` 记录设备静态事实与变量绑定。

## 规范与资源

- 建模或审查前，阅读 [建模规范](references/specification.md)，遵循其定义、约束及“应／宜／可”的要求强度。
- 选择设备类型时，按需查阅 [参考词汇表](references/vocabulary.md)。
- 编写规则、映射事实或执行校验时，阅读 [映射与执行约定](references/mapping.md)。
- 校验操作与结果解释见 [校验说明](references/validation.md)。
- 需要可视化时，阅读 [页面生成说明](references/visualization.md)，执行 `python3 <技能目录>/scripts/visualize.py <模型目录> --open`，交付生成的离线 HTML 和校验摘要；页面为独立派生视图，不修改基础模型。
- 公共谓词与规则以 [core.dl](assets/core.dl) 为准；项目直接引用，不修改或重复交付。
- [TBox 结构 Schema](assets/tbox.schema.json)定义 YAML 解析后的结构。见[步进电机](assets/examples/stepper-motor/tbox.yaml)及其[变量绑定](assets/examples/stepper-motor/abox.pg)、[液压启闭机](assets/examples/hydraulic-hoist/tbox.yaml)及其[拓扑](assets/examples/hydraulic-hoist/abox.pg)与[领域规则](assets/examples/hydraulic-hoist/tbox.dl)。示例约束仅用于示范。

## 工作流程

1. 识别新建、修改或审查任务，确定建模目的、粒度、设备边界及事实依据；修改时保留设备与关系的稳定 ID。
2. 建立 TBox：在 `tbox.yaml` 显式定义根类型 `Equipment`，声明类型、继承、属性、变量、操作和单位。展开默认继承，检查引用、环路和约束冲突；复用 `core.dl`，按需在 `tbox.dl` 定义领域规则与约束，明确属性适用范围、允许类型及数值精度。
3. 建立 ABox：在 `abox.pg` 记录设备、静态属性值、变量绑定、直接物理组成及专业连接，按有效定义核查属性和绑定，保留溯源；未知不补造，存疑信息用 `# [VERIFY]` 注释，未经确认不作为基础事实。
4. 审查事实依据与工程语义；无存疑信息或需用户确认的事项时，自动进入第 5 步。确需人工确认时列出对象、原因及影响，未经确认不写入基础事实。
5. 交付 UTF-8 的 `tbox.yaml`、`abox.pg`，存在领域规则时另交付 `tbox.dl`；说明公共规则引用位置和待确认事项。
6. 按[校验说明](references/validation.md)核对工具覆盖范围。运行 `python3 <技能目录>/scripts/validate.py <模型目录>`，检查退出码及 JSON 报告，分别报告错误、警告和未完成阶段；修复已授权范围内的问题后重新校验。确认所有必需检查已完成，并在交付说明中记录技能版本或仓库修订、校验状态、符合性结论与待处理事项。

## 校验与完成机制

交付前必须执行校验并审阅完整报告。发现问题后，在授权范围内修复并重新校验；依赖缺失、检查未完成或存在未解决错误时，应明确说明原因及后续处理事项，不得宣称校验通过。

任务完成时，应同时说明自动校验结论、人工审查结果及遗留事项。自动校验通过仅代表已检查范围满足要求，模型符合性仍需结合人工审查判断。

派生事实、专业计算及校验结果独立保存，不写回基础模型。
