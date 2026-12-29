# local-zettel —— dsh-zettel 的 dsh-go 原生面板

给 dsh-go 手机 App 用的原生界面层。它不包含记忆库逻辑，只通过主插件的 `zettelMemory` 服务读取状态并触发整理。

## 显示什么

- 面板 `memory`：出现在「对话详情 → 插件」和「全部功能」。显示启用状态、条目/类目数、上次整理、整理模型、记忆目录、条目预览和最近记录。
- 输入框上方的状态条入口 `memory-status`，按一下打开记忆面板。
- 按钮：记忆整理（超过单次上限时需要再点一次确认）、取消整理、刷新。

完整设置仍在 Web 记忆页修改。

## 安装

主插件 `dsh-zettel` 必须先安装到同一个 DSH profile。

```sh
P="${DSH_HOME:-$HOME/.dsh}/dsh-go/plugins/local-zettel"
mkdir -p "$(dirname "$P")"
cp -r dsh-go-plugin "$P"
dsh plugin --profile web add "$P"
```

安装后 App 会从原生桥读到这个插件，无需重启引擎即可出现。改 `lib/index.js` 后需要重启引擎（或让插件管理器重载）。

## 自检

```sh
node "${DSH_HOME:-$HOME/.dsh}/skills/dsh-go-plugin/kit/bin/check.mjs" dsh-go-plugin --load --lang zh
```

## 依赖

- `dsh-zettel` 的 `zettelMemory` 服务（没有时面板提示「未找到 dsh-zettel 记忆插件」，不报错）。
- 宿主引擎的 dsh-go 桥接（手机本机引擎自带）。
