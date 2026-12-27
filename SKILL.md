---
name: equipment-ontology
description: 根据工程资料创建或修改设备静态本体，审查已有模型的符合性，或生成可离线查看的设备本体页面。
metadata:
  version: "0.11.1"
---

# 设备本体建模

## 新建或修改模型

引用独立模型时，类型只声明名称、可选说明和相对目录 `model_ref`，参见[水闸示例](assets/examples/sluice-gate/tbox.yaml)。各模型独立校验、生成页面。

1. 根据工程资料和建模目的确定设备范围、粒度及事实依据。修改时先查看现有模型。按[建模规范](references/specification.md)确定适用要求。
2. 在 `tbox.yaml` 顶层用 `version` 声明整套模型的版本，新建默认 `"0.1.0"`，修改时按规范第 4 节统一升级。再在 `tbox.yaml` 定义设备类型、关系类型和可选的分组类型。在 `abox.pg` 记录实例事实，按需在 `tbox.dl` 补充领域规则。选型时查阅[参考词汇表](references/vocabulary.md)，检查类型文件结构时使用 [TBox Schema](assets/tbox.schema.json)，编写规则时查阅[映射与执行约定](references/mapping.md)和[公共规则库](assets/core.dl)。
3. 交付前按下节审查。修复授权范围内的问题后重新校验，按[规范第 4 节](references/specification.md#4-输出与校验)提交模型文件、版本或修订信息及审查结果。

## 审查已有模型

对包含 `tbox.yaml`、`abox.pg` 和可选 `tbox.dl` 的模型目录，从技能根目录运行:

```sh
python3 scripts/validate.py /path/to/model
```

按[校验说明](references/validation.md)检查工具覆盖范围、退出码和 JSON 报告。按[规范的符合性判定](references/specification.md#44-符合性判定)核查工程资料与模型，分别报告自动校验状态、人工核查结果和模型符合性结论，并列出问题位置及待核查事项。

## 生成可视化页面

以模型目录为输入，从技能根目录运行：

```sh
python3 scripts/visualize.py /path/to/model
```

需要同时打开浏览器时添加 `--open`。交付默认生成的离线页面 `visualization/topology.html` 和校验摘要。输出位置、页面操作与退出码见[页面生成说明](references/visualization.md)。
