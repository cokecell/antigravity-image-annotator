---
name: mark
description: 一键唤起图片/PDF 标注画板（自动载入当前对话中最新生成或提到的图片/PDF）。Quickly open the Image/PDF Annotator side pane with the latest generated or referenced visual loaded.
---

# 快速打开标注画板 (`/mark`)

当用户使用 `/mark` 时，立即唤起交互式图片 / PDF 标注画板，尽量省去用户选图步骤：

1. 直接调用 `image-annotator_annotator` 的 `open_annotator` 工具：
   - 如果本轮或最近几轮对话中刚生成或提到了**多张**需要一起审阅/批量修改的图片或 PDF，将其路径数组作为 `filePaths` 传入（同时传入 `workspaceDir`），画板会自动加入「多图打包清单」；
   - 如果只涉及单张图片或 PDF，将其路径作为 `filePath` 传入（同时传入 `workspaceDir`），画板会直接载入该文件；
   - 如果没有明确的目标文件，传入 `{ workspaceDir }`（当前工作区目录），画板将自动展示工作区缩略图栏供用户拖入或点击。
2. 用一句话简洁告知用户画板已在右侧打开，可直接圈点标注（或对多图/多页 PDF 逐张标注后打包）再点「附到输入框」或「直接发送」。
