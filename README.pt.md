# Descoberta de tarefas e sugestões (plug-in do DeepSeek Harness)

<p align="center"><strong><em>Save Your Attention</em></strong></p>

[English](README.md) · [中文](README.zh.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [日本語](README.ja.md) · **Português** · [Русский](README.ru.md)

---
<br>

## Um plug-in proativo

Inspirado em um benefício do ChatGPT Plus/Pro: **sugestões personalizadas na página inicial** (Personalized Homepage Suggestions).

O plug-in procura todos os canais dentro do DSH e nesta máquina dos quais consegue tirar informações, lê cada um deles (somente leitura) e fica de olho, para achar o trabalho que você ainda não notou.

Ele vai além das mensagens novas. Algo em uma fonte que não mudou pode passar a importar agora por causa do que você está fazendo. Na revisão diária, a conversa principal repassa anotações, relatórios dos canais e questões em aberto para encontrar coisas que você talvez não conferisse sozinho, mas que podem mudar o que você faz em seguida.

## Como fica na tela

<table><tr><td align="center">

<img src="docs/media/suggestions-new-pt.gif" alt="Página de nova conversa: três sugestões acima do campo de mensagem. Passe o ponteiro ou faça um toque longo para ver detalhes, origem e data da verificação. Clique para preencher o prompt sem enviar; apague o texto para as sugestões voltarem.">

A página inicial mostra até 3 sugestões, começando pelos itens próprios do espaço de trabalho dedicado atual.<br>Itens enviados de outros espaços de trabalho vêm em seguida e, depois, as sugestões globais.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-row-pt.gif" alt="Conversa existente: uma sugestão se expande, seu cartão de detalhes, a dica Dispensar no × e um clique que preenche o prompt">

Em uma conversa já existente, as sugestões ficam logo acima do campo de mensagem.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-quiet-pt.gif" alt="As sugestões se recolhem assim que você começa a digitar ou envia algo, e voltam na página de nova conversa ou em outra conversa">

Assim que você começa a trabalhar, ele sai do caminho.

</td></tr></table>

## Qualquer canal

Um canal pode ser qualquer coisa que esta máquina consiga usar como fonte: um plug-in de e-mail, sua agenda, um armazenamento em nuvem, o GitHub CLI, o Slack, outro servidor MCP… Quando começa, o agente tenta achar os canais sozinho.
Se ele deixou algum de fora, ou se você quer adicionar outro, basta dizer à **Conversa principal** no espaço de trabalho do plug-in (`Descoberta de tarefas e sugestões`) na barra lateral.

<table><tr><td align="center">

<img src="docs/media/channels-pt.png" alt="O painel de canais na página do plug-in: E-mail, Agenda, Docs na nuvem, GitHub, Chat em grupo, Portal do curso e o canal embutido Conversas, um cartão para cada um">

O painel de canais na página do plug-in: um cartão por canal, mostrando como foi a última verificação.<br>Ligue ou desligue, edite ou peça uma verificação na hora.

</td></tr></table>

## Como funciona

```mermaid
flowchart BT
  M--> |elabora| U["💡<br>Sugestões<br>acima do campo de mensagem"]
  CH <--> M(("Conversa principal"))
  subgraph CH["-- Canais --<br>conectores e ferramentas no DSH e nesta máquina"]
    direction TD
    A["📧 Plug-in de e-mail"]
    B["📅 Agenda"]
    C["☁️ Armazenamento em nuvem"]
    D["🐙 GitHub CLI"]
    E["💬 Slack"]
    G["🔌 Outros servidores MCP"]
    F["…e mais"]
  end
```

Um **canal** é um lugar que o plug-in observa por você. Os scripts de verificação rodam em agenda, sem usar nenhum modelo. Quando encontram uma mudança, o agente do canal (em um modelo mais barato) a lê e relata o que importa para a conversa principal. Os canais também verificam suas fontes periodicamente mesmo quando os scripts não encontram nada.

A **conversa principal** junta os canais. Ela acompanha os seus projetos, planos e prazos, escolhe as poucas coisas que mais valem a pena fazer e as coloca acima do campo de mensagem. Dá preferência a coisas em que várias fontes batem, algo está faltando ou um prazo está perto. É uma conversa comum do DSH: abra pela barra lateral e diga coisas como "continue de olho no meu e-mail da escola também" ou "por enquanto, nada de sugestões sobre Casa".

Uma **pista** é um registro curto de uma questão em aberto, por que ela importa e onde procurar. Tanto os canais quanto a conversa principal podem deixar uma. Durante a **revisão diária**, a conversa principal escolhe o que mais importa, pergunta aos canais que têm o material ou lê os originais por conta própria e compara o que encontra. Ela registra uma conclusão para cada pista que resolve. Nem toda resposta justifica uma sugestão.

As sugestões são de dois tipos: **lembretes**, para coisas a fazer ou acompanhar, e **descobertas**, para conclusões verificadas que vale a pena conhecer. A mesma ordenação vale para ambos. Uma descoberta traz **Descoberta** na parte inferior do cartão de detalhes.

Você não precisa configurar os canais sozinho: a conversa principal procura fontes que esta máquina consegue acessar, escreve os scripts de verificação, testa e liga tudo. Há dois canais embutidos: **Conversas**, que procura as suas conversas que ficaram sem terminar, e **Ambiente local**, no qual a conversa principal escreve um script para detectar novas ferramentas e fontes nesta máquina e o acorda apenas quando o script encontra algo novo (os títulos deles na barra lateral são "Canal · Conversations" e "Canal · Local environment"; o prefixo segue o idioma de saída no momento da criação).

<br><br>

---

---

<br>

<table align="center"><tr><td align="center"><strong>Tudo abaixo foi escrito por IA; pessoas podem pular esta parte.</strong></td></tr></table>

## Primeiros passos

Requer o DSH 0.x a partir da versão 0.2.3-alpha.3. Testado somente no Linux.

1. **Instalar**: no DSH, abra o painel **Plug-ins**, clique em **Adicionar plug-in**, escolha **Instale um plugin de terceiros**, digite `https://github.com/FuLuTang/dsh-task-discovery` e clique em **Instalar**.
2. **Escolher dois modelos**: abra a página do plugin (pelo painel **Plug-ins**, ou pelo link **Configurações do plug-in →** na página de nova conversa). Em **Modelos**, escolha um **Modelo para sugestões**, que faz poucas chamadas, então um modelo forte é uma boa escolha, e um **Modelo para verificar canais**, que faz a maioria das chamadas, então um modelo barato e rápido serve.
3. Clique em **Criar conversa principal e começar**. A conversa principal começa a encontrar e configurar os canais logo, sem perguntar. Daí em diante, é só olhar acima do campo de mensagem.

Para mudar qualquer coisa, use a página do plugin, ou simplesmente diga à conversa principal, por exemplo: "junte as duas caixas de e-mail" ou "baixe o limite diário para 100".

## Custo e privacidade

- **Nada roda e nada é gasto** até você clicar em **Criar conversa principal e começar**.
- **Os scripts de verificação não usam modelo.** Ler material, verificar uma fonte novamente e relatar uma visão geral usam o **Modelo para verificar canais**. Um canal pode marcar um relatório como “nada de novo” para guardá-lo na conversa principal sem acordá-la.
- **Limite diário**: por padrão, o plugin dispõe de 300 chamadas ao modelo por dia. Alterar a frequência não muda esse limite. Suas conversas não contam. A configuração inicial, **Verificar agora** e **Verificar agora** ignoram o limite. Veja [frequência de verificação e limite diário](#a-página-do-plugin).
- **As revisões diárias** usam o **Modelo para sugestões**. As revisões e as perguntas aos canais contam para o limite diário de chamadas. Por padrão, há no máximo uma revisão regular por dia. Na frequência **Alta**, pode haver duas, com pelo menos 6 horas de intervalo. As revisões podem ser menos frequentes. Defina **Revisões por dia** como 0 para desativar as revisões regulares, as iniciais e o resumo automático na volta. Os canais continuam fazendo as verificações.
- **Os seus dados ficam nesta máquina**, em `~/.dsh/data/dsh-task-discovery/`. As conversas são guardadas pelo DSH. O plugin não tem servidor próprio. O que a conversa principal e os canais leem (e-mail, documentos e, por padrão, as suas conversas) é enviado ao provedor de modelo que você escolheu. Para manter uma fonte fora disso, desligue o canal dela ou marque o espaço de trabalho como excluído.
- **Alguns ícones de marca são carregados online**: os ícones de marca que o plug-in não inclui (como Outlook, Teams ou Slack) são carregados pelo seu navegador a partir do theSVG pelo jsDelivr, e por isso o jsDelivr pode ver quais nomes de serviços aparecem na sua interface. Desligue "Carregar online os ícones de marca que faltam" na página do plugin para mostrar só quadrados com a inicial, sem pedidos externos.
- **Os seus e-mails continuam como estão**: o assistente e os canais não conseguem enviar, apagar nem mover e-mails, e ler uma mensagem não a marca como lida. Veja [Permissões e privacidade](#permissões-e-privacidade).
- **Só comandos de uma lista permitida**: os comandos de shell nas conversas do plugin, e os comandos que os scripts dos canais executam, só rodam se baterem com a lista de comandos permitidos do plugin. Muitas leituras zeram as contagens de não lidas no servidor. O assistente adiciona regras restritas quando tem certeza de que um comando não altera nada. Você pode ver e remover cada regra. Veja [Permissões e privacidade](#permissões-e-privacidade).
- **A conversa principal age sozinha**: sem perguntar, ela pode criar canais, escrever scripts e permitir que um canal rode comandos. Toda mudança vai para o registro de alterações. Veja [Permissões e privacidade](#permissões-e-privacidade).
- **Pausar a qualquer momento**: desligue **Ativar Descoberta de tarefas e sugestões** nas **Configurações** do plugin.

### Estatísticas anônimas

No painel **Configurações**, use o controle deslizante em **Dados de uso e privacidade** para alternar entre três níveis a qualquer momento. No primeiro uso, o plugin seleciona **Básico** sem perguntar. O padrão é **Desativado** se o sistema usa um fuso horário europeu (incluindo o Reino Unido e a Suíça), se usa UTC e o idioma do sistema é europeu, se `DO_NOT_TRACK=1` está definido ou se a telemetria está desativada no DSH.

- **Desativado**: não envia estatísticas e apaga imediatamente o ID anônimo local e os dados ainda não enviados.
- **Básico**: envia no máximo um resumo anônimo por dia, **sem nenhum texto**. Inclui, por categoria, quantas vezes as sugestões foram exibidas, abertas, fechadas ou receberam 👎, além dos tipos de ferramentas públicas usadas pelos canais, do número de chamadas e da duração delas. O ID anônimo muda automaticamente a cada mês.
- **Partilhar mais**: usa um ID anônimo persistente, apagado assim que você reduz o nível ou desativa o envio. Envia também os títulos e detalhes das sugestões e os nomes dos canais **com os dados sensíveis ocultos**, além do horário e do consumo de cada execução. Primeiro, o plugin substitui na sua máquina URLs, endereços de e-mail, telefones, identificadores de contas, chaves, caminhos, números longos e nomes de usuários e contas locais. Uma vez por dia, o modelo configurado para os canais remove os nomes de pessoas e organizações. Se essa etapa falhar, nenhum texto é enviado naquele dia. Nas configurações, você pode ver uma prévia do tratamento local.

Os dois níveis enviam as estatísticas à região da UE do PostHog. Elas não incluem prompts, textos originais de e-mails, conversas ou relatórios, links, caminhos locais nem endereços IP. O servidor descarta o IP da solicitação sem usá-lo para geolocalização.

## Referência detalhada

### Como funciona em detalhe

- **Configuração inicial**: quando você clica em **Criar conversa principal e começar**, o plugin cria uma conversa chamada **Conversa principal** no próprio espaço de trabalho (os títulos escritos pelo plugin — esta conversa, as conversas dos canais e o nome do espaço de trabalho — ficam no idioma de saída do momento da criação) e a fixa quando ela é criada. Você pode desafixar; o plugin não a fixa de novo. O assistente que trabalha ali organiza o que sugerir. Ele começa a configurar tudo na hora, sem perguntar. Passa pelas fontes de informação sobre o seu trabalho e a sua vida que esta máquina consegue acessar (dando preferência às ferramentas de leitura de mensagens que os agentes já têm, e às CLIs e servidores MCP instalados aqui; e-mail, notificações, repositórios de código, documentos, notas, memória, listas de tarefas e histórico de chat contam). Escreve pequenos scripts de verificação, testa, liga e cria um tipo e uma descrição para cada um dos seus espaços de trabalho. Cada canal ganha uma conversa "Canal · nome" no espaço de trabalho do plugin (em outros idiomas de saída o prefixo muda, por exemplo "Kanal · nome" em alemão), que usa o modelo mais barato para entender o conteúdo e responder às perguntas da conversa principal. Se os canais já existem, por exemplo depois de recriar a conversa principal, ela é informada de quais estão ligados ou desligados e de quem fez a troca, e então verifica os canais em vez de criá-los. Esta primeira rodada usa chamadas ao modelo e não é contida pelo limite diário.
- **Colocando em dia**: uma conversa de canal nova ou recriada começa com uma visão geral da sua fonte. Ela verifica a própria fonte em busca de coisas ainda em aberto ou em andamento que digam respeito a você, e não apenas das mudanças encontradas pelos scripts. Todos os canais ativados, exceto **Ambiente local**, fazem isso quando você cria uma conversa principal ou quando as verificações retomam com pelo menos um dia de atraso em relação à agenda. Quando a rodada termina e os relatórios chegam, a conversa principal os analisa em conjunto em uma revisão inicial. Isso conta para as revisões do dia, mas pode rodar mesmo que você já tenha usado todas, desde que as revisões estejam ativadas e ainda restem chamadas ao modelo.
- **Verificações**: uma rodada é executada logo após a configuração inicial e, depois, os scripts rodam no máximo uma vez por hora por padrão. As mudanças acordam o canal. Todos os canais, exceto os canais embutidos **Conversas** e **Ambiente local**, também verificam por conta própria no máximo uma vez a cada 6 horas por padrão se não tiverem scripts ou se os scripts continuarem sem encontrar nada. Por padrão, no máximo uma vez a cada 3 dias, a conversa principal passa por todos os tipos de fonte que esta máquina consegue acessar para procurar novos canais (e recebe um lembrete para escrever um script para **Ambiente local** se ele estiver ligado sem nenhum). Se a configuração falhar antes da primeira chamada ao modelo, os relatórios não entregues voltam para a fila e o plugin espera 15 minutos antes de tentar novamente de forma automática.
- **Resultados**: quando a conversa de um canal termina um turno, tudo o que ela escreveu nesse turno (sem o raciocínio nem as chamadas de ferramenta), mais o erro se o turno falhou (sem saldo, limite de uso, conexão, recusa…), é passado à conversa principal; um turno sem nada disso é informado como "terminou sem texto". Isso vale também para os turnos que você mesmo inicia na conversa de um canal. Se a conversa principal está ocupada, ela vê o resultado no próximo passo; se está ociosa, é acordada para decidir o que adicionar, atualizar ou remover. Um turno marcado como "nada de novo" continua sendo guardado na conversa principal sem acordá-la. A conversa principal também pode fazer uma pergunta direta a um canal, por exemplo para ler um documento ou conferir um detalhe, e receber a resposta no mesmo turno (se a conversa de um canal foi apagada ou arquivada, uma nova é criada antes). Depois de escrever ou mudar os scripts de um canal, ela roda os scripts uma vez e faz a conversa do canal tratar o que encontraram, testando o canal de ponta a ponta, inclusive durante a configuração inicial; o limite diário e o limite de canais simultâneos continuam valendo. O que ela aprende sobre os seus projetos, planos e prazos, junto com a origem e a data da verificação, vai para as anotações. As anotações podem ser divididas em seções por assunto.
- **As suas conversas**: o canal embutido Conversas olha as conversas que mudaram e ficaram paradas por pelo menos 30 minutos, no máximo a cada 6 horas, a contar do momento em que roda pela primeira vez. (Uma conversa que nunca mais muda nunca é lida.) Ele lê no máximo 20 conversas por rodada e usa apenas as ferramentas do plugin por padrão.
- **Ambiente local**: começa sem script; a conversa principal escreve um (e recebe um lembrete na configuração inicial e nas buscas por novos canais se ele estiver ligado sem nenhum) para perceber novas ferramentas e fontes nesta máquina. Ele não envia visão geral nem verifica por conta própria, e só é acordado quando o script encontra algo novo (sem gastar chamadas fora disso), relatando à conversa principal para que ela decida se cria um canal.
- **Pistas e revisões diárias**: o conjunto guarda até 30 questões em aberto. Cada uma pode incluir uma data antes da qual ainda é cedo demais para verificar. Mesmo sem pistas, a conversa principal revisa suas anotações e os relatórios recentes. Se um canal ficou quieto enquanto outras fontes mostram que você está ativo naquela área, ela pode pedir ao canal que verifique de outra forma. Conclusões verificadas que valem ser compartilhadas viram sugestões; contextos úteis vão para as anotações. Pistas resolvidas ou obsoletas são encerradas com uma conclusão. A conversa principal também procura requisitos que ninguém conferiu com o trabalho entregue. Ela lê os dois e verifica se ficou faltando algo.
- **Lembretes de prazo**: para os prazos que acompanha, o assistente pode criar lembretes únicos usando as tarefas agendadas do próprio DSH. Eles são entregues só na conversa principal e aparecem na lista de tarefas agendadas do DSH, onde você pode ver e apagar. Depois que a conversa principal é arquivada, os lembretes dela deixam de valer.
- **Sem interromper você**: os canais são acordados mesmo enquanto a conversa principal está ocupada ou enquanto você escreve nela. Os resultados entram no próximo passo dela. As mensagens do próprio plugin para a conversa principal (o seu feedback, as revisões, a busca periódica por novos canais) ainda esperam enquanto ela está ocupada ou enquanto você escreveu nela nos últimos 15 minutos. No máximo dois canais rodam ao mesmo tempo, e o limite diário e a proteção contra descontrole continuam valendo.
- **Os seus cliques**: cliques, × e 👎 chegam à conversa principal como feedback, cada um com uma nota: o × quer dizer "pular esta por enquanto", e não necessariamente "não tenho interesse" (você pode querer ver outros itens, ou a informação pode ter mudado); o 👎 quer dizer "sem interesse": você não quer sugestões desse tipo, embora um único sinal não mostre se o problema é o assunto, a fonte, o tipo de tarefa ou o momento, então ele não exclui uma linha inteira de assuntos; um clique só preencheu o prompt. São guardados até 100 feedbacks; os mais antigos são descartados depois disso, e a conversa principal é avisada de quantos foram descartados. Um canal recebe no máximo 50 achados por acordada; o restante espera. A cada três descobertas que você pular seguidas (o 👎 incluído), soma-se um dia entre os dias de revisão, até o intervalo máximo de 4 dias. Isso não afeta uma segunda revisão no mesmo dia. Clicar em uma descoberta elimina essa espera extra. A frequência continua se ajustando automaticamente.
- **O que uma sugestão traz**: o título começa dizendo o que fazer e o que você ganha com isso, deixando a data geralmente para o cartão de detalhes (a menos que faça diferença para decidir, caso em que vai no fim do título). Como os itens ficam visíveis por vários dias, datas dentro de uma semana usam o dia da semana e as mais distantes usam a data do calendário, em vez de palavras como hoje ou amanhã. Uma ou duas frases no cartão explicam por que ela importa agora e qualquer incerteza que possa afetar a sua escolha. O prompt preenchido ao clicar dá ao assistente fontes precisas, caminhos, horários de verificação e limites sobre o que ele pode fazer. Quando falta a explicação ou o prompt, o outro entra no lugar.
- **Lembretes e descobertas**: acompanhar uma tarefa conhecida ou conferir se foi feita no prazo cabe em um lembrete. Uma descoberta é algo que você talvez não pensasse em verificar, mas que, uma vez confirmado, muda o que você faz em seguida. Nenhum lugar fica reservado para descobertas.
- **Listas**: cada lista tem no máximo 6 itens. Um espaço de trabalho pode ser *dedicado* (a própria lista primeiro, depois itens enviados de outros espaços e, por fim, sugestões globais se houver espaço), *geral* (itens enviados de outros espaços e a lista global) ou *excluído* (não mostra nada, e as conversas dele não são lidas). Espaços de trabalho sem classificação contam como gerais. Para algo que importa além do próprio espaço de trabalho (um prazo próximo, por exemplo), o assistente pode enviar um item de um espaço de trabalho para todos os outros, exceto os excluídos: ele aparece depois dos itens do espaço de trabalho atual e antes dos globais, tão claro quanto um item global; clicado em outro lugar, abre uma conversa nova no próprio espaço de trabalho dele com o prompt preenchido e as conversas ligadas no título anexadas como referências; se não foi possível abrir a conversa nova, o item não é marcado como clicado e continua na lista, com um aviso de que não pôde ser aberto. As sugestões não expiram: um item sai quando você clica nele, pressiona × ou 👎, quando o canal dele informa que o assunto foi encerrado (por exemplo, um pull request mesclado), ou quando você ou o assistente o fecham. Um item dispensado nunca volta, mas o assistente pode decidir sugerir o mesmo assunto mais tarde. Nada no código impede isso.

### Quando a conversa principal para de funcionar

O plugin usa uma única conversa principal e nunca cria nem troca para outra por conta própria. Se essa conversa for arquivada, se o espaço de trabalho dela for apagado ou se o registro dela sumir, o plugin **fica pausado**: nenhum script roda, nenhum canal é acordado, as sugestões continuam visíveis e clicáveis, e todos os canais, scripts e dados são mantidos. Se você escrever na conversa de um canal nesse meio-tempo, ela ainda roda e o resultado fica guardado (no máximo 50, os mais antigos são descartados) para depois. Lembretes de prazo criados para uma conversa principal arquivada deixam de valer; apague-os na lista de tarefas agendadas do DSH.

Desarquivar a conversa retoma o plugin. Se não der, clique em **Criar a conversa principal novamente** em **Configurações**. A nova conversa principal assume as conversas de canal existentes, com o histórico delas, recebe os resultados guardados e começa verificando os canais existentes.

### O que você vê

- **Página de nova conversa**: até três linhas sem borda nem fundo; a linha sob o ponteiro ganha um fundo claro. A lista fica centralizada e não ultrapassa a largura do campo de mensagem; a largura é definida pela linha mais longa quando ela aparece pela primeira vez e depois só estreita com a janela, de modo que um item mais longo que chegue depois é cortado com reticências.
- **Conversa existente**: uma linha de até três itens, centralizados quando cabem e distribuídos pela largura quando não cabem. Os itens encolhem quando falta espaço e se expandem sob o ponteiro ou em um toque longo; se não couberem de jeito nenhum, eles se recolhem em um botão com a contagem. Depois que você envia uma mensagem na conversa, a linha fica oculta ali até você trocar de conversa ou recarregar a página.
- **Mostrar e ocultar**: as sugestões são recolhidas e voltam com uma animação curta (cerca de 0,2 s). Na página de nova conversa, o título e o campo de mensagem deslizam em vez de pular. Com "reduzir movimento" ativado no seu sistema, a troca acontece na hora.
- **Ícones**: cada sugestão tem um ícone colorido na frente. O assistente pode usar um emoji (desenhado como um ícone colorido do Twemoji), um nome de ícone comum como calendar ou mail (desenhado em cores quando houver um equivalente) ou `brand:<name>` para o logotipo do serviço de origem (46 disponíveis, como GitHub, Gmail e Notion, nas cores da marca; logotipos quase pretos ou quase brancos usam a cor do texto para continuar visíveis nos dois temas). Os ícones coloridos são buscados no plug-in quando necessários; um ícone de linha aparece até que cheguem.
- **Links** dentro de uma sugestão têm um sublinhado pontilhado e um pequeno ↗ (um pequeno ícone de conversa, para links de conversa). Deixar o ponteiro sobre um link por cerca de 0,3 s mostra uma pequena dica dizendo para onde ele leva ("Ir para github.com", "Abrir conversa “…”"), em vez do cartão de detalhes. Um link de página abre a página; um link de conversa abre aquela conversa (não uma mensagem específica) e avisa se ela não existe mais ou está arquivada. Clicar em qualquer outro ponto da linha preenche o prompt.
- **× e 👎**: o × aparece quando o ponteiro está sobre a linha (sempre, em celulares), com a dica **Dispensar**: agora não, a conversa principal pode trazer de novo. O 👎 na ponta direita da última linha do cartão de detalhes significa **Sem interesse**: cinza até você apontar, depois vermelho com uma dica; em celulares, um toque age na hora, e na primeira vez que um toque longo abre um cartão, o rótulo aparece ao lado dele uma vez. Os dois removem o item; só comunicam coisas diferentes à conversa principal.
- **Cartão de detalhes**: passe o ponteiro brevemente ou faça um toque longo no celular para ver o ícone, o título completo com links e a explicação. Role para ler uma explicação longa. O rodapé mostra o escopo (espaço de trabalho atual, global ou o espaço de trabalho de origem), a origem se houver, a data da verificação e 👎. As descobertas também trazem **Descoberta**. Se um item enviado de outro espaço de trabalho tiver um link para uma conversa no título, o botão **Abrir** do cartão preenche o prompt nessa conversa existente. Clicar no próprio item inicia uma nova conversa no espaço de trabalho de origem do item. Itens globais e enviados de outros espaços de trabalho aparecem mais claros.
- **Selos na barra lateral**: cada linha de espaço de trabalho na barra lateral esquerda mostra quantos itens a lista dele tem (os itens globais não contam; nada aparece para 0, e "99+" para mais de 99). É um número dentro de um círculo tracejado, na cor do texto da linha. Com mouse, ele fica no fim da linha e some quando você passa o mouse, dá foco ou abre o menu. Em celulares, fica visível à esquerda dos botões da linha. Ele é desenhado pela folha de estilo do próprio plugin. A página do DSH não é lida nem alterada.
- **Conexão sugerida**: se, ao longo do tempo, você pede informações da mesma fonte em várias conversas e esta máquina não consegue acessá-la ou a ferramenta atual falha com frequência, o plugin anota apenas o nome da fonte ou da ferramenta que falta, sem guardar suas mensagens. O cartão só aparece no fim da lista global depois que o plugin reúne pedidos suficientes e confirma que há uma ferramenta adequada com login simples. Ele só aparece se houver espaço, sem tirar outras sugestões da lista nem reduzir a largura delas. Aparece no máximo um cartão por vez, com prioridade sobre o convite para dar uma estrela no GitHub. Um clique abre a conversa principal do plugin com uma mensagem pronta para pedir ajuda com a conexão. O plugin não instala nada nem faz login por você. Se você clicar em × ou 👎 ou ignorar o cartão, o plugin normalmente não volta a sugerir essa conexão.
- **Estrela no GitHub**: depois de cerca de três dias, o convite para dar uma estrela ao projeto só aparece entre as sugestões globais se a lista já tiver sugestões e ainda houver espaço. Ele não toma o lugar de nenhuma sugestão. Se você abrir o convite ou clicar em × ou 👎, ele não voltará a aparecer. Sua escolha fica salva apenas neste navegador.
- Nada aparece enquanto o campo de mensagem tem texto ou anexos, ou está em algum estado especial, nem nas conversas de subagentes no painel lateral. Um erro em uma parte (um item, a linha, os selos) afeta só aquela parte.

### A página do plugin

- **Configurações**: o interruptor **Ativar Descoberta de tarefas e sugestões**, os dois modelos, o estado e o botão de criação da conversa principal, a **Frequência de verificação**, o limite diário e os outros valores abaixo, a quantidade de sugestões exibidas, o tamanho da lista, o **Idioma de saída** (que pode ser um dos oito idiomas da interface do DSH — chinês, inglês, alemão, espanhol, francês, japonês, português e russo — ou **Igual à interface**; a página e os botões do próprio plugin seguem o idioma da interface do DSH, nesses mesmos oito idiomas), os **Selos da barra lateral** (ligados por padrão, salvos naquele navegador para todas as abas dele) e a **Visualizar layout** (mostra sugestões de exemplo, incluindo uma descoberta, e selos de exemplo na barra lateral no navegador atual, sem ler nem gravar dados reais). Em telas largas, as configurações aparecem em várias colunas, agrupadas em **Modelos**, **Atividade e frequência** e **Exibição**.
- **Canais**: um cartão por canal, com o interruptor e o botão de excluir. Clique em um cartão para editá-lo, rodar os scripts, **Verificar agora** (acorda o canal na hora, usa chamadas ao modelo e ignora o limite diário; na conversa embutida Conversas, só se houver uma visão geral ou conversas alteradas pendentes), ou **Abrir conversa do canal**. Canais desligados têm borda tracejada e uma etiqueta **Desativado**.
- **Uso**: as chamadas de hoje em relação ao limite, e as chamadas e tokens dos últimos 30 dias.
- **Listas de sugestões** e **Sugestões tratadas**: reordene ou feche os itens atuais. Pesquise os itens clicados, dispensados, marcados como sem interesse e fechados, e limpe-os antes de uma data.
- **Espaços de trabalho**: o tipo e a descrição de cada um.
- **Registro de alterações**: toda mudança em canais, espaços de trabalho e configurações, e se veio da página ou do assistente.
- **Abrir conversa principal** e **Verificar agora** (ignora o limite diário).

**Ligar e desligar canais.** Novos canais começam ligados. Você e o assistente podem trocar o estado. Uma troca que você fez na página aparece como **Manual** no cartão, e o assistente só pode alterar esse interruptor em um turno que você inicia. Um canal desligado mantém as configurações e a conversa, não é acordado e seus scripts não rodam. O assistente ainda o vê, mas não consegue trocar mensagens com ele. Uma mensagem que você escrever na conversa dele é interrompida antes de qualquer chamada ao modelo e simplesmente desaparece, sem aviso.

**Excluir e mesclar canais.** Excluir um canal (na página ou pelo assistente) o interrompe, arquiva a conversa dele e apaga os scripts e a pasta. **Isso não pode ser desfeito.** As sugestões dele continuam, e fica um registro com o id e o nome. Os dois canais embutidos (**Conversas** e **Ambiente local**) não podem ser excluídos, só desligados. O assistente só exclui canais quando você pede. Mediante pedido, ele pode mesclar canais, passando as sugestões restantes e o que elas acompanham para o canal de destino, e mover scripts com seus arquivos e progresso entre canais. Se um canal está bem, mas a conversa dele foi arquivada ou não existe mais, uma nova conversa é criada na próxima vez que o canal for acordado.

**Modelos.** Um canal pode ter um modelo próprio, em vez do padrão. Trocar um modelo na página vale na hora para as conversas já carregadas, e para as outras na próxima vez que forem acordadas. Trocar o modelo dentro da conversa principal ou na conversa de um canal é gravado de volta na página (no caso de um canal, como modelo próprio, para ele deixar de seguir o padrão). O próprio DSH também muda o seu modelo padrão global quando você troca de modelo em uma conversa; o plugin não interfere. Os títulos das conversas são definidos uma vez, no idioma de saída do plugin no momento da criação (em português, são **Conversa principal** e **Canal · <nome>**; em chinês, 主对话 e 渠道 · <nome>; o canal embutido aparece como "Canal · Conversations", já que só o prefixo é traduzido). Renomeá-los não faz mal, porque o plugin acompanha as conversas pelo id.

**Frequência de verificação e limite diário.**

O controle deslizante define a frequência máxima de verificação: **Baixa**, **Média** ou **Alta**. As cinco barras abaixo mostram a frequência real de verificação dos canais. Elas são apenas para leitura. Uma frase explica o motivo.

O plugin leva em conta quando você abre a página ou volta à aba, envia mensagens e reage às sugestões (clique, pular ou 👎), além do volume de novidades. A frequência varia sem ultrapassar o limite nem chegar a zero. Depois de alguns dias de ausência, os canais podem ser verificados só uma vez a cada um ou dois dias. Quando a frequência cai, o plugin agrupa os canais que precisam de verificação e envia os relatórios juntos.

Se você voltar depois de pelo menos 24 horas, a próxima revisão verifica automaticamente o que aconteceu nesse período. Ela mantém as sugestões válidas e encerra as vencidas. Se ainda houver algo a fazer, cria uma nova sugestão.

A tabela mostra a frequência máxima de cada nível, não um cronograma fixo.

| | Baixa | Média (padrão) | Alta |
|---|---|---|---|
| Intervalo dos scripts de verificação | 120 min | 60 min | 30 min |
| Intervalo de nova verificação do canal (também canais sem scripts) | 12 h | 6 h | 3 h |
| Intervalo de verificação das conversas | 12 h | 6 h | 2 h |
| Espera de referência para o feedback | 12 h | 6 h | 2 h |
| Procurar novos canais a cada | 7 dias | 3 dias | 1 dia |
| Revisões por dia | 1 vez | 1 vez | 2 vezes |

Mudar de nível ajusta estes seis valores, sem alterar o **limite diário de chamadas**. Editar os intervalos nas configurações avançadas não muda o nível. Se você usava **Personalizado**, o controle agora mostra **Média** e mantém os valores anteriores.

O controle deslizante foi adaptado de [zanwei/chatgpt-model-selector](https://github.com/zanwei/chatgpt-model-selector) (MIT).

Cada rodada termina todos os scripts antes de acordar os canais. Os canais que a conversa principal quer testar após uma mudança de script vão primeiro, seguidos por aqueles que precisam de uma visão geral e, por último, o restante. Dentro de cada grupo, os canais que esperam há mais tempo vão primeiro, para que se revezem quando as chamadas estiverem curtas. Uma tentativa que falhou após usar chamadas conta como turno. Se os modelos ficarem indisponíveis, os scripts continuam rodando e os achados aguardam o retorno dos modelos.

Ao atingir 75% do limite diário, o plugin pausa as verificações automáticas dos canais sem novidades ou sem scripts e a busca periódica por novos canais.

O limite diário conta as chamadas ao modelo que são de responsabilidade do plugin, uma por resposta do modelo: os turnos de canal iniciados pelo plugin ou pelas perguntas da conversa principal, os turnos da conversa principal sem mensagem sua (resultados, feedback, busca de canais, revisões, configuração inicial), a compactação da conversa principal e as conversas criadas durante esses turnos. Os turnos que você mesmo inicia, na conversa principal ou na conversa de um canal, não contam e não são limitados (o turno posterior da conversa principal que recebe o resultado conta). Quando o limite é atingido, até a meia-noite local nenhum canal é acordado automaticamente, a conversa principal não recebe feedback nem mensagens de busca de canais, nenhuma revisão começa e nada é compactado; os scripts continuam rodando. Os relatórios que chegarem nesse período e acordariam a conversa principal esperam na fila (até 50 relatórios, descartando os mais antigos primeiro) e são entregues quando o limite é reiniciado; um relatório marcado como "nada de novo" continua sendo guardado na conversa principal sem acordá-la. Um turno em andamento não é interrompido, só recebe um pedido uma vez para concluir, então o dia pode terminar um pouco acima do limite. **Verificar agora**, **Verificar agora** e a configuração inicial ignoram o limite. Além disso, uma proteção contra descontrole cancela qualquer turno contado que chegue a 100 chamadas ou 40 minutos (incluindo as conversas criadas); depois que ela é acionada, os resultados também são guardados sem acordar a conversa principal.

**Compactação.** A conversa principal é compactada após 50 minutos ociosa, quando tem pelo menos 8.000 tokens e ocupa pelo menos 40% da janela de contexto do seu modelo (se a janela for desconhecida, decidem as duas primeiras condições); a verificação é periódica e também antes de cada ativação. As conversas de canal usam a compactação automática do DSH, a 25% da janela de contexto.

### Canais e scripts de verificação

Um canal tem um nome, um ícone (o nome de um ícone embutido, um emoji ou `brand:<name>` para o logotipo de um serviço), instruções, uma linha **Como outras conversas o usam** (o que a fonte contém e qual comando ou ferramenta a consulta; todas as outras conversas nesta máquina veem as linhas dos canais ligados, para que uma tarefa ali saiba onde procurar), scripts de verificação opcionais, **Ferramentas permitidas**, **Permitir comandos (shell)**, variáveis de ambiente a passar para os scripts, pastas extras com permissão de escrita e um modelo opcional. O assistente pode consultar quais ferramentas desta máquina um canal poderia usar.

**Ferramentas permitidas** tem três opções:

- **Somente ferramentas do plug-in** (padrão para os canais criados na página e para Conversas): todos os canais podem adicionar pistas e marcar relatórios como “nada de novo”, independentemente da lista permitida. O canal Conversas também recebe ferramentas para ler conversas.
- **Ferramentas do plug-in + ferramentas listadas**, como `read`, `grep`, `web_fetch`. Nomes desconhecidos são ignorados.
- **Sem restrição** (o que o assistente recebe quando cria um canal sem lista): todas as ferramentas que o DSH oferece, muitas vezes mais de 200, todas enviadas em cada chamada ao modelo. Isso custa tokens de entrada a cada acordada.

As ferramentas de shell ficam bloqueadas, a não ser que **Permitir comandos (shell)** esteja ligado; as sessões que um canal cria herdam as mesmas restrições.

Os scripts de verificação são a forma barata de notar mudanças. Um canal comum sem scripts é simplesmente acordado no intervalo de nova verificação. Um script que reporta algo em todas as rodadas acorda o canal a cada rodada e gasta chamadas.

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
- **O que o assistente pode fazer**: shell, ler e gravar arquivos, buscar arquivos, web e todas as ferramentas que o DSH dá a todos os agentes (MCP, e-mail…). Sem perguntar, ele pode criar canais, escrever scripts, permitir que um canal rode comandos, adicionar pastas com permissão de escrita, trocar o estado dos canais e mudar a maioria das configurações. Tudo isso vai para o registro de alterações. Só em um turno que você inicia é que ele pode excluir ou mesclar canais, substituir um interruptor que você definiu manualmente ou mudar o limite diário, as revisões por dia, a proteção contra descontrole, a frequência de verificação ou a chave de depuração.
- **Conversas de canal e scripts**: limitados a escrever na pasta `state/` do canal e nas pastas extras com permissão de escrita (o modo workspace-write do DSH), com a aprovação fixa em `never`, também nos turnos que você inicia ali. Não há chave de acesso total. As ferramentas próprias deles são ferramentas de leitura de arquivos e de web, mais o shell quando permitido. Com **Sem restrição**, eles também recebem as ferramentas que o DSH dá a todos os agentes, que o sandbox de arquivos não restringe. Com os comandos desligados, só as ferramentas de comando e de terminal do próprio DSH são bloqueadas, pelo nome. Com **Sem restrição**, uma ferramenta de comando de outro plugin, com nome diferente, continua funcionando.
- **O sandbox não restringe o acesso à rede.** O que um comando faz do lado de fora é limitado pela lista de comandos permitidos abaixo, e não pelo sandbox.
- **Lista de comandos permitidos.** Um comando de shell na conversa principal ou na conversa de um canal só roda se cada parte dele (separada por `;`, `&&`, `||`, `|` e quebras de linha) bater com uma regra da lista. Cada regra é uma expressão regular aplicada à parte inteira. Construções que não dá para avaliar antes são recusadas: `$(…)`, crases, `eval`, `source`, `sh -c`, here-documents, subshells e redirecionamentos fora da pasta de trabalho. As regras embutidas cobrem só comandos que apenas leem: ferramentas de texto locais, `git` com status/log/diff/show/ls-remote e listagem de branches, `gh` com view/list/search e `gh api` com GET, `bili feed notifications`, com opções globais que não mudam nada na frente (`git -C <dir>`, `--no-pager`, configurações `-c` apenas de exibição; `gh -R/--repo`; `bili --compact/--pretty/--raw`). `git fetch` não vem embutido: não altera nada no remoto, mas grava as referências de rastreamento do seu próprio repositório. Um canal que teve um comando recusado pode pedir à conversa principal no relatório dele. A conversa principal só adiciona uma regra restrita, com o motivo, quando tem certeza de que o comando não altera nenhum estado externo. Caso contrário, diz ao canal o motivo. Conteúdo que é zerado ao ser lido só é acompanhado pelas contagens de não lidas. A página do plugin lista cada regra com a origem (embutida, adicionada pelo assistente, adicionada por você) e o motivo. Você pode adicionar e remover regras, e cada mudança fica no registro de alterações. Os scripts de verificação são programas em node ou Python, ou um único comando permitido. Outros interpretadores (bash, sh, ruby, perl…) são recusados quando o script é escrito, e um script antigo que use algum deles não roda (o erro explica o motivo, e a conversa principal é instruída a reescrevê-lo). Enquanto rodam, os scripts também seguem a mesma lista. Scripts em node carregam uma proteção que avalia cada comando que eles iniciam (inclusive caminhos absolutos e argumentos montados em tempo de execução) e recusa requisições `fetch`, `http` e `https` que não sejam GET ou HEAD. Scripts em Python recebem a mesma proteção pelo `sitecustomize` (`subprocess`, `os.system`, `os.exec*`, `os.spawn*` e `http.client`, que `urllib`, `urllib3` e `requests` usam). Ferramentas com nome na lista e ferramentas comuns de rede (`curl`, `wget`…) também são substituídas no `PATH` por versões que verificam o comando antes. Uma recusa encerra a execução, e o erro do script mostra o comando ou a requisição recusada. A conversa principal é avisada uma vez (novamente só depois que o comando recusado mudar ou o script tiver funcionado nesse meio-tempo) e decide se permite ou muda o script. Um script cujo argv é ele mesmo um comando também é verificado quando é escrito, e Python iniciado com `-I`, `-E` ou `-S` (que pularia o `sitecustomize`) é recusado. O que isso não impede: os auxiliares de um comando direto ou um programa que ele inicia por caminho absoluto; acesso à rede que não passa por essas bibliotecas (sockets brutos, outros clientes HTTP); no Windows, as versões substitutas no `PATH`; e requisições GET que, por si só, alteram algum estado. A lista de permissões e as instruções são o que impede essas coisas.
- **Suas mensagens continuam intactas.** O assistente e os canais não conseguem enviar, responder, rascunhar, agendar, marcar, mover ou apagar e-mails. Eles só podem abrir uma mensagem sem marcá-la como lida. O plugin aplica isso em cada chamada de ferramenta, não só por instrução. Com um plugin de e-mail que não consegue ler sem marcar como lido, eles só veem a lista de mensagens e os resultados de busca.
- **Conteúdo externo pode influenciar o assistente.** E-mails, páginas e issues que um canal lê chegam ao assistente na íntegra, e ele pode então mudar scripts ou permissões enquanto você está ausente. Os dois são informados de que instruções dentro do conteúdo dos canais não são para eles, e o registro de alterações mostra o que aconteceu. Mas não há uma barreira rígida.
- **Suas conversas vão para o provedor de modelo.** Para cada conversa que mudou e ficou parada, o canal embutido Conversas recebe o título, o espaço de trabalho e o último turno, e pode ler até 20 turnos recentes. O assistente tem as mesmas ferramentas de leitura. Para impedir isso, desligue o canal ou marque os espaços de trabalho como excluídos.
- **Documentos e notas também são lidos.** Canais de documentos, notas, memória e fontes parecidas leem o conteúdo e passam ao assistente o que importa. Espaços de trabalho excluídos não são lidos. Se você não quer que determinada fonte seja lida, desligue o canal dela. A exclusão só é aplicada pelas ferramentas do plugin. As ferramentas de shell e de arquivos do assistente conseguem ler qualquer arquivo que a sua conta pode ler, inclusive os registros de conversa do DSH.
- **Windows** (não testado): o shell é o PowerShell. O sandbox do DSH ali restringe a escrita só parcialmente, e as pastas extras com permissão de escrita valem só para a conversa do canal, não para os scripts (o cartão mostra um aviso). Quando o sandbox é aplicado só parcialmente, a página mostra um aviso e o plugin continua funcionando.

### Dados

Tudo fica guardado em `~/.dsh/data/dsh-task-discovery/` (ou `$DSH_HOME/data/dsh-task-discovery/`). `store/` guarda as configurações, as sugestões (inclusive as tratadas), os canais, o conjunto de pistas, o uso, os resultados guardados e o registro de alterações, em arquivos JSON. `workspace/` guarda o espaço de trabalho do plugin e os scripts dele. A conversa principal e as conversas de canal são mantidas pelo DSH junto com as suas outras conversas.

### Pausar e desinstalar

- **Pausar**: desligue **Ativar Descoberta de tarefas e sugestões** em **Configurações**. Nada é verificado, acordado ou mostrado.
- **Parar um canal**: desligue-o no cartão dele.
- **Remover o plugin** no painel **Plug-ins**, ou com `dsh plugin --profile web remove dsh-task-discovery`. Isso também remove seus dois presets de agente ("Task discovery · main agent (plugin internal)" e "Task discovery · channel agent (plugin internal)"), que aparecem na lista de presets do DSH enquanto o plugin está instalado e não são feitos para conversas comuns.

Ficam para trás: a pasta de dados acima e as conversas principal e de canal no espaço de trabalho do plugin. Você pode apagar a pasta à mão e arquivar as conversas.

### Limitações conhecidas

- Itens dispensados podem voltar, e o 👎 só informa ao assistente o seu gosto (o código não bloqueia sugestões parecidas). Os itens também não expiram: se o assistente não fizer uma limpeza, os antigos continuam ocupando espaço.
- Fica a critério do canal marcar um relatório como “nada de novo”. Verificar a fonte ainda consome chamadas ao modelo mesmo quando não há nada a relatar.
- Enquanto a conversa principal não puder ser usada, todos os canais param.
- Uma mensagem que você escrever em um canal desligado desaparece sem aviso.
- Não está confirmado se a recusa do plugin ou a compactação automática do DSH acontece primeiro. No pior caso, um turno recusado dispara uma compactação.
- A conversa de um canal mostra a pasta `state/` do canal como pasta de trabalho.
- Cada canal adiciona uma conversa na barra lateral. As conversas de canais excluídos são arquivadas, não removidas.
- Um canal com **Sem restrição** envia todas as definições de ferramenta a cada acordada. O assistente também tem todas as ferramentas do host. O primeiro turno dele enviou cerca de 60.000 tokens de entrada sem cache em uma máquina. Os turnos seguintes são em grande parte acertos de cache.
- Ocultar a linha depois que você envia uma mensagem só é lembrado enquanto a página está aberta. Não está confirmado se ela continua oculta depois de visitar o painel **Plug-ins**.
- O limite diário não interrompe um turno em andamento.
- O assistente só consegue conferir material que pode ler. Se uma página exige login e o assistente não estiver conectado, ele não consegue verificar essa fonte. Não encontrar nenhum problema não descarta que exista um.
- Os logs de conversa do plugin só crescem, e o registro de alterações é lido por completo na inicialização, o que fica mais lento conforme ele cresce.
- A contagem de chamadas de sessões criadas só foi testada com um DSH simulado.
- As sugestões e a página não foram verificadas em todos os temas e larguras de janela.
- O canal Conversas não vê conversas que não têm pasta de trabalho.
- O idioma de saída **Igual à interface** só segue o do DSH quando um idioma é escolhido explicitamente no DSH. Caso contrário, é inglês. Títulos já escritos não mudam quando o idioma muda depois.
- Leitores de tela não anunciam os selos da barra lateral (eles usam texto alternativo vazio).
- Os selos dependem dos seletores e da estrutura de linhas da barra lateral do DSH (`role="treeitem"`, `data-row-key="workspace:<id>"`, a ordem das partes da linha), onde o DSH não oferece nenhum ponto de extensão. É uma escolha deliberada, e vêm ligados por padrão. Depois de uma atualização do DSH, podem sumir ou aparecer fora do lugar.
- O plugin declara suporte a todas as versões 0.x do DSH a partir da versão 0.2.3-alpha.3.

## Para desenvolvedores

### Instalando pela linha de comando

O plugin é instalado a partir do GitHub; ele não é publicado no npm. Pela linha de comando, informe o perfil com que você roda o DSH (normalmente `web` para o aplicativo web, `desktop` para o aplicativo de desktop). Recomenda-se fixar a tag da versão:

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.5.0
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

Os ícones coloridos são do [Twemoji](https://github.com/jdecked/twemoji) (gráficos licenciados sob [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), por Twitter e Jason Sofonia & Justine De Caires); os ícones de marcas são do [Simple Icons](https://simpleicons.org) (CC0 1.0). Nomes de marcas e logotipos pertencem aos respectivos donos e servem apenas para mostrar de qual serviço vem uma sugestão. Este plugin não é afiliado a essas marcas nem endossado por elas. Veja [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
