// ja demo copy for the README media (merged by scripts/media/content.js). Fictional.
export default {
  WORKSPACES: { work: '仕事', thesis: '卒論', trip: '旅行', home: '家のこと' },
  NEW_PAGE: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'Slack · クラウド文書 · カレンダー',
      title: '年末の振り返りは木曜締切。上司からSlackで予算ページの追加を頼まれましたが、[共有資料](https://example.com/deck)のそのページはまだ空です',
      prompt: '上司からSlackで年末の振り返りに予算ページを追加するよう頼まれました。木曜締切で、共有資料のそのページはまだ空です。メッセージの内容から、このページに必要な項目を一覧にして、下書きも作ってください。',
      shortTitle: "予算スライドが空のまま", actionLabel: "予算スライドを作成",
      detail: "上司が午前中に追加の指示：年末レビューに来年度予算のスライドを 1 枚足し、人件費と計算資源の費用を中心に、木曜の終業までに確定。\n\n共有資料ではこのスライドはまだ空なので、この項目でそのまま骨子を作れます。",
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · 会話',
      title: '[PR #128](https://github.com/acme/web/pull/128) のレビュー担当者が2日前から返信を待っています。質問されたキャッシュの件は、[先週の会話](dsh://session/demo-cache)で調べ済みです',
      prompt: 'PR #128のレビューコメントを開いて、先週の会話で調べたキャッシュの結論を使いながら、一件ずつ返信の下書きを書いてください。',
      shortTitle: "PR #128 が返信待ち", actionLabel: "レビュー返信を下書き",
      detail: "PR #128 でレビュアーがキャッシュの無効化について質問し、2 日待っています。\n\n先週の会話でこの点はもう調べてあり、その結論で答えられます。",
    },
  ],
  DISCOVERY: {
    title: "ログイン API は先週 v2 に切り替わったが、README の導入例は旧い書き方のままで、そのまま試すと 401 になる",
    shortTitle: "README の例が旧 API のまま",
    actionLabel: "導入例を更新",
    detail: "先週ログインバグを直したとき、ログイン API を v2 に切り替え、トークンはリクエストヘッダーで渡すようにしました。\n\nREADME の導入例はまだトークンを URL に入れていて、そのままコピーして実行すると 401 が返ります。",
    prompt: "README のログイン例を v2 に直して：トークンはリクエストヘッダーへ。ログインバグの会話での変更に合わせて。コミット前に差分を見せて。",
  },
  ROW_PAGE: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'メール · 会話',
      title: '指導教員から第3章にあと2本文献を追加するようメールが届きました。この会話で作った[文献リスト](https://example.com/refs)に候補があります',
      prompt: '指導教員から第3章にあと2本文献を追加するようメールが届きました。この会話で作った文献リストから最適な2本を選び、理由を説明したうえで、第3章に加える段落も書いてください。',
      shortTitle: "第 3 章に文献 2 本", actionLabel: "文献を 2 本選ぶ",
      detail: "指導教員のメールでの指摘：3.2 節は直近 3 年の類似手法との比較が薄いので、実証研究をあと 2 本足すとよい。\n\nこの会話の前半で候補文献を 6 本まとめてあり、そのうち 2024 年の 2 本がちょうど合うので、そのまま本文に入れられます。",
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: '授業ポータル · クラウド文書',
      title: '授業ポータルによると、論文の草稿の提出締切は来週の月曜です。[論文](https://example.com/thesis)の第4章はまだ下書きの段階です',
      prompt: '授業ポータルで、論文の草稿の提出締切が来週の月曜と分かりました。第4章がまだ下書きの段階です。第4章に何が足りないかを一覧にして、月曜までに仕上げる計画を立ててください。',
      shortTitle: "下書きは来週月曜締切", actionLabel: "第 4 章の計画",
      detail: "授業ポータルによると、論文の下書きは来週月曜が締切です。\n\n第 4 章はまだ粗いので、残りの日数で計画を立てましょう。",
    },
  ],
  TYPING: { sendInConversation: '第3章2節をもっと簡潔に直して', newPageDraft: '木曜' },
  CURRENT_CONVERSATION: '第3章の修正',
  SIDEBAR: [
    { key: 'work', badge: 2, conversations: ['年末の振り返りメモ', 'ログインバグ修正', 'キャッシュ問題調査'] },
    { key: 'thesis', badge: 2, conversations: ['第3章の修正', '文献整理', '中間発表スライド'] },
    { key: 'trip', badge: 1, conversations: ['週末の京都'] },
    { key: 'home', badge: 0, conversations: ['家電の保証書整理'] },
  ],
  CONVERSATION_MESSAGES: [
    { role: 'user', text: '第3章1節の研究方法が散らかっているので、構成を整理してもらえますか。' },
    { role: 'assistant', text: '「研究課題 → データ源 → 分析方法 → 限界」の四段構成にすると良いと思います。既存の文章をこの順に並べ直し、重複していたサンプルの説明を二か所削除しました。末尾に方法の限界を一文加えています。' },
    { role: 'user', text: 'いいですね。この構成で直してください。' },
  ],
  MEDIA_LABELS: { mouse: 'マウス', touch: 'タッチ' },
  // 渠道面板：函数，参数 ago(ms) 和 { MIN, HOUR, DAY }；返回 7 张卡片，与 CHANNELS.en 的 id、状态、时间、脚本文件名和数量一致
  CHANNELS: (ago, { MIN, HOUR, DAY }) => [
    {
      id: 'mail', name: 'メール', icon: 'mail',
      instructions: '受信トレイを見て、先生、上司、配送、請求書からのメールを追い、返信や対応が必要なものを教えます。',
      scripts: [['check-mail.sh', '15分ごとに新着メールを確認', { lastRunAt: ago(4 * MIN) }]],
      lastWakeAt: ago(35 * MIN), pendingCount: 2,
    },
    {
      id: 'calendar', name: 'カレンダー', icon: 'calendar',
      instructions: '今週の予定を読み、重なりや近づいている予定を知らせます。',
      scripts: [['read-week.sh', '今週の予定を読み取る', { lastRunAt: ago(12 * MIN) }]],
      lastWakeAt: ago(2 * HOUR), minWakeIntervalMin: 60,
    },
    {
      // Switched off by the user: dashed card, grey icon, "已停用" tag, "手动" mark.
      id: 'docs', name: 'クラウド文書', icon: 'file-text',
      instructions: '共有された文書の新しいコメントや@メンションを追います。',
      scripts: [['doc-comments.sh', '共有文書の新しいコメントと@メンションを確認', { lastRunAt: ago(22 * MIN), mode: 'snapshot' }]],
      lastWakeAt: ago(1 * HOUR),
    },
    {
      id: 'github', name: 'GitHub', icon: 'brand:github',
      instructions: 'PRへのレビューやメンション、プロジェクトのビルド失敗があれば知らせます。',
      scripts: [['github-updates.sh', '10分ごとにレビュー、メンション、失敗したビルドを確認', { lastRunAt: ago(6 * MIN) }]],
      lastWakeAt: ago(40 * MIN), pendingCount: 1,
    },
    {
      id: 'groupchat', name: 'LINEグループ', icon: 'message-circle',
      instructions: 'ゼミやクラスのLINEグループで、お知らせ、提出物、自分へのメンションを確認します。',
      scripts: [
        ['chat-mentions.sh', '10分ごとに、グループで自分へのメンションを確認', { lastRunAt: ago(3 * DAY + 2 * HOUR) }],
        ['chat-notices.sh', 'お知らせと新しく共有されたファイルを集める', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }],
      ],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
    },
    {
      id: 'portal', name: '授業ポータル', icon: 'book-open',
      instructions: '課題の締切、成績、指導教員からのお知らせを確認します。',
      scripts: [['portal-notices.sh', '毎時、授業のお知らせと締切を確認', { lastRunAt: ago(25 * MIN), lastError: 'ログインの期限が切れました。もう一度ログインしてください' }]],
      failStreak: 1, lastWakeAt: ago(1 * DAY + 3 * HOUR), minWakeIntervalMin: 120,
    },
    {
      id: 'conversation', name: 'Conversations', icon: 'messages-square', builtin: 'conversation',
      lastWakeAt: ago(50 * MIN),
    },
  ],
}
