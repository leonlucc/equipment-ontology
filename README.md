# Equipment Ontology

用于构建设备静态本体、校验模型并生成可离线查看的拓扑页面。模型目录包含 `tbox.yaml`（设备类型）、`abox.pg`（实例事实）和可选的 `tbox.dl`（领域规则）。

## 快速开始

需要 Python 3.9+ 和 Soufflé 2.5，安装方法见[校验说明](references/validation.md)。在项目根目录运行：

```sh
python3 -m pip install -r requirements.txt
python3 scripts/validate.py assets/examples/hydraulic-hoist --format text
python3 scripts/visualize.py assets/examples/hydraulic-hoist --open
```

页面默认生成在模型目录的 `visualization/topology.html`。参阅[建模规范](references/specification.md)、[技能入口](SKILL.md)和[页面使用说明](references/visualization.md)。

## 参与开发

从[开发路线图](ROADMAP.md)选任务，按[协作规约](CONTRIBUTING.md)认领、开发和提交 PR。

首次运行 `./taskflow setup`，用 `./taskflow list` 查看可领任务。命令一览见 `./taskflow --help`。

## 许可证

本项目原创内容采用 [GPL-3.0-only](LICENSE)。第三方组件 Cytoscape.js 适用其[原许可证](assets/topology/vendor/LICENSE.cytoscape)。
