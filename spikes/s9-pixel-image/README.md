# S9：點陣圖素材在 herdr 裡的取樣、接縫、效能與快取

結論與決定寫在 [ADR 0007](../../docs/adr/0007-pixel-art.md)；這裡只放重跑的方法與證據。

- `proto-gen.py`：拋棄式原型（Python + Pillow）。不帶參數會產生總表與 `proto-preview.png`；帶目錄參數會把 spike 用的素材輸出到該目錄（`mod/t/`）。正式的產生器會用 bun 重寫，不沿用這支。
- `mod/`：spike mod。依時間分四個階段：P0 不補償、P1 依 zoom 補償、P2 補償＋外擴 1 像素、P3 48×48 格（效能）。
- `run.sh [輸出目錄]`：在隔離的 herdr（自己的 app home 與 core）開 spike mod，並在各階段拍照。會開一個視窗，約 25 秒後自動關閉。
- `evidence/`：2026-11-27 第三輪（herdr-app 0.1.18，2560×1080 的 1 倍螢幕，zoom 1.2）的截圖。`grid-zoom.png` 從左到右是 P0、P1、P2 的局部放大；`sample-zoom.png` 是取樣測試列。

重跑：

```sh
python3 spikes/s9-pixel-image/proto-gen.py spikes/s9-pixel-image/mod/t
spikes/s9-pixel-image/run.sh /tmp/herdr-s9/rerun
```
