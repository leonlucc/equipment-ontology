# 协作规约

一项任务对应一个 Issue、一个短分支和一个 PR。主分支为 `main`。

## 1. 认领

从[路线图](ROADMAP.md)选一项依赖已完成的任务，点击编号查找相关 Issue（含已关闭的记录）。

- 没有记录就[新建 Issue](https://github.com/leonlucc/equipment-ontology/issues/new)，标题使用 `[EO-T01] 关系诊断定位` 这样的格式，正文复制路线图中对应的任务说明，保留依赖和验收方法。
- 在开放的 Issue 评论「认领」。最早认领且未退出的人负责，有权限就把自己设为 Assignee。重复建单时保留编号最小的 Issue。已合并的任务无需重复认领。
- 暂停开发时在原 Issue 评论「释放」，附上已有分支或 PR，并取消指派。进度只记在 Issue 和 PR，避免多人同时改路线图。

## 2. 开发

从最新主分支开始。以下以 EO-T01 为例。

```sh
git fetch origin
git switch -c eo-t01-edge-location origin/main
# 完成修改和测试后，按实际文件提交
git add scripts/validate.py tests/test_edge_location.py
git commit -m "fix: 定位关系约束所在行"
git push -u origin HEAD
```

只改任务相关文件。需要修改另一项进行中任务的同一段代码时，先在 Issue 协调合并顺序。版本号、发布记录和标签由发布人按[版本约定](CHANGELOG.md)统一处理。

## 3. 验收与合并

- 向 `main` 提 PR，标题带任务编号，正文用 `Closes #123` 关联实际 Issue 号，写明验收结果。修复缺陷需补回归测试。
- Python 或模型变更运行 `python3 -m unittest discover -s tests`，并校验受影响的示例。前端变更按[测试说明](tests/README.md)运行相关检查。纯文档检查链接和示例命令即可。
- 有冲突时作者将最新 `origin/main` 合入任务分支，解决冲突后重跑相关测试。由另一人审核通过，已有自动检查全部通过后，维护者使用 **Squash and merge** 合入并删除任务分支。不要直接推送到 `main`。
