# Agent 协作

开发路线图任务时遵循 [CONTRIBUTING.md](CONTRIBUTING.md)。每个 Agent 使用独立克隆。

1. 首次运行 `./taskflow setup`。用 `./taskflow list` 查看可领任务，读 [ROADMAP.md](ROADMAP.md) 中对应的范围和验收条件。
2. 在用户授权的任务范围内执行 `./taskflow claim EO-Txx`。仅在成功认领或确认续做自己的任务后开发。不要接管其他人的分支。
3. 完成专项验收，按文件暂存并检查 `git diff --cached`。获准发布后执行 `./taskflow submit '改动、专项结果和未验证项'`，命令会自动运行基础检查。仅本地验证用 `./taskflow check`。
4. 返回分支、提交号、PR 链接、测试结果和未验证项。保留人工审核，不自动合并。
