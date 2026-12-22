# 后台数据孪生工作台（多维表格 · 多字段关系 · 3D 数字孪生）

访问入口：后台侧栏「多维表格与 3D 孪生 → 数据孪生工作台」，路由 `/tenant/twin`。

## 功能范围

- **多维表格**：一个工作区可包含多张数据表，每张表支持文本、长文本、数字、日期、单选、多选、勾选、链接、邮箱、公式/汇总字段；支持行内编辑、搜索、排序、新增/删除记录、新增字段、新建数据表。
- **多字段关系**：表关系由「多字段关联键（AND）」定义，例如 `设备.siteId = 站点.id`；支持 1~10 个字段组合匹配，任一关联字段为空时不匹配，避免空值误关联。
- **关系联动同步**：关系可配置多个「同步字段」（如 `资产.name ↔ 任务.assetName`、`站点.name ↔ 资产.siteName`），在任意一侧修改字段时自动更新全部匹配记录，带循环保护与变更日志。
- **联动操作**：可对一个源记录的全部关联记录批量修改一个或多个目标字段（例如站点状态变化同步到所有关联设备），后端在同一工作区快照内完成并写审计日志。
- **多维视图**：网格、看板（按状态等单选分组）、画廊、关系联动表、日历（网格降级视图）以及 3D 孪生联动视图；视图配置随工作区持久化。
- **3D 数字孪生**：
  - 3D 场景对象可绑定到任意表的记录，配置标签字段、状态字段、数值指标字段、是否按状态着色。
  - 表格编辑即时刷新 3D 对象颜色、状态光环、标签与指标；点击 3D 对象定位表格记录，点击表格记录高亮 3D 对象。
  - 支持「自动绑定当前表」为每条记录生成 3D 对象并绑定；支持手动绑定/改绑对象。
  - 3D 引擎优先使用本地 `Three.js` WebGL 2：PBR 材质、程序化楼宇窗格、软阴影、ACES 色调映射、发光体、状态光环、3D 标注 Sprite、Raycaster 拾取；WebGL 不可用或上下文丢失时自动回退 Canvas2D（保留标注与交互），无头环境默认使用 Canvas2D。
- **持久化与审计**：工作区按租户存储于 `mt_records(resource='twin_workspace')` 单行 JSON，不新增数据库表；保存带 `expectedUpdatedAt` 乐观锁；每次保存/联动操作必须有原因并写入审计日志 `twin.workspace.save` / `twin.workspace.operate`。

## API

需要权限 `tenant.twin.view`（读取）与 `tenant.twin.manage`（保存/操作），均按租户隔离。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/admin/twin` | 读取工作区与 `updatedAt`；首次访问返回内置示例工作区 |
| PUT | `/api/admin/twin` | 保存工作区，body：`{workspace, expectedUpdatedAt, reason}` |
| POST | `/api/admin/twin/ops` | 联动操作：`updateCell`（单元格修改并触发关系同步）或 `linkOperation`（对关联记录批量更新） |

示例：

```json
POST /api/admin/twin/ops
{
  "action": "updateCell",
  "tableId": "sites",
  "rowId": "s1",
  "fieldId": "name",
  "value": "上海临港智算中心（升级）",
  "reason": "站点改名联动"
}
```

```json
POST /api/admin/twin/ops
{
  "action": "linkOperation",
  "relationId": "rel_asset_site",
  "sourceTableId": "sites",
  "sourceRowId": "s1",
  "changes": { "status": "online", "zone": "联动区域" },
  "reason": "站点状态联动全部设备"
}
```

## 默认示例数据

内置三张关联表（站点与机房、设备资产台账、运维任务）、两条多字段关系、六个视图与一个「智算中心 3D 孪生」场景（8 个设备对象 + 园区平台 + 供能/骨干链路），首次打开即可直接编辑、体验联动与 3D 绑定；可通过 `PUT` 重置为默认数据（删除工作区记录后自动重新生成）。


## MoonBase Alpha 多尺度数字孪生（太空 → 月球 → 月面基地 → 基地内部）

在「3D 孪生联动视图」的模式切换中新增 **Moon 月面基地**：

- **四级尺度**：太空轨道（太阳、地球、月球、轨道与基地标记）→ 月球轨道（高分辨率月面、基地选址标记）→ 月面基地（主居住舱、气闸舱、生态温室、光伏阵列、深空通信塔、巡检车、货舱、舱外航天员、着陆区）→ 基地内部（主控台、生命/能源机柜、水培床、餐桌、睡眠舱、值守/科研航天员）。
- **进入内部**：点击月面居住舱/气闸舱或选中后点「进入基地内部」，双指/双击亦可进入；内部可点「返回月面基地」。
- **交互与移动**：拖拽旋转视角、滚轮缩放、双指缩放/双指拖动平移、右键或 Shift+拖动平移；点击对象选中（悬停显示手型光标），双击或「对焦所选」聚焦对象；HUD 显示当前 WebGL/Canvas FPS 与 8K 原画质加载状态；数字键 1–4 切换太空/月球/月面/内部；选中后拖拽或方向键移动、Q/E 旋转、面板滑杆精确调整 X/Z/旋转/缩放；「保存截图」导出当前场景 PNG；对象变更按 700ms 防抖写入 `scene_dc.scene.moonState`。
- **场景细节**：月面岩石、尘埃粒子、通信塔红色航标灯、着陆区指示灯、光伏板追日、动态阴影。
- **参数调节**：月面重力、能源输出、氧浓度、舱温、内部照明、渲染清晰度（pixelRatio 50%–200%）、太阳高度角（-80°–180°）；太阳高度角驱动平行光位置/强度与光伏板追日倾角；能源/氧浓度异常会改变基地标记与着陆区状态色；内部照明实时改变舱内灯光。
- **画质**：真实浏览器使用 Three.js WebGL PBR，ACES 色调映射、PCFSoft 2048×2048 阴影、高各向异性过滤、真实高清纹理分级：默认加载 2K 月球/地球/云层与 8K 银河天穹；清晰度调到 ≥150% 时按需懒加载 8K 月球、8K 地球昼面与 8K 地球夜景灯光纹理（`assets/img/moon/`，Solar System Scope CC BY 4.0，加载失败保留低档或程序化纹理）；地球夜面使用背光着色器叠加城市灯光；渲染清晰度支持 50%–200% pixelRatio；Canvas2D 回退按设备像素比（最高 2×）重采样保持高分屏清晰度。
- **对象级参数**：每个场景对象除位置/旋转/缩放外，支持调整运行状态（运行中/待机/告警）与运行效率 0–100%；3D 状态灯和 Canvas 状态点实时反映状态/效率，内部舱室按主控舱、生态生命保障舱、乘员生活舱自动聚焦对应对象。
- **性能与资源**：仅在切换 Moon 模式时按需加载 `assets/js/scene3d-moon.js`；离开视图自动 dispose 渲染器、几何体、纹理与事件监听。
- **验证边界**：自动测试当前覆盖 Canvas2D 回退下的加载、四级切换、进入内部、参数调节、对象移动与后端持久化；真实 GPU 下的 WebGL 原画质观感需在真机浏览器复核。

## 真实纹理来源与许可

`assets/img/moon/` 素材来自 [Solar System Scope](https://www.solarsystemscope.com/textures/)，采用 CC BY 4.0 许可；HUD 与 [assets/img/moon/README.md](../assets/img/moon/README.md) 保留署名。若无法访问或加载失败，场景自动使用程序化纹理。

## 可选 Navara GIS 地球模式

在 3D 孪生联动视图中可切换「WebGL 3D 孪生 / Navara GIS 地球」：

- 首次点击按需从 esm.sh 动态加载 `@navaramap/three@0.4.0` 与 `@navaramap/three-default-plugin@0.4.0`（WASM + Three.js）；不进入该模式不会加载，避免影响普通页面首屏。
- 使用 Re:Earth quantized-mesh 地形、EOX Sentinel-2 卫星影像与默认真实光照场景。
- 「站点与机房」表的 `lng` / `lat` 字段生成 GeoJSON 站点图层；点击左侧记录会让相机飞往对应站点坐标。
- CDN 不可达、WASM/WebGL 初始化失败时显示错误并提供「返回本地 3D 孪生」按钮，不影响本地 Three.js / Canvas2D 孪生渲染。

## 渲染降级策略

1. 加载本地 `assets/js/vendor/three.min.js`。
2. `assets/js/scene3d-three.js` 优先启用 WebGL 2 PBR 渲染；上下文丢失或首帧/着色器异常立即切回 `assets/js/scene3d.js` 的 Canvas2D 实现。
3. `navigator.webdriver` 自动化环境默认直接使用 Canvas2D，避免无头 GPU 进程崩溃导致画布空白；设置 `window.MG_FORCE_WEBGL = true` 可强制测试 WebGL 路径。
