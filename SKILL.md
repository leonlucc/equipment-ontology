---
name: equipment-ontology
description: 创建、修改和审查设备静态本体模型，适用于基于工程资料的设备本体建模及已有模型的符合性检查。
metadata:
  version: "0.1.0"
---

# 设备本体建模

模型分为 TBox（类型与规则层）和 ABox（实例层）。TBox 由 `tbox.pg`、可选的 `tbox.dl` 及公共规则库 `core.dl` 组成；ABox 使用 `abox.pg` 记录设备静态事实。

## 规范与资源

- 建模或审查前，阅读 [建模规范](references/specification.md)，遵循其定义、约束及“应／宜／可”的要求强度。
- 选择设备类型时，按需查阅 [参考词汇表](references/vocabulary.md)。
- 编写规则、映射事实或执行校验时，阅读 [映射与执行约定](references/mapping.md)。
- 公共谓词与规则以 [core.dl](assets/core.dl) 为准；项目直接引用，不修改或重复交付。
- 格式示例：[tbox.pg](assets/examples/hydraulic-hoist/tbox.pg)、[abox.pg](assets/examples/hydraulic-hoist/abox.pg)、[tbox.dl](assets/examples/hydraulic-hoist/tbox.dl)。示例约束仅用于示范。

## 工作流程

1. 识别新建、修改或审查任务，确定建模目的、粒度、设备边界及事实依据；修改时保留设备与关系的稳定 ID。
2. 建立 TBox：在 `tbox.pg` 定义设备类型与继承，覆盖实例所用类型及其上位类型，检查继承无环；复用 `core.dl`，按需在 `tbox.dl` 定义领域规则与约束，明确属性适用范围、允许类型及数值精度。
3. 建立 ABox：在 `abox.pg` 记录设备、静态属性、直接物理组成及专业连接，保留溯源；未知不补造，存疑信息用 `# [VERIFY]` 注释，未经确认不作为基础事实。
4. 检查结构与工程事实；具备符合规范的工具时，按映射与执行约定完成形式化校验，分别报告违规、警告及人工核查事项。
5. 交付 UTF-8 的 `tbox.pg`、`abox.pg`，存在领域规则时另交付 `tbox.dl`；说明公共规则引用位置、实际检查范围和待确认事项。

## 校验边界

本技能不自带 PG 解析器或完整校验程序。工具不足时，明确说明已完成的检查及未完成的形式化校验环节，不将静态审查或仅编译规则表述为形式化校验通过。

出现违规或解析、映射、规则合规检查、编译、求值失败（含超时或资源超限）时，校验不通过。形式化结果应结合人工审查判断模型符合性。

派生事实、专业计算及校验结果独立保存，不写回基础模型。
