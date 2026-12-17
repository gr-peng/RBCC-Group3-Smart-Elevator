# Space Matters · 3D 联调

这个分支把原有的桌面 3D 和手机触控页面接到了 FastAPI v1。每台设备各跑一局，管理页通过原有的 Vite relay 观看状态。独立的本地模式仍可使用。

## 第一次在电脑启动

安装 Python 3.11 或 3.12、Node.js 22 或 24 和 npm。进入仓库根目录，在终端运行以下命令。

```sh
python run_live.py --setup
```

脚本会在项目的 .sm-venv 中安装后端依赖，在 web 里执行 npm ci，并在本机启动 FastAPI 和 Vite，随后打开演示。Windows 如果使用 Python Launcher，可以运行 `py -3.12 run_live.py --setup`。macOS 或 Linux 可将 python 换为 python3。第一次安装需要联网。后续直接运行 `python run_live.py`。Ctrl+C 同时关闭两个服务。

## 排练

先开 [有引导](http://127.0.0.1:5173/?backend=live&case=2&seed=42&view=cutaway)，再开 [无引导](http://127.0.0.1:5173/?backend=live&case=2&seed=42&view=cutaway&guidance=0)。两个链接分别开新局，避免在同一局中途改开关。左上角显示 **FastAPI · SIM** 代表浏览器已经收到服务端状态帧。

1. 按 E 呼梯。在剖视图看门口的中间乘客。两局都是 10 楼、标准轿厢、三名乘客、相同种子和 100% 的模拟配合率。
2. 开启引导时，中间乘客从 (80, 45) 移到 (80, 85) cm。开门后再次按 E，玩家沿后端返回的路线进入 (80, 25) cm。再按 E 去 1 楼。
3. 关闭引导时，第一趟显示 FULL。12 秒后开始下一趟的到站倒计时。12 秒是仿真设置。两局 3 楼的追加请求都未能通过。复盘会保留这一结果。
4. 切换到 [轮椅中途上车](http://127.0.0.1:5173/?backend=live&case=5&seed=42&view=cutaway) 或 [7 楼双向换乘](http://127.0.0.1:5173/?backend=live&case=4&seed=42&view=cutaway)。按 C 切换视角。可在 Customize 更改场景和配合率。

[管理页](http://127.0.0.1:5173/admin) 在第二个标签打开。可查看游戏设备，调整引导或重开。暂停和临时插入 NPC 仅适用于本地模式。直播模式按服务器规划路线进梯，轿厢内只响应可行的移位提示。大厅支持 WASD 和拖动视角。移位和叫梯默认允许超时自动操作，URL 追加 `&assist=0&loop=0` 可以手动控制并停在复盘。

## 连接和故障

- [手机触控入口](http://127.0.0.1:5173/vr?backend=live) 也复用同一套状态处理。脚本默认仅监听本机。实际手机需在可信局域网单独启动后端和 Vite，手机 URL 中换成电脑局域网地址并保留 `/vr?backend=live`。手机的 127.0.0.1 指向手机本身。陀螺仪和双目设备另需可信 HTTPS 和设备授权。没有公开部署或生产鉴权。
- 手工启动时，一个终端进入 backend，运行 `python -m uvicorn main:app --host 127.0.0.1 --port 8000`。另一个进入 web，运行 `npm run dev`。请只使用一个后端 worker。Vite 代理 /api 和 /ws/session，管理页占用 /ws/relay。使用手工启动时确认已装依赖并激活 Python 环境。
- 断线会停止本局。Retry 重新连接并开始新局，Play locally 回到浏览器模拟。访问 [独立模式](http://127.0.0.1:5173/) 无需后端。若两端都已停止，重启脚本。
- 模拟器使用规则、几何路径检查和分配算法。默认关闭 Qwen，短评来自后端规则。没有接入真实摄像头、电梯控制器或现场乘客。Space Score 是游戏反馈，NPC SHIFT 是后端累计挪位距离。不同布局不可套用 40 cm 结果，也不能推断真实等待时间。

## 代码与验证

[WebSocket 协议](shared/contract.md) 和 [线上的数据类型](shared/v1.ts) 保留服务端字段。前端的 [转换层](web/src/services/backend/liveContract.ts) 区分玩家和 NPC，转换场景、乘客类型和通道。服务端拥有阶段、位置和楼层。玩家沿 lane_path_cm 移动，走完后提交 player_state，收到回执才算登梯。每次重开使用新房间。序号过旧的帧会被丢弃。

后端实验数据在 shared/backtest_v1.json，原游戏的展示样例仍在 web/public/data。联调模式只在复盘展示本局记录，省略无配对依据的增益和示例图表。

```sh
# 仓库根目录，使用已装好依赖的 Python
cd backend
python -m unittest discover -s tests -v
cd ../web
npm test
npm run build
cd ..

# 可选的浏览器验收。保持启动脚本运行，在另一个终端执行
python -m pip install playwright
python -m playwright install chromium
python tests/live_browser.py
```

浏览器脚本会启动 WebGL，点击或轻触游戏页的真实控件，核对上下行消息、首车结果、抵达楼层及复盘。测试覆盖桌面有引导、桌面无引导和手机页面的触控模式。它不验证真实头显、手机陀螺仪或多人同时乘坐同一轿厢。

## Colab 上的三个里程碑

先在已有笔记本里跑完模型预热，确认 8000 端口的 /health 显示 qwen_state 为 ready。将本仓库的这一版放入同一运行时，在 web 下运行 npm ci --ignore-scripts 和 npm run build，在 backend 下另起进程运行 `python -m uvicorn colab_game:app --host 127.0.0.1 --port 8765`。原模型进程保持不动。在 Colab 单元格里运行以下代码，点击输出的链接。

```python
from google.colab import output
output.serve_kernel_port_as_window(8765, anchor_text="Play Space Matters")
```

网页通过 Colab 的临时窗口访问本机服务。该窗口使用 HTTPS 批量传输帧，8765 负责新版仿真，复用 WebSocket 版本的 Room，8000 只需保留已预热的模型服务和目录接口。未连接外部隧道，关停运行时会让体验链接失效。该入口只提供游戏和推理，跨设备管理看板仍使用 Vite 启动方式。

默认从 S1 开始。用右上角的 **MILESTONES** 或结算页的按钮切换。第一个场景、通道畅通和等待下一趟需要按 E 呼梯，其余三个从轿厢内自动发车。测试时保留 Guidance ON。可在 Colab 游戏根地址后加以下参数。

| 入口 | 参数 | 预期表现 |
| --- | --- | --- |
| S1 Make room | `?mission=s1` | 10 楼先有乘客退让。玩家入门 35 cm 后停住，8 楼按 E 左移 45 cm，其他乘客后退，轮椅上车 |
| S1 Clear path | `?mission=clear` | 通道畅通，保留进门路线，地面不投影让位圈 |
| S2.1 Full car | `?mission=s2` | 求解器检查 8 楼无上客空间，保持关门。5 楼开门让原有乘客下车 |
| S2.1 Wait for next | `?mission=wait` | 在厅外等待满载电梯离开，倒计时结束再搭下一趟 |
| S2.2 Caller leaves | `?mission=empty` | 模拟候梯人离开 8 楼等候区，取消该层上客请求 |
| S3 JEV decisions | `?mission=s3` | 8 楼评估行李乘客，5 楼评估轮椅乘客。展示两次分数、跳停和实际让位 |
| F7 Suitcase demo | `?case=4` | 保留原版行李乘客和婴儿车的双向换乘 |

后端通过 `mission` 选择预设，使用与 WebSocket 相同的求解器。S1 的行李占位和 S3 的行李余量可用 Qwen3-VL 道具识别结果。S3 沿用团队的 JEV 评分公式，使用模拟负载 76% 和 74%、设定的需求权重、流量与实际车内人数。行李可用宽度取 58 cm 减视觉余量。雷达显示的 OCC 来自几何占地。每次跳停估算节省 12 秒。以上数值均用于演示。厅外状态来自仿真。

## 可选的 F7 行李对照

使用第 4 个场景的固定演示路线，种子 42、大轿厢、普通乘客、全员配合。桌面打开 Cutaway，保持 Guidance 开启。到 7 楼后需要手动让位。

1. 点击 Start demo ride 或按 E，玩家进门后停在门内 35 cm。保持 Guidance 开启，等待 7 楼出现 Step left 50 cm。门外的行李乘客会一直等到玩家响应。按 E、点黄色按钮或点地面的黄色圈即可让位。4 楼行李乘客先出，推婴儿车的乘客再进。
2. 左上角 2D Cabin Radar 复用 /admin 里的轿厢图。黄色点是玩家，空心圈和箭头标出下一步。站位来自仿真。Qwen3-VL 识别的是游戏预先提交的道具图，面板显示真实接口的物品标签和耗时。模型不可用时显示 VISION OFF。
3. 选 Replay setup 重开。保持 Guidance 开启，关闭左侧 Vision buffer 作为对照。两组都要由玩家侧移 50 cm。识别为 Suitcase 且启用余量时，规则增加 10 cm 占位，通道从 75 cm 调至 80 cm，右侧 NPC 在 7 楼多挪 10 cm。关闭余量时这一步推迟到 4 楼。两种方案的几何对照从同一帧计算，不能据此推算真实安全距离。完全关闭 Guidance 则玩家停在原位，两名新乘客均无法上车。
4. 触控页可展开左上角的雷达，双目 VR 保留原有视野。旧版标准轿厢演示可用 `?case=4&showcase=0` 打开。

在两个服务启动时运行 `python tests/test_colab_bridge.py` 检查 HTTP 帧、进出次序和终点。该脚本独立检验 0 和 10 cm 两组几何输入，真实模型来源须另外核对响应中的 provider。普通 Vite 游戏也可访问 `/?backend=live&ai=1&case=4&view=cutaway&assist=0&loop=0`。
