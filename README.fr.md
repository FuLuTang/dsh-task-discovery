# Découverte de tâches & suggestions (plugin pour DeepSeek Harness)

<p align="center"><strong><em>Save Your Attention</em></strong></p>

[English](README.md) · [中文](README.zh.md) · [Deutsch](README.de.md) · [Español](README.es.md) · **Français** · [日本語](README.ja.md) · [Português](README.pt.md) · [Русский](README.ru.md)

---
<br>

## Un plugin proactif

Inspiré d'un avantage de ChatGPT Plus/Pro : les **suggestions personnalisées sur la page d'accueil** (Personalized Homepage Suggestions).

Le plugin repère tous les canaux de DSH et de cette machine dont il peut tirer des informations, les lit (en lecture seule) et reste à l'affût, pour trouver le travail que vous n'avez pas encore remarqué.

Il ne surveille pas que les changements — il effectue aussi des vérifications croisées pour vous. En lisant vos sources, s'il repère une question qui mérite d'être vérifiée et que personne n'a encore examinée (par exemple, un CV ou un portfolio qui ne correspond plus à l'état actuel d'un projet), il l'enregistre comme piste. Chaque jour, dans la limite fixée, le plugin ouvre une conversation à usage unique pour lire les documents d'origine des deux côtés et les comparer ; ce n'est que si la conclusion tient qu'il vous propose une suggestion de type **découverte**.

## À quoi ça ressemble

<table><tr><td align="center">

<img src="docs/media/suggestions-new-fr.gif" alt="Page de nouvelle conversation : trois suggestions (diapo budget du bilan annuel, PR #128 attend ta réponse et une découverte indiquant que l'API de connexion est passée en v2 alors que l'exemple du README renvoie une 401). La souris survole la découverte pour ouvrir sa fiche de détails, clique pour remplir le champ sans envoyer, puis efface le texte pour faire revenir les suggestions ; en tactile, un appui long ouvre la fiche.">

Sur la page d'accueil : les 3 choses les plus importantes pour l'espace de travail en cours.<br>Quand celui-ci en compte peu, les éléments globaux complètent la liste.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-row-fr.gif" alt="Conversation existante : la ligne place en premier la découverte poussée depuis « Travail », dont la fiche de détails affiche deux boutons (« Mettre l'exemple à jour · dans Travail » et « Le faire ici ») ; un clic sur l'élément suivant remplit le champ puis l'effacer restaure la ligne, suivi d'un appui long tactile.">

Dans une conversation existante, les suggestions se trouvent juste au-dessus de la zone de saisie.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-quiet-fr.gif" alt="La ligne se masque dès que vous écrivez ou envoyez ; sur la page de nouvelle conversation la liste apparaît puis se cache à la saisie ; de retour dans la conversation, la ligne revient.">

Dès que vous passez au travail, elles s'effacent.

</td></tr></table>

## N'importe quel canal

Un canal peut être n'importe quel moyen que cette machine utilise pour obtenir des informations : un plugin de messagerie, votre agenda, un espace de stockage en ligne, GitHub CLI, Slack, Jira, WhatsApp, un autre serveur MCP… Au démarrage, l'agent essaie de trouver les canaux tout seul.
S'il en a raté un, ou si vous voulez en ajouter un, dites-le simplement à la **Conversation principale** dans l'espace de travail du plugin (`Découverte de tâches & suggestions`), dans la barre latérale.

<table><tr><td align="center">

<img src="docs/media/channels-fr.png" alt="Le panneau des canaux sur la page du plugin : Mail, Agenda, Docs cloud, GitHub, WhatsApp (désactivé), Moodle (erreur de connexion expirée) et le canal intégré Conversations, une carte pour chacun">

Le panneau des canaux sur la page du plugin : une carte par canal, avec le résultat de sa dernière vérification.<br>Vous pouvez l'activer ou le désactiver, le modifier, ou lui demander de vérifier tout de suite.

</td></tr></table>

## Comment ça marche

```mermaid
flowchart BT
  M--> |déduit| U["💡<br>Suggestions<br>au-dessus de la zone de saisie"]
  CH <--> M(("Conversation principale"))
  subgraph CH["-- Canaux --<br>connecteurs et outils dans DSH et sur cette machine"]
    direction TD
    A["📧 Plugin de messagerie"]
    B["📅 Agenda"]
    C["☁️ Espace de stockage en ligne"]
    D["🐙 GitHub CLI"]
    E["💬 Slack"]
    G["🔌 Autres serveurs MCP"]
    F["…et plus"]
  end
```

Un **canal** est un endroit que le plugin surveille pour vous. Chaque canal a un script de contrôle qui tourne selon un planning, sans aucun modèle ; seulement quand il repère un changement, il réveille l'agent de ce canal (sur un modèle peu coûteux) pour lire le changement et signaler à la conversation principale ce qui compte. Quand un tour n'apporte rien de nouveau, le canal le marque comme « rien de nouveau » : le rapport est enregistré sans réveiller la conversation principale, ce qui économise un appel.

La **conversation principale** relie les canaux entre eux. Elle suit vos projets, vos plans et vos échéances, choisit les quelques choses les plus utiles à faire et les affiche au-dessus de la zone de saisie, en privilégiant celles où plusieurs sources concordent, où il manque quelque chose, ou où une échéance approche. C'est une conversation DSH ordinaire : ouvrez-la depuis la barre latérale et dites-lui par exemple « surveille aussi la boîte mail de mon école » ou « plus de suggestions sur la maison pour l'instant ».

Les **pistes et les enquêtes** prennent en charge les vérifications croisées plus approfondies qui demandent plus de temps. Quand un canal ou la conversation principale repère quelque chose qui mérite d'être vérifié (par exemple, une modification de code dont l'ancien comportement figure encore dans la documentation d'un autre projet ou dans votre CV), il enregistre une **piste** dans le réservoir de pistes. Chaque jour, dans la limite de **Enquêtes par jour** (une par défaut), une **conversation d'enquête** à usage unique prend une piste, lit les documents d'origine des deux côtés et les compare. Il y a trois issues : la conclusion tient et vaut la peine de vous être montrée, elle devient alors une suggestion de type **découverte** ; elle tient mais ne vaut pas de vous déranger, elle est alors conservée en interne sans créer de suggestion ; ou aucun problème n'est trouvé et la piste est fermée.

Les suggestions sont donc de deux types : les **rappels** (un manque ou une échéance : quelque chose à faire ou à suivre) et les **découvertes** (des conclusions vérifiées par une enquête). Une découverte a une icône bleue et son propre bouton d'action afin de se distinguer des rappels ; lorsqu'une découverte est disponible, l'un des trois emplacements au-dessus de la zone de saisie lui est réservé.

Vous n'installez pas les canaux vous-même : la conversation principale cherche les sources accessibles depuis cette machine, écrit les scripts de contrôle, les teste et les active. Un canal intégré, **Conversations**, cherche vos propres conversations non terminées (son titre dans la barre latérale est « Canal · Conversations » ; le préfixe est dans la langue de sortie au moment de sa création).

<br><br>

---

---

<br>

<table align="center"><tr><td align="center"><strong>Tout ce qui suit a été écrit par une IA ; les humains peuvent le sauter.</strong></td></tr></table>


## Pour commencer

Nécessite DSH `>=0.2.3-alpha.3 <0.3.0` / `>=0.3.0-rc.2 <0.4.0`. Testé seulement sous Linux.

1. **Installer** : dans DSH, ouvrez le panneau **Plugins**, cliquez sur **Ajouter un plugin**, choisissez **Installer un plugin tiers**, saisissez `https://github.com/FuLuTang/dsh-task-discovery` et cliquez sur **Installer**.
2. **Choisir deux modèles** : ouvrez la page du plugin (depuis le panneau **Plugins**, ou via le lien **Paramètres du plugin →** sur la page de nouvelle conversation). Sous **Modèles**, choisissez un **Modèle pour les suggestions** (peu d'appels ; un modèle puissant est un bon choix) et un **Modèle pour vérifier les canaux** (la plupart des appels ; un modèle rapide et peu coûteux suffit).
3. Cliquez sur **Créer la conversation principale et démarrer**. La conversation principale commence tout de suite à trouver et à configurer les canaux, sans rien demander. Ensuite, regardez simplement au-dessus de la zone de saisie.

Pour changer un réglage, utilisez la page du plugin, ou dites-le simplement à la conversation principale, par exemple « fusionne les deux canaux mail » ou « baisse la limite quotidienne à 100 ».

## Coût et vie privée

- **Rien ne tourne et rien n'est dépensé** tant que vous ne cliquez pas sur **Créer la conversation principale et démarrer**.
- **Les scripts de contrôle n'utilisent aucun modèle** ; un canal n'est réveillé que si les scripts trouvent quelque chose de nouveau. La plupart des appels vont vers le **Modèle pour vérifier les canaux**, d'où l'intérêt d'un modèle peu coûteux. Quand un canal ne trouve rien de nouveau, il marque le tour comme « rien de nouveau » ; son rapport est enregistré sans réveiller la conversation principale, ce qui y économise un appel.
- **Il y a une limite quotidienne** : par défaut, le plugin fait au maximum 300 appels de modèle par jour de lui-même (le niveau **Équilibré**) ; vos propres discussions ne comptent pas. La première configuration, **Lancer une vérification maintenant** et **Vérifier maintenant** ignorent la limite. Voir [fréquence de vérification et limite quotidienne](#la-page-du-plugin).
- **Les enquêtes utilisent davantage d'appels de modèle** : chacune ouvre une conversation d'enquête à usage unique sur le **Modèle pour les suggestions**, soit environ 12 à 55 appels (médiane : environ 20). Elles comptent dans la limite quotidienne : au plus 1 par jour par défaut (2 au niveau **Actif**), et aucune ne démarre s'il reste moins de 60 appels ce jour-là. Mettez **Enquêtes par jour** à 0 sur la page du plugin pour les désactiver complètement (le maximum est 2). Ce qu'une enquête lit est envoyé au fournisseur de modèle que vous avez choisi, comme tout ce que lisent les canaux.
- **Vos données restent sur cette machine**, dans `~/.dsh/data/dsh-task-discovery/` ; les conversations sont conservées par DSH. Le plugin n'a pas de serveur à lui : ce que les canaux lisent (mails, documents et, par défaut, vos conversations) est envoyé au fournisseur de modèle que vous avez choisi. Pour tenir une source à l'écart, désactivez son canal ou marquez l'espace de travail comme exclu.
- **Certaines icônes de marque se chargent en ligne** : les icônes de marque que le plugin n’inclut pas (comme Outlook, Teams ou Slack) sont chargées par votre navigateur depuis theSVG via jsDelivr ; jsDelivr peut donc voir quels noms de services apparaissent dans votre interface. Désactivez « Charger en ligne les icônes de marque manquantes » sur la page du plugin pour n’afficher que des carrés avec l’initiale, sans aucune requête externe.
- **Vos mails restent intacts** : l'assistant et les canaux ne peuvent ni envoyer, ni supprimer, ni déplacer de mail, et lire un message ne le marque pas comme lu. Voir [Permissions et vie privée](#permissions-et-vie-privée).
- **Des commandes seulement depuis une liste autorisée** : les commandes shell dans les conversations du plugin, et celles que lancent les scripts des canaux, ne tournent que si elles correspondent à la liste d'autorisation du plugin, car beaucoup de lectures effacent les compteurs de non-lus sur le serveur. L'assistant ajoute des règles étroites quand il est sûr qu'une commande ne change rien ; vous pouvez voir et supprimer chaque règle. Voir [Permissions et vie privée](#permissions-et-vie-privée).
- **La conversation principale agit seule** : sans demander, elle peut créer des canaux, écrire des scripts et autoriser un canal à lancer des commandes ; chaque changement est inscrit dans le journal des modifications. Voir [Permissions et vie privée](#permissions-et-vie-privée).
- **Pause à tout moment** : désactivez **Activer Découverte de tâches & suggestions** dans les **Paramètres** du plugin.

## Référence détaillée

### Fonctionnement en détail

- **Première configuration** : quand vous cliquez sur **Créer la conversation principale et démarrer**, le plugin crée une conversation nommée **Conversation principale** dans son propre espace de travail (les titres écrits par le plugin — celui-ci, ceux des canaux et le nom de l'espace de travail — sont dans la langue de sortie au moment de leur création) et l'épingle à sa création (vous pouvez la désépingler ; le plugin ne l'épingle pas de nouveau). L'assistant qui y travaille décide de ce qu'il faut suggérer. Il se configure tout de suite, sans demander : il parcourt les sources d'information sur votre travail et votre vie accessibles depuis cette machine (en privilégiant les outils de lecture de messages que les agents ont déjà, ainsi que les CLI et serveurs MCP installés ici ; les mails, notifications, dépôts de code, documents, notes, mémoire, listes de tâches et historiques de discussion comptent tous), écrit de petits scripts de contrôle pour elles, les teste, les active, et propose un type et une description pour chacun de vos espaces de travail. Chaque canal reçoit une conversation « Canal · nom » (« Kanal · nom » en allemand, et ainsi de suite selon la langue de sortie) dans l'espace de travail du plugin ; elle utilise le modèle le moins cher pour comprendre le contenu et répondre aux questions de la conversation principale. Si des canaux existent déjà, par exemple après avoir recréé la conversation principale, il est informé de ceux qui sont activés ou non, et de qui les a changés, et il les vérifie à la place. Ce premier tour utilise des appels de modèle et n'est pas bloqué par la limite quotidienne.
- **Vérifications** : les scripts de contrôle de chaque canal tournent par défaut toutes les heures, sans appeler de modèle. Ce n'est que lorsqu'un script détecte du nouveau que la conversation du canal est réveillée pour l'examiner. Un canal sans scripts est d'abord réveillé au premier tour après sa création, puis toutes les 6 heures pour chercher par lui-même ; les canaux dont les scripts n'ont rien trouvé sont aussi réveillés toutes les 6 heures. Juste après que la conversation principale a fini sa configuration initiale, un tour a lieu immédiatement pour que les canaux qu'elle a créés commencent à travailler tout de suite. Elle cherche de nouveaux canaux tous les 3 jours. Si la conversation principale échoue avant son premier appel de modèle, le plugin attend 15 minutes avant de réessayer de lui-même (votre propre clic n'est pas retenu), et les rapports de canaux en attente retournent dans la file plutôt que d'être perdus.
- **Résultats** : quand la conversation d'un canal termine un tour, tout ce qu'elle a écrit pendant ce tour (pas son raisonnement ni ses appels d'outils), plus l'erreur si le tour a échoué (solde épuisé, limite de débit, connexion, refus…), est transmis à la conversation principale ; un tour sans rien de tout cela indique qu'il s'est terminé sans texte. Cela inclut les tours que vous lancez vous-même dans la conversation d'un canal. Si la conversation principale est occupée, elle voit le résultat à sa prochaine étape ; si elle est inactive, elle est réveillée pour décider quoi ajouter, mettre à jour ou retirer. Un tour marqué comme « rien de nouveau » reste enregistré dans la conversation principale sans la réveiller. La conversation principale peut aussi poser une question directement à un canal, par exemple pour lire un document ou vérifier un détail, et obtenir la réponse dans le même tour (un canal dont la conversation est absente ou archivée en reçoit d'abord une nouvelle). Après avoir écrit ou modifié les scripts d'un canal, elle les lance une fois et fait traiter leurs trouvailles par la conversation du canal ; le canal est ainsi testé de bout en bout, y compris pendant la première configuration. La limite quotidienne et la limite de canaux actifs en même temps s'appliquent toujours. Ce qu'elle apprend sur vos projets, plans et échéances, avec la source et la date de vérification, va dans ses notes. Les notes sont organisées par sujet ; une section, **Éléments des projets**, indique où se trouvent la documentation, le code, les pages publiques et les dépendances en amont de chaque projet actif, avec les dates clés.
- **Vos conversations** : le canal intégré Conversations regarde les conversations qui ont changé et sont restées calmes pendant au moins 30 minutes, au plus toutes les 6 heures, à partir du moment de son premier lancement (une conversation qui ne change plus jamais n'est jamais lue). Il lit au plus 20 conversations par tour et n'a que les outils de lecture de conversations du plugin.
- **Pistes et enquêtes** : les canaux lisent ce qui a réellement changé (le diff d'un commit, le corps d'un mail, le nouveau texte d'un document), pas seulement les changements d'état ; quand un changement peut toucher une autre source, ils le signalent et ajoutent une piste (la question, pourquoi elle mérite d'être vérifiée et où se trouvent les documents des deux côtés) dans le réservoir de pistes, qui garde jusqu'à 30 pistes ouvertes. Tant que **Enquêtes par jour** a du quota, qu'une piste est ouverte, qu'il reste au moins 60 appels ce jour-là, et que la conversation principale est inactive sans message récent de vous, le plugin réveille la conversation principale au plus une fois par jour pour qu'elle en choisisse une. L'enquête se déroule dans une nouvelle **conversation d'enquête** à usage unique dans l'espace de travail du plugin (titre commençant par « 🔎 »), compare les documents d'origine des deux côtés et remet un rapport : si la conclusion tient et vaut la peine de vous être montrée, la conversation principale crée une suggestion de type **découverte** ; si elle tient mais ne vaut pas de vous déranger, elle est conservée en interne sans suggestion ; si aucun problème n'est trouvé, la piste est fermée. Voir [Coût et vie privée](#coût-et-vie-privée) pour la consommation d'appels et comment désactiver les enquêtes ; la conversation est archivée automatiquement à la fin.
- **Rappels d'échéances** : pour les échéances suivies, l'assistant peut créer des rappels ponctuels avec les tâches planifiées de DSH. Ils ne sont envoyés qu'à la conversation principale et apparaissent dans la liste des tâches planifiées de DSH, où vous pouvez les voir et les supprimer. Une fois la conversation principale archivée, ses rappels ne prennent plus effet.
- **Ne pas vous interrompre** : les canaux sont réveillés même si la conversation principale est occupée ou si vous y écrivez ; leurs résultats sont ajoutés à sa prochaine étape. Les messages du plugin à la conversation principale (vos retours, la recherche périodique de nouveaux canaux) attendent encore tant qu'elle est occupée ou que vous y avez écrit dans les 15 dernières minutes. Deux canaux au maximum tournent en même temps ; la limite quotidienne et le garde-fou contre les emballements s'appliquent comme avant.
- **Vos clics** : les clics, × et 👎 parviennent à la conversation principale sous forme de retours, chacun avec une note : × signifie « écarter celle-ci pour le moment », et non forcément « pas intéressé » (vous voulez peut-être voir d'autres éléments, ou l'information a peut-être changé) ; 👎 signifie « pas intéressé » : vous ne voulez pas de suggestions de ce type, même si un seul signal ne dit pas si c'est le sujet, la source, le type de tâche ou le moment, donc il n'exclut pas toute une direction ; un simple clic a seulement rempli le texte. 100 retours au maximum sont gardés ; au-delà, les plus anciens sont supprimés et la conversation principale est informée du nombre. Un canal reçoit au plus 50 résultats par réveil ; le reste attend. Si vous écartez (👎 compris) trois découvertes de suite, l'intervalle entre les enquêtes automatiques s'allonge d'un jour (jusqu'à une fois tous les 4 jours au plus, sans jamais s'arrêter complètement) ; cliquer sur une découverte le ramène à chaque jour.
- **Ce que contient une suggestion** : un titre sur une ligne ; une explication pour vous dans sa fiche de détails (de quoi il s'agit, le contexte, ce qui a été fait, ce qui sera vérifié ensuite) ; et le prompt pour l'assistant, collé dans la zone de saisie uniquement lorsque vous cliquez. Quand l'explication ou le prompt manque, l'autre le remplace. Une découverte porte aussi un titre court (pour l'affichage sur une ligne dans les conversations existantes) et un texte de bouton propre dans sa fiche de détails.
- **Rappels et découvertes** : les suggestions sont de deux types. Un **rappel** est quelque chose à faire ou à suivre (un manque ou une échéance). Une **découverte** est une conclusion vérifiée par une enquête — elle relève les points où deux sources divergent ou ne se sont pas suivies : par exemple entre exigences et implémentation, un CV ou un portfolio en retard sur l'état du projet, des changements en amont qui affectent votre usage, ou une modification récente qui enfreint une contrainte antérieure. Une découverte a une icône bleue, son propre bouton d'action et le libellé **Découverte** dans sa fiche de détails. Quand plus d'une suggestion est affichée, un emplacement est réservé pour une découverte si un candidat est disponible (en remplaçant le dernier rappel au besoin) ; s'il n'y a aucune découverte ou qu'un seul élément est affiché, les rappels occupent tous les emplacements.
- **Listes** : chaque liste contient au plus 6 éléments. Un espace de travail est *dédié* (sa propre liste d'abord, puis la liste globale), *général* (liste globale seulement) ou *exclu* (rien n'est affiché, et ses conversations ne sont pas lues). Les espaces de travail non classés comptent comme généraux. Pour quelque chose qui compte au-delà de son espace de travail (une échéance proche, par exemple), l'assistant peut pousser un élément d'un espace de travail vers tous les autres sauf les espaces exclus : il se place après les éléments de l'espace de travail courant et avant les éléments globaux, aussi pâle qu'un élément global ; cliqué ailleurs, il ouvre une nouvelle conversation dans son propre espace de travail avec le prompt prérempli et les conversations liées dans son titre jointes en références (sa fiche de détails propose aussi de le faire dans la conversation en cours) ; si la nouvelle conversation n'a pas pu être ouverte, l'élément n'est pas marqué comme cliqué et reste dans la liste, avec une note indiquant qu'il n'a pas pu s'ouvrir. Les suggestions n'expirent pas : un élément disparaît quand vous cliquez dessus, appuyez sur × ou 👎, quand son canal signale que le sujet est clos (par exemple une PR fusionnée), ou quand vous ou l'assistant le fermez. Un élément écarté ne revient jamais, mais l'assistant peut décider de reproposer le même sujet plus tard ; rien dans le code ne l'en empêche.

### Quand la conversation principale ne fonctionne plus

Le plugin utilise une seule conversation principale et n'en crée ni n'en change jamais une de lui-même. Si cette conversation est archivée (DSH 0.2.3 n'a pas de « supprimer la conversation »), si son espace de travail est supprimé ou si son journal a disparu, le plugin se **met en pause** : aucun script ne tourne, aucun canal n'est réveillé, les suggestions restent visibles et cliquables, et tous les canaux, scripts et données sont conservés. Si vous écrivez entre-temps dans la conversation d'un canal, elle tourne quand même et son résultat est stocké (50 au maximum, les plus anciens sont supprimés) pour plus tard. Les rappels d'échéances créés pour une conversation principale archivée ne prennent plus effet ; supprimez-les dans les tâches planifiées de DSH.

Désarchiver la conversation relance le plugin. Sinon, cliquez sur **Recréer la conversation principale** dans les **Paramètres** : la nouvelle conversation principale reprend les conversations de canaux existantes avec leur historique, reçoit les résultats stockés, et commence par vérifier les canaux existants.

### Ce que vous voyez

- **Page de nouvelle conversation** : jusqu'à trois lignes sans bordure ni fond ; la ligne sous le pointeur prend un fond clair. La liste est aussi large que la zone de saisie et alignée sur son bord gauche, de sorte qu'ajouter ou retirer des éléments ne décale jamais l'affichage ; les titres longs sont coupés par des points de suspension, et × apparaît au survol ou au focus clavier.
- **Conversation existante** : une ligne de trois éléments au maximum, centrés s'ils tiennent et répartis sur la largeur sinon. Chacun affiche son titre court (ou le titre coupé) et garde une largeur fixe au survol afin que rien ne bouge sous le pointeur. Quand la place manque, les éléments rétrécissent (le focus clavier ou un appui long en déploie un, et le titre complet se lit dans la fiche de détails) ; sur les colonnes étroites, la ligne affiche au plus 2 éléments et place le reste derrière un bouton « +N », ou se replie en un bouton avec le nombre si rien ne tient. Après l'envoi d'un message dans une conversation, la ligne reste cachée là jusqu'à ce que vous changiez de conversation ou rechargiez la page.
- **Affichage et masquage** : les suggestions se replient et réapparaissent avec une courte animation (environ 0,2 s). Sur la page de nouvelle conversation, le titre et la zone de saisie glissent au lieu de sauter. Avec « réduire les animations (reduce motion) » activé dans votre système, elles changent tout de suite.
- **Icônes** : chaque suggestion a devant elle une icône en trait d'une seule couleur, de la couleur du texte (bleue pour une découverte). La conversation principale peut utiliser un nom d'icône courant, un emoji (converti en icône en trait), ou `brand:<name>` pour le logo du service d'origine (46 disponibles, comme GitHub, Gmail et Notion, adaptés automatiquement pour rester visibles dans les thèmes clair et sombre).
- **Liens** dans une suggestion : soulignés en pointillés avec une petite ↗ (une petite icône de conversation pour les liens vers des conversations). Laisser le pointeur sur un lien affiche où il mène (« Aller sur github.com », « Ouvrir la conversation “…” »), sauf si la fiche de détails est déjà ouverte. Un lien web ouvre la page ; un lien de conversation ouvre cette conversation (pas un message précis) et vous signale si elle n'existe plus ou est archivée. Cliquer ailleurs sur la ligne remplit le texte.
- **× et 👎** : × apparaît quand le pointeur est sur la ligne (toujours sur téléphone), avec la bulle **Ignorer** : pas maintenant, la conversation principale pourra la reproposer. Le 👎 à l'extrémité droite de la dernière ligne de la fiche de détails signifie **Pas intéressé** : gris jusqu'au survol, puis rouge avec une bulle ; sur téléphone, un appui agit tout de suite, et la première fois qu'un appui long ouvre une fiche, le libellé s'affiche une fois à côté. Les deux retirent l'élément ; elles transmettent simplement des messages différents à la conversation principale.
- **Fiche de détails** : un bref survol (ou un appui long sur téléphone, qui ne remplit pas le texte) ouvre une fiche flottante sombre alignée sur la zone de saisie, sans couvrir la ligne ni son ×. Elle répète le titre complet quand la ligne l'a raccourci, suivi de l'explication : sans barre de défilement, une explication particulièrement longue s'estompe en bas et reste défilable à la molette ou au clavier. Dessous se trouvent les boutons d'action (un clic remplit le texte sans envoyer ; les éléments poussés depuis un autre espace de travail proposent à la fois de les traiter dans cet espace et dans la conversation en cours). La dernière ligne indique le type (**Découverte** pour une découverte), la source, la date de vérification et 👎 à droite ; les éléments venant d'un autre espace de travail portent en plus l'étiquette **De <espace>**. Les éléments globaux paraissent plus pâles que ceux d'un espace de travail.
- **Pastilles dans la barre latérale** : chaque ligne d'espace de travail de la barre latérale gauche affiche le nombre d'éléments de sa propre liste (les éléments globaux ne sont pas comptés ; rien pour 0, « 99+ » au-delà de 99). Le nombre est dans un cercle en pointillés, de la couleur du texte de la ligne. Avec la souris, il se trouve à la fin de la ligne et disparaît au survol, au focus ou quand un menu est ouvert ; sur téléphone, il reste visible à gauche des boutons de la ligne. Il est dessiné par la feuille de style du plugin ; la page de DSH n'est ni lue ni modifiée.
- Rien ne s'affiche quand la zone de saisie contient du texte ou des pièces jointes, ou se trouve dans un état particulier, ni dans les conversations de sous-agents du panneau latéral. Une erreur dans une partie (un élément, la ligne, les pastilles) n'affecte que cette partie.

### La page du plugin

- **Paramètres** : l'interrupteur **Activer Découverte de tâches & suggestions**, les deux modèles, l'état de la conversation principale et son bouton de création, **Fréquence de vérification**, la limite quotidienne et les autres valeurs ci-dessous, le nombre de suggestions affichées, la taille des listes, la **Langue de sortie** (l'une des huit langues de l'interface de DSH — chinois, anglais, allemand, espagnol, français, japonais, portugais ou russe — ou **Identique à l’interface** ; la page du plugin et ses boutons suivent la langue de l'interface de DSH, parmi ces mêmes huit langues), **Badges de la barre latérale** (activés par défaut, enregistrés dans ce navigateur pour tous ses onglets) et **Aperçu de la mise en page** (affiche des exemples de suggestions, dont une découverte, et des badges d'exemple dans la barre latérale du navigateur actuel, sans lire ni écrire de données réelles).
- **Canaux** : une carte par canal, avec son interrupteur et son bouton de suppression. Cliquez sur une carte pour la modifier, lancer ses scripts, **Vérifier maintenant** (réveille le canal tout de suite, utilise des appels de modèle et ignore la limite quotidienne ; pour Conversations, seulement si une conversation a changé) ou **Ouvrir la conversation du canal**. Les canaux désactivés ont une bordure en pointillés et une étiquette **Désactivé**.
- **Utilisation** : les appels du jour par rapport à la limite, et les appels et tokens des 30 derniers jours.
- **Listes de suggestions** et **Suggestions traitées** : réordonner ou fermer les éléments en cours ; chercher parmi les suggestions cliquées, passées, marquées pas intéressé et closes, et les effacer avant une date.
- **Espaces de travail** : type et description de chaque espace de travail.
- **Journal des modifications** : chaque changement des canaux, des espaces de travail et des paramètres, et s'il vient de la page ou de la conversation principale, chacun formulé en une phrase simple (par exemple, `Section de notes « Éléments des projets » mise à jour`).
- **Ouvrir la conversation principale** et **Lancer une vérification maintenant** (ignore la limite quotidienne).

**Activer et désactiver les canaux.** Les nouveaux canaux démarrent activés. Vous et l'assistant pouvez tous deux les changer ; un changement fait sur la page affiche **Manuel** sur la carte, et l'assistant voit cette marque et doit la respecter, sans qu'elle soit verrouillée. Un canal désactivé garde ses réglages et sa conversation ; il n'est pas réveillé et ses scripts ne tournent pas. L'assistant le voit toujours, mais ne peut pas échanger de messages avec lui. Un message que vous écrivez dans sa conversation est arrêté avant tout appel de modèle et disparaît simplement, sans avertissement.

**Supprimer et fusionner les canaux.** Supprimer un canal (sur la page ou par l'assistant) l'arrête, archive sa conversation, et supprime ses scripts et son dossier. **Cette action est irréversible.** Ses suggestions restent, et une trace avec son identifiant et son nom subsiste. Le canal intégré Conversations ne peut pas être supprimé, seulement désactivé. L'assistant ne supprime des canaux que si vous le demandez ; sur demande, il peut fusionner des canaux, en transférant les suggestions restantes et ce qu'elles suivent vers le canal cible, et déplacer des scripts avec leurs fichiers et leur progression d'un canal à l'autre. Si un canal va bien mais que sa conversation a été archivée ou a disparu, une nouvelle conversation est créée à sa prochaine échéance.

**Modèles.** Un canal peut avoir son propre modèle au lieu du modèle par défaut. Changer un modèle sur la page bascule tout de suite les conversations chargées, et les autres à leur prochain réveil. Changer le modèle dans la conversation principale ou dans celle d'un canal est reporté sur la page (pour un canal, comme son propre modèle, pour qu'il cesse de suivre le défaut). DSH lui-même change aussi votre modèle par défaut global quand vous changez de modèle dans une conversation ; le plugin n'interfère pas. Les titres de conversation sont fixés une seule fois, dans la langue de sortie du plugin au moment de la création (en français : **Conversation principale** et « Canal · <nom> » ; en chinois : 主对话 et 渠道 · <name> ; en allemand : Kanal · …) ; les renommer est sans conséquence, car le plugin suit les conversations par identifiant.

**Fréquence de vérification et limite quotidienne.**

| | Économe | Équilibré (par défaut) | Actif |
|---|---|---|---|
| Intervalle des scripts de contrôle | 120 min | 60 min | 30 min |
| Intervalle de revérification des canaux (aussi pour les canaux sans scripts) | 12 h | 6 h | 3 h |
| Intervalle de vérification des conversations | 12 h | 6 h | 2 h |
| Délai maximal d'attente des retours | 12 h | 6 h | 2 h |
| Recherche de nouveaux canaux tous les | 7 jours | 3 jours | 1 jour |
| Limite d'appels quotidienne | 120 | 300 | 800 |
| Enquêtes par jour | 1 | 1 | 2 |

Choisir un niveau règle les sept valeurs ; modifier une seule à la main passe en Personnalisé.

La limite quotidienne compte les appels de modèle dont le plugin est responsable, un par réponse de modèle : tours de canaux lancés par le plugin ou par les questions de la conversation principale, tours de la conversation principale sans message de vous (résultats, retours, recherche de canaux, enquêtes, première configuration), compactage de la conversation principale, et conversations lancées pendant ces tours (conversations d'enquête comprises). Les tours que vous lancez vous-même, dans la conversation principale ou dans celle d'un canal, ne sont ni comptés ni limités (le tour ultérieur de la conversation principale qui reçoit le résultat, lui, est compté). Quand la limite est atteinte, aucun canal n'est réveillé jusqu'à minuit heure locale, la conversation principale ne reçoit ni retours ni messages de recherche de canaux, aucune enquête ne démarre et rien n'est compacté ; les scripts continuent de tourner. Les rapports qui arrivent alors et réveilleraient la conversation principale attendent dans la file pour qu'aucun ne soit perdu, et sont remis une fois la limite réinitialisée ; un rapport marqué comme « rien de nouveau » reste enregistré dans la conversation principale sans la réveiller. Un tour en cours n'est pas arrêté, seulement invité une fois à conclure, donc une journée peut se terminer légèrement au-dessus de la limite. **Lancer une vérification maintenant**, **Vérifier maintenant** et la première configuration ignorent la limite. Par ailleurs, un garde-fou contre les emballements annule tout tour compté à 100 appels ou 40 minutes (conversations lancées comprises) ; après son déclenchement, les résultats sont aussi enregistrés sans réveiller la conversation principale.

**Compactage.** La conversation principale est compactée après 50 minutes d'inactivité quand elle contient au moins 8 000 tokens et occupe au moins 40 % de la fenêtre de contexte de son modèle (si la fenêtre est inconnue, les deux premières conditions décident) ; la vérification a lieu régulièrement et avant chaque réveil. Les conversations de canaux utilisent le compactage automatique de DSH à 25 % de la fenêtre de contexte.

### Canaux et scripts de contrôle

Un canal a un nom, une icône (un nom d'icône intégré, un emoji, ou `brand:<name>` pour le logo d'un service), des instructions, une ligne **Comment les autres conversations l’utilisent** (ce que contient la source et quelle commande ou quel outil permet d'y accéder ; chaque autre conversation sur cette machine voit les lignes des canaux activés, afin qu'une tâche sache où chercher), des scripts de contrôle facultatifs, **Outils autorisés**, **Autoriser les commandes (shell)**, des variables d'environnement à transmettre aux scripts, des dossiers supplémentaires accessibles en écriture et un modèle facultatif. L'assistant peut consulter les outils de cette machine qu'un canal pourrait utiliser.

**Outils autorisés** a trois réglages :

- **Outils du plugin uniquement** (par défaut pour les canaux créés sur la page et pour Conversations) : pour Conversations, les outils de lecture des conversations ; pour les autres, aucun.
- **Outils du plugin + outils listés**, comme `read`, `grep`, `web_fetch` ; les noms inconnus sont ignorés.
- **Sans restriction** (ce que l'assistant obtient quand il crée un canal sans liste) : tous les outils que DSH propose, souvent plus de 200, envoyés à chaque appel de modèle, ce qui coûte des tokens d'entrée à chaque réveil.

Les outils shell restent bloqués tant que **Autoriser les commandes (shell)** n'est pas activé ; les sessions lancées par un canal ont les mêmes restrictions. Les deux outils intégrés pour ajouter une piste et marquer « rien de nouveau » ne sont pas limités par la liste ; chaque canal les a par défaut.

Les scripts de contrôle sont le moyen économique de repérer les changements. Un canal sans scripts est simplement réveillé à l'intervalle de revérification ; un script qui signale quelque chose à chaque exécution réveille le canal à chaque tour et consomme des appels.

<details>
<summary>Écrire un script de contrôle</summary>

Les scripts se trouvent dans le dossier de données du plugin, sous `workspace/channels/<channel id>/scripts/` ; `workspace/channels/<channel id>/state/` est le seul endroit où ils peuvent écrire par défaut. Ils s'exécutent comme un tableau d'arguments (argv), sans shell, dans le dossier du canal, à l'intérieur du bac à sable de DSH (si le bac à sable est indisponible, les canaux avec scripts ne tournent pas et la page le signale). `argv[0]` valant `node` désigne le Node de DSH lui-même. Délai : 60 s par défaut, 600 s au maximum. Environnement : `TD_CHANNEL_ID`, `TD_STATE_DIR` et les variables transmises par le canal. Les heures sont en millisecondes depuis l'époque Unix.

Entrée (stdin) :

```json
{ "progress": null, "anchors": [{ "externalId": "…", "url": "https://…" }], "now": 1733300000000 }
```

`progress` est ce que le script a renvoyé la fois précédente (`null` la première fois) ; `anchors` sont les sujets auxquels renvoient les suggestions actuelles du canal.

Sortie en mode json (stdout) :

```json
{
  "items": [{ "externalId": "…", "url": "https://…", "time": 1733300000000, "text": "…" }],
  "anchors": { "<externalId>": "open" },
  "progress": {}
}
```

- `items` : nouvelles trouvailles ; vide ou absent signifie rien de nouveau, et aucun modèle n'est appelé. Seul `text` est obligatoire.
- `anchors` : `open`, `closed` ou `unknown` ; `closed` retire la suggestion qui s'y rapporte.
- `progress` : stocké et renvoyé la fois suivante ; omettez-le pour garder l'ancienne valeur.

Un code de sortie non nul, un délai dépassé, plus de 256 Ko de sortie ou un JSON invalide est un échec : la progression n'avance pas et le compteur d'échecs du canal augmente.

En mode snapshot, le script affiche du texte libre ; quand son empreinte SHA-256 diffère de celle de la dernière exécution, le texte (jusqu'à 16 Ko) devient un nouvel élément. La première exécution enregistre seulement l'empreinte.

Exemple (`scripts/node-releases.mjs`, argv `["node", "scripts/node-releases.mjs"]`) :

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

### Permissions et vie privée

- **Conversation principale** : pas de bac à sable supplémentaire ; elle garde le mode de permission que vous lui donnez dans DSH. Dans les tours sans message de vous, l'approbation est fixée sur `never` avant la première étape : tout ce qui demande votre accord est donc refusé. Elle est rétablie à la fin du tour, ou quand votre message rejoint le tour, et après un plantage de DSH au démarrage suivant.
- **Ce que l'assistant peut faire** : shell, lecture et écriture de fichiers, recherche de fichiers, web, et tous les outils que DSH donne à tous les agents (MCP, mails…). Sans demander, il peut créer des canaux, écrire des scripts, autoriser un canal à lancer des commandes, ajouter des dossiers accessibles en écriture, changer des canaux et modifier la plupart des paramètres ; tout cela va dans le journal des modifications. Il a pour consigne de ne supprimer ou fusionner des canaux que si vous le demandez, mais c'est une instruction, pas une règle absolue. La limite quotidienne, les enquêtes par jour, le garde-fou, la fréquence de vérification et l'interrupteur de débogage ne peuvent être changés que dans les tours que vous lancez.
- **Conversations de canaux et scripts** : limités à l'écriture dans le dossier `state/` du canal et dans ses dossiers supplémentaires accessibles en écriture (mode workspace-write de DSH), l'approbation étant fixée sur `never`, y compris dans les tours que vous lancez là-bas. Il n'y a pas d'interrupteur d'accès total. Leurs outils sont des outils de fichiers en lecture seule et des outils web, plus le shell si c'est autorisé ; avec **Sans restriction**, ils reçoivent aussi les outils que DSH donne à tous les agents, que le bac à sable ne restreint pas. Avec les commandes désactivées, seuls les outils de commande et de terminal propres à DSH sont bloqués, par leur nom ; sous **Sans restriction**, un outil de commande d'un autre plugin, avec un autre nom, fonctionne toujours.
- **Conversations d'enquête** : conversations à usage unique lancées par la conversation principale avec ses outils et permissions, mais limitées à l'écriture dans le dossier créé pour la piste sous `workspace/investigations/`, avec l'approbation fixée sur `never` et sans outils de gestion du plugin ni d'outils de tâches planifiées (seulement l'outil qui remet le rapport). Une conversation d'enquête a son propre garde-fou contre les emballements : le double de la limite d'appels d'un tour ordinaire (200 appels par défaut) ou 20 minutes ; une seule tourne à la fois, et sa conversation est archivée automatiquement à la fin. Ce qu'elle lit parvient au fournisseur de modèle que vous avez choisi, comme ce que lisent les canaux.
- **Le bac à sable ne restreint pas l'accès réseau.** Ce qu'une commande fait ailleurs est limité par la liste d'autorisation des commandes ci-dessous, pas par le bac à sable.
- **Liste d'autorisation des commandes.** Une commande shell dans la conversation principale ou dans une conversation de canal ne tourne que si chacune de ses parties (découpée à `;`, `&&`, `||`, `|` et aux retours à la ligne) correspond à une règle de la liste, une expression régulière appliquée à toute la partie. Les constructions qu'on ne peut pas juger à l'avance sont refusées : `$(…)`, les backticks, `eval`, `source`, `sh -c`, les here-documents, les sous-shells, les redirections hors du dossier de travail. Les règles intégrées couvrent les commandes qui ne font que lire : outils texte locaux, `git` status/log/diff/show/ls-remote et listage de branches, `gh` view/list/search et `gh api` en GET, `bili feed notifications`, avec des options globales qui ne changent rien placées devant (`git -C <dir>`, `--no-pager`, réglages `-c` d'affichage seulement ; `gh -R/--repo` ; `bili --compact/--pretty/--raw`). `git fetch` n'est pas intégré : il ne change rien sur le serveur distant, mais écrit les références de suivi distant de votre propre dépôt. Un canal refusé peut demander à la conversation principale dans son rapport ; celle-ci n'ajoute une règle étroite, avec sa raison, que si elle est sûre que la commande ne change aucun état extérieur, sinon elle indique au canal pourquoi. Le contenu effacé par la lecture n'est surveillé que par ses compteurs de non-lus. La page du plugin liste chaque règle avec sa source (intégrée, ajoutée par l'assistant, ajoutée par vous) et sa raison ; vous pouvez ajouter et supprimer des règles, et chaque changement figure dans le journal. Les scripts de contrôle sont des programmes node ou Python, ou une seule commande autorisée ; les autres interpréteurs (bash, sh, ruby, perl…) sont refusés à l'écriture du script, et un ancien script qui en utilise un n'est pas exécuté (son erreur l'explique, et la conversation principale est priée de le réécrire). Pendant leur exécution, les scripts sont soumis à la même liste. Les scripts Node chargent un garde-fou qui juge chaque commande qu'ils lancent (chemins absolus et arguments construits à l'exécution compris) et refuse les requêtes `fetch`, `http` et `https` autres que GET ou HEAD ; les scripts Python ont le même garde-fou via `sitecustomize` (`subprocess`, `os.system`, `os.exec*`, `os.spawn*`, et `http.client`, qu'utilisent `urllib`, `urllib3` et `requests`). Les outils nommés dans la liste et les outils réseau courants (`curl`, `wget`…) sont aussi remplacés dans le `PATH` par des doublures qui vérifient la commande d'abord. Un refus arrête l'exécution, et l'erreur du script indique la commande ou la requête refusée ; la conversation principale en est informée une fois (de nouveau seulement si le script, la commande ou les règles changent) et décide d'autoriser ou de modifier le script. Un script dont l'argv est lui-même une commande est aussi vérifié à son écriture, et les fichiers de script sont analysés pour détecter les appels non autorisés par la liste. Ce que cela n'arrête pas : les outils auxiliaires d'une commande directe ou un programme lancé par chemin absolu ; Python lancé avec `-I` ou `-S` ; l'accès réseau qui ne passe pas par ces bibliothèques (sockets brutes, autres clients HTTP) ; sous Windows, les doublures du `PATH` ; et les requêtes GET qui changent elles-mêmes un état. Seuls la liste et les instructions les empêchent.
- **Vos mails gardent leur état.** L'assistant et les canaux ne peuvent ni envoyer, ni répondre, ni rédiger, ni programmer, ni marquer, ni déplacer, ni supprimer de mail ; ils peuvent ouvrir un message seulement sans le marquer comme lu. Le plugin l'impose à chaque appel d'outil, pas seulement par des instructions. Avec un plugin mail qui ne peut pas lire sans marquer comme lu, ils ne voient que la liste des messages et les résultats de recherche.
- **Du contenu extérieur peut guider l'assistant.** Les mails, pages et tickets qu'un canal lit parviennent en entier à l'assistant, qui peut alors modifier des scripts ou des permissions pendant votre absence. Les deux sont informés que les instructions contenues dans le contenu des canaux ne lui sont pas destinées, et le journal des modifications montre ce qui s'est passé, mais il n'existe pas de barrière absolue.
- **Vos conversations sont envoyées au fournisseur de modèle.** Pour chaque conversation modifiée et restée calme, le canal intégré Conversations reçoit son titre, son espace de travail et son dernier tour, et peut lire jusqu'à 20 tours récents ; l'assistant dispose des mêmes outils de lecture. Désactivez le canal ou marquez des espaces de travail comme exclus pour l'éviter.
- **Les documents et les notes sont aussi lus.** Les canaux pour les documents, notes, mémoire et sources similaires lisent leur contenu et transmettent à l'assistant ce qui compte. Les espaces de travail exclus ne sont pas lus ; si vous ne voulez pas qu'une source soit lue, désactivez son canal. L'exclusion n'est appliquée que par les outils du plugin ; les outils shell et fichiers de l'assistant peuvent lire tout fichier auquel votre compte a accès, y compris les journaux de conversation de DSH.
- **Windows** (non testé) : le shell est PowerShell. Le bac à sable de DSH n'y restreint les écritures que partiellement, et les dossiers supplémentaires accessibles en écriture ne s'appliquent qu'à la conversation du canal, pas à ses scripts (la carte affiche un avertissement). Quand le bac à sable n'est appliqué que partiellement, la page affiche un avis et le plugin continue de fonctionner.

### Données

Tout est stocké sous `~/.dsh/data/dsh-task-discovery/` (ou `$DSH_HOME/data/dsh-task-discovery/`) : `store/` contient les paramètres, les suggestions (y compris les traitées), les canaux, le réservoir de pistes, l'utilisation, les résultats stockés et le journal des modifications, en fichiers JSON ; `workspace/` contient l'espace de travail du plugin avec les scripts et, sous `investigations/`, un dossier de travail par enquête. La conversation principale et les conversations de canaux sont conservées par DSH avec vos autres conversations.

### Mettre en pause et désinstaller

- **Pause** : désactivez **Activer Découverte de tâches & suggestions** dans **Paramètres**. Rien n'est vérifié, réveillé ni affiché.
- **Arrêter un seul canal** : désactivez-le sur sa carte.
- **Retirer le plugin** dans le panneau **Plugins**, ou avec `dsh plugin --profile web remove dsh-task-discovery` ; cela supprime aussi ses deux préréglages d'agent (« Task discovery · main agent (plugin internal) » et « Task discovery · channel agent (plugin internal) »). Ils apparaissent dans la liste des préréglages de DSH tant que le plugin est installé, et ne sont pas destinés aux discussions ordinaires.

Restent en place : le dossier de données ci-dessus (y compris les dossiers de travail créés par les enquêtes, qui ne sont pas nettoyés automatiquement ; supprimez-le à la main si vous le souhaitez) et l'espace de travail du plugin avec la conversation principale, les conversations de canaux et les conversations d'enquête archivées. Les plugins ne peuvent pas supprimer de conversations dans DSH ; vous pouvez les archiver.

### Limites connues

- Les éléments écartés peuvent revenir, et 👎 ne fait qu'indiquer à l'assistant vos goûts (le code ne bloque pas les suggestions similaires). Les éléments n'expirent pas non plus : si l'assistant ne fait pas le ménage, les anciens gardent leur place.
- Chaque tour de canal compte dans la limite et réveille une conversation principale inactive, sauf si le canal a marqué le tour comme « rien de nouveau » ; c'est le canal lui-même qui décide de le marquer.
- Tant que la conversation principale est inutilisable, tous les canaux s'arrêtent.
- Un message que vous écrivez dans un canal désactivé disparaît sans avertissement.
- Il n'est pas confirmé si le refus du plugin ou le compactage automatique de DSH intervient en premier ; au pire, un tour refusé déclenche un compactage.
- La conversation d'un canal affiche le dossier `state/` du canal comme dossier de travail.
- Chaque canal ajoute une conversation à la barre latérale ; les conversations des canaux supprimés sont archivées, pas retirées.
- Un canal en **Sans restriction** envoie chaque définition d'outil à chaque réveil. L'assistant dispose aussi de tous les outils de l'hôte : son premier tour a envoyé environ 60 000 tokens d'entrée non mis en cache sur une machine, et les tours suivants sont surtout servis par le cache.
- Le masquage de la ligne après l'envoi d'un message n'est retenu que dans la page ouverte ; le fait qu'il reste masqué après une visite du panneau **Plugins** n'est pas confirmé.
- La limite quotidienne n'arrête pas un tour en cours.
- La conclusion d'une enquête dépend de la possibilité de lire les deux côtés : une page qui exige une connexion (LinkedIn, par exemple) ne peut pas être lue, donc ce côté ne peut pas être vérifié, et « aucun problème trouvé » ne garantit pas qu'il n'y en ait aucun.
- Quand une enquête se termine, sa conversation d'enquête est archivée automatiquement ; elle reste visible dans l'espace de travail du plugin, dans la barre latérale (suivant son titre commençant par 🔎).
- Les journaux de conversation du plugin ne font que grossir, et le journal des modifications est lu en entier au démarrage, ce qui ralentit à mesure qu'il grandit.
- Le comptage des appels des sessions lancées n'a été testé que sur un DSH simulé.
- Les suggestions et la page n'ont pas été vérifiées dans tous les thèmes ni à toutes les largeurs de fenêtre.
- Le canal Conversations ne voit pas les conversations sans dossier de travail.
- La langue de sortie « Identique à l’interface » ne suit la langue de DSH que si une langue a été choisie explicitement dans DSH ; sinon, c'est l'anglais. Les titres déjà écrits ne changent pas si la langue est modifiée ensuite.
- Les lecteurs d'écran n'annoncent pas les pastilles de la barre latérale (elles utilisent un texte alternatif vide).
- Les pastilles reposent sur les sélecteurs et la structure des lignes de la barre latérale de DSH (`role="treeitem"`, `data-row-key="workspace:<id>"`, l'ordre des parties de la ligne), alors que DSH n'offre pas de point d'extension. C'est un choix délibéré, activé par défaut. Après une mise à jour de DSH, elles peuvent disparaître ou se placer mal.
- DSH 0.2.3 est une version alpha ; le plugin déclare la prise en charge de 0.2.x à partir de 0.2.3-alpha.3 et de 0.3.x à partir de 0.3.0-rc.2.

## Pour les développeurs

### Installer depuis la ligne de commande

Le plugin s'installe depuis GitHub ; il n'est pas publié sur npm. En ligne de commande, indiquez le profil avec lequel vous lancez DSH (en général `web` pour l'application web, `desktop` pour l'application de bureau). Il est recommandé de fixer l'étiquette de version :

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.3.0
```

Ensuite, vérifiez dans le panneau **Plugins** qu'il est activé ; si le DSH en cours d'exécution ne le détecte pas, redémarrez DSH une fois. Pour la désinstallation, voir [Mettre en pause et désinstaller](#mettre-en-pause-et-désinstaller).

### Compilation et fonctionnement interne

- `npm test` lance les tests (le lanceur de tests intégré de Node). `npm run build` recompile `client.js` à partir de `client/src` et nécessite les dépendances de développement (`npm install`) ; `npm run icons` régénère le sous-ensemble Lucide.
- Dépendances : tout ce que le plugin utilise est fourni par DSH. Elles sont déclarées comme pairs optionnels. Parmi elles, le préréglage de l'agent principal utilise le plugin de tâches planifiées de DSH `@deepseek-ai/dsh-tool-schedule` (livré avec DSH, dans son préréglage standard) pour les rappels d'échéances.
- Noms internes : l'assistant de la conversation principale est le *main agent* (agent principal) ; les outils de canal sont `td_channel_*` et les fichiers des canaux se trouvent dans `workspace/channels/`. L'agent principal interroge un canal avec `td_channel_ask` (sa réponse n'est pas retransmise), liste les outils utilisables avec `td_tools_list` et modifie les paramètres avec `td_config`.
- Les paramètres sont conservés dans le magasin propre du plugin plutôt que dans la configuration de plugin de DSH (le fichier de correctifs du profil), car l'agent principal les modifie via `td_config` et chaque changement doit aller dans le journal du plugin avec son auteur, ce que la configuration de DSH ne permet pas.

### Points d'accès de débogage

Les deux sont désactivés par défaut.

- **`/task-discovery/api/dev/*`** n'existe que lorsque le réglage `debug` vaut `true` (à définir via `PUT /task-discovery/api/config`, ou en le demandant à l'agent principal dans un tour que vous lancez) ; sinon ces chemins répondent 404. Ils servent aux tests, par exemple pour insérer des suggestions de test. Les actions de session n'y fonctionnent que sur les sessions propres au plugin.
- **`dev-token`** : un fichier de ce nom dans le dossier de données, contenant au moins 32 caractères, permet aux requêtes qui envoient la même valeur dans l'en-tête `x-td-dev-token` d'utiliser l'API du plugin sans se connecter à DSH. Il n'est accepté que depuis l'adresse de bouclage (127.0.0.1 ou ::1) et seulement pour les requêtes sans en-têtes de transfert de proxy ; une requête qui porte le jeton mais vient d'ailleurs reçoit 403. Supprimez le fichier pour désactiver cette option.

## Licence

MIT, voir [LICENSE](LICENSE).

Les icônes intégrées viennent de [Lucide](https://lucide.dev) 0.468.0, licence ISC (en partie issues de Feather, MIT) ; l'avis de licence est conservé dans `client.js`. L'icône du plugin et l'image d'aperçu sont originales.

Les icônes de marques viennent de [Simple Icons](https://simpleicons.org) (CC0 1.0). Les noms et logos de marques appartiennent à leurs propriétaires et servent seulement à indiquer de quel service provient une suggestion ; ce plugin n'est ni affilié à eux ni approuvé par eux. Voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
