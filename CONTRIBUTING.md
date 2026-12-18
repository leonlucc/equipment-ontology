# 协作规约

**一个任务、一个分支、一个 PR。** 人和 Agent 共用这套流程，无需 Issue 或手动登记进度。

## 1. 选任务并认领

从[路线图](ROADMAP.md)选依赖已合入 `main` 的任务。修复用 `bug/<任务ID>`，功能、文档、测试和工程任务用 `feat/<任务ID>`。按表中指定的分支名原样使用，不加用户名或描述。

先查该任务的 PR。已合并表示完成，开放的 PR 或已有远程分支表示有人在做。以下示例用已登录的 GitHub CLI 在仓库根目录认领 EO-T01。每个 Agent 使用独立且干净的工作区。

```sh
branch=bug/EO-T01
gh pr list --base main --head "$branch" --state all --json number,state,title
```

确认可领后运行以下命令。GitHub 只允许创建一次同名分支，**创建成功才算认领**。若已存在，停止并换任务，不覆盖或改前缀。其他错误先查明原因。

```sh
git fetch origin main &&
gh api --silent --method POST 'repos/{owner}/{repo}/git/refs' \
  -f ref="refs/heads/$branch" -f sha="$(git rev-parse origin/main)" &&
git switch --no-track -c "$branch" origin/main
```

若远程创建成功但本地切换失败，由认领人恢复本地分支。暂停时可用草稿 PR 交接。放弃且无待保留改动时，认领人关闭未合并 PR 并删除自己的任务分支。

## 2. 开发并提交 PR

只改任务相关文件，按路线图逐项验收。缺陷修复补回归测试。Python 或模型变更运行 `python3 -m unittest discover -s tests` 并校验受影响示例，前端按[测试说明](tests/README.md)检查，文档检查链接和命令。

```sh
git add scripts/validate.py tests/test_edge_location.py
git commit -m "fix: [EO-T01] 定位关系约束所在行"
git push -u origin HEAD
gh pr create --base main --title "[EO-T01] 定位关系约束所在行" --body "${summary:?请先填写改动及验收结果}"
```

提交前按 [PR 模板](.github/pull_request_template.md)将实际改动和验收结果写入变量 `summary`。Agent 返回 PR 链接、测试结果和未验证项。

## 3. 审核合并

冲突由作者合入最新 `origin/main` 后解决并复测。另一人审核通过且已有自动检查通过后，维护者使用 **Squash and merge** 合入并删除任务分支。禁止直接推送 `main`。版本号、发布记录和标签由发布人按[版本约定](CHANGELOG.md)统一处理。
