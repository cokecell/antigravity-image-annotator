---
name: image-annotate
description: 打开交互式图片与多页 PDF 标注画板，支持圈选/方框/箭头/①②③编号批注/涂抹蒙版并回传对话。Open the interactive Image & multi-page PDF Annotator to circle, box, arrow, pin ①②③ notes, paint masks, and send feedback to AI.
---

# Image & PDF Annotation Workflow / 图片与 PDF 标注工作流

Use the `image-annotator` MCP App to give visual markup feedback instead of lengthy spatial descriptions.

## When to Use

- The user invokes `/mark` or `/image-annotate`, or asks to annotate/mark up an image, render, screenshot, or PDF.
- After generating a design preview, architectural render, or exhibition PDF that the user wants to review visually.

## Steps

1. Call `open_annotator` on server `image-annotator_annotator`:
   - Pass `filePath` if a specific local image or PDF was just generated or mentioned;
   - Pass `workspaceDir` so the built-in thumbnail file sidebar lists the current project's images and PDFs.
2. Tell the user concisely that the annotator is open on the right — they can click **Attach to Chat (附到输入框)** or **Send to AI (直接发送)** after marking up.
3. When `[Image Annotation Package]` arrives, call `read_file` with `high` resolution on the annotated composite PNG, use the clean original PNG as base for edits, and respond item-by-item for ①, ②, ③.
