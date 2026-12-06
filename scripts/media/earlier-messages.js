// Earlier turns of the existing conversation (GIF 2 / GIF 3), shown above CONVERSATION_MESSAGES so
// the transcript is longer than one screen: the row sits at the bottom of a long conversation.
// Fictional; one set per language.

const pair = (user1, assistant1, user2, assistant2) => [
  { role: 'user', text: user1 },
  { role: 'assistant', text: assistant1 },
  { role: 'user', text: user2 },
  { role: 'assistant', text: assistant2 },
]

export const EARLIER_MESSAGES = {
  zh: pair(
    '先帮我把导师对第二章的批注整理一下，看看都要改什么。',
    '一共三类意见：\n1. 文献综述只罗列观点，缺少比较，建议按主题归类后写出各家分歧；\n2. 图 2-3 的坐标轴没有单位；\n3. 2.4 节的结论下得太满，需要补一句适用范围。\n第 2、3 条改动很小，我已经在文档里标出位置。',
    '第三章的引用格式也帮我统一成 GB/T 7714。',
    '已经统一好了。另外发现两处问题：一篇期刊论文缺页码，一篇会议论文的年份和参考文献表里对不上（正文 2021，表里 2022），需要你确认一下原文。',
  ),
  en: pair(
    "First, can you sort out my supervisor's comments on chapter 2 and tell me what needs changing?",
    'Three kinds of comments:\n1. The literature review lists views without comparing them; group them by theme and spell out where authors disagree.\n2. Figure 2.3 has no units on its axes.\n3. The conclusion of section 2.4 claims too much; add a sentence on its scope.\nPoints 2 and 3 are small, and I have marked where they go in the document.',
    'Please make the citations in chapter 3 consistent with APA 7 as well.',
    "Done. I also found two problems: one journal article has no page numbers, and a conference paper's year doesn't match the reference list (2021 in the text, 2022 in the list). Please check the original.",
  ),
  de: pair(
    'Kannst du zuerst die Anmerkungen meiner Betreuerin zu Kapitel 2 sortieren und sagen, was ich ändern muss?',
    'Es gibt drei Arten von Anmerkungen:\n1. Der Literaturüberblick zählt nur Positionen auf; ordne sie nach Themen und zeig, wo sich die Autoren widersprechen.\n2. Abbildung 2.3 hat keine Einheiten an den Achsen.\n3. Das Fazit von Abschnitt 2.4 behauptet zu viel; ergänze einen Satz zum Geltungsbereich.\nPunkt 2 und 3 sind klein, ich habe die Stellen im Dokument markiert.',
    'Bring bitte auch die Zitate in Kapitel 3 einheitlich auf APA 7.',
    'Erledigt. Dabei sind mir zwei Dinge aufgefallen: Bei einem Zeitschriftenartikel fehlen die Seitenzahlen, und bei einem Konferenzbeitrag passt das Jahr nicht zum Literaturverzeichnis (2021 im Text, 2022 in der Liste). Bitte prüf das Original.',
  ),
  es: pair(
    'Primero, ¿me ordenas los comentarios de mi tutora sobre el capítulo 2 y me dices qué tengo que cambiar?',
    'Hay tres tipos de comentarios:\n1. El estado de la cuestión solo enumera opiniones; agrúpalas por tema y explica en qué discrepan los autores.\n2. La figura 2.3 no tiene unidades en los ejes.\n3. La conclusión del apartado 2.4 afirma demasiado; añade una frase sobre su alcance.\nLos puntos 2 y 3 son pequeños y ya he marcado dónde van en el documento.',
    'Unifica también las citas del capítulo 3 en formato APA 7.',
    'Hecho. Además he visto dos problemas: a un artículo de revista le faltan las páginas, y el año de una ponencia no coincide con la bibliografía (2021 en el texto, 2022 en la lista). Revisa el original, por favor.',
  ),
  fr: pair(
    "D'abord, tu peux trier les remarques de ma directrice sur le chapitre 2 et me dire ce que je dois changer ?",
    "Il y a trois types de remarques :\n1. L'état de l'art ne fait qu'énumérer des points de vue ; regroupe-les par thème et montre où les auteurs divergent.\n2. La figure 2.3 n'a pas d'unités sur les axes.\n3. La conclusion de la section 2.4 va trop loin ; ajoute une phrase sur sa portée.\nLes points 2 et 3 sont rapides, j'ai marqué les endroits dans le document.",
    'Harmonise aussi les citations du chapitre 3 en APA 7.',
    "C'est fait. J'ai aussi trouvé deux soucis : un article de revue n'a pas de pages, et l'année d'une communication ne correspond pas à la bibliographie (2021 dans le texte, 2022 dans la liste). Vérifie l'original, s'il te plaît.",
  ),
  ja: pair(
    'まず、第2章への指導教員のコメントを整理して、何を直せばいいか教えて。',
    'コメントは3種類です。\n1. 先行研究が見解を並べているだけなので、テーマごとにまとめて、研究者間の違いを書くこと。\n2. 図2-3の軸に単位がない。\n3. 2.4節の結論が言い過ぎなので、適用範囲を一文補うこと。\n2と3は小さな修正なので、文書内に該当箇所の印を付けておきました。',
    '第3章の引用もSIST 02の形式にそろえてください。',
    'そろえました。あわせて2点見つかりました。雑誌論文1本にページ番号がなく、学会発表1本の年が参考文献リストと合っていません（本文は2021年、リストは2022年）。原典を確認してください。',
  ),
  pt: pair(
    'Primeiro, você pode organizar os comentários do meu orientador sobre o capítulo 2 e dizer o que preciso mudar?',
    'São três tipos de comentário:\n1. A revisão de literatura só lista opiniões; agrupe por tema e mostre onde os autores divergem.\n2. A figura 2.3 não tem unidades nos eixos.\n3. A conclusão da seção 2.4 afirma demais; acrescente uma frase sobre o alcance.\nOs itens 2 e 3 são rápidos, e já marquei onde ficam no documento.',
    'Padronize também as citações do capítulo 3 na ABNT.',
    'Pronto. Também achei dois problemas: um artigo de periódico está sem páginas, e o ano de um trabalho de congresso não bate com as referências (2021 no texto, 2022 na lista). Confira o original, por favor.',
  ),
  ru: pair(
    'Сначала разбери замечания научного руководителя ко второй главе и скажи, что нужно исправить.',
    'Замечания трёх видов:\n1. Обзор литературы только перечисляет мнения; сгруппируй их по темам и покажи, в чём авторы расходятся.\n2. На рисунке 2.3 у осей нет единиц.\n3. Вывод раздела 2.4 слишком смелый; добавь фразу о границах применимости.\nПункты 2 и 3 мелкие, я отметил места в документе.',
    'Приведи ещё ссылки в третьей главе к ГОСТ Р 7.0.5.',
    'Готово. Заодно нашёл две проблемы: у одной журнальной статьи нет страниц, а год одного доклада не совпадает со списком литературы (2021 в тексте, 2022 в списке). Проверь, пожалуйста, оригинал.',
  ),
}
