---
name: image-annotate
description: 打开交互式图片、多页 PDF 与多图批量打包标注画板，支持圈选/方框/箭头/①②③编号批注/涂抹蒙版与多图一键打包回传。Open the interactive Image, multi-page PDF & multi-image Batch Annotator to circle, box, arrow, pin ①②③ notes, paint masks, and send single or batch feedback to AI.
---

# Image, PDF & Batch Annotation Workflow / 图片、PDF 与多图批量标注工作流

Use the `image-annotator` MCP App to give visual markup feedback instead of lengthy spatial descriptions — for a single image, multiple pages of a PDF, or a batch of multiple design images at once.

## When to Use

- The user invokes `/mark` or `/image-annotate`, or asks to annotate/mark up one or multiple images, renders, screenshots, or PDFs.
- After generating one or multiple design previews, architectural renders, or exhibition PDFs that the user wants to review and batch-revise visually.

## Steps

1. Call `open_annotator` on server `image-annotator_annotator`:
   - Pass `filePath` for a single local image or PDF, or `filePaths` (array) when multiple related renders should open directly in the **Batch Queue (多图打包清单)**;
   - Pass `workspaceDir` so the built-in thumbnail file sidebar lists the current project's images and PDFs.
2. Tell the user concisely that the annotator is open on the right — they can mark up one or multiple images/PDF pages and click **Attach to Chat / 打包附到输入框** or **Send to AI / 打包发送**.
3. When `[Image Annotation Package]` arrives (single or multi-image Batch), call `read_file` with `high` resolution on every annotated composite PNG, use each item's clean original PNG (+ optional Mask) as base for edits, and respond clearly by image and ①, ②, ③ markers.
