# CodeMentor 班級版

[正式網站](https://programming-progress.vercel.app) 使用 Vue 3、TypeScript、Vite、Vercel Functions、Turso 和 Google 登入。

## CodeMentor Studio 本機示範

執行 `npm run demo`，開啟 [本機示範](http://127.0.0.1:5187)。此模式使用記憶體資料庫，重新啟動會重設班級、作業、版本與批改紀錄。學生使用 `student@code.mentor` 和密碼 `student`，老師使用 `teacher@code.mentor` 和密碼 `teacher`。正式環境沿用原帳號驗證，不會自動建立公開帳號。

執行 `npm run test:studio` 可使用本機 Chrome 驗證十一個畫面的操作和寬度。測試會自建隔離資料庫。上線前須在目標環境執行 `npm run db:setup`，建立評分截圖表 cm_results、逐版本批改表 cm_reviews 和封存紀錄表 cm_archived。封存會停用邀請並隱藏班級，保留原始資料。

## 開始使用

1. 使用帳號密碼註冊登入或登入 Google 後，選擇「建立班級」成為該班老師，或透過邀請連結、代碼加入其他班級。每個班級分別保存姓名、學號與座號。請先確認邀請中的班級名稱和老師。
2. 老師可複製或重設邀請、停用邀請、管理學生、發布及編輯作業。移除學生會立即停止該班存取權。若不想讓學生憑舊連結重新加入，請一併重設代碼。同帳號重新加入會接續原有紀錄。
3. 學生可儲存草稿或正式繳交。老師能讀取已交版本的程式、筆記和分析，在該版本下留言。學生的班級進度按最新繳交版本已核准的題數計算。草稿不會改變審核結果。教師總覽按至少有一位在班學生獲核准的題數計算，每題只計一次。
4. 自主練習預設私人。選擇班級後，該班老師可以查看所有已儲存的練習版本。個人練習不計入作業完成率。
5. 點擊 Gemini 分析會將題名和程式碼傳給 Google，請避免包含個資、密碼和金鑰。每個帳號每小時上限 30 次，服務不可用時會標注本機估算。分析結果隨版本儲存。

登入有效期七天。失效後請在同一分頁以原帳號重新登入。未儲存內容只保留在分頁記憶體中，關閉、重新整理或登出前請先儲存。共用電腦使用完畢請登出。

## 作業連結、測資與評分截圖

老師可在指派作業時填入題目連結和測資或評分網站連結，無須另填內建測資。若要讓學生在瀏覽器試跑，展開「本機測資」，每筆填一組標準輸入與預期輸出。這些測資會公開給學生，與說明和設定合計最多 4000 字元。

學生選擇程式檔後，可按「執行測試」逐筆檢查。比對時統一換行、去除整段輸出前後空白，並要求程式正常結束。結果僅供自查。外部網站的成績可用一張 PNG、JPG 或 WebP 截圖附在作業中，選檔上限 10 MB。請先遮住個資。瀏覽器會將圖片縮至長邊最多 2000 像素並壓縮成 JPEG。截圖隨草稿或繳交版本保存，老師可在批改已繳交版本時點選放大。系統不會驗證截圖中的分數。

## 帳號與程式檔升級

發布前請先對目標環境執行一次 npm run db:setup，新增 cm_credentials、cm_attempts 和 cm_sources。舊版本沒有檔名仍可查看。新帳號使用 Gmail 地址，忽略大小寫及使用者名稱中的句點。舊帳號仍可登入。註冊須輸入兩次相同的 10–128 字元密碼。地址僅作為登入名稱，未寄信驗證，Google 綁定仍須獨立授權。帳密登入後可從總覽的「帳號與教室設定」綁定尚未使用的 Google 帳號。既有 Google 帳號請繼續使用原登入方式，系統不合併帳號。

正式作業請選擇 UTF-8 的 .py、.c、.cpp、.cc 或 .cxx 檔案（上限 800 KB、20 萬字元），編輯後須重新選檔。按「本機測試」以瀏覽器 Web Worker 和 WebAssembly 執行，首次下載 Python 或 Clang 約 26–29 MB。可填入標準輸入，60 秒後停止。WASI 環境與原生系統的函式庫可能不同。試跑結果僅供自查，不作成績依據。儲存或繳交會上傳原始碼、檔名和選附的評分截圖，本機測試的輸入與輸出不會自動上傳。

建置後可在已安裝 Chrome 的環境執行 node tests/runner.mjs 驗證三種語言。

## 開發與部署

使用 Node.js 26 和 npm ci 安裝依賴。在本機 .env 及 Vercel Production 分別設定以下變數。Git 與 Vercel 上傳均排除 .env。舊共用密碼及 SESSION_SECRET 已不再使用。

- GOOGLE_CLIENT_ID 使用 Google 網頁 OAuth 用戶端 ID，授權 JavaScript 來源須包含正式網址與實際使用的本機來源。
- TURSO_DATABASE_URL 和 TURSO_AUTH_TOKEN 指定資料庫。建議開發時使用獨立資料庫。
- GEMINI_API_KEY 只供伺服器端呼叫 Gemini 使用。

執行 npm run db:setup 可在指定資料庫建立缺少的 cm_ 資料表與索引。此操作不會清空資料。執行 npm run dev 後開啟 http://127.0.0.1:5187 。本機開發會寫入 .env 指定的資料庫。npm run preview 只提供靜態檔。

- npm test 使用記憶體資料庫驗證身分、權限及繳交規則。
- npm run test:ui 建置並在 jsdom 使用模擬回應測試學生編輯、登入失效、復原、繳交與老師審閱。這項測試不驗證實際 Google 帳號。
- node --env-file=.env --import tsx tests/cloud.mjs 在指定資料庫建立獨立測試班級，跑完清理測試資料。
- npx vercel deploy --prod --scope gaming8728 部署已綁定的專案。
- node --env-file=.env tests/smoke.mjs https://programming-progress.vercel.app 檢查正式版登入設定、前端是否夾帶機密，以及未授權請求是否遭拒。另請以實際 Google 帳號驗證登入。

## 資料與權限

api/app.ts 驗證 Google 身分和登入工作階段。server/classroom.ts 在每次操作中重新核對班級成員、角色及資料歸屬。server/schema.ts 管理資料表，cm_versions 保存每次儲存的快照，cm_submissions 記錄正式繳交，cm_comments 關聯單一版本。

舊共用題庫已清空。舊版離線紀錄不會自動上傳。請勿回退到依賴舊資料表的部署。

## 學習進度與升級

先在目標資料庫執行一次 npm run db:setup，再發布新版。此命令沿用 .env 設定，請先核對目標環境。新增 cm_progress、cm_events、cm_details、cm_joined 和查詢索引，不刪除或重建原資料表。既有練習顯示為未分類，私人預設未完成，班級預設待審核。既有成員沒有加入時間時不顯示時間。

- /private 管理私人練習，/classes/:id 查看班級。只計自主練習，作業維持既有繳交規則。學生只看自己的練習，老師統計所教班級在班成員與自己的班級練習。名單不對同學公開學號或座號。
- 私人練習可自行標記完成。班級練習只有建立班級的老師能核准或退回。編輯題目或儲存新版本後重新送審。退出班級保留資料，重新加入即可接續。
- npm run test:ui 建置並測試登入復原及作業。另可在有 Chrome 和 playwright-core 的環境執行 node --import tsx tests/browser.mjs。可用 PLAYWRIGHT_CORE 指向外部套件目錄。此測試以隔離的記憶體資料庫和模擬登入驗證手機操作，不連正式站。
