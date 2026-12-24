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

### v0.1.0 — 项目初始化（当前）
- [x] 创建 Antigravity Project：`背单词应用`
- [x] 初始化 Git 仓库与 `main` 分支
- [x] 建立 `ROADMAP.md` 与 `README.md`

### v0.2.0 — Google 表格结构与 Apps Script 中转接口（待开始）
- [ ] 设计词库表与学习记录表字段（单词、音标、释义、例句、复习次数、下次复习时间等）
- [ ] 编写 Apps Script Web App 代码（带口令校验、读取词库、更新学习进度、批量导入）
- [ ] 在脚本属性 `PropertiesService` 中管理访问口令

### v0.3.0 — Web 网页端 MVP（待开始）
- [ ] 搭建前端项目骨架（React + TypeScript + Vite）
- [ ] 设置页：填写并本地保存 Apps Script URL 与访问口令、连接测试
- [ ] 背单词核心界面：卡片翻转、认识/模糊/不认识评分、每日学习进度
- [ ] 与 Google 表格同步学习进度

### v0.4.0 — 自动化发布与安卓 APK 打包（待开始）
- [ ] 配置 GitHub Actions 自动部署网页端到 GitHub Pages
- [ ] 接入 Capacitor 打包 Android 工程
- [ ] 配置 GitHub Actions 自动编译并输出 APK 安装包

### v0.5.0 — 桌面端与进阶功能（规划中）
- [ ] 根据实际使用反馈迭代功能（如发音朗读、艾宾浩斯/SM-2 复习算法优化、搜索与词表管理）
- [ ] 视需要接入 Tauri / Electron 打包电脑桌面软件
