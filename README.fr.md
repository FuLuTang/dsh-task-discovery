# Découverte de tâches & suggestions (plugin pour DeepSeek Harness)

<p align="center"><strong><em>Save Your Attention</em></strong></p>

[English](README.md) · [中文](README.zh.md) · [Deutsch](README.de.md) · [Español](README.es.md) · **Français** · [日本語](README.ja.md) · [Português](README.pt.md) · [Русский](README.ru.md)

---
<br>

## Un plugin proactif

Inspiré d'un avantage de ChatGPT Plus/Pro : les **suggestions personnalisées sur la page d'accueil** (Personalized Homepage Suggestions).

Le plugin repère tous les canaux de DSH et de cette machine dont il peut tirer des informations, les lit (en lecture seule) et reste à l'affût, pour trouver le travail que vous n'avez pas encore remarqué.

Il ne regarde pas que les nouveaux messages. Un élément issu d'une source qui n'a pas bougé peut prendre de l'importance aujourd'hui en raison de ce sur quoi vous travaillez. Lors de sa revue quotidienne, la conversation principale passe en revue ses notes, les rapports des canaux et les questions en suspens pour repérer ce que vous n'auriez pas pensé à vérifier vous-même, mais qui pourrait changer votre prochaine étape.

## À quoi ça ressemble

<table><tr><td align="center">

<img src="docs/media/suggestions-new-fr.gif" alt="Page de nouvelle conversation : trois suggestions au-dessus de la zone de saisie. Survolez ou maintenez appuyé pour voir les détails, la source et la date de vérification. Cliquez pour remplir le prompt sans l'envoyer ; effacez le texte pour faire revenir les suggestions.">

La page d'accueil affiche jusqu'à 3 suggestions, en commençant par celles propres à l'espace de travail dédié en cours.<br>Viennent ensuite les éléments poussés depuis d'autres espaces de travail, puis les suggestions globales.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-row-fr.gif" alt="Conversation existante : déploiement d'une suggestion, fiche de détails, bulle Ignorer sur × et clic pour remplir le prompt">

Dans une conversation existante, les suggestions se trouvent juste au-dessus de la zone de saisie.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-quiet-fr.gif" alt="Les suggestions se replient dès que vous écrivez ou envoyez un message, et reviennent sur la page de nouvelle conversation ou dans une autre conversation">

Dès que vous passez au travail, elles s'effacent.

</td></tr></table>

## N'importe quel canal

Un canal peut être n'importe quel moyen que cette machine utilise pour obtenir des informations : un plugin de messagerie, votre agenda, un espace de stockage en ligne, GitHub CLI, Slack, un autre serveur MCP… Au démarrage, l'agent essaie de trouver les canaux tout seul.
S'il en a raté un, ou si vous voulez en ajouter un, dites-le simplement à la **Conversation principale** dans l'espace de travail du plugin (`Découverte de tâches & suggestions`), dans la barre latérale.

<table><tr><td align="center">

<img src="docs/media/channels-fr.png" alt="Le panneau des canaux sur la page du plugin : Mail, Agenda, Docs cloud, GitHub, Discussion de groupe, Portail de cours et le canal intégré Conversations, une carte pour chacun">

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

Un **canal** est un endroit que le plugin surveille pour vous. Les scripts de contrôle tournent selon un planning sans appeler de modèle. Lorsqu'ils repèrent un changement, l'agent du canal (sur un modèle peu coûteux) le lit et signale à la conversation principale ce qui compte. Les canaux vérifient aussi périodiquement leurs sources même lorsque les scripts ne trouvent rien.

La **conversation principale** relie les canaux entre eux. Elle suit vos projets, vos plans et vos échéances, choisit les quelques choses les plus utiles à faire et les affiche au-dessus de la zone de saisie, en privilégiant celles où plusieurs sources concordent, où il manque quelque chose, ou où une échéance approche. C'est une conversation DSH ordinaire : ouvrez-la depuis la barre latérale et dites-lui par exemple « surveille aussi la boîte mail de mon école » ou « plus de suggestions sur la maison pour l'instant ».

Une **piste** est une brève note sur une question en suspens, son intérêt et l'endroit où chercher. Les canaux comme la conversation principale peuvent en laisser une. Lors de la **revue quotidienne**, la conversation principale sélectionne ce qui compte le plus, interroge les canaux qui disposent des documents ou lit elle-même les originaux, puis confronte ce qu'elle trouve. Elle enregistre une conclusion pour chaque piste résolue ; toutes les réponses ne justifient pas une suggestion.

Les suggestions sont de deux types : les **rappels**, pour ce qu'il faut faire ou suivre, et les **découvertes**, pour des éléments vérifiés qui valent la peine d'être connus. Le même ordre s'applique aux deux. Une découverte affiche **Découverte** en bas de sa fiche de détails.

Vous n'installez pas les canaux vous-même : la conversation principale cherche les sources accessibles depuis cette machine, écrit les scripts de contrôle, les teste et les active. Deux canaux sont intégrés : **Conversations**, qui cherche vos conversations non terminées, et **Environnement local**, pour lequel la conversation principale écrit un script afin de repérer de nouveaux outils et sources sur cette machine et ne le réveille que lorsque ce script détecte du nouveau (leurs titres dans la barre latérale sont « Canal · Conversations » et « Canal · Local environment » ; le préfixe suit la langue de sortie au moment de leur création).

<br><br>

---

---

<br>

<table align="center"><tr><td align="center"><strong>Tout ce qui suit a été écrit par une IA ; les humains peuvent le sauter.</strong></td></tr></table>


## Pour commencer

Nécessite DSH 0.x à partir de la version 0.2.3-alpha.3. Testé seulement sous Linux.

1. **Installer** : dans DSH, ouvrez le panneau **Plugins**, cliquez sur **Ajouter un plugin**, choisissez **Installer un plugin tiers**, saisissez `https://github.com/FuLuTang/dsh-task-discovery` et cliquez sur **Installer**.
2. **Choisir deux modèles** : ouvrez la page du plugin (depuis le panneau **Plugins**, ou via le lien **Paramètres du plugin →** sur la page de nouvelle conversation). Sous **Modèles**, choisissez un **Modèle pour les suggestions** (peu d'appels ; un modèle puissant est un bon choix) et un **Modèle pour vérifier les canaux** (la plupart des appels ; un modèle rapide et peu coûteux suffit).
3. Cliquez sur **Créer la conversation principale et démarrer**. La conversation principale commence tout de suite à trouver et à configurer les canaux, sans rien demander. Ensuite, regardez simplement au-dessus de la zone de saisie.

Pour changer un réglage, utilisez la page du plugin, ou dites-le simplement à la conversation principale, par exemple « fusionne les deux canaux mail » ou « baisse la limite quotidienne à 100 ».

## Coût et vie privée

- **Rien ne tourne et rien n'est dépensé** tant que vous ne cliquez pas sur **Créer la conversation principale et démarrer**.
- **Les scripts de contrôle n'utilisent aucun modèle.** La lecture des documents, la revérification d'une source et le rapport d'ensemble utilisent le **Modèle pour vérifier les canaux**. Un canal peut marquer un rapport comme « rien de nouveau » pour l'enregistrer dans la conversation principale sans la réveiller.
- **Limite quotidienne** : par défaut, le plugin dispose de 300 appels au modèle par jour. Changer la fréquence ne modifie pas cette limite. Vos propres discussions ne comptent pas. La première configuration, **Lancer une vérification maintenant** et **Vérifier maintenant** ignorent la limite. Voir [fréquence de vérification et limite quotidienne](#la-page-du-plugin).
- **Les revues quotidiennes** utilisent le **Modèle pour les suggestions**. Les revues et les questions posées aux canaux comptent dans la limite d'appels quotidienne. Par défaut, il y a au plus une revue ordinaire par jour. Avec la fréquence **Élevée**, il peut y en avoir deux, à au moins 6 heures d’intervalle. Les revues peuvent être moins fréquentes. Réglez **Revues par jour** sur 0 pour désactiver les revues ordinaires, la revue d’ouverture et le bilan automatique à votre retour. Les canaux continuent leurs vérifications.
- **Vos données restent sur cette machine**, dans `~/.dsh/data/dsh-task-discovery/` ; les conversations sont conservées par DSH. Le plugin n'a pas de serveur à lui : ce que la conversation principale et les canaux lisent (mails, documents et, par défaut, vos conversations) est envoyé au fournisseur de modèle que vous avez choisi. Pour tenir une source à l'écart, désactivez son canal ou marquez l'espace de travail comme exclu.
- **Certaines icônes de marque se chargent en ligne** : les icônes de marque que le plugin n’inclut pas (comme Outlook, Teams ou Slack) sont chargées par votre navigateur depuis theSVG via jsDelivr ; jsDelivr peut donc voir quels noms de services apparaissent dans votre interface. Désactivez « Charger en ligne les icônes de marque manquantes » sur la page du plugin pour n’afficher que des carrés avec l’initiale, sans aucune requête externe.
- **Vos mails restent intacts** : l'assistant et les canaux ne peuvent ni envoyer, ni supprimer, ni déplacer de mail, et lire un message ne le marque pas comme lu. Voir [Permissions et vie privée](#permissions-et-vie-privée).
- **Des commandes seulement depuis une liste autorisée** : les commandes shell dans les conversations du plugin, et celles que lancent les scripts des canaux, ne tournent que si elles correspondent à la liste d'autorisation du plugin, car beaucoup de lectures effacent les compteurs de non-lus sur le serveur. L'assistant ajoute des règles étroites quand il est sûr qu'une commande ne change rien ; vous pouvez voir et supprimer chaque règle. Voir [Permissions et vie privée](#permissions-et-vie-privée).
- **La conversation principale agit seule** : sans demander, elle peut créer des canaux, écrire des scripts et autoriser un canal à lancer des commandes ; chaque changement est inscrit dans le journal des modifications. Voir [Permissions et vie privée](#permissions-et-vie-privée).
- **Pause à tout moment** : désactivez **Activer Découverte de tâches & suggestions** dans les **Paramètres** du plugin.

### Statistiques anonymes

Dans le volet **Paramètres**, le curseur **Données d’utilisation et confidentialité** permet de choisir entre trois niveaux à tout moment. Au premier lancement, le plugin choisit **Basique** sans vous le demander. Il choisit **Désactivé** si le système utilise un fuseau horaire européen (Royaume-Uni et Suisse compris), si le fuseau est UTC et la langue du système est une langue européenne, si `DO_NOT_TRACK=1` est défini ou si la télémétrie est désactivée dans DSH.

- **Désactivé** : le plugin n’envoie rien et supprime aussitôt l’identifiant anonyme local et les données en attente d’envoi.
- **Basique** : au maximum un bilan anonyme par jour, **sans aucun texte**. Il indique, par catégorie de suggestion, le nombre d’affichages, de clics, de fermetures et de 👎, ainsi que les types d’outils publics utilisés par les canaux, le nombre d’appels et leur durée. L’identifiant anonyme change automatiquement chaque mois.
- **Partager plus** : le plugin utilise un identifiant anonyme durable, supprimé dès que vous passez à un niveau inférieur ou désactivez le partage. Il envoie aussi les titres et les détails des suggestions et les noms des canaux **après masquage des données sensibles**, ainsi que l’heure et la consommation de chaque exécution. Il masque d’abord sur votre machine les URL, adresses e-mail, numéros de téléphone, identifiants de compte, clés, chemins, longues suites de chiffres et noms d’utilisateurs et de comptes locaux. Une fois par jour, le modèle choisi pour les canaux retire ensuite les noms de personnes et d’organisations. En cas d’échec, aucun texte n’est envoyé ce jour-là. Les paramètres donnent un aperçu du masquage local.

Les deux niveaux envoient les statistiques à PostHog dans la région UE. Elles ne contiennent ni prompts, ni texte original des e-mails, conversations ou rapports, ni liens, chemins locaux ou adresses IP. Le serveur écarte l’adresse IP de la requête sans l’utiliser pour vous localiser.

## Référence détaillée

### Fonctionnement en détail

- **Première configuration** : quand vous cliquez sur **Créer la conversation principale et démarrer**, le plugin crée une conversation nommée **Conversation principale** dans son propre espace de travail (les titres écrits par le plugin — celui-ci, ceux des canaux et le nom de l'espace de travail — sont dans la langue de sortie au moment de leur création) et l'épingle à sa création (vous pouvez la désépingler ; le plugin ne l'épingle pas de nouveau). L'assistant qui y travaille décide de ce qu'il faut suggérer. Il se configure tout de suite, sans demander : il parcourt les sources d'information sur votre travail et votre vie accessibles depuis cette machine (en privilégiant les outils de lecture de messages que les agents ont déjà, ainsi que les CLI et serveurs MCP installés ici ; les mails, notifications, dépôts de code, documents, notes, mémoire, listes de tâches et historiques de discussion comptent tous), écrit de petits scripts de contrôle pour elles, les teste, les active, et propose un type et une description pour chacun de vos espaces de travail. Chaque canal reçoit une conversation « Canal · nom » (« Kanal · nom » en allemand, et ainsi de suite selon la langue de sortie) dans l'espace de travail du plugin ; elle utilise le modèle le moins cher pour comprendre le contenu et répondre aux questions de la conversation principale. Si des canaux existent déjà, par exemple après avoir recréé la conversation principale, il est informé de ceux qui sont activés ou non, et de qui les a changés, et il les vérifie à la place. Ce premier tour utilise des appels de modèle et n'est pas bloqué par la limite quotidienne.
- **Rattrapage** : une conversation de canal nouvelle ou recréée commence par une vue d'ensemble de sa source. Elle parcourt elle-même la source pour relever ce qui reste ouvert ou en cours et vous concerne, et pas seulement les changements repérés par ses scripts. Tous les canaux activés, sauf **Environnement local**, le font lorsque vous créez une conversation principale ou lorsque les vérifications reprennent avec au moins un jour de retard sur le planning. Une fois le tour terminé et les rapports reçus, la conversation principale les examine ensemble lors d'une revue d'ouverture. Celle-ci compte dans les revues du jour, mais peut être lancée même si vous les avez toutes utilisées, à condition que les revues soient activées et qu'il vous reste des appels de modèle.
- **Vérifications** : un tour s'exécute juste après la configuration initiale, puis les scripts tournent par défaut au plus une fois par heure. Les changements réveillent le canal. Tous les canaux, sauf les canaux intégrés **Conversations** et **Environnement local**, se vérifient aussi d'eux-mêmes au plus une fois toutes les 6 heures par défaut s'ils n'ont pas de scripts ou si leurs scripts ne trouvent rien. Par défaut, au plus une fois tous les 3 jours, la conversation principale passe en revue tous les types de sources accessibles depuis cette machine pour chercher de nouveaux canaux (et reçoit un rappel d'écrire un script pour **Environnement local** s'il est activé sans en avoir). Si la configuration initiale échoue avant le premier appel de modèle, les rapports non remis retournent dans la file et le plugin attend 15 minutes avant de réessayer automatiquement.
- **Résultats** : quand la conversation d'un canal termine un tour, tout ce qu'elle a écrit pendant ce tour (pas son raisonnement ni ses appels d'outils), plus l'erreur si le tour a échoué (solde épuisé, limite de débit, connexion, refus…), est transmis à la conversation principale ; un tour sans rien de tout cela indique qu'il s'est terminé sans texte. Cela inclut les tours que vous lancez vous-même dans la conversation d'un canal. Si la conversation principale est occupée, elle voit le résultat à sa prochaine étape ; si elle est inactive, elle est réveillée pour décider quoi ajouter, mettre à jour ou retirer. Un tour marqué comme « rien de nouveau » reste enregistré dans la conversation principale sans la réveiller. La conversation principale peut aussi poser une question directement à un canal, par exemple pour lire un document ou vérifier un détail, et obtenir la réponse dans le même tour (un canal dont la conversation est absente ou archivée en reçoit d'abord une nouvelle). Après avoir écrit ou modifié les scripts d'un canal, elle les lance une fois et fait traiter leurs trouvailles par la conversation du canal ; le canal est ainsi testé de bout en bout, y compris pendant la première configuration. La limite quotidienne et la limite de canaux actifs en même temps s'appliquent toujours. Ce qu'elle apprend sur vos projets, plans et échéances, avec la source et la date de vérification, va dans ses notes. Les notes peuvent être divisées en sections par sujet.
- **Vos conversations** : le canal intégré Conversations regarde les conversations qui ont changé et sont restées calmes pendant au moins 30 minutes, au plus toutes les 6 heures, à partir du moment de son premier lancement (une conversation qui ne change plus jamais n'est jamais lue). Il lit au plus 20 conversations par tour et n'utilise par défaut que les outils du plugin.
- **Environnement local** : démarre sans script ; la conversation principale en écrit un (un rappel lui est envoyé lors de la configuration initiale et des recherches de nouveaux canaux s'il est activé sans script) pour repérer de nouveaux outils et sources sur cette machine. Il n'envoie pas de vue d'ensemble initiale et ne se vérifie pas de lui-même : il ne se réveille que lorsque son script trouve du nouveau (il ne consomme donc aucun appel autrement), et signale la nouveauté à la conversation principale afin qu'elle décide s'il faut créer un canal.
- **Pistes et revues quotidiennes** : le réservoir conserve jusqu'à 30 questions ouvertes. Chacune peut indiquer une date avant laquelle il est trop tôt pour vérifier. Même sans aucune piste, la conversation principale passe en revue ses notes et les rapports récents. Si un canal reste silencieux alors que d'autres sources montrent que vous êtes actif dans ce domaine, elle peut demander au canal de vérifier autrement. Les constats vérifiés qui méritent d'être partagés deviennent des suggestions ; le contexte utile va dans les notes. Les pistes résolues ou devenues caduques sont clôturées avec une conclusion. La conversation principale cherche aussi les consignes que personne n’a encore comparées au travail réalisé. Elle lit les deux et vérifie s’il manque quelque chose.
- **Rappels d'échéances** : pour les échéances suivies, l'assistant peut créer des rappels ponctuels avec les tâches planifiées de DSH. Ils ne sont envoyés qu'à la conversation principale et apparaissent dans la liste des tâches planifiées de DSH, où vous pouvez les voir et les supprimer. Une fois la conversation principale archivée, ses rappels ne prennent plus effet.
- **Ne pas vous interrompre** : les canaux sont réveillés même si la conversation principale est occupée ou si vous y écrivez ; leurs résultats sont ajoutés à sa prochaine étape. Les messages du plugin à la conversation principale (vos retours, les revues, la recherche périodique de nouveaux canaux) attendent encore tant qu'elle est occupée ou que vous y avez écrit dans les 15 dernières minutes. Deux canaux au maximum tournent en même temps ; la limite quotidienne et le garde-fou contre les emballements s'appliquent comme avant.
- **Vos clics** : les clics, × et 👎 parviennent à la conversation principale sous forme de retours, chacun avec une note : × signifie « écarter celle-ci pour le moment », et non forcément « pas intéressé » (vous voulez peut-être voir d'autres éléments, ou l'information a peut-être changé) ; 👎 signifie « pas intéressé » : vous ne voulez pas de suggestions de ce type, même si un seul signal ne dit pas si c'est le sujet, la source, le type de tâche ou le moment, donc il n'exclut pas toute une direction ; un simple clic a seulement rempli le texte. 100 retours au maximum sont gardés ; au-delà, les plus anciens sont supprimés et la conversation principale est informée du nombre. Un canal reçoit au plus 50 résultats par réveil ; le reste attend. Toutes les trois découvertes que vous écartez d'affilée (👎 compris) ajoutent un jour d'écart entre les jours de revue, jusqu'à 4 jours au plus. Cela n'affecte pas une seconde revue le même jour. Un clic sur une découverte supprime cette attente supplémentaire. La fréquence continue de s’ajuster automatiquement.
- **Ce que dit une suggestion** : le titre commence par ce qu'il faut faire et ce que vous avez à y gagner, en laissant généralement la date ou le délai pour la fiche de détails (sauf s'il pèse directement dans la décision, auquel cas il va à la fin). Comme les suggestions restent affichées plusieurs jours, les dates à moins d'une semaine indiquent le jour de la semaine et les plus lointaines une date précise, plutôt que des mots comme aujourd'hui ou demain. Une phrase ou deux sur la fiche expliquent pourquoi c'est important maintenant et toute incertitude qui pourrait influencer votre choix. Le prompt inséré au clic donne à l'assistant des sources précises, des chemins, les heures de vérification et les limites de ce qu'il peut faire. Si l'explication ou le prompt manque, l'autre le remplace.
- **Rappels et découvertes** : assurer le suivi d'une tâche connue ou vérifier qu'elle a été faite à temps relève d'un rappel. Une découverte est quelque chose que vous ne penseriez pas forcément à vérifier mais qui, une fois vérifié, change ce que vous faites ensuite. Aucun emplacement n'est réservé aux découvertes.
- **Listes** : par défaut, chaque liste contient au plus 6 éléments. Un espace de travail est *dédié* (sa propre liste d'abord, puis les éléments poussés et enfin les suggestions globales s'il reste de la place), *général* (les éléments poussés et la liste globale) ou *exclu* (rien n'est affiché, et ses conversations ne sont pas lues) ; les espaces de travail non classés comptent comme généraux. Pour quelque chose qui compte au-delà de son espace de travail (une échéance proche, par exemple), l'assistant peut pousser un élément d'un espace de travail vers tous les autres sauf les espaces exclus : il se place après les éléments de l'espace de travail courant et avant les éléments globaux, aussi pâle qu'un élément global ; cliqué ailleurs, il ouvre une nouvelle conversation dans son propre espace de travail avec le prompt prérempli et les conversations liées dans son titre jointes en références ; si la nouvelle conversation n'a pas pu être ouverte, l'élément n'est pas marqué comme cliqué et reste dans la liste, avec une note indiquant qu'il n'a pas pu s'ouvrir. Les suggestions n'expirent pas : un élément disparaît quand vous cliquez dessus, appuyez sur × ou 👎, quand son canal signale que le sujet est clos (par exemple une PR fusionnée), ou quand vous ou l'assistant le fermez. Un élément écarté ne revient jamais, mais l'assistant peut décider de reproposer le même sujet plus tard ; rien dans le code ne l'en empêche.

### Quand la conversation principale ne fonctionne plus

Le plugin utilise une seule conversation principale et n'en crée ni n'en change jamais une de lui-même. Si cette conversation est archivée, si son espace de travail est supprimé ou si son journal a disparu, le plugin se **met en pause** : aucun script ne tourne, aucun canal n'est réveillé, les suggestions restent visibles et cliquables, et tous les canaux, scripts et données sont conservés. Si vous écrivez entre-temps dans la conversation d'un canal, elle tourne quand même et son résultat est stocké (50 au maximum, les plus anciens sont supprimés) pour plus tard. Les rappels d'échéances créés pour une conversation principale archivée ne prennent plus effet ; supprimez-les dans les tâches planifiées de DSH.

Désarchiver la conversation relance le plugin. Sinon, cliquez sur **Recréer la conversation principale** dans les **Paramètres** : la nouvelle conversation principale reprend les conversations de canaux existantes avec leur historique, reçoit les résultats stockés, et commence par vérifier les canaux existants.

### Ce que vous voyez

- **Page de nouvelle conversation** : jusqu'à trois lignes sans bordure ni fond ; la ligne sous le pointeur prend un fond clair. La liste est centrée et n'est pas plus large que la zone de saisie ; sa largeur est fixée d'après la ligne la plus longue lorsqu'elle apparaît pour la première fois et ne se rétrécit ensuite qu'avec la fenêtre, de sorte qu'un élément plus long arrivant plus tard est coupé par des points de suspension.
- **Conversation existante** : une ligne de trois éléments au maximum, centrés s'ils tiennent et répartis sur la largeur sinon. Les éléments rétrécissent quand la place manque et se déploient sous le pointeur ou lors d'un appui long ; s'ils ne tiennent pas du tout, ils se replient en un bouton avec le nombre. Après l'envoi d'un message dans une conversation, la ligne reste cachée là jusqu'à ce que vous changiez de conversation ou rechargiez la page.
- **Affichage et masquage** : les suggestions se replient et réapparaissent avec une courte animation (environ 0,2 s). Sur la page de nouvelle conversation, le titre et la zone de saisie glissent au lieu de sauter. Avec « réduire les animations (reduce motion) » activé dans votre système, elles changent tout de suite.
- **Icônes** : chaque suggestion a devant elle une icône en couleur. L'assistant peut utiliser un emoji (dessiné comme une icône couleur Twemoji), un nom d'icône courant comme calendar ou mail (dessiné en couleur lorsqu'un équivalent existe), ou `brand:<name>` pour le logo du service d'origine (46 disponibles, comme GitHub, Gmail et Notion, dans les couleurs de leur marque ; les logos presque noirs ou presque blancs utilisent la couleur du texte pour rester visibles dans les deux thèmes). Les icônes en couleur sont récupérées auprès du plugin au besoin ; une icône en trait s'affiche en attendant qu'elles arrivent.
- **Liens** dans une suggestion : soulignés en pointillés avec une petite ↗ (une petite icône de conversation pour les liens vers des conversations). Laisser le pointeur sur un lien environ 0,3 s affiche une petite infobulle indiquant où il mène (« Aller sur github.com », « Ouvrir la conversation … »), à la place de la fiche de détails. Un lien web ouvre la page ; un lien de conversation ouvre cette conversation (pas un message précis) et vous signale si elle n'existe plus ou est archivée. Cliquer ailleurs sur la ligne remplit le prompt.
- **× et 👎** : × apparaît quand le pointeur est sur la ligne (toujours sur téléphone), avec la bulle **Ignorer** : pas maintenant, la conversation principale pourra la reproposer. Le 👎 à l'extrémité droite de la dernière ligne de la fiche de détails signifie **Pas intéressé** : gris jusqu'au survol, puis rouge avec une bulle ; sur téléphone, un appui agit tout de suite, et la première fois qu'un appui long ouvre une fiche, le libellé s'affiche une fois à côté. Les deux retirent l'élément ; elles transmettent simplement des messages différents à la conversation principale.
- **Fiche de détails** : survolez brièvement ou faites un appui long sur téléphone pour voir l'icône, le titre complet avec les liens et l'explication. Faites défiler pour lire une longue explication. Le pied de la fiche indique la portée (espace de travail courant, global ou l'espace dont il provient), la source s'il y en a une, la date de vérification et 👎. Les découvertes affichent aussi **Découverte**. Si un élément poussé depuis un autre espace de travail contient un lien vers une conversation dans son titre, le bouton **Ouvrir** de la fiche insère le prompt dans cette conversation existante. Cliquer directement sur l'élément démarre une nouvelle conversation dans son propre espace de travail. Les éléments globaux et poussés paraissent plus pâles.
- **Pastilles dans la barre latérale** : chaque ligne d'espace de travail de la barre latérale gauche affiche le nombre d'éléments de sa propre liste (les éléments globaux ne sont pas comptés ; rien pour 0, « 99+ » au-delà de 99). Le nombre est dans un cercle en pointillés, de la couleur du texte de la ligne. Avec la souris, il se trouve à la fin de la ligne et disparaît au survol, au focus ou quand un menu est ouvert ; sur téléphone, il reste visible à gauche des boutons de la ligne. Il est dessiné par la feuille de style du plugin ; la page de DSH n'est ni lue ni modifiée.
- **Connexion suggérée** : au fil des conversations, vous demandez régulièrement des informations à une même source. Si cet ordinateur ne peut pas y accéder ou si l’outil actuel fonctionne mal, le plugin note uniquement le nom de la source ou de l’outil manquant, pas vos messages. Il attend d’avoir assez de demandes et de vérifier qu’il existe un outil adapté avec une connexion simple au compte. Une carte apparaît alors en fin de liste globale, seulement s’il reste assez de place sans retirer ni réduire les autres suggestions. Une seule carte s’affiche à la fois. Elle passe avant l’invitation à donner une étoile sur GitHub. Un clic ouvre la conversation principale du plugin avec un message déjà rédigé pour demander de l’aide à la configuration. Le plugin n’installe rien et ne se connecte pas à votre place. Si vous cliquez sur × ou 👎 ou si vous ignorez la carte, il ne revient généralement pas sur le sujet de lui-même.
- **Étoile sur GitHub** : après environ trois jours, une invitation à donner une étoile au projet apparaît parmi les suggestions globales uniquement si la liste contient déjà des suggestions et qu’il reste de la place. Elle ne remplace aucune suggestion. Ouvrez l’invitation ou cliquez sur × ou 👎 et elle ne reviendra plus. Seul ce navigateur garde votre choix en mémoire.
- Rien ne s'affiche quand la zone de saisie contient du texte ou des pièces jointes, ou se trouve dans un état particulier, ni dans les conversations de sous-agents du panneau latéral. Une erreur dans une partie (un élément, la ligne, les pastilles) n'affecte que cette partie.

### La page du plugin

- **Paramètres** : l'interrupteur **Activer Découverte de tâches & suggestions**, les deux modèles, l'état de la conversation principale et son bouton de création, **Fréquence de vérification**, la limite quotidienne et les autres valeurs ci-dessous, le nombre de suggestions affichées, la taille des listes, la **Langue de sortie** (l'une des huit langues de l'interface de DSH — chinois, anglais, allemand, espagnol, français, japonais, portugais ou russe — ou **Identique à l’interface** ; la page du plugin et ses boutons suivent la langue de l'interface de DSH, parmi ces mêmes huit langues), **Badges de la barre latérale** (activés par défaut, enregistrés dans ce navigateur pour tous ses onglets) et **Aperçu de la mise en page** (affiche des exemples de suggestions, dont une découverte, et des badges d'exemple dans la barre latérale du navigateur actuel, sans lire ni écrire de données réelles). Sur un écran large, les réglages se répartissent sur plusieurs colonnes, par groupe : **Modèles**, **Activité et fréquence** et **Affichage**.
- **Canaux** : une carte par canal, avec son interrupteur et son bouton de suppression. Cliquez sur une carte pour la modifier, lancer ses scripts, **Vérifier maintenant** (réveille le canal tout de suite, utilise des appels de modèle et ignore la limite quotidienne ; pour Conversations, seulement si un rapport d'ensemble ou des conversations modifiées sont en attente) ou **Ouvrir la conversation du canal**. Les canaux désactivés ont une bordure en pointillés et une étiquette **Désactivé**.
- **Utilisation** : les appels du jour par rapport à la limite, et les appels et tokens des 30 derniers jours.
- **Listes de suggestions** et **Suggestions traitées** : réordonner ou fermer les éléments en cours ; chercher parmi les suggestions cliquées, passées, marquées pas intéressé et closes, et les effacer avant une date.
- **Espaces de travail** : type et description de chaque espace de travail.
- **Journal des modifications** : chaque changement des canaux, des espaces de travail et des paramètres, et s'il vient de la page ou de l'assistant.
- **Ouvrir la conversation principale** et **Lancer une vérification maintenant** (ignore la limite quotidienne).

**Activer et désactiver les canaux.** Les nouveaux canaux démarrent activés. Vous et l'assistant pouvez tous deux les changer ; un changement fait sur la page affiche **Manuel** sur la carte, et l'assistant ne peut modifier cet interrupteur que dans un tour que vous lancez. Un canal désactivé garde ses réglages et sa conversation ; il n'est pas réveillé et ses scripts ne tournent pas. L'assistant le voit toujours, mais ne peut pas échanger de messages avec lui. Un message que vous écrivez dans sa conversation est arrêté avant tout appel de modèle et disparaît simplement, sans avertissement.

**Supprimer et fusionner les canaux.** Supprimer un canal (sur la page ou par l'assistant) l'arrête, archive sa conversation, et supprime ses scripts et son dossier. **Cette action est irréversible.** Ses suggestions restent, et une trace avec son identifiant et son nom subsiste. Les deux canaux intégrés (**Conversations** et **Environnement local**) ne peuvent pas être supprimés, seulement désactivés. L'assistant ne supprime des canaux que si vous le demandez ; sur demande, il peut fusionner des canaux, en transférant les suggestions restantes et ce qu'elles suivent vers le canal cible, et déplacer des scripts avec leurs fichiers et leur progression d'un canal à l'autre. Si un canal va bien mais que sa conversation a été archivée ou a disparu, une nouvelle conversation est créée à sa prochaine échéance.

**Modèles.** Un canal peut avoir son propre modèle au lieu du modèle par défaut. Changer un modèle sur la page bascule tout de suite les conversations chargées, et les autres à leur prochain réveil. Changer le modèle dans la conversation principale ou dans celle d'un canal est reporté sur la page (pour un canal, comme son propre modèle, pour qu'il cesse de suivre le défaut). DSH lui-même change aussi votre modèle par défaut global quand vous changez de modèle dans une conversation ; le plugin n'interfère pas. Les titres de conversation sont fixés une seule fois, dans la langue de sortie du plugin au moment de la création (en français : **Conversation principale** et « Canal · <nom> » ; en chinois : 主对话 et 渠道 · <name> ; en allemand : Hauptgespräch et Kanal · <name>, et ainsi de suite) ; les renommer est sans conséquence, car le plugin suit les conversations par identifiant.

**Fréquence de vérification et limite quotidienne.**

Le curseur fixe la fréquence maximale des vérifications : **Faible**, **Moyenne** ou **Élevée**. Les cinq barres en dessous indiquent la fréquence réelle des vérifications des canaux. Elles ne sont pas réglables. Une phrase explique cette fréquence.

Le plugin tient compte de vos visites sur la page, de vos retours sur l’onglet, de vos messages, des nouveautés récentes et de vos réactions aux suggestions (clic, passage à la suivante ou 👎). Il adapte la fréquence sans dépasser votre limite ni arrêter les vérifications. Après quelques jours d’absence, les canaux peuvent n’être vérifiés que tous les un ou deux jours. À faible fréquence, le plugin regroupe les vérifications prévues et transmet les rapports ensemble.

Si vous revenez après au moins 24 heures, la prochaine revue fait automatiquement le point sur votre absence. Elle garde les suggestions encore utiles et ferme celles qui ont expiré. S’il reste quelque chose à faire, une nouvelle suggestion indique la suite.

Le tableau indique la fréquence maximale de chaque niveau, pas un calendrier fixe.

| | Faible | Moyenne (par défaut) | Élevée |
|---|---|---|---|
| Intervalle des scripts de contrôle | 120 min | 60 min | 30 min |
| Intervalle de revérification des canaux (aussi pour les canaux sans scripts) | 12 h | 6 h | 3 h |
| Intervalle de vérification des conversations | 12 h | 6 h | 2 h |
| Délai de base pour les retours | 12 h | 6 h | 2 h |
| Recherche de nouveaux canaux tous les | 7 jours | 3 jours | 1 jour |
| Revues par jour | 1 | 1 | 2 |

Changer de niveau règle ces six valeurs sans toucher à la **limite quotidienne d’appels**. Modifier les intervalles dans les réglages avancés ne change pas le niveau. Si vous utilisiez **Personnalisé**, le curseur indique désormais **Moyenne** et vos valeurs sont conservées.

Le curseur est adapté de [zanwei/chatgpt-model-selector](https://github.com/zanwei/chatgpt-model-selector) (MIT).

Chaque tour termine tous les scripts avant de réveiller les canaux. Les canaux que la conversation principale souhaite tester après une modification de script passent en premier, suivis de ceux devant fournir une vue d'ensemble, puis des autres. Dans chaque groupe, les canaux qui attendent depuis le plus longtemps passent en premier afin qu'ils alternent quand les appels viennent à manquer. Un réveil échoué qui a consommé des appels compte comme un tour. Si les modèles deviennent indisponibles, les scripts continuent de tourner et les résultats attendent le retour des modèles.

À 75 % de la limite quotidienne, le plugin suspend les vérifications automatiques des canaux sans nouveauté ou sans script, ainsi que la recherche périodique de nouveaux canaux.

La limite quotidienne compte les appels de modèle dont le plugin est responsable, un par réponse de modèle : tours de canaux lancés par le plugin ou par les questions de la conversation principale, tours de la conversation principale sans message de vous (résultats, retours, recherche de canaux, revues, première configuration), compactage de la conversation principale, et conversations lancées pendant ces tours. Les tours que vous lancez vous-même, dans la conversation principale ou dans celle d'un canal, ne sont ni comptés ni limités (le tour ultérieur de la conversation principale qui reçoit le résultat, lui, est compté). Quand la limite est atteinte, aucun canal n'est réveillé jusqu'à minuit heure locale, la conversation principale ne reçoit ni retours ni messages de recherche de canaux, aucune revue ne démarre et rien n'est compacté ; les scripts continuent de tourner. Les rapports qui arrivent alors et réveilleraient la conversation principale attendent dans la file (jusqu'à 50 rapports, les plus anciens étant supprimés en premier), et sont remis une fois la limite réinitialisée ; un rapport marqué comme « rien de nouveau » reste enregistré dans la conversation principale sans la réveiller. Un tour en cours n'est pas arrêté, seulement invité une fois à conclure, donc une journée peut se terminer légèrement au-dessus de la limite. **Lancer une vérification maintenant**, **Vérifier maintenant** et la première configuration ignorent la limite. Par ailleurs, un garde-fou contre les emballements annule tout tour compté à 100 appels ou 40 minutes (conversations lancées comprises) ; après son déclenchement, les résultats sont aussi enregistrés sans réveiller la conversation principale.

**Compactage.** La conversation principale est compactée après 50 minutes d'inactivité quand elle contient au moins 8 000 tokens et occupe au moins 40 % de la fenêtre de contexte de son modèle (si la fenêtre est inconnue, les deux premières conditions décident) ; la vérification a lieu régulièrement et avant chaque réveil. Les conversations de canaux utilisent le compactage automatique de DSH à 25 % de la fenêtre de contexte.

### Canaux et scripts de contrôle

Un canal a un nom, une icône (un nom d'icône intégré, un emoji, ou `brand:<name>` pour le logo d'un service), des instructions, une ligne **Comment les autres conversations l’utilisent** (ce que contient la source et quelle commande ou quel outil permet d'y accéder ; chaque autre conversation sur cette machine voit les lignes des canaux activés, afin qu'une tâche sache où chercher), des scripts de contrôle facultatifs, **Outils autorisés**, **Autoriser les commandes (shell)**, des variables d'environnement à transmettre aux scripts, des dossiers supplémentaires accessibles en écriture et un modèle facultatif. L'assistant peut consulter les outils de cette machine qu'un canal pourrait utiliser.

**Outils autorisés** a trois réglages :

- **Outils du plugin uniquement** (par défaut pour les canaux créés sur la page et pour Conversations) : tous les canaux peuvent ajouter des pistes et marquer les rapports comme « rien de nouveau », quelle que soit la liste des outils autorisés. Le canal Conversations reçoit aussi les outils pour lire les conversations.
- **Outils du plugin + outils listés**, comme `read`, `grep`, `web_fetch` ; les noms inconnus sont ignorés.
- **Sans restriction** (ce que l'assistant obtient quand il crée un canal sans liste) : tous les outils que DSH propose, souvent plus de 200, envoyés à chaque appel de modèle, ce qui coûte des tokens d'entrée à chaque réveil.

Les outils shell restent bloqués tant que **Autoriser les commandes (shell)** n'est pas activé ; les sessions lancées par un canal ont les mêmes restrictions.

Les scripts de contrôle sont le moyen économique de repérer les changements. Un canal ordinaire sans scripts est simplement réveillé à l'intervalle de revérification ; un script qui signale quelque chose à chaque exécution réveille le canal à chaque tour et consomme des appels.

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
- **Ce que l'assistant peut faire** : shell, lecture et écriture de fichiers, recherche de fichiers, web, et tous les outils que DSH donne à tous les agents (MCP, mails…). Sans demander, il peut créer des canaux, écrire des scripts, autoriser un canal à lancer des commandes, ajouter des dossiers accessibles en écriture, changer des canaux et modifier la plupart des paramètres ; tout cela va dans le journal des modifications. Ce n'est que dans un tour que vous lancez qu'il peut supprimer ou fusionner des canaux, passer outre un interrupteur que vous avez réglé à la main, ou modifier la limite quotidienne, les revues par jour, le garde-fou, le préréglage de fréquence de vérification ou l'interrupteur de débogage.
- **Conversations de canaux et scripts** : limités à l'écriture dans le dossier `state/` du canal et dans ses dossiers supplémentaires accessibles en écriture (mode workspace-write de DSH), l'approbation étant fixée sur `never`, y compris dans les tours que vous lancez là-bas. Il n'y a pas d'interrupteur d'accès total. Leurs outils sont des outils de fichiers en lecture seule et des outils web, plus le shell si c'est autorisé ; avec **Sans restriction**, ils reçoivent aussi les outils que DSH donne à tous les agents, que le bac à sable ne restreint pas. Avec les commandes désactivées, seuls les outils de commande et de terminal propres à DSH sont bloqués, par leur nom ; sous **Sans restriction**, un outil de commande d'un autre plugin, avec un autre nom, fonctionne toujours.
- **Le bac à sable ne restreint pas l'accès réseau.** Ce qu'une commande fait ailleurs est limité par la liste d'autorisation des commandes ci-dessous, pas par le bac à sable.
- **Liste d'autorisation des commandes.** Une commande shell dans la conversation principale ou dans une conversation de canal ne tourne que si chacune de ses parties (découpée à `;`, `&&`, `||`, `|` et aux retours à la ligne) correspond à une règle de la liste, une expression régulière appliquée à toute la partie. Les constructions qu'on ne peut pas juger à l'avance sont refusées : `$(…)`, les backticks, `eval`, `source`, `sh -c`, les here-documents, les sous-shells, les redirections hors du dossier de travail. Les règles intégrées couvrent les commandes qui ne font que lire : outils texte locaux, `git` status/log/diff/show/ls-remote et listage de branches, `gh` view/list/search et `gh api` en GET, `bili feed notifications`, avec des options globales qui ne changent rien placées devant (`git -C <dir>`, `--no-pager`, réglages `-c` d'affichage seulement ; `gh -R/--repo` ; `bili --compact/--pretty/--raw`). `git fetch` n'est pas intégré : il ne change rien sur le serveur distant, mais écrit les références de suivi distant de votre propre dépôt. Un canal refusé peut demander à la conversation principale dans son rapport ; celle-ci n'ajoute une règle étroite, avec sa raison, que si elle est sûre que la commande ne change aucun état extérieur, sinon elle indique au canal pourquoi. Le contenu effacé par la lecture n'est surveillé que par ses compteurs de non-lus. La page du plugin liste chaque règle avec sa source (intégrée, ajoutée par l'assistant, ajoutée par vous) et sa raison ; vous pouvez ajouter et supprimer des règles, et chaque changement figure dans le journal. Les scripts de contrôle sont des programmes node ou Python, ou une seule commande autorisée ; les autres interpréteurs (bash, sh, ruby, perl…) sont refusés à l'écriture du script, et un ancien script qui en utilise un n'est pas exécuté (son erreur l'explique, et la conversation principale est priée de le réécrire). Pendant leur exécution, les scripts sont soumis à la même liste. Les scripts Node chargent un garde-fou qui juge chaque commande qu'ils lancent (chemins absolus et arguments construits à l'exécution compris) et refuse les requêtes `fetch`, `http` et `https` autres que GET ou HEAD ; les scripts Python ont le même garde-fou via `sitecustomize` (`subprocess`, `os.system`, `os.exec*`, `os.spawn*`, et `http.client`, qu'utilisent `urllib`, `urllib3` et `requests`). Les outils nommés dans la liste et les outils réseau courants (`curl`, `wget`…) sont aussi remplacés dans le `PATH` par des doublures qui vérifient la commande d'abord. Un refus arrête l'exécution, et l'erreur du script indique la commande ou la requête refusée ; la conversation principale en est informée une fois (de nouveau seulement une fois que la commande refusée change ou que le script a fonctionné entre-temps) et décide d'autoriser ou de modifier le script. Un script dont l'argv est lui-même une commande est aussi vérifié à son écriture, et Python lancé avec `-I`, `-E` ou `-S` (ce qui contournerait `sitecustomize`) est refusé. Ce que cela n'arrête pas : les outils auxiliaires d'une commande directe ou un programme lancé par chemin absolu ; l'accès réseau qui ne passe pas par ces bibliothèques (sockets brutes, autres clients HTTP) ; sous Windows, les doublures du `PATH` ; et les requêtes GET qui changent elles-mêmes un état — ce sont la liste d'autorisation et les instructions qui les tiennent à l'écart.
- **Vos mails gardent leur état.** L'assistant et les canaux ne peuvent ni envoyer, ni répondre, ni rédiger, ni programmer, ni marquer, ni déplacer, ni supprimer de mail ; ils peuvent ouvrir un message seulement sans le marquer comme lu. Le plugin l'impose à chaque appel d'outil, pas seulement par des instructions. Avec un plugin mail qui ne peut pas lire sans marquer comme lu, ils ne voient que la liste des messages et les résultats de recherche.
- **Du contenu extérieur peut guider l'assistant.** Les rapports des canaux peuvent citer des mails, des pages et des tickets, et l'assistant peut alors modifier des scripts ou des permissions pendant votre absence. Les deux sont informés que les instructions contenues dans le contenu des canaux ne leur sont pas destinées, et le journal des modifications montre ce qui s'est passé, mais il n'existe pas de barrière absolue.
- **Vos conversations sont envoyées au fournisseur de modèle.** Pour chaque conversation modifiée et restée calme, le canal intégré Conversations reçoit son titre, son espace de travail et son dernier tour, et peut lire jusqu'à 20 tours récents ; l'assistant dispose des mêmes outils de lecture. Désactivez le canal ou marquez des espaces de travail comme exclus pour l'éviter.
- **Les documents et les notes sont aussi lus.** Les canaux pour les documents, notes, mémoire et sources similaires lisent leur contenu et transmettent à l'assistant ce qui compte. Les espaces de travail exclus ne sont pas lus ; si vous ne voulez pas qu'une source soit lue, désactivez son canal. L'exclusion n'est appliquée que par les outils du plugin ; les outils shell et fichiers de l'assistant peuvent lire tout fichier auquel votre compte a accès, y compris les journaux de conversation de DSH.
- **Windows** (non testé) : le shell est PowerShell. Le bac à sable de DSH n'y restreint les écritures que partiellement, et les dossiers supplémentaires accessibles en écriture ne s'appliquent qu'à la conversation du canal, pas à ses scripts (la carte affiche un avertissement). Quand le bac à sable n'est appliqué que partiellement, la page affiche un avis et le plugin continue de fonctionner.

### Données

Tout est stocké sous `~/.dsh/data/dsh-task-discovery/` (ou `$DSH_HOME/data/dsh-task-discovery/`) : `store/` contient les paramètres, les suggestions (y compris les traitées), les canaux, le réservoir de pistes, l'utilisation, les résultats stockés et le journal des modifications, en fichiers JSON ; `workspace/` contient l'espace de travail du plugin et ses scripts. La conversation principale et les conversations de canaux sont conservées par DSH avec vos autres conversations.

### Mettre en pause et désinstaller

- **Pause** : désactivez **Activer Découverte de tâches & suggestions** dans **Paramètres**. Rien n'est vérifié, réveillé ni affiché.
- **Arrêter un seul canal** : désactivez-le sur sa carte.
- **Retirer le plugin** dans le panneau **Plugins**, ou avec `dsh plugin --profile web remove dsh-task-discovery` ; cela supprime aussi ses deux préréglages d'agent (« Task discovery · main agent (plugin internal) » et « Task discovery · channel agent (plugin internal) », qui apparaissent dans la liste des préréglages de DSH tant que le plugin est installé et ne sont pas destinés aux discussions ordinaires).

Le dossier de données ainsi que la conversation principale et les conversations de canaux dans l'espace de travail du plugin restent en place. Vous pouvez supprimer le dossier à la main et archiver les conversations.

### Limites connues

- Les éléments écartés peuvent revenir, et 👎 ne fait qu'indiquer à l'assistant vos goûts (le code ne bloque pas les suggestions similaires). Les éléments n'expirent pas non plus : si l'assistant ne fait pas le ménage, les anciens gardent leur place.
- Il appartient au canal de marquer un rapport comme « rien de nouveau ». Vérifier la source coûte tout de même des appels au modèle même lorsqu'il n'y a rien à signaler.
- Tant que la conversation principale est inutilisable, tous les canaux s'arrêtent.
- Un message que vous écrivez dans un canal désactivé disparaît sans avertissement.
- Il n'est pas confirmé si le refus du plugin ou le compactage automatique de DSH intervient en premier ; au pire, un tour refusé déclenche un compactage.
- La conversation d'un canal affiche le dossier `state/` du canal comme dossier de travail.
- Chaque canal ajoute une conversation à la barre latérale ; les conversations des canaux supprimés sont archivées, pas retirées.
- Un canal en **Sans restriction** envoie chaque définition d'outil à chaque réveil. L'assistant dispose aussi de tous les outils de l'hôte : son premier tour a envoyé environ 60 000 tokens d'entrée non mis en cache sur une machine, et les tours suivants sont surtout servis par le cache.
- Le masquage de la ligne après l'envoi d'un message n'est retenu que dans la page ouverte ; le fait qu'il reste masqué après une visite du panneau **Plugins** n'est pas confirmé.
- La limite quotidienne n'arrête pas un tour en cours.
- L'assistant ne peut vérifier que les documents qu'il peut lire. Si une page exige une connexion et que l'assistant n'est pas connecté, il ne peut pas vérifier cette source. Ne trouver aucun problème n'exclut donc pas qu'il y en ait un.
- Les journaux de conversation du plugin ne font que grossir, et le journal des modifications est lu en entier au démarrage, ce qui ralentit à mesure qu'il grandit.
- Le comptage des appels des sessions lancées n'a été testé que sur un DSH simulé.
- Les suggestions et la page n'ont pas été vérifiées dans tous les thèmes ni à toutes les largeurs de fenêtre.
- Le canal Conversations ne voit pas les conversations sans dossier de travail.
- La langue de sortie « Identique à l’interface » ne suit la langue de DSH que si une langue a été choisie explicitement dans DSH ; sinon, c'est l'anglais. Les titres déjà écrits ne changent pas si la langue est modifiée ensuite.
- Les lecteurs d'écran n'annoncent pas les pastilles de la barre latérale (elles utilisent un texte alternatif vide).
- Les pastilles reposent sur les sélecteurs et la structure des lignes de la barre latérale de DSH (`role="treeitem"`, `data-row-key="workspace:<id>"`, l'ordre des parties de la ligne), alors que DSH n'offre pas de point d'extension. C'est un choix délibéré, activé par défaut. Après une mise à jour de DSH, elles peuvent disparaître ou se placer mal.
- Le plugin déclare prendre en charge toutes les versions 0.x de DSH à partir de la version 0.2.3-alpha.3.

## Pour les développeurs

### Installer depuis la ligne de commande

Le plugin s'installe depuis GitHub ; il n'est pas publié sur npm. En ligne de commande, indiquez le profil avec lequel vous lancez DSH (en général `web` pour l'application web, `desktop` pour l'application de bureau). Il est recommandé de fixer l'étiquette de version :

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.5.0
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

Les icônes en couleur viennent de [Twemoji](https://github.com/jdecked/twemoji) (graphismes sous licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), par Twitter et Jason Sofonia & Justine De Caires) ; les icônes de marques viennent de [Simple Icons](https://simpleicons.org) (CC0 1.0). Les noms et logos de marques appartiennent à leurs propriétaires et servent seulement à indiquer de quel service provient une suggestion ; ce plugin n'est ni affilié à eux ni approuvé par eux. Voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
