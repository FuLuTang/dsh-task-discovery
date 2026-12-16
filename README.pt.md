# Descoberta de tarefas e sugestões (plug-in do DeepSeek Harness)

<p align="center"><strong><em>Save Your Attention</em></strong></p>

[English](README.md) · [中文](README.zh.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [日本語](README.ja.md) · **Português** · [Русский](README.ru.md)

---
<br>

## Um plug-in proativo

Inspirado em um benefício do ChatGPT Plus/Pro: **sugestões personalizadas na página inicial** (Personalized Homepage Suggestions).

O plug-in procura todos os canais dentro do DSH e nesta máquina dos quais consegue tirar informações, lê cada um deles (somente leitura) e fica de olho, para achar o trabalho que você ainda não notou.

Ele não fica só de olho em mudanças — também faz checagens cruzadas para você. Ao ler as suas fontes, se encontrar uma questão que vale conferir e ninguém verificou ainda (por exemplo, um CV ou portfólio que não bate mais com o estado atual de um projeto), ele salva como pista. A cada dia, dentro de um limite, o plug-in abre uma conversa de uso único para ler o material original dos dois lados e comparar; só quando a conclusão se sustenta é que você recebe uma sugestão do tipo **descoberta**.

## Como fica na tela

<table><tr><td align="center">

<img src="docs/media/suggestions-new-pt.gif" alt="Página de nova conversa: três sugestões (slide de orçamento do relatório anual, PR #128 aguarda resposta e uma descoberta de que a API de login foi para v2 enquanto o exemplo do README ainda retorna 401). O mouse passa sobre a descoberta para abrir o cartão de detalhes, clica para preencher o campo sem enviar e apaga o texto para as sugestões voltarem; no toque, segurar abre o cartão.">

Na página inicial: as 3 coisas mais importantes para o espaço de trabalho atual.<br>Quando o espaço tem pouco conteúdo próprio, entram itens globais.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-row-pt.gif" alt="Conversa existente: a linha traz primeiro a descoberta vinda de &quot;Trabalho&quot;, cujo cartão de detalhes mostra os botões &quot;Atualizar o exemplo · em Trabalho&quot; e &quot;Fazer aqui&quot;; clicar no próximo item preenche o prompt e apagar restaura a linha, seguido de um toque longo.">

Em uma conversa já existente, as sugestões ficam logo acima do campo de mensagem.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-quiet-pt.gif" alt="Digitar ou enviar oculta a linha; abrir uma nova conversa exibe a lista até você digitar; voltar para a conversa anterior restaura a linha.">

Assim que você começa a trabalhar, ele sai do caminho.

</td></tr></table>

## Qualquer canal

Um canal pode ser qualquer coisa que esta máquina consiga usar como fonte: um plug-in de e-mail, sua agenda, um armazenamento em nuvem, o GitHub CLI, o WhatsApp, o Gmail, outro servidor MCP… Quando começa, o agente tenta achar os canais sozinho.
Se ele deixou algum de fora, ou se você quer adicionar outro, basta dizer à **Conversa principal** no espaço de trabalho do plug-in (`Descoberta de tarefas e sugestões`) na barra lateral.

<table><tr><td align="center">

<img src="docs/media/channels-pt.png" alt="O painel de canais na página do plug-in: E-mail, Agenda, Docs na nuvem, GitHub, WhatsApp (desativado), Portal do curso (erro de sessão expirada) e o canal embutido Conversations, um cartão para cada um">

O painel de canais na página do plug-in: um cartão por canal, mostrando como foi a última verificação.<br>Ligue ou desligue, edite ou peça uma verificação na hora.

</td></tr></table>

## Como funciona

```mermaid
flowchart BT
  M--> |elabora| U["💡<br>Sugestões<br>acima do campo de mensagem"]
  CH <--> M(("Conversa principal"))
  subgraph CH["-- Canais --<br>DSH e os conectores e ferramentas desta máquina"]
    direction TD
    A["📧 Plug-in de e-mail"]
    B["📅 Agenda"]
    C["☁️ Armazenamento em nuvem"]
    D["🐙 GitHub CLI"]
    E["💬 WhatsApp"]
    G["🔌 Outros servidores MCP"]
    F["…e mais"]
  end
```

Um **canal** é um lugar que o plug-in observa por você. Cada canal tem um script de verificação que roda em agenda, sem usar nenhum modelo. Só quando ele percebe uma mudança é que acorda o agente do canal (em um modelo barato) para ler e informar à conversa principal o que importa. Quando uma rodada não traz nada novo, o canal marca a rodada como "nada de novo": o relatório é guardado sem acordar a conversa principal, o que poupa uma chamada.

A **conversa principal** junta os canais. Ela acompanha os seus projetos, planos e prazos, escolhe as poucas coisas que mais valem a pena fazer e as coloca acima do campo de mensagem. Dá preferência a coisas em que várias fontes batem, algo está faltando ou um prazo está perto. É uma conversa comum do DSH: abra pela barra lateral e diga coisas como "continue de olho no meu e-mail da escola também" ou "por enquanto, nada de sugestões sobre Casa".

As **pistas e as investigações** cuidam de conferências cruzadas mais demoradas. Quando um canal ou a conversa principal encontra algo que vale verificar (por exemplo, uma mudança no código cujo comportamento antigo continua descrito na documentação de outro projeto ou no seu CV), salva uma **pista** no conjunto de pistas. A cada dia, dentro do limite de **Investigações por dia** (uma, por padrão), uma **conversa de investigação** de uso único pega uma pista, lê o material original dos dois lados e compara. Há três desfechos: a conclusão se sustenta e vale mostrar para você, virando uma sugestão do tipo **descoberta**; se sustenta, mas não vale incomodar você, ficando guardada internamente sem sugestão; ou nenhum problema é encontrado e a pista é fechada.

Por isso as sugestões são de dois tipos: **lembretes** (uma lacuna ou um prazo: algo a fazer ou acompanhar) e **descobertas** (conclusões verificadas por uma investigação). Uma descoberta tem um ícone azul e um botão de ação próprio para se destacar dos lembretes; quando há uma descoberta disponível, um dos três espaços acima do campo de mensagem fica reservado para ela.

Você não precisa configurar os canais sozinho: a conversa principal procura fontes que esta máquina consegue acessar, escreve os scripts de verificação, testa e liga tudo. Há um canal embutido, **Conversas**, que procura as suas conversas que ficaram sem terminar (o título dele na barra lateral é "Canal · Conversations"; o prefixo fica no idioma de saída da época em que foi criado).

<br><br>

---

---

<br>

<table align="center"><tr><td align="center"><strong>Tudo abaixo foi escrito por IA; pessoas podem pular esta parte.</strong></td></tr></table>

## Primeiros passos

Requer o DSH `>=0.2.3-alpha.3 <0.3.0` / `>=0.3.0-rc.2 <0.4.0`. Testado somente no Linux.

1. **Instalar**: no DSH, abra o painel **Plug-ins**, clique em **Adicionar plug-in**, escolha **Instale um plugin de terceiros**, digite `https://github.com/FuLuTang/dsh-task-discovery` e clique em **Instalar**.
2. **Escolher dois modelos**: abra a página do plugin (pelo painel **Plug-ins**, ou pelo link **Configurações do plug-in →** na página de nova conversa). Em **Modelos**, escolha um **Modelo para sugestões**, que faz poucas chamadas, então um modelo forte é uma boa escolha, e um **Modelo para verificar canais**, que faz a maioria das chamadas, então um modelo barato e rápido serve.
3. Clique em **Criar conversa principal e começar**. A conversa principal começa a encontrar e configurar os canais logo, sem perguntar. Daí em diante, é só olhar acima do campo de mensagem.

Para mudar qualquer coisa, use a página do plugin, ou simplesmente diga à conversa principal, por exemplo: "junte as duas caixas de e-mail" ou "baixe o limite diário para 100".

## Custo e privacidade

- **Nada roda e nada é gasto** até você clicar em **Criar conversa principal e começar**.
- **Os scripts de verificação não usam modelo.** Um canal só é acordado quando os scripts encontram algo novo. A maioria das chamadas vai para o **Modelo para verificar canais**, por isso um modelo barato resolve. Quando um canal não encontra nada novo, ele marca a rodada como "nada de novo": o relatório é guardado sem acordar a conversa principal, o que poupa uma chamada ali.
- **Há um limite diário**: por padrão, o plugin faz no máximo 300 chamadas ao modelo por dia por conta própria (o nível **Equilibrado**). As suas conversas não contam. A configuração inicial, **Verificar agora** e **Verificar agora** ignoram o limite. Veja [frequência de verificação e limite diário](#a-página-do-plugin).
- **As investigações usam mais chamadas ao modelo**: cada uma abre uma conversa de investigação de uso único no **Modelo para sugestões**, levando cerca de 12 a 55 chamadas (mediana: cerca de 20). Elas entram no limite diário: no máximo 1 por dia por padrão (2 no nível **Ativo**), e nenhuma começa se restarem menos de 60 chamadas naquele dia. Coloque **Investigações por dia** em 0 na página do plugin para desligá-las por completo (o máximo é 2). O que uma investigação lê vai para o provedor de modelo que você escolheu, como tudo o que os canais leem.
- **Os seus dados ficam nesta máquina**, em `~/.dsh/data/dsh-task-discovery/`. As conversas são guardadas pelo DSH. O plugin não tem servidor próprio. O que os canais leem (e-mail, documentos e, por padrão, as suas conversas) é enviado ao provedor de modelo que você escolheu. Para manter uma fonte fora disso, desligue o canal dela ou marque o espaço de trabalho como excluído.
- **Alguns ícones de marca são carregados online**: os ícones de marca que o plug-in não inclui (como Outlook, Teams ou Slack) são carregados pelo seu navegador a partir do theSVG pelo jsDelivr, e por isso o jsDelivr pode ver quais nomes de serviços aparecem na sua interface. Desligue "Carregar online os ícones de marca que faltam" na página do plugin para mostrar só quadrados com a inicial, sem pedidos externos.
- **Os seus e-mails continuam como estão**: o assistente e os canais não conseguem enviar, apagar nem mover e-mails, e ler uma mensagem não a marca como lida. Veja [Permissões e privacidade](#permissões-e-privacidade).
- **Só comandos de uma lista permitida**: os comandos de shell nas conversas do plugin, e os comandos que os scripts dos canais executam, só rodam se baterem com a lista de comandos permitidos do plugin. Muitas leituras zeram as contagens de não lidas no servidor. O assistente adiciona regras restritas quando tem certeza de que um comando não altera nada. Você pode ver e remover cada regra. Veja [Permissões e privacidade](#permissões-e-privacidade).
- **A conversa principal age sozinha**: sem perguntar, ela pode criar canais, escrever scripts e permitir que um canal rode comandos. Toda mudança vai para o registro de alterações. Veja [Permissões e privacidade](#permissões-e-privacidade).
- **Pausar a qualquer momento**: desligue **Ativar Descoberta de tarefas e sugestões** nas **Configurações** do plugin.

## Referência detalhada

### Como funciona em detalhe

- **Configuração inicial**: quando você clica em **Criar conversa principal e começar**, o plugin cria uma conversa chamada **Conversa principal** no próprio espaço de trabalho (os títulos escritos pelo plugin — esta conversa, as conversas dos canais e o nome do espaço de trabalho — ficam no idioma de saída do momento da criação) e a fixa quando ela é criada. Você pode desafixar; o plugin não a fixa de novo. O assistente que trabalha ali organiza o que sugerir. Ele começa a configurar tudo na hora, sem perguntar. Passa pelas fontes de informação sobre o seu trabalho e a sua vida que esta máquina consegue acessar (dando preferência às ferramentas de leitura de mensagens que os agentes já têm, e às CLIs e servidores MCP instalados aqui; e-mail, notificações, repositórios de código, documentos, notas, memória, listas de tarefas e histórico de chat contam). Escreve pequenos scripts de verificação, testa, liga e cria um tipo e uma descrição para cada um dos seus espaços de trabalho. Cada canal ganha uma conversa "Canal · nome" no espaço de trabalho do plugin (em outros idiomas de saída o prefixo muda, por exemplo "Kanal · nome" em alemão), que usa o modelo mais barato para entender o conteúdo e responder às perguntas da conversa principal. Se os canais já existem, por exemplo depois de recriar a conversa principal, ela é informada de quais estão ligados ou desligados e de quem fez a troca, e então verifica os canais em vez de criá-los. Esta primeira rodada usa chamadas ao modelo e não é contida pelo limite diário.
- **Verificações**: os scripts de cada canal rodam a cada hora por padrão, sem chamar nenhum modelo. Só quando um script detecta algo novo é que a conversa do canal é acordada para olhar. Um canal sem scripts é acordado pela primeira vez na primeira rodada depois de criado, e depois a cada 6 horas para procurar por conta própria. Canais cujos scripts não encontraram nada também são acordados a cada 6 horas. Logo depois que a conversa principal termina a configuração inicial, uma rodada roda na hora para que os canais criados comecem a trabalhar de imediato. Ela procura novos canais a cada 3 dias. Se a conversa principal falha antes da primeira chamada ao modelo, o plugin espera 15 minutos antes de tentar de novo por conta própria (o seu próprio clique não é retido), e os relatórios de canal pendentes voltam para a fila, sem se perder.
- **Resultados**: quando a conversa de um canal termina um turno, tudo o que ela escreveu nesse turno (sem o raciocínio nem as chamadas de ferramenta), mais o erro se o turno falhou (sem saldo, limite de uso, conexão, recusa…), é passado à conversa principal; um turno sem nada disso é informado como "terminou sem texto". Isso vale também para os turnos que você mesmo inicia na conversa de um canal. Se a conversa principal está ocupada, ela vê o resultado no próximo passo; se está ociosa, é acordada para decidir o que adicionar, atualizar ou remover. Um turno marcado como "nada de novo" continua sendo guardado na conversa principal sem acordá-la. A conversa principal também pode fazer uma pergunta direta a um canal, por exemplo para ler um documento ou conferir um detalhe, e receber a resposta no mesmo turno (se a conversa de um canal foi apagada ou arquivada, uma nova é criada antes). Depois de escrever ou mudar os scripts de um canal, ela roda os scripts uma vez e faz a conversa do canal tratar o que encontraram, testando o canal de ponta a ponta, inclusive durante a configuração inicial; o limite diário e o limite de canais simultâneos continuam valendo. O que ela aprende sobre os seus projetos, planos e prazos, com a origem e a data da verificação, vai para as anotações. As anotações são organizadas por assunto; uma seção, **Materiais dos projetos**, registra onde estão a documentação, o código, as páginas públicas e as dependências de upstream de cada projeto ativo, com as datas importantes.
- **As suas conversas**: o canal embutido Conversas olha as conversas que mudaram e ficaram paradas por pelo menos 30 minutos, no máximo a cada 6 horas, a contar do momento em que roda pela primeira vez. (Uma conversa que nunca mais muda nunca é lida.) Ele lê no máximo 20 conversas por rodada, e só tem as ferramentas de leitura de conversas do plugin.
- **Pistas e investigações**: os canais leem o que realmente mudou (o diff de um commit, o corpo de um e-mail, o texto recém-adicionado a um documento), não só mudanças de estado; quando uma mudança pode afetar outra fonte, eles registram isso e adicionam uma pista (a pergunta, por que vale conferir e onde está o material dos dois lados) ao conjunto de pistas, que guarda até 30 pistas em aberto. Sempre que **Investigações por dia** tiver cota disponível, houver uma pista aberta, restarem pelo menos 60 chamadas naquele dia e a conversa principal estiver ociosa sem mensagem recente sua, o plugin acorda a conversa principal no máximo uma vez por dia para escolher uma. A investigação roda em uma **conversa de investigação** nova, de uso único, no espaço de trabalho do plugin (título começando com "🔎"), compara o material original dos dois lados e entrega um relatório: se a conclusão se sustenta e vale mostrar a você, a conversa principal cria uma sugestão do tipo **descoberta**; se se sustenta mas não vale incomodar você, fica guardada internamente sem sugestão; se nenhum problema é encontrado, a pista é fechada. Veja [Custo e privacidade](#custo-e-privacidade) para o uso de chamadas e como desligar as investigações; no fim, a conversa é arquivada automaticamente.
- **Lembretes de prazo**: para os prazos que acompanha, o assistente pode criar lembretes únicos usando as tarefas agendadas do próprio DSH. Eles são entregues só na conversa principal e aparecem na lista de tarefas agendadas do DSH, onde você pode ver e apagar. Depois que a conversa principal é arquivada, os lembretes dela deixam de valer.
- **Sem interromper você**: os canais são acordados mesmo enquanto a conversa principal está ocupada ou enquanto você escreve nela. Os resultados entram no próximo passo dela. As mensagens do próprio plugin para a conversa principal (o seu feedback, a busca periódica por novos canais) ainda esperam enquanto ela está ocupada ou enquanto você escreveu nela nos últimos 15 minutos. No máximo dois canais rodam ao mesmo tempo, e o limite diário e a proteção contra descontrole continuam valendo.
- **Os seus cliques**: cliques, × e 👎 chegam à conversa principal como feedback, cada um com uma nota: o × quer dizer "pular esta por enquanto", e não necessariamente "não tenho interesse" (você pode querer ver outros itens, ou a informação pode ter mudado); o 👎 quer dizer "sem interesse": você não quer sugestões desse tipo, embora um único sinal não mostre se o problema é o assunto, a fonte, o tipo de tarefa ou o momento, então ele não exclui uma linha inteira de assuntos; um clique só preencheu o prompt. São guardados até 100 feedbacks; os mais antigos são descartados depois disso, e a conversa principal é avisada de quantos foram descartados. Um canal recebe no máximo 50 achados por acordada; o restante espera. Se você pular (o 👎 incluído) três descobertas seguidas, o intervalo entre investigações automáticas cresce um dia (até no máximo uma a cada 4 dias, sem nunca parar de vez); clicar em uma descoberta volta ao intervalo diário.
- **O que uma sugestão traz**: um título de uma linha; uma explicação para você no cartão de detalhes (o que é, o contexto, o que foi feito, o que será verificado em seguida); e o prompt para o assistente, colado no campo de mensagem só quando você clica. Quando falta a explicação ou o prompt, o outro entra no lugar. Uma descoberta traz também um título curto (para a linha única em conversas existentes) e texto próprio de botão no cartão de detalhes.
- **Lembretes e descobertas**: as sugestões são de dois tipos. Um **lembrete** é algo a fazer ou acompanhar (uma lacuna ou um prazo). Uma **descoberta** é uma conclusão verificada por uma investigação — apontando pontos em que duas fontes discordam ou ficaram defasadas, como requisitos vs. implementação, um CV ou portfólio atrasado em relação ao estado do projeto, mudanças no upstream afetando o seu uso ou uma nova mudança quebrando uma restrição anterior. Uma descoberta tem ícone azul, botão de ação próprio e a etiqueta **Descoberta** no cartão de detalhes. Quando mais de uma sugestão é exibida, um lugar fica reservado para uma descoberta se houver algum candidato disponível (substituindo o último lembrete, se preciso); quando não há descobertas, ou só um item é exibido, os lembretes ocupam todos os lugares.
- **Listas**: cada lista tem no máximo 6 itens. Um espaço de trabalho pode ser *dedicado* (tem a própria lista, depois a lista global), *geral* (só a lista global) ou *excluído* (não mostra nada, e as conversas dele não são lidas). Espaços de trabalho sem classificação contam como gerais. Para algo que importa além do próprio espaço de trabalho (um prazo próximo, por exemplo), o assistente pode enviar um item de um espaço de trabalho para todos os outros, exceto os excluídos: ele aparece depois dos itens do espaço de trabalho atual e antes dos globais, tão claro quanto um item global; clicado em outro lugar, abre uma conversa nova no próprio espaço de trabalho dele com o prompt preenchido e as conversas ligadas no título anexadas como referências (o cartão de detalhes também oferece fazê-lo na conversa atual); se não foi possível abrir a conversa nova, o item não é marcado como clicado e continua na lista, com um aviso de que não pôde ser aberto. As sugestões não expiram: um item sai quando você clica nele, pressiona × ou 👎, quando o canal dele informa que o assunto foi encerrado (por exemplo, um pull request mesclado), ou quando você ou o assistente o fecham. Um item dispensado nunca volta, mas o assistente pode decidir sugerir o mesmo assunto mais tarde. Nada no código impede isso.

### Quando a conversa principal para de funcionar

O plugin usa uma única conversa principal e nunca cria nem troca para outra por conta própria. Se essa conversa for arquivada (o DSH 0.2.3 não tem "excluir conversa"), se o espaço de trabalho dela for apagado ou se o registro dela sumir, o plugin **fica pausado**: nenhum script roda, nenhum canal é acordado, as sugestões continuam visíveis e clicáveis, e todos os canais, scripts e dados são mantidos. Se você escrever na conversa de um canal nesse meio-tempo, ela ainda roda e o resultado fica guardado (no máximo 50, os mais antigos são descartados) para depois. Lembretes de prazo criados para uma conversa principal arquivada deixam de valer; apague-os na lista de tarefas agendadas do DSH.

Desarquivar a conversa retoma o plugin. Se não der, clique em **Criar a conversa principal novamente** em **Configurações**. A nova conversa principal assume as conversas de canal existentes, com o histórico delas, recebe os resultados guardados e começa verificando os canais existentes.

### O que você vê

- **Página de nova conversa**: até três linhas, sem borda nem fundo; a linha sob o ponteiro ganha um fundo claro. A lista é tão larga quanto o campo de mensagem e fica alinhada à borda esquerda dele, de modo que adicionar ou remover itens nunca desloca o layout; títulos longos são cortados com reticências, e o × aparece ao passar o mouse ou no foco do teclado.
- **Conversa existente**: uma linha de até três itens, centralizados quando cabem e espalhados pela largura quando não cabem. Cada um mostra o seu título curto (ou o título cortado) e mantém a largura firme ao passar o ponteiro para nada se mexer debaixo dele. Quando falta espaço, os itens encolhem (o foco do teclado ou um toque longo expande um, e o título completo aparece no cartão de detalhes); em colunas estreitas, a linha mostra no máximo 2 itens e coloca o restante atrás de um botão "+N", ou se dobra em um botão com a contagem se nada couber. Depois que você envia uma mensagem na conversa, a linha fica oculta ali até você trocar de conversa ou recarregar a página.
- **Mostrar e ocultar**: as sugestões são recolhidas e voltam com uma animação curta (cerca de 0,2 s). Na página de nova conversa, o título e o campo de mensagem deslizam em vez de pular. Com "reduzir movimento" ativado no seu sistema, a troca acontece na hora.
- **Ícones**: cada sugestão tem na frente um ícone de linha de uma só cor, na cor do texto (azul para uma descoberta). A conversa principal pode usar um nome de ícone comum, um emoji (convertido em ícone de linha) ou `brand:<name>` para o logotipo do serviço de origem (46 disponíveis, como GitHub, Gmail e Notion, adaptados automaticamente para continuar visíveis nos temas claro e escuro).
- **Links** dentro de uma sugestão têm um sublinhado pontilhado e um pequeno ↗ (um pequeno ícone de conversa, para links de conversa). Deixar o ponteiro sobre um link mostra para onde ele leva ("Ir para github.com", "Abrir conversa …"), a menos que o cartão de detalhes já esteja aberto. Um link de página abre a página; um link de conversa abre aquela conversa (não uma mensagem específica) e avisa se ela não existe mais ou está arquivada. Clicar em qualquer outro ponto da linha preenche o prompt.
- **× e 👎**: o × aparece quando o ponteiro está sobre a linha (sempre, em celulares), com a dica **Dispensar**: agora não, a conversa principal pode trazer de novo. O 👎 na ponta direita da última linha do cartão de detalhes significa **Sem interesse**: cinza até você apontar, depois vermelho com uma dica; em celulares, um toque age na hora, e na primeira vez que um toque longo abre um cartão, o rótulo aparece ao lado dele uma vez. Os dois removem o item; só comunicam coisas diferentes à conversa principal.
- **Cartão de detalhes**: passar o ponteiro brevemente (ou um toque longo em celulares, que não preenche o prompt) abre um cartão flutuante escuro alinhado ao campo de mensagem, sem cobrir a linha nem o ×. Ele repete o título completo quando a linha o encurtou, seguido pela explicação: sem barra de rolagem, uma explicação especialmente longa fica esmaecida no fim e continua rolando pela roda do mouse ou teclado. Abaixo ficam os botões de ação (clicar preenche o prompt sem enviar; itens trazidos de outro espaço de trabalho oferecem tanto resolver naquele espaço quanto fazer na conversa atual). A última linha mostra o tipo (**Descoberta**, para descobertas), a origem, a data da verificação e 👎 à direita; itens de outro espaço de trabalho também trazem a etiqueta **De <espaço>**. Sugestões globais aparecem mais claras que as do espaço de trabalho.
- **Selos na barra lateral**: cada linha de espaço de trabalho na barra lateral esquerda mostra quantos itens a lista dele tem (os itens globais não contam; nada aparece para 0, e "99+" para mais de 99). É um número dentro de um círculo tracejado, na cor do texto da linha. Com mouse, ele fica no fim da linha e some quando você passa o mouse, dá foco ou abre o menu. Em celulares, fica visível à esquerda dos botões da linha. Ele é desenhado pela folha de estilo do próprio plugin. A página do DSH não é lida nem alterada.
- Nada aparece enquanto o campo de mensagem tem texto ou anexos, ou está em algum estado especial, nem nas conversas de subagentes no painel lateral. Um erro em uma parte (um item, a linha, os selos) afeta só aquela parte.

### A página do plugin

- **Configurações**: o interruptor **Ativar Descoberta de tarefas e sugestões**, os dois modelos, o estado e o botão de criação da conversa principal, a **Frequência de verificação**, o limite diário e os outros valores abaixo, a quantidade de sugestões exibidas, o tamanho da lista, o **Idioma de saída** (que pode ser um dos oito idiomas da interface do DSH — chinês, inglês, alemão, espanhol, francês, japonês, português e russo — ou **Igual à interface**; a página e os botões do próprio plugin seguem o idioma da interface do DSH, nesses mesmos oito idiomas), os **Selos da barra lateral** (ligados por padrão, salvos naquele navegador para todas as abas dele) e a **Visualizar layout** (mostra sugestões de exemplo, incluindo uma descoberta, e selos de exemplo na barra lateral no navegador atual, sem ler nem gravar dados reais).
- **Canais**: um cartão por canal, com o interruptor e o botão de excluir. Clique em um cartão para editá-lo, rodar os scripts, **Verificar agora** (acorda o canal na hora, usa chamadas ao modelo e ignora o limite diário; na conversa embutida Conversas, só se alguma conversa tiver mudado), ou **Abrir conversa do canal**. Canais desligados têm borda tracejada e uma etiqueta **Desativado**.
- **Uso**: as chamadas de hoje em relação ao limite, e as chamadas e tokens dos últimos 30 dias.
- **Listas de sugestões** e **Sugestões tratadas**: reordene ou feche os itens atuais. Pesquise os itens clicados, dispensados, marcados como sem interesse e fechados, e limpe-os antes de uma data.
- **Espaços de trabalho**: o tipo e a descrição de cada um.
- **Registro de alterações**: toda mudança em canais, espaços de trabalho e configurações, e se veio da página ou da conversa principal, escrita como uma frase simples (por exemplo, `Seção de notas "Materiais dos projetos" atualizada`).
- **Abrir conversa principal** e **Verificar agora** (ignora o limite diário).

**Ligar e desligar canais.** Novos canais começam ligados. Você e o assistente podem trocar o estado. Uma troca que você fez na página aparece como **Manual** no cartão, e o assistente vê essa marca e é instruído a respeitá-la, embora nada fique travado. Um canal desligado mantém as configurações e a conversa, não é acordado e seus scripts não rodam. O assistente ainda o vê, mas não consegue trocar mensagens com ele. Uma mensagem que você escrever na conversa dele é interrompida antes de qualquer chamada ao modelo e simplesmente desaparece, sem aviso.

**Excluir e mesclar canais.** Excluir um canal (na página ou pelo assistente) o interrompe, arquiva a conversa dele e apaga os scripts e a pasta. **Isso não pode ser desfeito.** As sugestões dele continuam, e fica um registro com o id e o nome. O canal embutido Conversas não pode ser excluído, só desligado. O assistente só exclui canais quando você pede. Mediante pedido, ele pode mesclar canais, passando as sugestões restantes e o que elas acompanham para o canal de destino, e mover scripts com seus arquivos e progresso entre canais. Se um canal está bem, mas a conversa dele foi arquivada ou não existe mais, uma nova conversa é criada na próxima vez que o canal for acordado.

**Modelos.** Um canal pode ter um modelo próprio, em vez do padrão. Trocar um modelo na página vale na hora para as conversas já carregadas, e para as outras na próxima vez que forem acordadas. Trocar o modelo dentro da conversa principal ou na conversa de um canal é gravado de volta na página (no caso de um canal, como modelo próprio, para ele deixar de seguir o padrão). O próprio DSH também muda o seu modelo padrão global quando você troca de modelo em uma conversa; o plugin não interfere. Os títulos das conversas são definidos uma vez, no idioma de saída do plugin no momento da criação (em português, são **Conversa principal** e **Canal · <nome>**; em chinês, 主对话 e 渠道 · <nome>; o canal embutido aparece como "Canal · Conversations", já que só o prefixo é traduzido). Renomeá-los não faz mal, porque o plugin acompanha as conversas pelo id.

**Frequência de verificação e limite diário.**

| | Econômico | Equilibrado (padrão) | Ativo |
|---|---|---|---|
| Intervalo dos scripts de verificação | 120 min | 60 min | 30 min |
| Intervalo de nova verificação do canal (também canais sem scripts) | 12 h | 6 h | 3 h |
| Intervalo de verificação das conversas | 12 h | 6 h | 2 h |
| Limite de espera do feedback | 12 h | 6 h | 2 h |
| Procurar novos canais a cada | 7 dias | 3 dias | 1 dia |
| Limite diário de chamadas | 120 | 300 | 800 |
| Investigações por dia | 1 | 1 | 2 |

Escolher um nível define os sete valores de uma vez. Mudar um deles à mão passa para Personalizado.

O limite diário conta as chamadas ao modelo que são de responsabilidade do plugin, uma por resposta do modelo: os turnos de canal iniciados pelo plugin ou pelas perguntas da conversa principal, os turnos da conversa principal sem mensagem sua (resultados, feedback, busca de canais, investigações, configuração inicial), a compactação da conversa principal e as conversas criadas durante esses turnos (conversas de investigação incluídas). Os turnos que você mesmo inicia, na conversa principal ou na conversa de um canal, não contam e não são limitados (o turno posterior da conversa principal que recebe o resultado conta). Quando o limite é atingido, até a meia-noite local nenhum canal é acordado, a conversa principal não recebe feedback nem mensagens de busca de canais, nenhuma investigação começa e nada é compactado; os scripts continuam rodando. Os relatórios que chegarem nesse período e acordariam a conversa principal esperam na fila para que nenhum se perca, e são entregues quando o limite é reiniciado; um relatório marcado como "nada de novo" continua sendo guardado na conversa principal sem acordá-la. Um turno em andamento não é interrompido, só recebe um pedido uma vez para concluir, então o dia pode terminar um pouco acima do limite. **Verificar agora**, **Verificar agora** e a configuração inicial ignoram o limite. Além disso, uma proteção contra descontrole cancela qualquer turno contado que chegue a 100 chamadas ou 40 minutos (incluindo as conversas criadas); depois que ela é acionada, os resultados também são guardados sem acordar a conversa principal.

**Compactação.** A conversa principal é compactada após 50 minutos ociosa, quando tem pelo menos 8.000 tokens e ocupa pelo menos 40% da janela de contexto do seu modelo (se a janela for desconhecida, decidem as duas primeiras condições); a verificação é periódica e também antes de cada ativação. As conversas de canal usam a compactação automática do DSH, a 25% da janela de contexto.

### Canais e scripts de verificação

Um canal tem um nome, um ícone (o nome de um ícone embutido, um emoji ou `brand:<name>` para o logotipo de um serviço), instruções, uma linha **Como outras conversas o usam** (o que a fonte contém e qual comando ou ferramenta a consulta; todas as outras conversas nesta máquina veem as linhas dos canais ligados, para que uma tarefa ali saiba onde procurar), scripts de verificação opcionais, **Ferramentas permitidas**, **Permitir comandos (shell)**, variáveis de ambiente a passar para os scripts, pastas extras com permissão de escrita e um modelo opcional. O assistente pode consultar quais ferramentas desta máquina um canal poderia usar.

**Ferramentas permitidas** tem três opções:

- **Somente ferramentas do plug-in** (padrão para os canais criados na página e para Conversas): no caso de Conversas, as ferramentas de leitura de conversas; nos outros, nenhuma.
- **Ferramentas do plug-in + ferramentas listadas**, como `read`, `grep`, `web_fetch`. Nomes desconhecidos são ignorados.
- **Sem restrição** (o que o assistente recebe quando cria um canal sem lista): todas as ferramentas que o DSH oferece, muitas vezes mais de 200, todas enviadas em cada chamada ao modelo. Isso custa tokens de entrada a cada acordada.

As ferramentas de shell ficam bloqueadas, a não ser que **Permitir comandos (shell)** esteja ligado; as sessões que um canal cria herdam as mesmas restrições. As duas ferramentas embutidas para adicionar uma pista e marcar "nada de novo" não são limitadas pela lista; todo canal as tem por padrão.

Os scripts de verificação são a forma barata de notar mudanças. Um canal sem scripts é simplesmente acordado no intervalo de nova verificação. Um script que reporta algo em todas as rodadas acorda o canal a cada rodada e gasta chamadas.

<details>
<summary>Escrevendo um script de verificação</summary>

Os scripts ficam na pasta de dados do plugin, em `workspace/channels/<channel id>/scripts/`. Por padrão, `workspace/channels/<channel id>/state/` é o único lugar onde eles podem gravar. Rodam como uma lista de argumentos (argv), sem shell, na pasta do canal, dentro do sandbox do DSH. (Se o sandbox não estiver disponível, canais com scripts não rodam, e a página avisa isso.) `argv[0]` igual a `node` usa o próprio Node do DSH. Tempo limite: 60 s por padrão, no máximo 600 s. Ambiente: `TD_CHANNEL_ID`, `TD_STATE_DIR` e as variáveis que o canal passa. Os tempos são milissegundos desde a época Unix.

Entrada (stdin):

```json
{ "progress": null, "anchors": [{ "externalId": "…", "url": "https://…" }], "now": 1733300000000 }
```

`progress` é o que o script devolveu na última vez (`null` na primeira). `anchors` são os assuntos a que as sugestões atuais deste canal se referem.

Saída no modo json (stdout):

```json
{
  "items": [{ "externalId": "…", "url": "https://…", "time": 1733300000000, "text": "…" }],
  "anchors": { "<externalId>": "open" },
  "progress": {}
}
```

- `items`: achados novos. Vazio ou ausente significa que não há nada novo, e nenhum modelo é chamado. Só `text` é obrigatório.
- `anchors`: `open`, `closed` ou `unknown`. `closed` remove a sugestão sobre aquele assunto.
- `progress`: guardado e devolvido na próxima vez. Omita para manter o valor anterior.

Um código de saída diferente de zero, um tempo limite, mais de 256 KB de saída ou JSON inválido são falhas: o progresso não avança e o contador de falhas do canal sobe.

No modo snapshot, o script imprime qualquer texto. Quando o hash SHA-256 é diferente do da última execução, o texto (até 16 KB) vira um item novo. A primeira execução só registra o hash.

Exemplo (`scripts/node-releases.mjs`, argv `["node", "scripts/node-releases.mjs"]`):

```js
let raw = ''
for await (const chunk of process.stdin) raw += chunk
const { progress } = JSON.parse(raw)

const res = await fetch('https://nodejs.org/dist/index.json')
if (!res.ok) {
  console.error(`HTTP ${res.status}`)
  process.exit(1)
}
const [latest] = await res.json()

// First run: remember the current version without reporting it.
const items = progress?.latest && progress.latest !== latest.version
  ? [{
      externalId: latest.version,
      url: `https://nodejs.org/dist/${latest.version}/`,
      time: Date.parse(latest.date),
      text: `Node.js ${latest.version} was released.`,
    }]
  : []

process.stdout.write(JSON.stringify({ items, progress: { latest: latest.version } }))
```

</details>

### Permissões e privacidade

- **Conversa principal**: sem sandbox extra. Ela mantém o modo de permissão que você der ao DSH. Em turnos sem mensagem sua, a aprovação é definida como `never` antes do primeiro passo. Assim, tudo o que precisar da sua aprovação é recusado. A configuração volta ao normal quando o turno termina, ou quando a sua mensagem entra no turno, e depois de uma queda do DSH, no próximo início.
- **O que o assistente pode fazer**: shell, ler e gravar arquivos, buscar arquivos, web e todas as ferramentas que o DSH dá a todos os agentes (MCP, e-mail…). Sem perguntar, ele pode criar canais, escrever scripts, permitir que um canal rode comandos, adicionar pastas com permissão de escrita, trocar o estado dos canais e mudar a maioria das configurações. Tudo isso vai para o registro de alterações. Ele recebe a instrução de excluir ou mesclar canais só quando você pedir, mas isso é uma instrução, não uma regra rígida. O limite diário, as investigações por dia, a proteção contra descontrole, a frequência de verificação e a chave de depuração só podem ser mudados em turnos que você mesmo inicia.
- **Conversas de canal e scripts**: limitados a escrever na pasta `state/` do canal e nas pastas extras com permissão de escrita (o modo workspace-write do DSH), com a aprovação fixa em `never`, também nos turnos que você inicia ali. Não há chave de acesso total. As ferramentas próprias deles são ferramentas de leitura de arquivos e de web, mais o shell quando permitido. Com **Sem restrição**, eles também recebem as ferramentas que o DSH dá a todos os agentes, que o sandbox de arquivos não restringe. Com os comandos desligados, só as ferramentas de comando e de terminal do próprio DSH são bloqueadas, pelo nome. Com **Sem restrição**, uma ferramenta de comando de outro plugin, com nome diferente, continua funcionando.
- **Conversas de investigação**: conversas de uso único iniciadas pela conversa principal com as ferramentas e permissões dela, mas limitadas a escrever só na pasta criada para a pista dentro de `workspace/investigations/`, com aprovação fixa em `never` e sem ferramentas de gerenciamento do plugin nem de tarefas agendadas (só a ferramenta que entrega o relatório). Uma conversa de investigação tem a própria proteção contra descontrole: o dobro do limite de chamadas de um turno comum (200 chamadas por padrão) ou 20 minutos; só uma roda por vez, e a conversa é arquivada automaticamente no fim. O que ela lê chega ao provedor de modelo que você escolheu, como o que os canais leem.
- **O sandbox não restringe o acesso à rede.** O que um comando faz do lado de fora é limitado pela lista de comandos permitidos abaixo, e não pelo sandbox.
- **Lista de comandos permitidos.** Um comando de shell na conversa principal ou na conversa de um canal só roda se cada parte dele (separada por `;`, `&&`, `||`, `|` e quebras de linha) bater com uma regra da lista. Cada regra é uma expressão regular aplicada à parte inteira. Construções que não dá para avaliar antes são recusadas: `$(…)`, crases, `eval`, `source`, `sh -c`, here-documents, subshells e redirecionamentos fora da pasta de trabalho. As regras embutidas cobrem só comandos que apenas leem: ferramentas de texto locais, `git` com status/log/diff/show/ls-remote e listagem de branches, `gh` com view/list/search e `gh api` com GET, `bili feed notifications`, com opções globais que não mudam nada na frente (`git -C <dir>`, `--no-pager`, configurações `-c` apenas de exibição; `gh -R/--repo`; `bili --compact/--pretty/--raw`). `git fetch` não vem embutido: não altera nada no remoto, mas grava as referências de rastreamento do seu próprio repositório. Um canal que teve um comando recusado pode pedir à conversa principal no relatório dele. A conversa principal só adiciona uma regra restrita, com o motivo, quando tem certeza de que o comando não altera nenhum estado externo. Caso contrário, diz ao canal o motivo. Conteúdo que é zerado ao ser lido só é acompanhado pelas contagens de não lidas. A página do plugin lista cada regra com a origem (embutida, adicionada pelo assistente, adicionada por você) e o motivo. Você pode adicionar e remover regras, e cada mudança fica no registro de alterações. Os scripts de verificação são programas em node ou Python, ou um único comando permitido. Outros interpretadores (bash, sh, ruby, perl…) são recusados quando o script é escrito, e um script antigo que use algum deles não roda (o erro explica o motivo, e a conversa principal é instruída a reescrevê-lo). Enquanto rodam, os scripts também seguem a mesma lista. Scripts em node carregam uma proteção que avalia cada comando que eles iniciam (inclusive caminhos absolutos e argumentos montados em tempo de execução) e recusa requisições `fetch`, `http` e `https` que não sejam GET ou HEAD. Scripts em Python recebem a mesma proteção pelo `sitecustomize` (`subprocess`, `os.system`, `os.exec*`, `os.spawn*` e `http.client`, que `urllib`, `urllib3` e `requests` usam). Ferramentas com nome na lista e ferramentas comuns de rede (`curl`, `wget`…) também são substituídas no `PATH` por versões que verificam o comando antes. Uma recusa encerra a execução, e o erro do script mostra o comando ou a requisição recusada. A conversa principal é avisada uma vez (de novo só depois que o script, o comando ou as regras mudarem) e decide se permite ou muda o script. Um script cujo argv é ele mesmo um comando também é verificado quando é escrito, e os arquivos de script são analisados em busca de chamadas que a lista não permite. O que isso não impede: os auxiliares de um comando direto ou um programa que ele inicia por caminho absoluto; Python iniciado com `-I` ou `-S`; acesso à rede que não passa por essas bibliotecas (sockets brutos, outros clientes HTTP); no Windows, as versões substitutas no `PATH`; e requisições GET que, por si só, alteram algum estado. A lista de permissões e as instruções são o que impede essas coisas.
- **Suas mensagens continuam intactas.** O assistente e os canais não conseguem enviar, responder, rascunhar, agendar, marcar, mover ou apagar e-mails. Eles só podem abrir uma mensagem sem marcá-la como lida. O plugin aplica isso em cada chamada de ferramenta, não só por instrução. Com um plugin de e-mail que não consegue ler sem marcar como lido, eles só veem a lista de mensagens e os resultados de busca.
- **Conteúdo externo pode influenciar o assistente.** E-mails, páginas e issues que um canal lê chegam ao assistente na íntegra, e ele pode então mudar scripts ou permissões enquanto você está ausente. Os dois são informados de que instruções dentro do conteúdo dos canais não são para eles, e o registro de alterações mostra o que aconteceu. Mas não há uma barreira rígida.
- **Suas conversas vão para o provedor de modelo.** Para cada conversa que mudou e ficou parada, o canal embutido Conversas recebe o título, o espaço de trabalho e o último turno, e pode ler até 20 turnos recentes. O assistente tem as mesmas ferramentas de leitura. Para impedir isso, desligue o canal ou marque os espaços de trabalho como excluídos.
- **Documentos e notas também são lidos.** Canais de documentos, notas, memória e fontes parecidas leem o conteúdo e passam ao assistente o que importa. Espaços de trabalho excluídos não são lidos. Se você não quer que determinada fonte seja lida, desligue o canal dela. A exclusão só é aplicada pelas ferramentas do plugin. As ferramentas de shell e de arquivos do assistente conseguem ler qualquer arquivo que a sua conta pode ler, inclusive os registros de conversa do DSH.
- **Windows** (não testado): o shell é o PowerShell. O sandbox do DSH ali restringe a escrita só parcialmente, e as pastas extras com permissão de escrita valem só para a conversa do canal, não para os scripts (o cartão mostra um aviso). Quando o sandbox é aplicado só parcialmente, a página mostra um aviso e o plugin continua funcionando.

### Dados

Tudo fica guardado em `~/.dsh/data/dsh-task-discovery/` (ou `$DSH_HOME/data/dsh-task-discovery/`). `store/` guarda as configurações, as sugestões (inclusive as tratadas), os canais, o conjunto de pistas, o uso, os resultados guardados e o registro de alterações, em arquivos JSON. `workspace/` guarda o espaço de trabalho do plugin, com os scripts e, em `investigations/`, uma pasta de trabalho por investigação. A conversa principal e as conversas de canal são mantidas pelo DSH junto com as suas outras conversas.

### Pausar e desinstalar

- **Pausar**: desligue **Ativar Descoberta de tarefas e sugestões** em **Configurações**. Nada é verificado, acordado ou mostrado.
- **Parar um canal**: desligue-o no cartão dele.
- **Remover o plugin** no painel **Plug-ins**, ou com `dsh plugin --profile web remove dsh-task-discovery`. Isso também remove seus dois presets de agente ("Task discovery · main agent (plugin internal)" e "Task discovery · channel agent (plugin internal)"), que aparecem na lista de presets do DSH enquanto o plugin está instalado e não são feitos para conversas comuns.

Ficam para trás: a pasta de dados acima (incluindo as pastas de trabalho criadas pelas investigações, que não são limpas automaticamente; apague-a à mão, se quiser) e o espaço de trabalho do plugin, com a conversa principal, as conversas de canal e as conversas de investigação arquivadas. Plugins não conseguem apagar conversas no DSH. Você pode arquivá-las.

### Limitações conhecidas

- Itens dispensados podem voltar, e o 👎 só informa ao assistente o seu gosto (o código não bloqueia sugestões parecidas). Os itens também não expiram: se o assistente não fizer uma limpeza, os antigos continuam ocupando espaço.
- Cada turno de canal conta para o limite e acorda uma conversa principal ociosa, a não ser que o canal tenha marcado a rodada como "nada de novo"; marcá-la ou não é decisão do próprio canal.
- Enquanto a conversa principal não puder ser usada, todos os canais param.
- Uma mensagem que você escrever em um canal desligado desaparece sem aviso.
- Não está confirmado se a recusa do plugin ou a compactação automática do DSH acontece primeiro. No pior caso, um turno recusado dispara uma compactação.
- A conversa de um canal mostra a pasta `state/` do canal como pasta de trabalho.
- Cada canal adiciona uma conversa na barra lateral. As conversas de canais excluídos são arquivadas, não removidas.
- Um canal com **Sem restrição** envia todas as definições de ferramenta a cada acordada. O assistente também tem todas as ferramentas do host. O primeiro turno dele enviou cerca de 60.000 tokens de entrada sem cache em uma máquina. Os turnos seguintes são em grande parte acertos de cache.
- Ocultar a linha depois que você envia uma mensagem só é lembrado enquanto a página está aberta. Não está confirmado se ela continua oculta depois de visitar o painel **Plug-ins**.
- O limite diário não interrompe um turno em andamento.
- A conclusão de uma investigação depende de os dois lados poderem ser lidos: uma página que exige login (o LinkedIn, por exemplo) não pode ser lida, então esse lado não pode ser conferido, e "nenhum problema encontrado" não garante que não haja problema.
- Quando uma investigação termina, a conversa de investigação dela é arquivada automaticamente; continua visível no espaço de trabalho do plugin na barra lateral (o título começa com 🔎).
- Os logs de conversa do plugin só crescem, e o registro de alterações é lido por completo na inicialização, o que fica mais lento conforme ele cresce.
- A contagem de chamadas de sessões criadas só foi testada com um DSH simulado.
- As sugestões e a página não foram verificadas em todos os temas e larguras de janela.
- A conversa Conversas não vê conversas que não têm espaço de trabalho.
- O idioma de saída **Igual à interface** só segue o do DSH quando um idioma é escolhido explicitamente no DSH. Caso contrário, é inglês. Títulos já escritos não mudam quando o idioma muda depois.
- Leitores de tela não anunciam os selos da barra lateral (eles usam texto alternativo vazio).
- Os selos dependem dos seletores e da estrutura de linhas da barra lateral do DSH (`role="treeitem"`, `data-row-key="workspace:<id>"`, a ordem das partes da linha), onde o DSH não oferece nenhum ponto de extensão. É uma escolha deliberada, e vêm ligados por padrão. Depois de uma atualização do DSH, podem sumir ou aparecer fora do lugar.
- O DSH 0.2.3 é uma versão alfa. O plugin declara suporte a 0.2.x a partir de 0.2.3-alpha.3 e a 0.3.x a partir de 0.3.0-rc.2.

## Para desenvolvedores

### Instalando pela linha de comando

O plugin é instalado a partir do GitHub; ele não é publicado no npm. Pela linha de comando, informe o perfil com que você roda o DSH (normalmente `web` para o aplicativo web, `desktop` para o aplicativo de desktop). Recomenda-se fixar a tag da versão:

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.3.0
```

Depois, confira no painel **Plug-ins** se ele está ativado. Se o DSH em execução não o reconhecer, reinicie o DSH uma vez. Para desinstalar, veja [Pausar e desinstalar](#pausar-e-desinstalar).

### Build e funcionamento interno

- `npm test` roda os testes (o executor embutido do Node). `npm run build` recria `client.js` a partir de `client/src` e precisa das dependências de desenvolvimento (`npm install`). `npm run icons` regenera o subconjunto de ícones do Lucide.
- Dependências: tudo o que o plugin usa vem com o DSH. Elas são declaradas como peers opcionais. Entre elas, o preset do agente principal usa o plugin de tarefas agendadas do DSH, `@deepseek-ai/dsh-tool-schedule` (vem com o DSH, faz parte do preset padrão), para os lembretes de prazo.
- Nomes internos: o assistente da conversa principal é o *main agent* (agente principal). As ferramentas de canal são `td_channel_*`, e os arquivos dos canais ficam em `workspace/channels/`. O agente principal pergunta a um canal com `td_channel_ask` (a resposta não é repassada de novo), lista as ferramentas utilizáveis com `td_tools_list` e altera configurações com `td_config`.
- As configurações ficam na loja própria do plugin, e não na configuração de plugins do DSH (o arquivo de patch do perfil). Motivo: o agente principal altera as configurações por meio do `td_config`, e cada mudança precisa entrar no registro de alterações do plugin com o nome de quem a fez. A configuração de plugins do DSH não oferece isso.

### Endpoints de depuração

Os dois estão desligados por padrão.

- **`/task-discovery/api/dev/*`** existe somente enquanto a configuração `debug` estiver `true` (defina-a por `PUT /task-discovery/api/config`, ou peça ao agente principal em um turno que você inicia). Caso contrário, esses caminhos respondem 404. Servem para testes, como inserir sugestões de teste. As ações de sessão ali só funcionam nas sessões do próprio plugin.
- **`dev-token`**: um arquivo com esse nome na pasta de dados, contendo pelo menos 32 caracteres, permite que requisições que enviem o mesmo valor no cabeçalho `x-td-dev-token` usem a API do plugin sem fazer login no DSH. Só é aceito a partir do endereço de loopback (127.0.0.1 ou ::1), e só em requisições sem cabeçalhos de encaminhamento de proxy. Uma requisição que traga o token mas venha de outro lugar recebe 403. Apague o arquivo para desligar isso.

## Licença

MIT, veja [LICENSE](LICENSE).

Os ícones embutidos são do [Lucide](https://lucide.dev) 0.468.0, licença ISC (partes vêm do Feather, MIT). O aviso de licença fica preservado em `client.js`. O ícone do plugin e a imagem de visualização são originais.

Os ícones de marcas são do [Simple Icons](https://simpleicons.org) (CC0 1.0). Nomes de marcas e logotipos pertencem aos respectivos donos e servem apenas para mostrar de qual serviço vem uma sugestão. Este plugin não é afiliado a essas marcas nem endossado por elas. Veja [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
