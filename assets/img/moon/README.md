# 月面基地高清纹理素材

本目录用于 MoonBase Alpha 多尺度数字孪生场景的真实原画质纹理：

| 文件 | 分辨率 | 用途 |
| --- | --- | --- |
| `2k_moon.jpg` | 2048×1024 | 月球球体、月面地表贴图与舱内观测窗月面 |
| `2k_earth_daymap.jpg` | 2048×1024 | 地球昼面贴图 |
| `2k_earth_clouds.jpg` | 2048×1024 | 地球云层叠加 |
| `8k_moon.jpg` | 8192×4096 | 高画质档位（清晰度 ≥150%）月球球体/地表原画质贴图，按需懒加载 |
| `8k_earth_daymap.jpg` | 8192×4096 | 高画质档位地球昼面原画质贴图，按需懒加载 |
| `8k_earth_nightmap.jpg` | 8192×4096 | 地球夜面城市灯光着色器贴图，按需懒加载 |
| `8k_stars_milky_way.jpg` | 8192×4096 | 太空/月面银河天穹背景 |

来源：Solar System Scope Textures（https://www.solarsystemscope.com/textures/），采用 CC BY 4.0 许可，使用时需保留署名。场景 HUD 与 `docs/twin-studio.md` 已保留署名信息。

加载失败或离线环境下，`scene3d-moon.js` 会自动回退到内置程序化纹理，不影响场景可用性。
