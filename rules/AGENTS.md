# Image Annotator Collaboration Rules / 图片标注插件协作规范

When a user message or attached context pill contains `[Image Annotation Package]` (single image/PDF page OR `(Batch / 多图批量打包 ...)`):
当用户消息或附加的上下文胶囊中包含 `[Image Annotation Package]`（单图/单页或 `Batch / 多图批量打包`）时：

1. **Inspect Annotated Images First / 优先高清查看标注图**: Immediately call `read_file` with `ImageOptions.MediaResolution: "high"` on every annotated composite image path listed in the package to locate every circled region, box, arrow, numbered badge (①②③), or mask stroke accurately. For a multi-image batch package, read the annotated PNGs in parallel so all items are inspected before editing.
2. **Use Clean Originals for Edits / 对照干净原图防标注污染**: Whenever generating, editing, or inpainting an image, always use each item's **clean original image** (`干净原图`) as the source base so red circles, arrows, and numbers never bleed into the final output. If a black-and-white **Mask** (`涂抹蒙版 Mask`) is included for an item, constrain edits to the white mask area.
3. **Respond by Image & Number / 按图逐条回应编号**: For a single image, address markers ①, ②, ③ sequentially; for a batch package, organize fixes clearly by **图 1 / 图 2 / ...** (Image 1 / Image 2 / ...) and their respective ①, ②, ③ markers while honoring any overall batch instructions (`整体修改要求`).
4. **Proactive Visual-Review Launch / 生图与指令自动唤起画板**:
   - Whenever the user invokes `/mark`, `/image-annotate`, or asks to annotate/mark up images or PDFs, call `image-annotator_annotator`'s `open_annotator` tool (pass `filePath` for a single file, `filePaths` when multiple images were just generated/referenced for batch review, plus `workspaceDir`).
   - During interactive visual design or image-generation iteration (after generating or exporting new preview image(s), renders, or design PDFs for user review), proactively call `open_annotator(filePath=<primary_output_path>, workspaceDir=<workspace>)` (or `filePaths=[...]` for 2–8 related renders) so the outputs open directly in the right-hand annotator ready for instant markup (skip for non-visual coding tasks).
