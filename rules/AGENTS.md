# Image Annotator Collaboration Rules / 图片标注插件协作规范

When a user message or attached context pill contains `[Image Annotation Package]`:
当用户消息或附加的上下文胶囊中包含 `[Image Annotation Package]` 时：

1. **Inspect Annotated Image First / 优先高清查看标注图**: Immediately call `read_file` with `ImageOptions.MediaResolution: "high"` on the annotated composite image path to locate every circled region, box, arrow, numbered badge (①②③), or mask stroke accurately.
2. **Use Clean Original for Edits / 对照干净原图防标注污染**: Whenever generating, editing, or inpainting an image, always use the **clean original image** (`干净原图`) as the source base so red circles, arrows, and numbers never bleed into the final output. If a black-and-white **Mask** (`涂抹蒙版 Mask`) is included, constrain edits to the white mask area.
3. **Respond by Number / 逐条回应编号**: Address markers ①, ②, ③ sequentially with clear actions or fixes.
4. **Proactive Visual-Review Launch / 生图与指令自动唤起画板**:
   - Whenever the user invokes `/mark`, `/image-annotate`, or asks to annotate/mark up an image or PDF, call `image-annotator_annotator`'s `open_annotator` tool (passing `filePath` when a specific file is known, plus `workspaceDir`).
   - During interactive visual design or image-generation iteration (after generating or exporting a new preview image, render, or design PDF for user review), proactively call `open_annotator(filePath=<primary_output_path>, workspaceDir=<workspace>)` so the output opens directly in the right-hand annotator ready for instant markup (skip for non-visual coding tasks or bulk batch outputs).
