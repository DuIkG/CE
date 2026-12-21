# CE — LogicLab: Ứng dụng Mô phỏng Thiết kế Vi mạch Số Thời gian Thực

> Ứng dụng desktop (Electron + React + TypeScript) hỗ trợ học tập, thiết kế, mô phỏng và phân tích mạch logic số trực quan hoàn toàn bằng **tiếng Việt**, tích hợp hệ thống **Bus nhiều bit**, **IC tuỳ chỉnh**, **Bộ phân tích logic (Sóng)**, **Bảng chân trị tự động**, **Biểu thức Boolean & Xuất mã Verilog-2001**, **Bài tập chấm tự động** và **Khóa học Markdown**.

---

## Mục lục

1. [Tổng quan & Tính năng chính](#1-tổng-quan--tính-năng-chính)
2. [Danh sách 21 linh kiện hỗ trợ](#2-danh-sách-21-linh-kiện-hỗ-trợ)
3. [Kiến trúc hệ thống](#3-kiến-trúc-hệ-thống)
4. [Cài đặt & Cách chạy](#4-cài-đặt--cách-chạy)
5. [Phím tắt & Thao tác soạn mạch](#5-phím-tắt--thao-tác-soạn-mạch)
6. [Cấu trúc thư mục & Mục đích từng file](#6-cấu-trúc-thư-mục--mục-đích-từng-file)
7. [Hướng dẫn tự thêm Bài học & Bài tập mới](#7-hướng-dẫn-tự-thêm-bài-học--bài-tập-mới)
8. [Kiểm thử & Đảm bảo chất lượng](#8-kiểm-thử--đảm-bảo-chất-lượng)
9. [Dự án mã nguồn mở & Thư viện sử dụng](#9-dự-án-mã-nguồn-mở--thư-viện-sử-dụng)
10. [Lịch sử các mốc phát triển (Git)](#10-lịch-sử-các-mốc-phát-triển-git)
11. [Tài liệu báo cáo dự án](#11-tài-liệu-báo-cáo-dự-án)

---

## 1. Tổng quan & Tính năng chính

### Mô phỏng thời gian thực (Event-Driven 3-State & Multi-bit Bus)
- **Hệ tín hiệu 3 trạng thái (`0`, `1`, `X`)**: hiển thị trực quan mức `1` (xanh lá sáng kèm hiệu ứng dòng chảy `stroke-dashoffset`), mức `0` (xám đậm), `X` (xanh dương — dây thả nổi/chưa xác định) và xung đột nhiều nguồn lái (đỏ).
- **Độ trễ lan truyền 1 tick/linh kiện**: cho phép người học quan sát tín hiệu lan truyền qua từng tầng mạch, mô phỏng chính xác mạch phản hồi (SR Latch, bộ đếm) và tự động phát hiện mạch dao động vô hạn (`OSCILLATION_LIMIT = 1000`).
- **Bus nhiều bit thực thụ (`1`, `4`, `8`-bit)**: dây bus hiển thị nét đậm kèm nhãn giá trị hệ thập lục phân (`0x0`–`0xFF` / `X`) ngay giữa dây, tự động kiểm tra và báo lỗi tiếng Việt khi nối lệch độ rộng bus.
- **Điều khiển tốc độ linh hoạt**: Chạy/Dừng (`Space`), Bước từng tick (`.`), thanh trượt tốc độ logarit `1–600 tick/s`, bộ đếm tick.

### Trình soạn mạch trực quan (Editor UX)
- **Kéo-thả linh kiện** từ bảng trái (hoặc nhấp để đặt giữa canvas), tự động bám lưới `10px`.
- **Chọn nhiều linh kiện (Marquee Selection)**: kéo chuột trái trên nền trống để quét khung chọn, `Shift + nhấp` để thêm/bớt phần tử, di chuyển/xoay/xoá cả nhóm trong một thao tác Undo.
- **Sao chép & Dán (`Ctrl+C` / `Ctrl+V`)**: sao chép nhóm linh kiện kèm toàn bộ dây nối nội bộ và định nghĩa IC phụ thuộc.
- **Kiểu dây linh hoạt**: hỗ trợ **Dây vuông góc (Orthogonal)** mặc định chuẩn sách giáo khoa và nút chuyển nhanh sang **Dây cong (Bezier)** trên thanh công cụ.
- **Ghi chú văn bản (`NOTE`)** đặt trực tiếp trên canvas (tuỳ chỉnh cỡ chữ `10–28px`, nhấp đúp để chỉnh nhanh, bỏ qua khi mô phỏng/lập bảng chân trị và xuất thành chú thích `//` trong Verilog).
- **Căn vừa màn hình (`Fit` / phím `F`)**, Pan/Zoom mượt mà và **Undo/Redo** lên tới 100 bước.
- **Lưu & Mở file JSON** (hộp thoại native trên Electron, tải xuống/tải lên trên trình duyệt), tương thích ngược hoàn toàn với các phiên bản mạch cũ.

### Đóng gói IC tuỳ chỉnh (Sub-circuits)
- Đóng gói mạch bất kỳ thành linh kiện **IC tuỳ chỉnh (DIP)** với danh sách chân vào/ra và nhãn riêng qua hộp thoại **Đóng gói IC**.
- Lưu trữ tự động trong thư viện cá nhân (`localStorage`) và nhúng trọn gói vào `circuit.subcircuits` khi lưu file JSON.
- Hỗ trợ lồng ghép nhiều tầng (tối đa `MAX_SUBCIRCUIT_DEPTH = 16`), tách biệt trạng thái từng instance độc lập và cảnh báo tiếng Việt nếu phát hiện vòng lặp đệ quy hoặc thiếu định nghĩa IC.

### Phân tích mạch nâng cao (Ngăn công cụ phía dưới)
1. **Bộ phân tích logic — Sóng tín hiệu (`WaveformPanel`)**: ghi nhận và vẽ dạng sóng SVG thời gian thực cho nhiều chân/dây theo tick và cạnh xung clock; hỗ trợ ghi/tạm dừng, xoá sóng, zoom trục thời gian, chọn nhanh và nút `Theo dõi` từ bảng Thuộc tính.
2. **Bảng chân trị tự động (`TruthTablePanel`)**: quét đầy đủ tối đa $2^8 = 256$ tổ hợp đầu vào cho mạch tổ hợp (hỗ trợ cả `SUBCIRCUIT`, `CONST`, `MUX`, `DECODER`), tô nổi hàng trùng trạng thái mạch hiện tại, xuất **CSV**, và báo lỗi/cảnh báo tiếng Việt rõ ràng cho mạch tuần tự (`CLOCK`, `DFF`, `REG4`, `RAM`) hoặc vòng phản hồi.
3. **Biểu thức Boolean & Xuất Verilog-2001 (`CodeExportPanel`)**:
   - Truy ngược cấu trúc mạch tạo **biểu thức đại số Boolean** ký hiệu Unicode (`·`, `+`, `⊕`, `¬`) kèm rút gọn đại số cơ bản và dạng **tuyển chuẩn rút gọn (SOP / Quine-McCluskey)** cho mạch $\le 6$ đầu vào.
   - Sinh mã **Verilog-2001** khả tổng hợp (synthesizable) kèm chú thích tiếng Việt cho cổng logic, `CONST`, `SPLITTER`, `MUX`, `DECODER`, `DFF`, `REG4`, `RAM`, `SUBCIRCUIT` và `NOTE`; hỗ trợ sao chép và xuất file `.v` qua Electron IPC.

### Học tập tích hợp: Khóa học (Courses) & Bài tập tự chấm (Problems)
- **Chế độ Bài tập & Chấm tự động (`Bài tập`)**: nạp đề bài JSON từ `content/problems/*.json`, hiển thị thanh trạng thái ngay trên canvas, kiểm tra luật giới hạn linh kiện (`allowedComponents`), chạy toàn bộ test case (đơn bước và chuỗi chuyển trạng thái), báo chi tiết từng dòng Đạt/Sai, và chấm điểm tối ưu số cổng (`parGates`).
- **Chế độ Khóa học tích hợp (`Khóa học`)**: đọc bài giảng Markdown từ `content/courses/*.md` qua trình render Markdown thuần React (hỗ trợ tiêu đề, bảng chân trị, khối code, trích dẫn, danh sách), tích hợp nút **Mở mạch ví dụ** và **Làm bài tập tương ứng** ngay cạnh canvas.
- **Nạp động không cần build lại**: trên bản Electron (`CE`), ứng dụng quét trực tiếp thư mục `~/Documents/CE/content/` qua IPC, kèm nút **Tải lại** và **Mở thư mục `content/`**.

### 5 Mạch mẫu dựng sẵn
- **Bộ cộng bán phần (Half Adder)**
- **Bộ cộng toàn phần (Full Adder)**
- **Chốt SR từ cổng NOR (SR Latch)**
- **Bộ đếm 4-bit (D Flip-Flop + LED 7 đoạn)**
- **Giải mã LED 7 đoạn (4-bit → 0–F)**

---

## 2. Danh sách 21 linh kiện hỗ trợ

| Nhóm | Mã `CompType` | Tên hiển thị | Độ rộng / Chân chính | Mô tả chức năng |
|---|---|---|---|---|
| **Đầu vào** | `SWITCH` | Công tắc | `out0` (1-bit) | Nhấp để bật/tắt mức `0`/`1` ngay khi mô phỏng đang chạy |
| | `BUTTON` | Nút nhấn | `out0` (1-bit) | Xuất `1` khi giữ chuột, trở về `0` khi thả |
| | `CLOCK` | Xung Clock | `out0` (1-bit) | Tự đảo `0`/`1` theo nửa chu kỳ (`half` ticks, tuỳ chỉnh `1–100`) |
| | `CONST` | Hằng số 0/1 | `out0` (1-bit) | Nguồn hằng số cố định `0` hoặc `1` (nhấp để đảo) |
| **Cổng logic** | `AND`, `OR`, `NAND`, `NOR`, `XOR`, `XNOR` | Cổng 2–8 đầu vào | `in0..in7` → `out0` | Logic 3 trạng thái chuẩn, chỉnh số đầu vào `2–8` trong Thuộc tính |
| | `NOT` | Cổng đảo | `in0` → `out0` | Đảo tín hiệu logic (`0↔1`, `X→X`) |
| | `MUX` | Bộ chọn MUX | `1`/`4`/`8`-bit, `2→1` / `4→1` | Chọn tín hiệu đầu vào theo bit chọn `s0`/`s1` |
| | `DECODER` | Bộ giải mã | `2→4` / `3→8` (+ `en` tuỳ chọn) | Giải mã địa chỉ nhị phân thành một đầu ra mức `1` duy nhất |
| **Tuần tự** | `DFF` | D Flip-Flop | `D`, `CLK` → `Q`, `Q̄` | Chốt giá trị `D` tại cạnh lên của `CLK` |
| | `REG4` | Thanh ghi 4-bit | `D[3:0]`, `CLK`, `EN`, `RST` → `Q[3:0]` | Lưu bus 4-bit tại cạnh lên `CLK` khi `EN≠0`, `RST=1` xoá về `0` |
| | `RAM` | RAM mini (16×4) | `ADDR[3:0]`, `DIN[3:0]`, `WE`, `CLK` → `DOUT[3:0]` | Bộ nhớ 16 ô × 4-bit, đọc tổ hợp, ghi đồng bộ, sửa ô nhớ trực tiếp |
| **Đầu ra** | `LED` | Đèn LED | `in0` (1-bit) | Phát sáng đỏ khi mức `1`, tối khi `0`, xanh dương khi `X` |
| | `HEX` | LED 7 đoạn | `in0..in3` (4×1-bit) | Giải mã 4 bit nhị phân thành chữ số thập lục phân `0–F` |
| **Bus & Tiện ích** | `SPLITTER` | Tách / Gộp Bus | `4`/`8`-bit (`split`/`merge`) | Chuyển đổi giữa 1 dây bus nhiều bit và các dây 1-bit rời `b0..bN` |
| | `NOTE` | Ghi chú | Không chân | Thẻ văn bản minh hoạ trên canvas, chỉnh nội dung & cỡ chữ |
| **IC tuỳ chỉnh** | `SUBCIRCUIT` | IC DIP tuỳ chỉnh | Động theo định nghĩa IC | Mạch con đóng gói có thể lồng nhau nhiều cấp |

---

## 3. Kiến trúc hệ thống

```mermaid
flowchart LR
  subgraph Main["Electron Main Process (electron/main.ts)"]
    Win["BrowserWindow + Menu tiếng Việt"]
    FileIPC["IPC: file:save / file:open / file:saveText"]
    ContentIPC["IPC: content:load / content:openDir"]
  end

  subgraph Disk["Hệ thống tệp (~/Documents/CE)"]
    Circuits["File mạch *.json & mã Verilog *.v"]
    Content["content/courses/*.md & content/problems/*.json"]
  end

  subgraph Renderer["Renderer Process (React 19 + TypeScript)"]
    UI["Toolbar, Palette, Canvas SVG, Right Sidebar, Bottom Drawer"]
    Store["Zustand Store (circuitStore.ts + Undo/Redo + Multi-select + Clipboard)"]
    Engine["Core Engine TS thuần (Simulator, Waveform, TruthTable, Boolean, Verilog, Problems, Courses)"]
  end

  Main <-->|"contextBridge (preload.ts)"| UI
  FileIPC <--> Circuits
  ContentIPC <--> Content
  UI <--> Store
  Store --> Engine
  Engine -->|"Trạng thái tín hiệu, Bus, Sóng, Bảng chân trị, Kết quả chấm"| UI
```

**Nguyên tắc tách lớp:**
- **Lớp lõi (`src/engine/`)** viết hoàn toàn bằng TypeScript thuần, không phụ thuộc DOM/React/Electron — đảm bảo kiểm thử đơn vị tốc độ cao bằng Vitest (89 test chạy trong ~1 giây).
- **Lớp trạng thái (`src/store/`)** quản lý mạch, lịch sử Undo/Redo, chọn đa phần tử, clipboard, thư viện IC và kênh sóng bằng Zustand.
- **Lớp giao diện (`src/ui/`)** vẽ mạch bằng SVG thuần (không dùng thư viện canvas bên thứ ba), kiểm soát chính xác hình học chân linh kiện, dây vuông góc/cong, hiệu ứng phát sáng và badge bus.
- **Lớp desktop (`electron/`)** áp dụng chuẩn bảo mật Electron (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) và chỉ mở các kênh IPC tối thiểu qua `preload.ts`.

---

## 4. Cài đặt & Cách chạy

### Yêu cầu môi trường
- **Node.js** `>= 20` (đã kiểm chứng trên Node `v26.13.1`) và **npm** `>= 10`.
- Hệ điều hành Linux (Wayland / X11 / Hyprland), macOS hoặc Windows.

### Cài đặt phụ thuộc
```bash
cd ~/Documents/CE
npm install
```
*(Nếu npm chặn postinstall script của `electron`/`esbuild`, chạy `npm install-scripts approve electron esbuild && npm rebuild electron esbuild`.)*

### Chạy bằng lệnh terminal `CE` (đã cài sẵn tại `~/.local/bin/CE`)
```bash
CE                  # Mở ứng dụng desktop Electron (chạy nền, trả lại terminal ngay)
CE --fg             # Mở Electron ở foreground để theo dõi log
CE web              # Mở phiên bản web bằng Vite (mặc định cổng 5173)
CE web --port 4173  # Mở phiên bản web ở cổng tuỳ chọn
CE --help           # Xem hướng dẫn lệnh
```

### Các lệnh npm trong thư mục dự án
```bash
npm run dev         # Chạy đồng thời Vite dev server + Electron (chế độ phát triển)
npm run build       # Typecheck renderer + build Vite + biên dịch TypeScript Electron
npm start           # Chạy bản Electron đã build
npm run web         # Chạy riêng giao diện web tại http://localhost:5173
npm test            # Chạy toàn bộ bộ test Vitest (89/89 tests)
npm run typecheck   # Kiểm tra kiểu TypeScript cho cả renderer và electron
npm run dist        # Đóng gói file thực thi Linux AppImage (vào thư mục release/)
```

---

## 5. Phím tắt & Thao tác soạn mạch

| Thao tác / Phím tắt | Chức năng |
|---|---|
| **Kéo chuột trái trên nền trống** | Quét khung chọn nhiều linh kiện & dây (Marquee Select) |
| **`Shift` + Nhấp linh kiện** | Thêm hoặc bỏ linh kiện khỏi nhóm đang chọn |
| **Kéo chuột giữa / chuột phải / `Space` + chuột trái** | Di chuyển góc nhìn canvas (Pan) |
| **Lăn chuột** | Phóng to / thu nhỏ tại vị trí con trỏ (`30%–300%`) |
| **Kéo từ chân này sang chân kia** | Nối dây tín hiệu / dây bus |
| **Nhấp `SWITCH` / `CONST`** | Đảo trạng thái `0` ↔ `1` trực tiếp |
| **Giữ chuột trên `BUTTON`** | Kích mức `1` trong khi giữ |
| **Nhấp đúp `NOTE`** | Sửa nhanh nội dung ghi chú trên canvas |
| `Ctrl+C` / `Ctrl+V` | Sao chép & Dán nhóm linh kiện kèm dây nối nội bộ |
| `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | Hoàn tác / Làm lại (Undo / Redo) |
| `Ctrl+N` / `Ctrl+O` / `Ctrl+S` | Mạch mới / Mở file / Lưu file |
| `R` | Xoay 90° các linh kiện đang chọn |
| `Delete` / `Backspace` | Xoá linh kiện hoặc dây đang chọn |
| `F` | Căn vừa toàn bộ mạch vào màn hình (Fit to View) |
| `Space` | Chạy / Tạm dừng mô phỏng |
| `.` | Chạy từng bước 1 tick (khi đang tạm dừng) |
| `Esc` | Bỏ chọn hiện tại |

---

## 6. Cấu trúc thư mục & Mục đích từng file

Toàn bộ dự án gồm **53 tệp được quản lý bằng Git** (chưa tính tài liệu báo cáo và README mới thêm), phân chia rõ ràng theo trách nhiệm:

### A. Cấu hình dự án, Launcher & Tài nguyên gốc
| Tệp | Mục đích |
|---|---|
| `package.json` | Khai báo metadata, các lệnh script (`dev`, `build`, `test`, `typecheck`, `dist`) và danh sách thư viện phụ thuộc. |
| `package-lock.json` | Khoá phiên bản chính xác cho cây phụ thuộc npm để tái lập môi trường build nhất quán. |
| `tsconfig.json` | Cấu hình trình biên dịch TypeScript (`strict: true`, `react-jsx`) cho phần Renderer (`src/`). |
| `vite.config.ts` | Cấu hình Vite (`base: './'`, cổng `5173`, plugin React) và cấu hình chạy test Vitest. |
| `electron-builder.yml` | Cấu hình đóng gói bản phân phối desktop Linux AppImage bằng `electron-builder`. |
| `index.html` | Trang HTML gốc của ứng dụng (kèm Content Security Policy an toàn và điểm mount `#root`). |
| `.gitignore` | Loại trừ `node_modules`, `dist`, `dist-electron`, `release` khỏi Git. |
| `assets/icon.svg` | Biểu tượng vector của ứng dụng CE (LogicLab) dùng cho desktop launcher (`~/.local/share/applications/ce.desktop`). |

### B. Electron Desktop Shell (`electron/`)
| Tệp | Mục đích |
|---|---|
| `electron/main.ts` | Tiến trình chính Electron: khởi tạo `BrowserWindow`, menu tiếng Việt, xử lý IPC lưu/mở mạch JSON (`file:save`, `file:open`), xuất văn bản/Verilog (`file:saveText`), nạp động nội dung khoá học & bài tập (`content:load`) và mở thư mục `content/` (`content:openDir`). |
| `electron/preload.ts` | Cầu nối bảo mật `contextBridge` phơi bày API `window.logiclab` cho Renderer với `contextIsolation: true` và `sandbox: true`. |
| `electron/tsconfig.json` | Cấu hình TypeScript biên dịch tiến trình chính sang CommonJS trong `dist-electron/`. |

### C. Lõi mô phỏng & Phân tích (`src/engine/`)
| Tệp | Mục đích |
|---|---|
| `src/engine/types.ts` | Định nghĩa toàn bộ kiểu dữ liệu cốt lõi: `Signal`, 21 `CompType`, `CompProps`, `CompInstance`, `WireModel`, `SubcircuitDef`, `Circuit`. |
| `src/engine/components.ts` | Định nghĩa hành vi logic 3 trạng thái, hình học chân (1/4/8-bit), hỗ trợ cổng 2–8 đầu vào, IC tuỳ chỉnh động và 6 linh kiện mới (`CONST`, `SPLITTER`, `MUX`, `DECODER`, `REG4`, `RAM`). |
| `src/engine/simulator.ts` | Bộ mô phỏng hướng sự kiện 2 pha có độ trễ 1 tick: dựng netlist bằng Union-Find, trải phẳng đệ quy `SUBCIRCUIT`, hỗ trợ bus nhiều bit (`SimNet.bits`), phát hiện xung đột/lệch độ rộng bus/dao động và thao tác bộ nhớ RAM. |
| `src/engine/builder.ts` | Tiện ích `circuitBuilder()` tạo mạch nhanh bằng code cho các mạch mẫu và bộ kiểm thử. |
| `src/engine/waveform.ts` | Lớp `WaveformRecorder` ghi nhận lịch sử tín hiệu `0`/`1`/`X`/xung đột theo tick cho từng kênh theo dõi trong Bộ phân tích logic. |
| `src/engine/truthTable.ts` | Bộ sinh bảng chân trị tự động `generateTruthTable()`: phát hiện linh kiện tuần tự (`CLOCK`, `DFF`, `REG4`, `RAM`) và vòng phản hồi (DFS 3 màu), quét tổ hợp tối đa 8 đầu vào. |
| `src/engine/booleanExpr.ts` | Bộ suy diễn biểu thức đại số Boolean từ cấu trúc mạch, rút gọn đại số cơ bản và rút gọn dạng tuyển chuẩn (SOP / Quine-McCluskey) cho mạch $\le 6$ đầu vào. |
| `src/engine/verilogExport.ts` | Bộ biên dịch mạch sang mã **Verilog-2001** khả tổng hợp kèm chú thích tiếng Việt, hỗ trợ đầy đủ linh kiện tổ hợp, tuần tự, bus, `SUBCIRCUIT` và `NOTE`. |
| `src/engine/problems.ts` | Định nghĩa schema `ProblemDef` và bộ chấm bài tự động `gradeProblem()`: kiểm tra giới hạn linh kiện, chạy test case đơn/đa bước và đánh giá số cổng tối ưu (`parGates`). |
| `src/engine/courses.ts` | Bộ phân tích frontmatter YAML tối giản + tách đoạn Markdown cho bài giảng Khóa học, sắp xếp và chuẩn hoá danh sách bài học. |

### D. Trạng thái ứng dụng, Mạch mẫu & Nội dung học tập (`src/store/`, `src/examples/`, `src/content/`, `content/`)
| Tệp | Mục đích |
|---|---|
| `src/store/circuitStore.ts` | Zustand store trung tâm: quản lý mạch, Undo/Redo (100 bước), chọn nhiều phần tử, clipboard Copy/Paste, kiểu dây (`orthogonal`/`bezier`), thư viện IC (`localStorage`), kênh sóng và kiểm tra file JSON. |
| `src/examples/index.ts` | Định nghĩa 5 mạch mẫu dựng sẵn (`half-adder`, `full-adder`, `sr-latch`, `counter4`, `hex`). |
| `content/courses/01-gioi-thieu.md` | Bài giảng Markdown mẫu #1 (*Giới thiệu mạch logic số & Cổng vạn năng*), đọc động trực tiếp từ ổ đĩa bởi Electron. |
| `content/problems/01-xor-from-nand.json` | Bài tập mẫu #1 (*Dựng cổng XOR chỉ từ cổng NAND*, 5 test case, luật chỉ dùng NAND, chuẩn tối ưu 4 cổng). |
| `src/content/defaultCourses.ts` | Bản nội dung khóa học mặc định nhúng sẵn (dùng làm fallback khi chạy bản web hoặc thư mục `content/` rỗng). |
| `src/content/defaultProblems.ts` | Bản đề bài mặc định nhúng sẵn (fallback khi chạy bản web hoặc thư mục `content/` rỗng). |

### E. Giao diện người dùng (`src/`, `src/ui/`)
| Tệp | Mục đích |
|---|---|
| `src/main.tsx` | Điểm khởi chạy React 19 (`createRoot`), gắn `<App />` và nạp `styles.css`. |
| `src/global.d.ts` | Khai báo kiểu TypeScript cho cầu nối `window.logiclab` của Electron. |
| `src/App.tsx` | Thành phần điều phối gốc: vòng lặp mô phỏng `requestAnimationFrame`, đồng bộ `Simulator` & `WaveformRecorder`, xử lý menu Electron, phím tắt, ngăn phân tích dưới, thanh phải (Thuộc tính/Bài tập/Khóa học) và banner chế độ làm bài tập. |
| `src/styles.css` | Toàn bộ giao diện tối (dark theme), màu tín hiệu/bus, animation dòng chảy, kiểu nút, bảng chân trị, sóng SVG, trình đọc Markdown và bố cục đáp ứng. |
| `src/ui/geometry.ts` | Tiện ích hình học: bám lưới, xoay toạ độ chân, tìm chân gần nhất, định tuyến dây **vuông góc (Orthogonal)** và **cong (Bezier)**, tính khung bao `compBounds` và `computeFitView`. |
| `src/ui/Canvas.tsx` | Khung vẽ SVG tương tác: kéo-thả linh kiện, kéo khung chọn Marquee, kéo nhóm, nối dây, hiển thị dây bus đậm kèm nhãn hex giữa dây, pan/zoom và cảnh báo rỗng. |
| `src/ui/ComponentView.tsx` | Kết xuất đồ hoạ SVG cho toàn bộ 21 loại linh kiện (cổng logic 2–8 chân, DIP IC, LED phát sáng, LED 7 đoạn, `CONST`, `SPLITTER`, `MUX`, `DECODER`, `REG4`, `RAM`, `NOTE`). |
| `src/ui/Palette.tsx` | Bảng linh kiện bên trái chia theo nhóm + mục **IC tuỳ chỉnh** hỗ trợ kéo-thả, nhấp thêm và xoá IC khỏi thư viện. |
| `src/ui/Toolbar.tsx` | Thanh công cụ phía trên: Tệp, Mạch mẫu, Undo/Redo/Xoay/Xoá, điều khiển mô phỏng, bật/tắt dây vuông/cong, Căn vừa (`F`), Đóng gói IC và bật/tắt 3 tab phân tích dưới. |
| `src/ui/PropertiesPanel.tsx` | Bảng thuộc tính bên phải: sửa nhãn, số đầu vào cổng, chu kỳ clock, cấu hình `CONST`/`SPLITTER`/`MUX`/`DECODER`/`NOTE`, trình chỉnh sửa ô nhớ `RAM` 16×4 trực tiếp và nút theo dõi sóng từng chân. |
| `src/ui/SubcircuitDialog.tsx` | Hộp thoại đóng gói mạch hiện tại thành IC tuỳ chỉnh (chọn tên, mô tả, ánh xạ tên chân vào/ra và tuỳ chọn đặt ngay lên canvas). |
| `src/ui/WaveformPanel.tsx` | Giao diện Bộ phân tích logic vẽ dạng sóng SVG thời gian thực, thanh công cụ ghi/dừng/xoá/zoom và nút chọn nhanh tín hiệu. |
| `src/ui/TruthTablePanel.tsx` | Giao diện Bảng chân trị tự động: hiển thị bảng màu, tô nổi hàng trùng trạng thái thực tế, cảnh báo lỗi tiếng Việt và nút xuất CSV. |
| `src/ui/CodeExportPanel.tsx` | Giao diện ngăn `Boolean & Verilog`: hiển thị biểu thức đại số rút gọn/SOP, khung xem trước mã Verilog-2001 tô màu cú pháp, nút sao chép và xuất file `.v`. |
| `src/ui/ProblemsPanel.tsx` | Giao diện chế độ **Bài tập**: danh sách bài, mô tả, gợi ý đóng/mở, quy tắc linh kiện, bảng kết quả từng test case và huy hiệu tối ưu số cổng. |
| `src/ui/CoursesPanel.tsx` | Giao diện chế độ **Khóa học**: danh sách bài học, nút tải lại/mở thư mục `content/`, hiển thị bài giảng kèm nút mở mạch mẫu và nhảy sang bài tập tương ứng. |
| `src/ui/MarkdownView.tsx` | Trình kết xuất Markdown thuần React (không phụ thuộc thư viện ngoài, an toàn XSS) hỗ trợ tiêu đề, đậm/nghiêng, mã nguồn, bảng, danh sách và trích dẫn. |
| `src/ui/fileIO.ts` | Lớp trừu tượng lưu/mở file JSON, xuất file văn bản (`.v`, `.csv`) và nạp/mở thư mục `content/` tương thích cả Electron lẫn trình duyệt web. |

### F. Bộ kiểm thử tự động (`src/*.test.ts`, `src/engine/simulator.test.ts`)
| Tệp | Số test | Mục đích |
|---|---|---|
| `src/engine/simulator.test.ts` | 22 | Kiểm thử bảng chân trị 7 cổng (2–8 đầu vào), tín hiệu `X`, độ trễ từng tick, 5 mạch mẫu, D-FF, dao động, xung đột và giữ trạng thái khi nạp lại. |
| `src/acceptance.test.ts` | 16 | Kiểm thử nghiệm thu Giai đoạn 1: tạo & lồng ghép IC tuỳ chỉnh, lưu/mở JSON, ghi sóng `0`/`1`/`X`/clock và bảng chân trị tự động. |
| `src/phase2_m2.test.ts` | 9 | Kiểm thử Editor UX: chọn đa phần tử, Copy/Paste kèm dây nội bộ, `NOTE`, dây vuông góc/cong và `computeFitView`. |
| `src/phase2_m3.test.ts` | 11 | Kiểm thử Bus 1/4/8-bit, báo lỗi lệch độ rộng bus và đầy đủ 6 linh kiện mới (`CONST`, `SPLITTER`, `MUX`, `DECODER`, `REG4`, `RAM`). |
| `src/phase2_m4.test.ts` | 7 | Kiểm thử trích xuất biểu thức Boolean (cấu trúc + SOP) và xuất mã Verilog-2001 cho mạch tổ hợp, tuần tự, bus và IC. |
| `src/phase2_m5.test.ts` | 7 | Kiểm thử bộ chấm bài tự động `gradeProblem` (4-NAND đạt tối ưu, 5-NAND đạt, sai logic, gian lận dùng XOR bị chặn). |
| `src/phase2_m6.test.ts` | 6 | Kiểm thử phân tích frontmatter Markdown, nạp khóa học mặc định và liên kết mạch mẫu/bài tập. |
| `src/phase2_challenger.test.ts` | 11 | Bộ test hồi quy & biên (edge-case) từ vòng phản biện Gate 2 (xử lý cổng nhiều chân, bus, Verilog, Boolean, khóa học). |

---

## 7. Hướng dẫn tự thêm Bài học & Bài tập mới

Không cần chỉnh sửa code hay build lại ứng dụng khi dùng bản desktop `CE`!

### Thêm Bài học Markdown mới
1. Bấm nút **Mở thư mục `content/`** trong tab **Khóa học** (hoặc mở trực tiếp `~/Documents/CE/content/courses/`).
2. Tạo tệp mới, ví dụ `02-bo-cong.md`, với phần đầu frontmatter:
   ```markdown
   ---
   id: 02-bo-cong
   order: 2
   title: Bộ cộng nhị phân (Half Adder & Full Adder)
   summary: Cách ghép cổng XOR và AND để cộng số nhị phân nhiều bit.
   example: full-adder
   problem: 02-half-adder
   ---

   # Bộ cộng nhị phân
   Nội dung bài giảng bằng **Markdown** (hỗ trợ bảng, khối code, trích dẫn)...
   ```
3. Bấm **↻ Tải lại** trong tab **Khóa học** để xem ngay bài mới.

### Thêm Bài tập chấm tự động mới
1. Tạo tệp JSON trong `~/Documents/CE/content/problems/`, ví dụ `02-half-adder.json`:
   ```json
   {
     "id": "02-half-adder",
     "order": 2,
     "title": "Dựng Bộ cộng bán phần (Half Adder)",
     "difficulty": "easy",
     "description": "Thiết kế mạch cộng 2 bit A, B cho ra Tổng (S) và Nhớ (C).",
     "hints": ["S = A ⊕ B", "C = A · B"],
     "allowedComponents": ["AND", "XOR", "SWITCH", "LED", "NOTE"],
     "parGates": 2,
     "starterCircuit": {
       "version": 1,
       "components": [
         { "id": "A", "type": "SWITCH", "x": 100, "y": 120, "rot": 0, "props": { "label": "A" } },
         { "id": "B", "type": "SWITCH", "x": 100, "y": 240, "rot": 0, "props": { "label": "B" } },
         { "id": "S", "type": "LED", "x": 460, "y": 120, "rot": 0, "props": { "label": "S" } },
         { "id": "C", "type": "LED", "x": 460, "y": 240, "rot": 0, "props": { "label": "C" } }
       ],
       "wires": []
     },
     "tests": [
       { "name": "0 + 0 = 0 (nhớ 0)", "steps": [{ "inputs": { "A": 0, "B": 0 }, "expected": { "S": 0, "C": 0 } }] },
       { "name": "0 + 1 = 1 (nhớ 0)", "steps": [{ "inputs": { "A": 0, "B": 1 }, "expected": { "S": 1, "C": 0 } }] },
       { "name": "1 + 0 = 1 (nhớ 0)", "steps": [{ "inputs": { "A": 1, "B": 0 }, "expected": { "S": 1, "C": 0 } }] },
       { "name": "1 + 1 = 0 (nhớ 1)", "steps": [{ "inputs": { "A": 1, "B": 1 }, "expected": { "S": 0, "C": 1 } }] }
     ]
   }
   ```
2. Bấm **↻ Tải lại** trong tab **Bài tập**.

---

## 8. Kiểm thử & Đảm bảo chất lượng

| Hạng mục kiểm thử | Lệnh chạy | Kết quả |
|---|---|---|
| Kiểm thử đơn vị & tích hợp (Vitest) | `npm test` | **8 tệp test — 89/89 bài test đạt (100%)** |
| Kiểm tra kiểu TypeScript (Renderer + Electron) | `npm run typecheck` | **0 lỗi** |
| Build Production (Vite + Electron) | `npm run build` | **Thành công sạch** |
| Kiểm thử giao diện trực tiếp Electron | CDP / Live UI Verification | **0 lỗi console, 0 ngoại lệ runtime** |

---

## 9. Dự án mã nguồn mở & Thư viện sử dụng

Mọi thuật toán cốt lõi (bộ mô phỏng hướng sự kiện, xử lý Bus nhiều bit, rút gọn Boolean/Quine-McCluskey, trình sinh Verilog-2001, bộ chấm bài, trình phân tích/render Markdown, vẽ mạch và sóng SVG) đều được **tự viết mới hoàn toàn bằng TypeScript thuần**. Các thư viện mã nguồn mở dưới đây được dùng làm nền tảng chạy ứng dụng, giao diện, quản lý trạng thái, build và kiểm thử:

| Dự án / Gói | Phiên bản | Giấy phép | Vai trò trong CE | Liên kết chính thức |
|---|---|---|---|---|
| **React** | `19.3.1` | MIT | Xây dựng giao diện thành phần (UI) | https://react.dev/ |
| **React DOM** | `19.3.1` | MIT | Kết xuất cây React ra DOM / SVG | https://react.dev/ |
| **Zustand** | `5.1.0` | MIT | Quản lý trạng thái mạch, Undo/Redo, chọn nhóm, thư viện IC | https://github.com/pmndrs/zustand |
| **Electron** | `33.4.11` | MIT | Khung ứng dụng desktop đa nền tảng (Chromium + Node.js + IPC) | https://github.com/electron/electron |
| **TypeScript** | `5.9.3` | Apache-2.0 | Kiểm tra kiểu tĩnh cho toàn bộ engine, UI và Electron | https://www.typescriptlang.org/ |
| **Vite** | `6.4.6` | MIT | Dev server HMR siêu nhanh và bundler production (Rollup + esbuild) | https://vite.dev/ |
| **@vitejs/plugin-react** | `4.7.0` | MIT | Tích hợp React Fast Refresh & JSX vào Vite | https://github.com/vitejs/vite-plugin-react |
| **Vitest** | `3.2.7` | MIT | Khung kiểm thử đơn vị và tích hợp cho TypeScript | https://github.com/vitest-dev/vitest |
| **electron-builder** | `25.1.8` | MIT | Đóng gói ứng dụng desktop (Linux AppImage) | https://github.com/electron-userland/electron-builder |
| **concurrently** | `9.2.5` | MIT | Chạy song song Vite và Electron trong `npm run dev` | https://github.com/open-cli-tools/concurrently |
| **wait-on** | `8.0.5` | MIT | Chờ cổng `5173` sẵn sàng trước khi khởi chạy Electron dev | https://github.com/jeffbski/wait-on |
| **DefinitelyTyped (`@types/*`)** | `node 22.20.8`, `react 19.3.4`, `react-dom 19.3.0` | MIT | Bộ định nghĩa kiểu TypeScript cho Node.js và React | https://github.com/DefinitelyTyped/DefinitelyTyped |

*Nền tảng runtime bên dưới:* **Node.js** (MIT — https://nodejs.org/) và **Chromium** (BSD — https://www.chromium.org/) tích hợp trong Electron; **esbuild** (MIT — https://esbuild.github.io/) và **Rollup** (MIT — https://rollupjs.org/) tích hợp trong Vite.

---

## 10. Lịch sử các mốc phát triển (Git)

| Commit | Mốc | Nội dung chính |
|---|---|---|
| `ffef66f` | Mốc 1 | `chore: baseline CE before phase 2 upgrades` — Khởi tạo Git & mốc nền tảng MVP + IC + Sóng + Bảng chân trị |
| `804bf2a` | Mốc 2 | `feat(editor): multi-select, copy-paste, notes, orthogonal wires, and fit-view` |
| `3ec40f5` | Mốc 3 | `feat(bus): multi-bit 1/4/8-bit buses and CONST, SPLITTER, MUX, DECODER, REG4, RAM` |
| `2f22f5c` | Mốc 4 | `feat(export): Boolean expression extractor and Verilog-2001 exporter` |
| `867b8ce` | Mốc 5 | `feat(problems): problem auto-grader and starter XOR-from-NAND problem` |
| `3300f56` | Mốc 6 | `feat(courses): Markdown course reader and dynamic content IPC` |

---

## 11. Tài liệu báo cáo dự án

Báo cáo tổng kết kỹ thuật đầy đủ theo mẫu chuẩn (gồm đặc tả chức năng, kiến trúc, bảng mục đích từng file, kết quả kiểm thử và danh sách mã nguồn mở kèm link) được lưu trong thư mục `docs/`:
- `docs/Bao_Cao_Du_An_CE_LogicLab.pdf` — Bản PDF trình bày chuẩn in ấn.
- `docs/Bao_Cao_Du_An_CE_LogicLab.docx` — Bản Word có thể chỉnh sửa trực tiếp.

---

## Giấy phép

Dự án được phát hành theo giấy phép **MIT**.
