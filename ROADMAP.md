# 开发路线图

点击编号查找 GitHub Issue，按[协作规约](CONTRIBUTING.md)认领。表中列出主要改动范围和合并条件。任务编号 EO-Txx 与校验错误码 EO-xxx 分开使用。

## 第一批 · 可同时开工，合并顺序不限

| 任务 | 主要改动范围 | 验收条件 |
|---|---|---|
| [EO-T01](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T01%22) 关系诊断定位 | `scripts/validate.py`、`tests/test_edge_location.py` | 对液压示例的 R001 触发领域约束，报告指向该边的行列。节点定位保持正确，同名对象不误报位置。 |
| [EO-T02](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T02%22) 规则声明顺序 | `scripts/domain.py`、`tests/test_rule_order.py`、`references/validation.md` | 交换声明与引用顺序，推理结果相同。未声明、重复声明和覆盖公共谓词仍被拒绝。 |
| [EO-T03](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T03%22) 持续集成 | `.github/workflows/` | PR 自动运行 Python 测试、两套示例校验和 Node 路由测试。缺少 64 位 Soufflé 2.5 或校验未完成时检查失败。 |
| [EO-T04](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T04%22) 规模基准 | `benchmarks/` | 固定种子生成 100 和 1,000 台设备的模型，提供复现命令并记录校验耗时、退出状态和环境。生成物不入库。 |
| [EO-T05](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T05%22) 关系定义提案 | `references/proposals/relations.md` | 用 FLUID 和一条自定义连接说明方向、端点类型、属性、未知标签策略及旧模型兼容性。给出正反例，评审确认后合并。 |
| [EO-T06](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T06%22) 浏览器回归 | `tests/browser/` | 用真实浏览器打开离线液压示例，验证画布、设备选择和 PNG 导出，提供可重复执行的命令。 |

## 第二批 · 依赖合并后开工

| 任务 | 依赖 | 主要改动范围与验收条件 |
|---|---|---|
| [EO-T07](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T07%22) 关系声明解析 | EO-T05 | 更新 Schema、`scripts/tbox.py` 和建模规范。可读取提案中的合法定义，拒绝非法定义，两套旧示例仍通过。 |
| [EO-T08](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T08%22) 关系实例校验 | EO-T01、EO-T07 | 在 `scripts/validate.py` 校验方向、端点与属性。按提案处理未知标签，覆盖拼写错误和合法扩展，诊断定位到边。 |
| [EO-T09](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T09%22) 诊断跳转 | EO-T01、EO-T06 | 在 `assets/topology/viewer.js` 支持从诊断选中并聚焦关系。浏览器测试覆盖目标存在和缺失两种情况。 |
| [EO-T10](https://github.com/leonlucc/equipment-ontology/issues?q=is%3Aissue+in%3Atitle+%22EO-T10%22) 浏览器测试接入 CI | EO-T03、EO-T06 | 将浏览器回归加入独立的 CI 作业，失败时保留截图和日志。 |

## 后续候选

端口与连接基数、公共类型库导入、属性级溯源。待关系模型验证后，再拆成可独立验收的任务。
