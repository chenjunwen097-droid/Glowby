# 0004. Sculta 脚本硬装与 AI 3D 保 UV 减面融合管线（替代重型 Blender Cycles）

Status: accepted

V1 3D 沉浸房间采用「Sculta（`wrong-nebula/sculta`）声明式建模硬装框架 + Tripo/混元 AI 3D 生成有机织物高模」的双轨生产方式，取代传统的 Blender 全流程建模与 Cycles 光照贴图重烘焙；高模资产强制通过 `@gltf-transform/cli simplify` 执行保 UV 减面与 `1024×1024 WebP` 贴图压缩（严禁删 UV 后使用 `Smart UV Project` 重烘），并在 Three.js WebGL2 运行时配合极低平光基调（`HemisphereLight = 0.08`、`envIntensity = 0.28`）、Contact AO 贴片、按需单帧静态阴影更新、半透蜂蜜琥珀灯罩 Shader、`Selective Warm Bloom` 与离线预渲染双层浅景深窗外夜景实现 2400K 深夜微醺质感。

该选择使 AI Agent 可通过文本脚本/MCP 自主维护硬装结构、节点命名与 30 张照片墙挂点，大幅降低无专职 Blender 美术下的迭代成本；代价是放弃了 Blender Cycles 全局间接光照烘焙，需严格守住客户端材质 Roughness/Sheen、纹理显存（≤ 200 MiB）与单帧阴影预算以防止塑料感回潮。
