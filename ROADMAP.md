# 背单词应用 - 开发路线图 (ROADMAP)

本文件用于记录项目从 0 到 1 的每次迭代与版本变更。配合 Git 版本管理（提交记录 + 版本标签 Tag），如果后续新功能体验不好，可以随时一键回滚到任意历史版本。

## 技术方案
- **多端策略**：一套代码输出三端
  - Web 网页端（GitHub Pages 免费自动发布）
  - Android 安卓端（GitHub Actions 云端自动编译 APK）
  - 电脑桌面端（后续按需通过 Tauri / Electron 打包）
- **数据与中转**：Google 表格 + Google Apps Script（Web App API）
- **安全机制**：代码仓库不含任何个人地址与密钥，三端首次打开在「设置」页填写 Apps Script URL 与访问口令（仅保存在本机）

---

## 版本规划

### v0.1.0 — 项目初始化
- [x] 创建 Antigravity Project：`背单词应用`
- [x] 初始化 Git 仓库与 `main` 分支，推送到公开仓库 `enwaring/vocab-app`
- [x] 建立 `ROADMAP.md` 与 `README.md`

### v0.2.0 — Google 表格结构与 Apps Script 中转接口
- [x] 设计统一主表 `words` 字段（`category` 区分 `口语` / `口译`，含西语、中文、备注、时间及预留复习字段）
- [x] 编写 Apps Script Web App 代码 [apps-script/Code.gs](./apps-script/Code.gs)（支持连接测试、查询/搜索、新增、修改、删除、批量导入）
- [x] 使用脚本属性 `PropertiesService` 管理访问口令 `API_KEY`
- [x] 编写部署说明 [apps-script/README.md](./apps-script/README.md)

### v0.3.0 — Web 网页端 MVP（当前）
- [x] 搭建前端项目骨架（React + TypeScript + Vite，位于 `web/`）
- [x] 设置页：填写并本地保存 Apps Script URL 与访问口令、连接测试
- [x] 查词页：实时搜索（西语/中文/备注）、按 `全部`/`口语`/`口译` 筛选、新增/编辑/删除词条
- [x] 背词页：翻转卡片、认识/模糊/不认识评分同步回表格
- [x] 导入页：粘贴旧表格内容，支持 Tab 分列（口译）与中/西混写自动拆分（口语）预览并批量导入

### v0.4.0 — 体验升级与图片支持（当前）
- [x] 配置 GitHub Actions 自动部署网页端到 GitHub Pages（[.github/workflows/deploy-pages.yml](./.github/workflows/deploy-pages.yml)）
- [x] 模糊搜索：自动忽略西语重音符号和波浪线（`áéíóúüñ`）
- [x] 配图功能：支持粘贴截图 / 上传图片，自动保存到 Google Drive `西语词库_图片` 文件夹并在卡片中展示（点击放大）
- [x] 移除「导入」页，界面精简为 `查词 / 背词 / 设置`
- [x] 背词页新增「随机背词 / 顺序背词」切换（默认随机）
- [x] 每张词条新增「关联」按钮，查看当时前后各 5 条记录的上下文词汇

### v0.5.0 — 安卓 APK 自动化打包与桌面端（待开始）
- [ ] 接入 Capacitor 打包 Android 工程
- [ ] 配置 GitHub Actions 自动编译并输出 APK 安装包

### v0.5.0 — 桌面端与进阶功能（规划中）
- [ ] 根据实际使用反馈迭代功能（如发音朗读、艾宾浩斯/SM-2 复习算法优化、搜索与词表管理）
- [ ] 视需要接入 Tauri / Electron 打包电脑桌面软件
