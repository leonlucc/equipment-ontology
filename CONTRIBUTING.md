# 协作规约

一个任务、一个远程分支、一个 PR。人和 Agent 共用根目录的 `./taskflow`，无需 Issue。每个 Agent 使用独立、干净的克隆，`origin` 指向同一个 GitHub 仓库。

## 首次准备

使用 Linux、WSL 或 macOS，准备 Git、Python 3.9+（含 venv）、Node.js 20.19+、npm 和 GitHub CLI。先用 `gh auth status` 确认账号。若没有登录，执行 `gh auth login`，HTTPS 推送可用 `gh auth setup-git` 配置。确认 Git 已配置提交姓名和邮箱。

```sh
./taskflow setup
./taskflow list
```

`setup` 创建或复用 `.venv`，安装 Python 依赖和 happy-dom，并执行 `check`。在有 curl 和 dpkg-deb 的 x86_64 Linux 上，缺少 Soufflé 时自动下载官方 Ubuntu 24.04 包，核对 SHA-256 后解压到虚拟环境。其他系统或缺少动态库时按[安装说明](references/validation.md)准备 64 位 Soufflé 2.5。无需 sudo 或手动激活环境。直接运行 Python 脚本时先执行 `. .venv/bin/activate`。

## 每个任务

1. **领取**　从 `./taskflow list` 选“可认领”项，阅读[任务说明](ROADMAP.md)。执行 `./taskflow claim EO-T01`。成功后自动切换分支并显示任务说明，失败时先核实原因。
2. **开发**　只改任务相关文件，修复缺陷补回归测试。按路线图完成专项验收。随时可运行 `./taskflow check`。
3. **提交**　检查差异，按文件暂存，再提交。以下以 EO-T01 为例，将说明替换为真实结果。

```sh
git add scripts/validate.py tests/test_edge_location.py
git diff --cached
./taskflow submit '关系诊断定位。专项验收结果和未验证项请在此填写'
```

`submit` 拒绝未暂存和未跟踪的改动，检查相对主分支的差异，执行基础检查，通过后提交、推送并向 main 发起 PR。已提交的本分支改动也会推送。重跑时复用开放 PR，并用本次说明和验证提交号更新正文，请保留仍有效的说明。

基础检查覆盖 Python 单测、两套示例校验和页面生成、Node 路由与聚合、DOM 回归。真实浏览器、性能及任务特有验收另按[测试说明](tests/README.md)和路线图执行。

## 状态与恢复

- `./taskflow list` 从最新 `origin/main` 的路线图读取分支和依赖。修复用 `bug/<任务ID>`，其他用 `feat/<任务ID>`。新增任务沿用现有表格格式，依赖写在第二列。离线用 `./taskflow list --local` 预览，不据此认领。
- 同仓库任务分支的 PR 合入 main 才算完成，依赖全部完成才能领取。开放 PR 表示审核中，仅有远程分支表示已认领。GitHub 创建同名分支只有一次能成功，遇到冲突不要强推或换前缀。
- 认领时若创建成功但切换失败，确认是自己的分支后执行 `git fetch origin` 和 `git switch --track origin/bug/EO-T01`（替换为实际分支）。授权或网络异常时先查 `./taskflow list` 与 `git status`，提交中断后可原分支重跑 `submit`。
- 暂停用草稿 PR 交接。放弃时由认领人确认无待保留改动，关闭未合并 PR 并删除自己的任务分支。冲突由作者合入最新 `origin/main` 后复测。
- 另一人审核通过且已有自动检查通过后，维护者使用 **Squash and merge** 并删除任务分支。禁止直接推送 main。版本、发布记录和标签按[版本约定](CHANGELOG.md)统一处理。

## 复用 Taskflow

根目录的 [taskflow](taskflow) 负责 GitHub 分支、依赖和 PR 流程。[项目适配脚本](.taskflow/project.py) 负责安装依赖与执行检查。迁移到其他仓库时保留命令入口，替换适配脚本。脚本接收 `setup` 或 `check` 参数，失败返回非零。工具会在安装后和提交前运行 `check`。

路线图使用本仓库的三列表格格式，依赖列标题可用“依赖”或“Dependencies”。任务 ID 以字母或数字开头，允许字母、数字、短横线和下划线，例如 `API-42`。当前默认使用 GitHub 的 `origin/main` 和 `feat/`、`bug/` 分支。
