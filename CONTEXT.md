# herdr-reclaim

放在 herdr layout 裡的文字 MUD 風放置 roguelite：一位主角自動冒險、成長，玩家只在卡關時介入。

## Language

**主角**:
遊戲裡唯一的可成長角色；所有 agent 的活動都匯進同一位主角的冒險，不按 agent、session 或 repo 拆分。
_Avoid_: 冒險者、隊員、英雄

**一局**:
主角從出發到這次冒險結束（死亡或其他終止條件）的一段完整歷程；結束時本局進度清空，只留下永久成長。
_Avoid_: 回合、周目、run
