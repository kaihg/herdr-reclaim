# prompts/

每種建物一份 `<名稱>.prompt.txt`。首行 `@include base.prompt.txt` 是本地組稿指示，不是模型指令。共用投影、光源、背景與原創規則只維護一份；各檔另定占地與外觀。風格參考專案的 [`proto-preview.png`](../../../../spikes/s9-pixel-image/proto-preview.png)；不引用其他作品。

在此目錄執行 `{ cat base.prompt.txt; tail -n +2 house.prompt.txt; }` 即為民居的完整首輪原文；其他建物替換檔名。送給模型的是展開後的文字。登錄來源時鎖定兩檔版本；有改詞或追加回合，另存實際送出的完整原文，依序以 `--- 第 N 輪 ---` 分隔。規則見 [`../NOTICE.md`](../NOTICE.md)。
