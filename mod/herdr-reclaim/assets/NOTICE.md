# 素材權利聲明

## AI 建物原圖與腳本後處理

建物原圖由 OpenAI 圖像模型（經 omp 的 `generate_image`）生成，作者不手動畫圖或修圖。去背、量化與占地對齊屬於腳本後處理，可由來源紀錄重跑。下列不確定性適用於 AI 生成的素材，不是指腳本產生的地形：

1. **著作權可能不存在。** 在不少法域（例如美國著作權局的立場），沒有人類創作表現的純 AI 生成內容不受著作權保護。這些圖可能沒有任何人擁有著作權。
2. **授權只在有權利的範圍內。** [CC BY 4.0](LICENSE) 授予的是作者「擁有的權利」。若某張圖並無著作權，這份授權不會憑空創造出權利，也無法限制他人。
3. **不保證沒有第三方權利。** AI 模型的輸出可能與既有作品、角色或畫風相似。作者已依下方的 prompt 規則避免這種情況，但**不保證**沒有第三方權利。
4. **商標與品牌。** 圖片若出現第三方商標或品牌圖示，商標權不隨本授權轉移。

**如果你需要法律上的確定性**（例如商業產品、周邊、或要主張獨占權），請自行評估並以你自己創作或取得明確授權的素材替換這些圖。

## 生成工具的條款

本批建物使用 ChatGPT Business。依 [OpenAI Services Agreement](https://openai.com/policies/services-agreement/)（2026-01-01 生效）§4.1：「As between Customer and OpenAI, to the extent permitted by applicable law, Customer: (a) retains all ownership rights in Input; and (b) owns all Output. OpenAI hereby assigns to Customer all OpenAI’s right, title, and interest, if any, in and to Output.」

此處的 Customer 是簽約的工作區；本批使用的工作區屬於作者個人。在適用法律允許的範圍內，OpenAI 將其對輸出可能擁有的權利轉讓給該 Customer。

這只說明作者與 OpenAI 之間的關係，不代表圖片一定有著作權，也不保證能對抗第三方。條款會更新，每批新圖請在 `SOURCES.md` 記錄當時適用的條款版本與方案。

## prompt 規則

為了降低第三方權利風險，生成圖片時遵守：

- 不指定在世藝術家、工作室或特定畫風的名字。
- 不指定既有作品、角色、遊戲或品牌的名字。
- prompt 中要求「原創設計，不得抄襲任何既有角色或作品」。
- 使用抽象名稱（城鎮、地塊、工坊…），與專案的主題包命名一致。

## 與程式碼授權的關係

repo 的程式碼採 MIT，不涵蓋本資料夾的圖片。本資料夾的圖片採 CC BY 4.0（見 `LICENSE`）。兩者分開，使用者可以只取其中一個。
