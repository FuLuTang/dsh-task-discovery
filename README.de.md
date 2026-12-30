# Aufgabensuche & Vorschläge (DeepSeek-Harness-Plugin)

<p align="center"><strong><em>Save Your Attention</em></strong></p>

[English](README.md) · [中文](README.zh.md) · **Deutsch** · [Español](README.es.md) · [Français](README.fr.md) · [日本語](README.ja.md) · [Português](README.pt.md) · [Русский](README.ru.md)

---
<br>

## Ein proaktives Plugin

Inspiriert von einem ChatGPT-Plus/Pro-Extra: **personalisierte Startseiten-Vorschläge** (Personalized Homepage Suggestions).

Das Plugin sucht in DSH und auf diesem Rechner nach jedem Kanal, aus dem es Informationen holen kann. Es liest sie (nur lesend) und behält sie im Blick, um Arbeit zu finden, die Ihnen noch nicht aufgefallen ist.

Es schaut über neue Nachrichten hinaus. Etwas in einer unveränderten Quelle kann jetzt wichtig werden – wegen dem, woran Sie gerade arbeiten. Bei seinem Tagesrückblick geht das Hauptgespräch Notizen, Kanalberichte und offene Fragen durch, um Dinge zu finden, nach denen Sie selbst vielleicht nicht suchen würden, die aber Ihr nächstes Vorgehen verändern könnten.

## So sieht es aus

<table><tr><td align="center">

<img src="docs/media/suggestions-new-de.gif" alt="Neue Gesprächsseite: drei Vorschläge über dem Eingabefeld. Mit der Maus darüberfahren oder lange drücken für Details, Quelle und Prüfdatum. Ein Klick füllt den Prompt ins Eingabefeld ein, ohne ihn zu senden; Löschen des Texts holt die Vorschläge zurück.">

Die Startseite zeigt bis zu 3 Vorschläge, beginnend mit den eigenen Einträgen des aktuellen eigenen Arbeitsbereichs.<br>Danach folgen arbeitsbereichsübergreifend geschobene Einträge, dann globale Vorschläge.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-row-de.gif" alt="Bestehendes Gespräch: Ein Vorschlag klappt auf, seine Detailkarte, der Hinweis „Überspringen“ auf × und ein Klick, der den Prompt einfüllt">

In einem bestehenden Gespräch liegen die Vorschläge direkt über dem Eingabefeld.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-quiet-de.gif" alt="Sobald Sie tippen oder senden, klappen die Vorschläge ein; auf der neuen Gesprächsseite oder in einem anderen Gespräch erscheinen sie wieder">

Sobald Sie an die Arbeit gehen, treten die Vorschläge zur Seite.

</td></tr></table>

## Beliebige Kanäle

Ein Kanal kann alles sein, aus dem dieser Rechner Informationen holen kann: ein E-Mail-Plugin, Ihr Kalender, ein Cloud-Laufwerk, GitHub CLI, Slack, ein weiterer MCP-Server … Beim Start versucht der Agent, Kanäle selbst zu finden.
Hat er einen übersehen oder möchten Sie einen weiteren hinzufügen, sagen Sie es einfach dem **Hauptgespräch** im Arbeitsbereich des Plugins (`Aufgabensuche & Vorschläge`) in der Seitenleiste.

<table><tr><td align="center">

<img src="docs/media/channels-de.png" alt="Das Kanal-Panel auf der Plugin-Seite: E-Mail, Kalender, Cloud-Dokumente, GitHub, Gruppenchat, Kursportal und der eingebaute Kanal Gespräche, jeweils als eigene Karte">

Das Kanal-Panel auf der Plugin-Seite: eine Karte pro Kanal, die zeigt, wie seine letzte Prüfung lief.<br>Sie können ihn ein- und ausschalten, bearbeiten oder sofort prüfen lassen.

</td></tr></table>

## So funktioniert es

```mermaid
flowchart BT
  M--> |ermittelt| U["💡<br>Vorschläge<br>über dem Eingabefeld"]
  CH <--> M(("Hauptgespräch"))
  subgraph CH["-- Kanäle --<br>Konnektoren und Werkzeuge in DSH und auf diesem Rechner"]
    direction TD
    A["📧 E-Mail-Plugin"]
    B["📅 Kalender"]
    C["☁️ Cloud-Laufwerk"]
    D["🐙 GitHub CLI"]
    E["💬 Slack"]
    G["🔌 Weitere MCP-Server"]
    F["…und mehr"]
  end
```

Ein **Kanal** ist eine Stelle, die das Plugin für Sie beobachtet. Prüfskripte laufen nach Zeitplan ohne ein Modell. Entdecken sie eine Änderung, liest der Agent des Kanals (mit einem günstigeren Modell) sie und meldet dem Hauptgespräch, was wichtig ist. Kanäle prüfen ihre Quellen auch regelmäßig, selbst wenn die Skripte nichts finden.

Das **Hauptgespräch** verbindet die Kanäle. Es behält Ihre Projekte, Pläne und Fristen im Blick, wählt die wenigen Dinge aus, die sich am meisten lohnen, und zeigt sie über dem Eingabefeld. Bevorzugt werden Dinge, bei denen mehrere Quellen übereinstimmen, etwas fehlt oder eine Frist naht. Es ist ein ganz normales DSH-Gespräch. Öffnen Sie es in der Seitenleiste und sagen Sie zum Beispiel: „Behalte auch mein Schul-E-Mail-Postfach im Auge“ oder „Vorerst keine Vorschläge mehr zu Wohnen“.

Ein **Hinweis** ist ein kurzer Vermerk zu einer offenen Frage, warum sie wichtig ist und wo man nachsehen sollte. Sowohl Kanäle als auch das Hauptgespräch können einen hinterlegen. Beim **Tagesrückblick** wählt das Hauptgespräch das Wichtigste aus, fragt die Kanäle mit dem Material oder liest die Originale selbst und vergleicht die Ergebnisse. Für jeden geklärten Hinweis hält es ein Fazit fest. Nicht jede Antwort rechtfertigt einen Vorschlag.

Vorschläge gibt es in zwei Arten: **Erinnerungen** für Dinge, die zu tun oder weiterzuverfolgen sind, und **Funde** für bestätigte Erkenntnisse, die wissenswert sind. Für beide gilt dieselbe Reihenfolge. Ein Fund trägt unten in seiner Detailkarte die Kennzeichnung **Fund**.

Kanäle richten Sie nicht selbst ein. Das Hauptgespräch sucht Quellen, die dieser Rechner erreichen kann, schreibt die Prüfskripte, testet sie und schaltet sie ein. Zwei Kanäle sind eingebaut: **Gespräche** sucht nach Ihren unfertigen Gesprächen, und **Lokale Umgebung** nutzt ein vom Hauptgespräch geschriebenes Skript, um neue Werkzeuge und Quellen auf diesem Rechner zu bemerken, und weckt sich nur, wenn das Skript etwas Neues findet (ihre Titel in der Seitenleiste lauten „Kanal · Conversations“ und „Kanal · Local environment“; das Präfix richtet sich nach der Ausgabesprache zum Zeitpunkt der Erstellung).

<br><br>

---

---

<br>

<table align="center"><tr><td align="center"><strong>Alles darunter ist KI-geschrieben; Sie können es überspringen.</strong></td></tr></table>


## Erste Schritte

Voraussetzung ist DSH 0.x ab Version 0.2.3-alpha.3. Nur unter Linux getestet.

1. **Installieren**: Öffnen Sie in DSH das Panel **Plugins**, klicken Sie auf **Plugin hinzufügen**, wählen Sie **Installieren Sie ein Drittanbieter-Plugin**, geben Sie `https://github.com/FuLuTang/dsh-task-discovery` ein und klicken Sie auf **Installieren**.
2. **Zwei Modelle wählen**: Öffnen Sie die Plugin-Seite. Das geht über das Panel **Plugins** oder über den Link **Plugin-Einstellungen →** auf der neuen Gesprächsseite. Wählen Sie unter **Modelle** ein **Modell für Vorschläge**. Es macht nur wenige Aufrufe, ein starkes Modell passt gut. Wählen Sie außerdem ein **Modell zum Prüfen der Kanäle**. Es macht die meisten Aufrufe, deshalb reicht ein günstiges, schnelles Modell.
3. Klicken Sie auf **Hauptgespräch erstellen und starten**. Das Hauptgespräch beginnt sofort, Kanäle zu suchen und einzurichten, ohne nachzufragen. Ab dann schauen Sie einfach über das Eingabefeld.

Zum Ändern nutzen Sie die Plugin-Seite. Oder Sie sagen es dem Hauptgespräch, zum Beispiel: „Führe die beiden E-Mail-Kanäle zusammen“ oder „Senke das Tageslimit auf 100“.

## Kosten und Datenschutz

- **Nichts läuft und nichts kostet etwas**, bis Sie auf **Hauptgespräch erstellen und starten** klicken.
- **Prüfskripte nutzen kein Modell.** Das Lesen von Material, das erneute Prüfen einer Quelle und das Melden eines Überblicks nutzen das **Modell zum Prüfen der Kanäle**. Ein Kanal kann einen Bericht als „nichts Neues“ markieren, um ihn im Hauptgespräch zu speichern, ohne es zu wecken.
- **Tageslimit**: Standardmäßig stehen dem Plugin 300 Modellaufrufe pro Tag zur Verfügung. Die Prüfhäufigkeit ändert dieses Limit nicht. Ihre eigenen Chats zählen nicht. Die Ersteinrichtung, **Jetzt eine Prüfung starten** und **Jetzt prüfen** ignorieren das Limit. Siehe [Prüfhäufigkeit und Tageslimit](#die-plugin-seite).
- **Tagesrückblicke** nutzen das **Modell für Vorschläge**. Rückblicke und Rückfragen an Kanäle zählen zum täglichen Aufrufslimit. Reguläre Rückblicke finden standardmäßig höchstens einmal täglich statt, auf **Hoch** bis zu zweimal mit mindestens 6 Stunden Abstand. Sie können auch seltener stattfinden. Mit **Rückblicke pro Tag** auf 0 entfallen reguläre Rückblicke, Eröffnungsrückblicke und das Nachholen bei Ihrer Rückkehr. Die Kanäle prüfen weiter.
- **Ihre Daten bleiben auf diesem Rechner**, unter `~/.dsh/data/dsh-task-discovery/`. Gespräche verwaltet DSH. Das Plugin hat keinen eigenen Server. Was das Hauptgespräch und die Kanäle lesen (E-Mails, Dokumente und standardmäßig Ihre Gespräche), geht an den Modellanbieter, den Sie gewählt haben. Um eine Quelle herauszuhalten, schalten Sie ihren Kanal aus oder markieren Sie den Arbeitsbereich als ausgeschlossen.
- **Manche Markensymbole werden online geladen**: Markensymbole, die das Plugin nicht mitbringt (etwa Outlook, Teams, Slack), lädt Ihr Browser von theSVG über jsDelivr; jsDelivr kann dadurch sehen, welche Dienstnamen in Ihrer Oberfläche erscheinen. Schalten Sie auf der Plugin-Seite „Fehlende Markensymbole online laden“ aus, dann erscheinen nur Kacheln mit dem Anfangsbuchstaben und es gehen keine Anfragen nach außen.
- **Ihre E-Mails bleiben unverändert**: Der Assistent und die Kanäle können keine E-Mails senden, löschen oder verschieben. Eine gelesene Nachricht wird dadurch nicht als gelesen markiert. Siehe [Berechtigungen und Datenschutz](#berechtigungen-und-datenschutz).
- **Befehle nur von einer Freigabeliste**: Shell-Befehle in den Gesprächen des Plugins und Befehle, die Kanalskripte starten, laufen nur, wenn sie zur Freigabeliste des Plugins passen. Viele Lesezugriffe setzen auf dem Server ungelesene Zähler zurück. Der Assistent legt enge Regeln an, wenn er sicher ist, dass ein Befehl nichts ändert. Sie sehen und entfernen jede Regel. Siehe [Berechtigungen und Datenschutz](#berechtigungen-und-datenschutz).
- **Das Hauptgespräch handelt selbstständig**: Ohne nachzufragen kann es Kanäle anlegen, Skripte schreiben und einem Kanal Befehle erlauben. Jede Änderung landet im Änderungsprotokoll. Siehe [Berechtigungen und Datenschutz](#berechtigungen-und-datenschutz).
- **Jederzeit pausieren**: Schalten Sie in den **Einstellungen** des Plugins **Aufgabensuche & Vorschläge aktivieren** aus.

### Anonyme Statistiken

Unter **Einstellungen** → **Nutzungsdaten und Datenschutz** können Sie jederzeit per Schieberegler zwischen drei Stufen wählen. Beim ersten Start ist ohne Rückfrage **Basis** voreingestellt. **Aus** ist voreingestellt, wenn das System eine europäische Zeitzone verwendet (einschließlich Großbritannien und Schweiz), bei einer europäischen Systemsprache die Zeitzone UTC nutzt, `DO_NOT_TRACK=1` gesetzt ist oder die Telemetrie in DSH deaktiviert ist.

- **Aus**: Das Plugin sendet keine Statistiken und löscht sofort die lokale anonyme ID sowie noch nicht gesendete Daten.
- **Basis**: Höchstens eine anonyme Zusammenfassung pro Tag, **ohne Text**. Sie enthält nach Kategorie aufgeschlüsselt, wie oft Vorschläge angezeigt, angeklickt, geschlossen oder mit 👎 bewertet wurden. Hinzu kommen die Arten öffentlicher Werkzeuge, die Kanäle nutzen, sowie Anzahl und Dauer der Aufrufe. Die anonyme ID wechselt jeden Monat automatisch.
- **Mehr teilen**: Die anonyme ID bleibt bestehen, bis Sie auf eine niedrigere Stufe wechseln oder die Statistik ausschalten. Dann wird sie sofort gelöscht. Zusätzlich werden **bereinigte** Titel und Details der Vorschläge, **bereinigte** Kanalnamen sowie Zeitpunkt und Verbrauch jedes Durchlaufs übermittelt. Das Plugin ersetzt zunächst auf Ihrem Rechner URLs, E-Mail-Adressen, Telefonnummern, Kontokennungen, Schlüssel, Pfade, lange Zahlenfolgen und lokale Benutzer- und Kontonamen. Einmal täglich entfernt dann das für die Kanäle eingestellte Modell die Namen von Personen und Organisationen. Schlägt das fehl, wird an diesem Tag kein Text gesendet. Die Einstellungen zeigen eine Vorschau der lokalen Bereinigung.

Beide Stufen senden Statistiken an die EU-Region von PostHog. Sie enthalten weder Prompts noch Originaltexte aus E-Mails, Gesprächen oder Berichten, Links, lokale Pfade oder IP-Adressen. Der Server verwirft die IP-Adresse der Anfrage, ohne den Standort zu bestimmen.

## Ausführliche Referenz

### So funktioniert es im Detail

- **Ersteinrichtung**: Wenn Sie auf **Hauptgespräch erstellen und starten** klicken, legt das Plugin in seinem eigenen Arbeitsbereich ein Gespräch namens **Hauptgespräch** an (Titel, die das Plugin schreibt – dieser hier, die Kanalgespräche und der Name des Arbeitsbereichs – stehen in der Ausgabesprache zum Zeitpunkt ihrer Erstellung) und heftet es beim Erstellen an (Sie können es lösen; das Plugin heftet es nicht erneut an); der Assistent dort sortiert, was vorgeschlagen werden soll. Er richtet sofort alles ein, ohne nachzufragen: Er geht die Quellen zu Ihrer Arbeit und Ihrem Leben durch, die dieser Rechner erreichen kann (dabei bevorzugt er die Werkzeuge zum Lesen von Nachrichten, die Agenten schon haben, und die hier installierten CLIs und MCP-Server; Mails, Benachrichtigungen, Code-Repositories, Dokumente, Notizen, Gedächtnis, Aufgabenlisten und Chatverläufe zählen alle dazu), schreibt kleine Prüfskripte für sie, testet sie, schaltet sie ein und entwirft für jeden Ihrer Arbeitsbereiche einen Typ und eine Beschreibung. Jeder Kanal bekommt im Arbeitsbereich des Plugins ein Gespräch „Kanal · Name“ („Channel · …“, „Canal · …“ und so weiter in anderen Ausgabesprachen), das das günstigere Modell nutzt, um den Inhalt zu verstehen und die Fragen des Hauptgesprächs zu beantworten. Gibt es schon Kanäle, etwa nach dem Neuerstellen des Hauptgesprächs, erfährt es, welche an oder aus sind und wer das geändert hat, und prüft stattdessen diese. Diese erste Runde verbraucht Modellaufrufe und wird nicht durch das Tageslimit gebremst.
- **Nachholen**: Ein neu angelegtes oder neu erstelltes Kanalgespräch beginnt mit einem Überblick über seine Quelle. Es prüft die Quelle selbst auf noch offene oder laufende Angelegenheiten, die Sie betreffen – nicht nur auf Änderungen, die seine Skripte gefunden haben. Alle aktivierten Kanäle außer **Lokale Umgebung** tun dies, wenn Sie ein Hauptgespräch erstellen oder wenn die Prüfungen nach einer Pause mit mindestens einem Tag Rückstand wieder anlaufen. Sobald diese Runde endet und die Berichte eintreffen, geht das Hauptgespräch sie gemeinsam in einem Eröffnungsrückblick durch. Er zählt zu den Rückblicken des Tages, kann aber auch dann laufen, wenn Sie diese bereits aufgebraucht haben – vorausgesetzt, Rückblicke sind eingeschaltet und Sie haben noch Modellaufrufe übrig.
- **Prüfungen**: Direkt nach der Ersteinrichtung läuft eine Runde, danach laufen Skripte standardmäßig höchstens einmal pro Stunde. Änderungen wecken den Kanal. Alle Kanäle außer den eingebauten Kanälen **Gespräche** und **Lokale Umgebung** prüfen sich standardmäßig höchstens alle 6 Stunden selbst, wenn sie keine Skripte haben oder ihre Skripte weiterhin nichts finden. Standardmäßig frühestens alle 3 Tage geht das Hauptgespräch jede Art von Quelle durch, die dieser Rechner erreichen kann, um neue Kanäle zu finden (und wird daran erinnert, ein Skript für **Lokale Umgebung** zu schreiben, falls er eingeschaltet ist, aber noch keins hat). Scheitert die Einrichtung vor dem ersten Modellaufruf, gehen nicht zugestellte Berichte zurück in die Warteschlange, und das Plugin wartet 15 Minuten vor einem automatischen Neuversuch.
- **Ergebnisse**: Wenn das Gespräch eines Kanals eine Runde beendet, geht alles, was es in dieser Runde geschrieben hat (nicht seine Überlegungen oder Werkzeugaufrufe), zusammen mit dem Fehler, falls die Runde gescheitert ist (etwa fehlendes Guthaben, Ratenlimit, Verbindung, Ablehnung …), an das Hauptgespräch; eine Runde ohne beides meldet, dass sie ohne Text beendet wurde. Das gilt auch für Runden, die Sie selbst im Gespräch eines Kanals starten. Ist das Hauptgespräch beschäftigt, sieht es das Ergebnis beim nächsten Schritt; ist es untätig, wird es geweckt, um zu entscheiden, was es hinzufügt, aktualisiert oder entfernt. Eine als „nichts Neues“ markierte Runde wird dennoch im Hauptgespräch gespeichert, ohne es zu wecken. Das Hauptgespräch kann einem Kanal auch direkt eine Frage stellen, etwa ein Dokument zu lesen oder ein Detail zu prüfen, und erhält die Antwort in derselben Runde (ein fehlendes oder archiviertes Kanalgespräch wird zuerst neu angelegt). Nachdem es Skripte eines Kanals geschrieben oder geändert hat, führt es sie einmal aus und lässt das Kanalgespräch auswerten, was sie gefunden haben; so wird der Kanal von Anfang bis Ende getestet, auch bei der Ersteinrichtung; das Tageslimit und das Limit für gleichzeitig laufende Kanäle gelten weiterhin. Was es über Ihre Projekte, Pläne und Fristen erfährt, landet mit Quelle und Prüfzeitpunkt in seinen Notizen. Notizen können nach Themen in Abschnitte gegliedert sein.
- **Ihre Gespräche**: Der eingebaute Kanal Gespräche schaut sich Gespräche an, die sich geändert haben und seit mindestens 30 Minuten ruhig sind, höchstens alle 6 Stunden, gezählt ab dem ersten Lauf (ein Gespräch, das sich danach nie wieder ändert, wird nie gelesen). Pro Runde liest er höchstens 20 Gespräche und nutzt standardmäßig nur Werkzeuge des Plugins.
- **Lokale Umgebung**: startet ohne Skript; das Hauptgespräch schreibt eines (und wird bei der Ersteinrichtung sowie bei der Kanalsuche daran erinnert, falls der Kanal eingeschaltet ist, aber noch kein Skript hat), um neue Werkzeuge und Quellen auf diesem Rechner zu bemerken. Er liefert keinen Überblick und prüft sich nicht selbst, sondern wird nur geweckt, wenn sein Skript etwas Neues findet (sonst verbraucht er keine Aufrufe), und meldet es dem Hauptgespräch, damit es über einen neuen Kanal entscheiden kann.
- **Hinweise und Tagesrückblicke**: Die Sammlung fasst bis zu 30 offene Fragen. Jede kann ein Datum enthalten, vor dem eine Prüfung noch zu früh wäre. Selbst ohne Hinweise geht das Hauptgespräch seine Notizen und die letzten Berichte durch. Ist ein Kanal still geworden, während andere Quellen zeigen, dass Sie in diesem Bereich gerade aktiv sind, kann es den Kanal bitten, auf einem anderen Weg nachzusehen. Bestätigte Erkenntnisse, die es wert sind, geteilt zu werden, werden zu Vorschlägen; nützlicher Hintergrund wandert in die Notizen. Geklärte oder überholte Hinweise werden mit einem Fazit geschlossen. Das Hauptgespräch sucht auch nach Anforderungen, die noch niemand mit dem Ergebnis abgeglichen hat. Es liest beides und prüft, ob etwas fehlt.
- **Fristerinnerungen**: Für Fristen, die es verfolgt, kann der Assistent einmalige Erinnerungen mit den geplanten Aufgaben von DSH setzen. Sie gehen nur an das Hauptgespräch und erscheinen in DSHs Liste geplanter Aufgaben, wo Sie sie sehen und löschen können. Wird das Hauptgespräch archiviert, gelten seine Erinnerungen nicht mehr.
- **Nicht unterbrechen**: Kanäle werden auch dann geweckt, wenn das Hauptgespräch beschäftigt ist oder Sie dort gerade schreiben; ihre Ergebnisse werden beim nächsten Schritt hinzugefügt. Die eigenen Nachrichten des Plugins an das Hauptgespräch (Ihre Rückmeldungen, Rückblicke, die regelmäßige Suche nach neuen Kanälen) warten weiterhin, solange es beschäftigt ist oder Sie dort in den letzten 15 Minuten geschrieben haben. Höchstens zwei Kanäle laufen gleichzeitig, und das Tageslimit sowie die Notbremse gegen Ausreißer gelten wie bisher.
- **Ihre Klicks**: Klicks, × und 👎 gehen als Rückmeldung an das Hauptgespräch, jeweils mit einem Hinweis: × bedeutet „diesen vorerst überspringen“ und nicht unbedingt „kein Interesse“ (vielleicht wollten Sie andere Punkte sehen, oder die Information hat sich geändert); 👎 bedeutet „kein Interesse“: Sie wollen ähnliche Vorschläge nicht, wobei ein einzelnes Signal nicht zeigt, ob es am Thema, an der Quelle, an der Art der Aufgabe oder am Zeitpunkt liegt, sodass es keine ganze Richtung ausschließt; ein Klick hat nur den Prompt eingefüllt. Es werden höchstens 100 Rückmeldungen gespeichert; darüber hinaus werden die ältesten gelöscht, und das Hauptgespräch erfährt, wie viele es waren. Ein Kanal erhält pro Weckruf höchstens 50 Befunde, die restlichen warten. Alle drei Funde, die Sie hintereinander überspringen (👎 eingeschlossen), vergrößern den Abstand zwischen den Rückblickstagen um einen Tag, bis auf höchstens 4 Tage. Ein zweiter Rückblick am selben Tag bleibt davon unberührt. Ein Klick auf einen Fund hebt diese zusätzliche Wartezeit auf. Die automatische Anpassung bleibt aktiv.
- **Was ein Vorschlag enthält**: Der Titel beginnt mit dem, was zu tun ist und was Sie davon haben; Zeitangaben stehen meist erst in der Detailkarte (nur wenn sie direkt für die Entscheidung wichtig sind, stehen sie am Ende des Titels). Da Einträge mehrere Tage sichtbar bleiben, nutzen Termine innerhalb einer Woche den Wochentag und spätere ein konkretes Datum statt Wörtern wie heute oder morgen. Ein bis zwei Sätze auf der Karte erklären, warum es jetzt wichtig ist und welche Unsicherheiten Ihre Entscheidung beeinflussen könnten. Der beim Klicken eingefüllte Prompt gibt dem Assistenten genaue Quellen, Pfade, Prüfzeiten und Grenzen dafür mit, was er tun darf. Fehlt entweder die Erklärung oder der Prompt, springt das jeweils andere ein.
- **Erinnerungen und Funde**: Das Nachverfolgen einer bekannten Aufgabe oder die Prüfung, ob sie rechtzeitig erledigt wurde, gehört zu den Erinnerungen. Ein Fund ist etwas, nach dem Sie vielleicht nicht von selbst suchen würden, das aber nach Bestätigung Ihr nächstes Vorgehen verändert. Für Funde wird kein Platz reserviert.
- **Listen**: Jede Liste hat standardmäßig höchstens 6 Einträge. Ein Arbeitsbereich ist *eigener Bereich* (zuerst seine eigene Liste, dann geschobene Einträge und schließlich globale Vorschläge, sofern noch Platz ist), *allgemein* (geschobene Einträge und die globale Liste) oder *ausgeschlossen* (es wird nichts angezeigt, und seine Gespräche werden nicht gelesen); nicht eingeordnete Arbeitsbereiche zählen als allgemein. Bei etwas, das über seinen Arbeitsbereich hinaus wichtig ist (etwa einer nahen Frist), kann der Assistent einen Eintrag eines Arbeitsbereichs in alle Arbeitsbereiche außer den ausgeschlossenen schieben: Er steht hinter den Einträgen des aktuellen Arbeitsbereichs und vor den globalen, so blass wie ein globaler Eintrag; klicken Sie ihn anderswo an, öffnet sich ein neues Gespräch in seinem eigenen Arbeitsbereich mit eingefülltem Prompt, und im Titel verlinkte Gespräche werden als Verweise angehängt; konnte das neue Gespräch nicht geöffnet werden, wird der Eintrag nicht als angeklickt gezählt, bleibt in der Liste und weist darauf hin. Vorschläge laufen nicht ab: Ein Eintrag verschwindet, wenn Sie ihn anklicken oder × oder 👎 drücken, wenn sein Kanal meldet, dass die Sache erledigt ist (etwa ein zusammengeführter PR), oder wenn Sie oder der Assistent ihn schließen. Ein abgelehnter Eintrag kommt nie zurück, aber der Assistent darf dasselbe Thema später erneut vorschlagen; im Code verhindert das nichts.

### Wenn das Hauptgespräch nicht mehr funktioniert

Das Plugin nutzt ein Hauptgespräch und erstellt oder wechselt nie von sich aus zu einem anderen. Ist dieses Gespräch archiviert, sein Arbeitsbereich gelöscht oder sein Protokoll weg, **pausiert** das Plugin. Dann laufen keine Skripte, und kein Kanal wird geweckt. Die Vorschläge bleiben sichtbar und anklickbar. Alle Kanäle, Skripte und Daten bleiben erhalten. Schreiben Sie in der Zwischenzeit im Gespräch eines Kanals, läuft es trotzdem, und sein Ergebnis wird gespeichert (höchstens 50, die ältesten fallen weg), um es später zu verwenden. Fristerinnerungen für ein archiviertes Hauptgespräch gelten nicht mehr. Löschen Sie sie in DSHs geplanten Aufgaben.

Wird das Gespräch wieder aus dem Archiv geholt, nimmt das Plugin die Arbeit wieder auf. Ansonsten klicken Sie in den **Einstellungen** auf **Hauptgespräch neu erstellen**. Das neue Hauptgespräch übernimmt die vorhandenen Kanalgespräche mit ihrem Verlauf, erhält die gespeicherten Ergebnisse und beginnt damit, die bestehenden Kanäle zu prüfen.

### Was Sie sehen

- **Neue Gesprächsseite**: bis zu drei Zeilen ohne Rahmen und ohne Hintergrund; die Zeile unter dem Mauszeiger bekommt einen hellen Hintergrund. Die Liste ist zentriert und nicht breiter als das Eingabefeld; ihre Breite wird beim ersten Erscheinen nach der längsten Zeile festgelegt und wird danach nur noch mit dem Fenster schmaler, sodass ein später eintreffender längerer Eintrag mit Auslassungspunkten gekürzt wird.
- **Bestehendes Gespräch**: eine Zeile mit bis zu drei Einträgen, zentriert, wenn sie passen, und über die Breite verteilt, wenn nicht. Bei wenig Platz werden Einträge schmaler und klappen unter dem Zeiger oder bei langem Drücken auf; passen sie gar nicht, klappen sie zu einer Schaltfläche mit der Anzahl zusammen. Nachdem Sie in einem Gespräch eine Nachricht gesendet haben, bleibt die Zeile dort verborgen, bis Sie das Gespräch wechseln oder neu laden.
- **Ein- und Ausblenden**: Die Vorschläge klappen mit einer kurzen Animation (etwa 0,2 s) ein und aus, und auf der neuen Gesprächsseite gleiten Titel und Eingabefeld, statt zu springen. Ist „reduzierte Bewegung (reduce motion)“ in Ihrem System eingestellt, wechselt alles sofort.
- **Symbole**: Jeder Vorschlag hat ein farbiges Symbol davor. Der Assistent kann ein Emoji (als farbiges Twemoji-Symbol gezeichnet), einen gängigen Symbolnamen wie calendar oder mail (farbig gezeichnet, sofern ein passendes existiert) oder `brand:<name>` für das Logo des jeweiligen Dienstes nutzen (46 Stück, etwa GitHub, Gmail und Notion, in ihren Markenfarben; nahezu schwarze oder weiße Logos nutzen die Textfarbe, damit sie in beiden Designs sichtbar bleiben). Farbige Symbole werden bei Bedarf vom Plugin geladen; bis sie eintreffen, erscheint ein Liniensymbol.
- **Links** in einem Vorschlag sind gepunktet unterstrichen und haben ein kleines ↗ (bei Gesprächslinks ein kleines Gesprächssymbol). Verweilen Sie etwa 0,3 s auf einem Link, zeigt ein kleiner Hinweis das Ziel („Zu github.com gehen“, „Gespräch ‚…‘ öffnen“), statt der Detailkarte. Ein Weblink öffnet die Seite; ein Gesprächslink öffnet dieses Gespräch (nicht eine bestimmte Nachricht) und zeigt an, falls es nicht mehr existiert oder archiviert ist. Ein Klick auf eine andere Stelle der Zeile fügt den Prompt ein.
- **× und 👎**: × erscheint, wenn der Zeiger über der Zeile ist (auf dem Telefon immer), mit dem Tipp **Überspringen**: nicht jetzt, das Hauptgespräch kann es später wieder bringen. Das 👎 am rechten Ende der letzten Zeile der Detailkarte bedeutet **Kein Interesse**: grau bis zum Darüberfahren, dann rot mit einem Tipp; auf dem Telefon wirkt ein Tippen sofort, und beim ersten langen Drücken, das eine Karte öffnet, erscheint die Beschriftung einmal daneben. Beide Aktionen entfernen den Eintrag; sie sagen dem Hauptgespräch nur unterschiedliche Dinge.
- **Detailkarte**: Fahren Sie kurz darüber oder drücken Sie auf dem Telefon lange, um das Symbol, den vollständigen Titel mit Links und die Erklärung zu sehen. Scrollen Sie, um eine lange Erklärung zu lesen. Die Fußzeile zeigt den Geltungsbereich (**Arbeitsbereich**, **Global** oder **Aus · <Name>**), die Quelle (falls vorhanden), das Prüfdatum und 👎. Funde tragen zusätzlich die Kennzeichnung **Fund**. Verlinkt ein aus einem anderen Arbeitsbereich geschobener Eintrag im Titel auf ein Gespräch, füllt die Schaltfläche **Öffnen** (bzw. **<Titel> öffnen**) der Karte den Prompt in dieses bestehende Gespräch ein. Ein Klick auf den Eintrag selbst startet ein neues Gespräch im eigenen Arbeitsbereich des Eintrags. Globale und geschobene Einträge wirken heller.
- **Badges in der Seitenleiste**: Jede Arbeitsbereichszeile in der linken Seitenleiste zeigt, wie viele Einträge ihre eigene Liste hat. Globale Einträge zählen nicht mit. Bei 0 wird nichts gezeigt, über 99 steht „99+“. Die Zahl steht in einem gestrichelten Kreis in der Textfarbe der Zeile. Mit der Maus sitzt sie am Zeilenende und verschwindet beim Darüberfahren, bei Fokus oder wenn ein Menü offen ist. Auf dem Telefon bleibt sie links von den Schaltflächen der Zeile sichtbar. Gezeichnet wird sie über das eigene Stylesheet des Plugins. Die Seite von DSH wird weder gelesen noch verändert.
- **Verbindungsvorschlag**: Fragen Sie in verschiedenen Gesprächen über längere Zeit immer wieder nach Informationen aus derselben Quelle, auf die dieser Rechner nicht zugreifen kann oder bei der das bisherige Werkzeug häufig versagt, merkt sich das Plugin nur den Namen der Quelle oder des fehlenden Werkzeugs, nicht den Gesprächsinhalt. Erst nach genügend Anfragen und wenn das Plugin ein passendes Werkzeug mit einfacher Anmeldung gefunden und geprüft hat, erscheint am Ende der globalen Liste eine Karte. Sie erscheint nur, wenn genug Platz ist, ohne andere Vorschläge zu verdrängen oder schmaler zu machen. Es erscheint höchstens eine Karte auf einmal. Sie hat Vorrang vor dem Hinweis zum GitHub-Stern. Ein Klick öffnet das Hauptgespräch des Plugins mit einer vorbereiteten Bitte um Hilfe beim Einrichten. Das Plugin installiert nichts und meldet Sie nicht an. Wenn Sie auf × oder 👎 klicken oder die Karte ignorieren, spricht das Plugin das Thema in der Regel nicht mehr von sich aus an.
- **GitHub-Stern**: Nach etwa drei Tagen erscheint der globale Hinweis, dem Projekt einen Stern zu geben, nur dann, wenn die Liste bereits Vorschläge enthält und noch Platz frei ist. Er verdrängt keinen Vorschlag. Öffnen Sie den Hinweis oder klicken Sie auf × oder 👎, erscheint er nicht mehr. Nur dieser Browser speichert Ihre Entscheidung.
- Nichts wird angezeigt, solange das Eingabefeld Text oder Anhänge hat oder sich in einem Sonderzustand befindet. Auch in Subagent-Gesprächen im Seitenpanel wird nichts angezeigt. Ein Fehler in einem Teil, etwa in einem Eintrag, der Zeile oder den Abzeichen, betrifft nur diesen Teil.

### Die Plugin-Seite

- **Einstellungen**: der Schalter **Aufgabensuche & Vorschläge aktivieren**, die beiden Modelle, Status und Erstellungsschaltfläche des Hauptgesprächs, **Prüfhäufigkeit**, das Tageslimit und die übrigen Werte unten, die Anzahl angezeigter Vorschläge, die Listengröße, die **Ausgabesprache** (eine der acht Oberflächensprachen von DSH: Chinesisch, Englisch, Deutsch, Spanisch, Französisch, Japanisch, Portugiesisch oder Russisch, oder **Wie die Oberfläche**; die Seite und die Schaltflächen des Plugins folgen der Oberflächensprache von DSH, ebenfalls in diesen acht Sprachen), **Badges in der Seitenleiste** (standardmäßig an, im Browser für alle Tabs gespeichert) und **Layout-Vorschau** (zeigt Beispielvorschläge, darunter einen Fund, sowie Beispiel-Badges nur im aktuellen Browser, ohne echte Daten zu lesen oder zu schreiben). Auf breiten Bildschirmen stehen die Gruppen **Modelle**, **Betrieb und Häufigkeit** und **Anzeige** in mehreren Spalten.
- **Kanäle**: eine Karte pro Kanal mit Schalter und Löschen-Schaltfläche. Ein Klick auf eine Karte öffnet die Bearbeitung und lässt die Skripte laufen. Dazu gibt es **Jetzt prüfen** (weckt ihn sofort, nutzt Modellaufrufe und ignoriert das Tageslimit; bei **Gespräche** nur, wenn noch ein Überblick oder geänderte Gespräche ausstehen) oder **Kanalgespräch öffnen**. Ausgeschaltete Kanäle haben einen gestrichelten Rahmen und das Etikett **Deaktiviert**.
- **Nutzung**: die heutigen Aufrufe gegen das Limit sowie Aufrufe und Tokens der letzten 30 Tage.
- **Vorschlagslisten** und **Erledigte Vorschläge**: aktuelle Einträge umordnen oder schließen; angeklickte, übersprungene, abgelehnte und geschlossene Vorschläge durchsuchen und vor einem Datum löschen.
- **Arbeitsbereiche**: Typ und Beschreibung jedes Arbeitsbereichs.
- **Änderungsprotokoll**: jede Änderung an Kanälen, Arbeitsbereichen und Einstellungen, und ob sie von der Seite oder vom Assistenten stammt.
- **Hauptgespräch öffnen** und **Jetzt eine Prüfung starten** (ignoriert das Tageslimit).

**Kanäle ein- und ausschalten.** Neue Kanäle sind eingeschaltet. Sie und der Assistent können beide umschalten; ein Schalter, den Sie auf der Seite betätigt haben, zeigt auf der Karte **Manuell**, und der Assistent kann diesen Schalter nur in einer Runde ändern, die Sie selbst starten. Ein ausgeschalteter Kanal behält seine Einstellungen und sein Gespräch, wird nicht geweckt, und seine Skripte laufen nicht; der Assistent sieht ihn weiterhin, kann aber keine Nachrichten mit ihm austauschen. Eine Nachricht, die Sie in seinem Gespräch schreiben, wird gestoppt, bevor ein Modell aufgerufen wird, und verschwindet einfach ohne Hinweis.

**Kanäle löschen und zusammenführen.** Ein gelöschter Kanal (ob auf der Seite oder durch den Assistenten) wird gestoppt, sein Gespräch wird archiviert, seine Skripte und sein Ordner werden gelöscht. **Das lässt sich nicht rückgängig machen.** Seine Vorschläge bleiben, und ein Eintrag mit seiner ID und seinem Namen bleibt bestehen. Die beiden eingebauten Kanäle (**Gespräche** und **Lokale Umgebung**) lassen sich nicht löschen, nur ausschalten. Der Assistent löscht Kanäle nur, wenn Sie darum bitten; auf Wunsch führt er Kanäle zusammen, verschiebt dabei die verbleibenden Vorschläge und was sie verfolgen zum Zielkanal und kann Skripte mit ihren Dateien und ihrem Fortschritt zwischen Kanälen verschieben. Ist ein Kanal in Ordnung, aber sein Gespräch wurde archiviert oder ist weg, wird beim nächsten Termin ein neues Gespräch angelegt.

**Modelle.** Ein Kanal kann ein eigenes Modell haben, statt des Standardmodells. Ändern Sie das Modell auf der Seite, wechseln geladene Gespräche sofort, die anderen beim nächsten Wecken. Ändern Sie das Modell innerhalb des Hauptgesprächs oder des Gesprächs eines Kanals, wird die Änderung auf die Seite zurückgeschrieben (bei einem Kanal als eigenes Modell, sodass er dem Standard nicht mehr folgt). DSH selbst ändert Ihr globales Standardmodell, wenn Sie in einem Gespräch das Modell wechseln; das Plugin greift dort nicht ein. Gesprächstitel werden einmal beim Erstellen festgelegt, in der Ausgabesprache des Plugins (auf Deutsch **Hauptgespräch** und „Kanal · <Name>“, auf Englisch Main conversation und Channel · <name>, auf Chinesisch 主对话 und 渠道 · <name> usw.); Umbenennen schadet nichts, denn das Plugin verfolgt Gespräche über ihre ID.

**Prüfhäufigkeit und Tageslimit.**

Der Schieberegler begrenzt die Prüfhäufigkeit auf **Niedrig**, **Mittel** oder **Hoch**. Die fünf Balken darunter zeigen die tatsächliche Prüfhäufigkeit der Kanäle an. Sie lassen sich nicht verstellen. Ein kurzer Satz erklärt den Wert.

Das Plugin berücksichtigt, wann Sie die Seite öffnen oder wieder aufrufen, Nachrichten senden und auf Vorschläge reagieren (Klick, Überspringen oder 👎). Auch die Zahl der jüngsten Änderungen zählt. Es prüft je nach Bedarf häufiger oder seltener, nie über Ihrer Grenze und nie so selten, dass die Prüfungen ganz ausfallen. Nach einigen Tagen Abwesenheit prüfen Kanäle unter Umständen nur noch alle ein bis zwei Tage. Bei niedriger Frequenz werden fällige Kanäle gemeinsam geprüft und ihre Berichte zusammen übermittelt.

Waren Sie mindestens 24 Stunden weg, holt der nächste Rückblick automatisch nach, was Sie verpasst haben. Gültige Vorschläge bleiben, abgelaufene werden geschlossen. Gibt es danach noch etwas zu tun, erscheint dafür ein neuer Vorschlag.

Die Tabelle zeigt für jede Stufe die höchste Prüfhäufigkeit, keinen festen Zeitplan.

| | Niedrig | Mittel (Standard) | Hoch |
|---|---|---|---|
| Intervall der Prüfskripte | 120 Min. | 60 Min. | 30 Min. |
| Prüfintervall der Kanäle (auch Kanäle ohne Skripte) | 12 Std. | 6 Std. | 3 Std. |
| Prüfintervall der Gespräche | 12 Std. | 6 Std. | 2 Std. |
| Grundwartezeit für Rückmeldungen | 12 Std. | 6 Std. | 2 Std. |
| Neue Kanäle suchen alle | 7 Tage | 3 Tage | 1 Tag |
| Rückblicke pro Tag | 1 Mal | 1 Mal | 2 Mal |

Ein Stufenwechsel setzt diese sechs Werte, nicht das **Tageslimit**. Änderungen der Intervalle in den erweiterten Einstellungen ändern die Stufe nicht. Wer zuvor **Benutzerdefiniert** gewählt hatte, sieht jetzt **Mittel** und behält die bisherigen Werte.

Der Schieberegler basiert auf [zanwei/chatgpt-model-selector](https://github.com/zanwei/chatgpt-model-selector) (MIT).

Jede Runde schließt alle Skripte ab, bevor Kanäle geweckt werden. Kanäle, die das Hauptgespräch nach einer Skriptänderung testen möchte, kommen zuerst, gefolgt von denen, bei denen ein Überblick fällig ist, und dann die übrigen. Innerhalb jeder Gruppe kommen die am längsten wartenden Kanäle zuerst dran, sodass sie sich abwechseln, wenn Aufrufe knapp werden. Ein fehlgeschlagener Weckruf, der Aufrufe verbraucht hat, zählt als Runde. Werden Modelle nicht verfügbar, laufen die Skripte weiter, und Erkenntnisse warten, bis die Modelle zurückkehren.

Bei 75 % des Tageslimits pausieren automatische Nachprüfungen bei Kanälen ohne Änderungen oder ohne Skripte sowie die regelmäßige Suche nach neuen Kanälen.

Das Tageslimit zählt die Modellaufrufe, für die das Plugin verantwortlich ist, je einen pro Modellantwort: Kanalrunden, die das Plugin oder Rückfragen des Hauptgesprächs starten, Runden des Hauptgesprächs ohne Nachricht von Ihnen (Ergebnisse, Rückmeldungen, die Suche nach Kanälen, Rückblicke und die Ersteinrichtung), das Verdichten des Hauptgesprächs sowie Gespräche, die in diesen Runden gestartet werden. Runden, die Sie selbst im Hauptgespräch oder im Gespräch eines Kanals starten, zählen nicht und werden nicht begrenzt (die spätere Runde des Hauptgesprächs, die das Ergebnis empfängt, zählt aber mit). Ist das Limit erreicht, wird bis Mitternacht Ortszeit kein Kanal automatisch geweckt, das Hauptgespräch bekommt keine Rückmeldungen oder Kanal-Suchnachrichten, kein Rückblick beginnt, und nichts wird verdichtet; die Skripte laufen weiter. Berichte, die in dieser Zeit eintreffen und das Hauptgespräch wecken würden, warten in der Warteschlange (bis zu 50 Berichte, die ältesten fallen zuerst weg) und werden übergeben, sobald das Limit zurückgesetzt ist; ein als „nichts Neues“ markierter Bericht wird weiterhin im Hauptgespräch gespeichert, ohne es zu wecken. Eine laufende Runde wird nicht gestoppt, sondern einmal gebeten, zum Abschluss zu kommen, deshalb kann ein Tag etwas über dem Limit enden. **Jetzt eine Prüfung starten**, **Jetzt prüfen** und die Ersteinrichtung ignorieren das Limit. Außerdem bricht eine Sicherung gegen Ausreißer jede gezählte Runde bei 100 Aufrufen oder 40 Minuten ab (gestartete Gespräche eingeschlossen); danach werden Ergebnisse ebenfalls gespeichert, ohne das Hauptgespräch zu wecken.

**Verdichtung.** Das Hauptgespräch wird nach 50 Minuten Leerlauf verdichtet, sobald es mindestens 8.000 Tokens und mindestens 40 % des Kontextfensters seines Modells belegt (ist das Fenster unbekannt, entscheiden die ersten beiden Bedingungen); geprüft wird regelmäßig und vor jedem Wecken. Die Kanalgespräche nutzen die automatische Verdichtung von DSH bei 25 % des Kontextfensters.

### Kanäle und Prüfskripte

Ein Kanal hat einen Namen, ein Symbol (einen eingebauten Symbolnamen, ein Emoji oder `brand:<name>` für das Logo eines Dienstes), Anweisungen, eine einzeilige Angabe **So nutzen andere Unterhaltungen es** (was die Quelle enthält und mit welchem Befehl oder Werkzeug man sie erreicht; jedes andere Gespräch auf diesem Rechner sieht die Zeilen der aktivierten Kanäle, damit eine Aufgabe dort weiß, wo sie nachsehen kann), optionale Prüfskripte, **Erlaubte Werkzeuge**, **Befehle erlauben (Shell)**, Umgebungsvariablen für die Skripte, zusätzliche beschreibbare Ordner und optional ein Modell. Der Assistent kann nachsehen, welche Werkzeuge auf diesem Rechner ein Kanal nutzen könnte.

**Erlaubte Werkzeuge** hat drei Einstellungen:

- **Nur Werkzeuge des Plugins** (Standard für auf der Seite erstellte Kanäle und für **Gespräche**): Alle Kanäle können Hinweise anlegen und Berichte als „nichts Neues“ markieren, unabhängig von der Freigabeliste. Der Kanal **Gespräche** erhält zusätzlich Werkzeuge zum Lesen von Gesprächen.
- **Werkzeuge des Plugins + aufgelistete Werkzeuge**, zum Beispiel `read`, `grep`, `web_fetch`. Unbekannte Namen werden ignoriert.
- **Keine Einschränkung** (was der Assistent bekommt, wenn er einen Kanal ohne Liste anlegt): jedes Werkzeug, das DSH anbietet, oft über 200. Alle werden mit jedem Modellaufruf gesendet. Das kostet bei jedem Wecken Eingabe-Tokens.

Shell-Werkzeuge bleiben gesperrt, solange **Befehle erlauben (Shell)** aus ist. Sitzungen, die ein Kanal startet, bekommen dieselben Einschränkungen.

Prüfskripte sind der günstige Weg, Änderungen zu bemerken. Ein gewöhnlicher Kanal ohne Skripte wird einfach im Prüfintervall geweckt. Ein Skript, das bei jedem Lauf etwas meldet, weckt den Kanal bei jeder Runde und verbraucht Aufrufe.

<details>
<summary>Ein Prüfskript schreiben</summary>

Skripte liegen im Datenordner des Plugins unter `workspace/channels/<channel id>/scripts/`. Standardmäßig darf nur `workspace/channels/<channel id>/state/` beschrieben werden. Sie laufen als argv-Array ohne Shell, im Ordner des Kanals, innerhalb der Sandbox von DSH. Ist die Sandbox nicht verfügbar, laufen skriptgesteuerte Kanäle nicht, und die Seite sagt das. `argv[0]` mit dem Wert `node` bedeutet DSHs eigenes Node. Zeitlimit: standardmäßig 60 s, höchstens 600 s. Umgebung: `TD_CHANNEL_ID`, `TD_STATE_DIR` und die Variablen, die der Kanal weitergibt. Zeitangaben sind Millisekunden seit der Unix-Epoche.

Eingabe (stdin):

```json
{ "progress": null, "anchors": [{ "externalId": "…", "url": "https://…" }], "now": 1733300000000 }
```

`progress` ist das, was das Skript beim letzten Mal zurückgegeben hat (`null` beim ersten Mal). `anchors` sind die Dinge, auf die sich die aktuellen Vorschläge dieses Kanals beziehen.

Ausgabe im JSON-Modus (stdout):

```json
{
  "items": [{ "externalId": "…", "url": "https://…", "time": 1733300000000, "text": "…" }],
  "anchors": { "<externalId>": "open" },
  "progress": {}
}
```

- `items`: neue Befunde. Leer oder fehlend heißt: nichts Neues, und es wird kein Modell aufgerufen. Nur `text` ist nötig.
- `anchors`: `open`, `closed` oder `unknown`. `closed` entfernt den Vorschlag dazu.
- `progress`: wird gespeichert und beim nächsten Mal zurückgegeben. Lassen Sie es weg, bleibt der alte Wert.

Ein Exit-Code ungleich null, ein Timeout, mehr als 256 KB Ausgabe oder ungültiges JSON gelten als Fehler. Dann wird der Fortschritt nicht weitergeschaltet, und der Fehlerzähler des Kanals steigt.

Im Snapshot-Modus gibt das Skript beliebigen Text aus. Weicht dessen SHA-256-Hash vom letzten Lauf ab, wird der Text (bis 16 KB) zu einem neuen Eintrag. Der erste Lauf speichert nur den Hash.

Beispiel (`scripts/node-releases.mjs`, argv `["node", "scripts/node-releases.mjs"]`):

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

### Berechtigungen und Datenschutz

- **Hauptgespräch**: keine zusätzliche Sandbox. Es behält den Berechtigungsmodus, den Sie ihm in DSH geben. In Runden ohne Nachricht von Ihnen wird die Genehmigung vor dem ersten Schritt auf `never` gesetzt. Alles, was Ihre Genehmigung braucht, wird dann abgelehnt. Die Genehmigung wird wiederhergestellt, wenn die Runde endet. Ebenso wird sie wiederhergestellt, wenn Ihre Nachricht sich der Runde anschließt, und nach einem Absturz von DSH beim nächsten Start.
- **Was der Assistent darf**: Shell, Dateien lesen und schreiben, Dateisuche, das Web und jedes Werkzeug, das DSH allen Agenten gibt (MCP, E-Mail …). Ohne Nachfrage kann er Kanäle anlegen, Skripte schreiben, einem Kanal Befehle erlauben, beschreibbare Ordner hinzufügen, Kanäle umschalten und die meisten Einstellungen ändern; alles landet im Änderungsprotokoll. Nur in einer Runde, die Sie selbst starten, darf er Kanäle löschen oder zusammenführen, einen Schalter überschreiben, den Sie von Hand umgelegt haben, oder das tägliche Aufrufslimit, die Rückblicke pro Tag, die Sicherung gegen Ausreißer, die Prüfhäufigkeit-Stufe oder den Debug-Schalter ändern.
- **Kanalgespräche und Skripte**: beschränkt auf das Schreiben im Ordner `state/` des Kanals und in dessen zusätzliche beschreibbare Ordner (DSHs beschreibbarer Workspace-Modus). Die Genehmigung ist fest auf `never` gesetzt, auch in Runden, die Sie dort selbst starten; einen Schalter für volle Berechtigung gibt es nicht. Ihre eigenen Werkzeuge sind Nur-Lese-Dateiwerkzeuge und Web-Werkzeuge, dazu die Shell, falls erlaubt; bei **Keine Einschränkung** bekommen sie zusätzlich die Werkzeuge, die DSH allen Agenten gibt, die die Dateisandbox nicht einschränkt. Ist Befehle aus, werden nur DSHs eigene Befehls- und Terminal-Werkzeuge anhand ihres Namens gesperrt; bei **Keine Einschränkung** funktioniert ein Befehls-Werkzeug eines anderen Plugins mit anderem Namen weiterhin.
- **Die Sandbox schränkt den Netzwerkzugriff nicht ein.** Was ein Befehl außerhalb tut, begrenzt die Befehls-Freigabeliste unten, nicht die Sandbox.
- **Befehls-Freigabeliste.** Ein Shell-Befehl im Hauptgespräch oder in einem Kanalgespräch läuft nur, wenn jeder Teil des Befehls (getrennt an `;`, `&&`, `||`, `|` und Zeilenumbrüchen) einer Regel der Liste entspricht, einem regulären Ausdruck über den ganzen Teil. Nicht vorab prüfbare Konstrukte werden abgelehnt: `$(…)`, Backticks, `eval`, `source`, `sh -c`, Here-Dokumente, Subshells, Umleitungen außerhalb des Arbeitsordners. Die eingebauten Regeln decken Befehle ab, die nur lesen: lokale Textwerkzeuge, `git` status/log/diff/show/ls-remote und das Auflisten von Branches, `gh` view/list/search und `gh api` mit GET, `bili feed notifications`, mit globalen Optionen davor, die nichts ändern (`git -C <dir>`, `--no-pager`, anzeigende `-c`-Einstellungen; `gh -R/--repo`; `bili --compact/--pretty/--raw`). `git fetch` ist nicht eingebaut: Es ändert zwar nichts auf dem Remote, schreibt aber die Remote-Tracking-Referenzen Ihres eigenen Repositorys. Ein abgelehnter Kanal kann im Bericht das Hauptgespräch um Hilfe bitten; das Hauptgespräch fügt eine enge Regel mit Begründung nur hinzu, wenn es sicher ist, dass der Befehl keinen äußeren Zustand verändert, und sagt dem Kanal andernfalls warum. Inhalte, die schon durch Lesen als erledigt gelten, werden nur über ihre ungelesenen Zähler beobachtet. Die Seite des Plugins listet jede Regel mit Quelle (eingebaut, vom Assistenten hinzugefügt, von Ihnen hinzugefügt) und Begründung; Sie können Regeln hinzufügen und entfernen, und jede Änderung steht im Änderungsprotokoll. Prüfskripte sind Node- oder Python-Programme oder ein einzelner erlaubter Befehl; andere Interpreter (bash, sh, ruby, perl …) werden beim Schreiben eines Skripts abgelehnt, und ein älteres Skript, das einen davon nutzt, läuft nicht (seine Fehlermeldung sagt warum, und das Hauptgespräch wird gebeten, es neu zu schreiben). Während sie laufen, unterliegen Skripte derselben Liste. Node-Skripte laden einen Wächter, der jeden Befehl prüft, den sie starten (auch mit absoluten Pfaden und zur Laufzeit gebauten Argumenten), und `fetch`-, `http`- und `https`-Anfragen ablehnt, die nicht GET oder HEAD sind; Python-Skripte bekommen dasselbe über `sitecustomize` (`subprocess`, `os.system`, `os.exec*`, `os.spawn*` und `http.client`, das `urllib`, `urllib3` und `requests` nutzen); Werkzeuge auf der Liste und gängige Netzwerkwerkzeuge (`curl`, `wget` …) werden im `PATH` durch Stellvertreter ersetzt, die den Befehl zuerst prüfen. Eine Ablehnung beendet den Lauf, und die Fehlermeldung des Skripts zeigt den abgelehnten Befehl oder die Anfrage; das Hauptgespräch wird einmal informiert (erneut erst, nachdem sich der abgelehnte Befehl geändert hat oder das Skript dazwischen einmal funktioniert hat) und entscheidet, ob es ihn erlaubt oder das Skript ändert. Ein Skript, dessen argv selbst ein Befehl ist, wird beim Schreiben ebenfalls geprüft, und Python, das mit `-I`, `-E` oder `-S` gestartet wird (was `sitecustomize` überspringen würde), wird abgelehnt. Was das nicht verhindert: die Hilfsprogramme eines direkten Befehls oder ein Programm, das er über einen absoluten Pfad startet; Netzwerkzugriffe, die nicht über diese Bibliotheken laufen (Raw Sockets, andere HTTP-Clients); unter Windows die `PATH`-Stellvertreter; und GET-Anfragen, die von sich aus den Zustand ändern — dagegen helfen nur die Freigabeliste und die Anweisungen.
- **Ihre E-Mails bleiben unverändert.** Der Assistent und die Kanäle können keine E-Mails senden, beantworten, entwerfen, planen, markieren, verschieben oder löschen, und eine Nachricht dürfen sie nur öffnen, ohne sie als gelesen zu markieren; das Plugin erzwingt das bei jedem Werkzeugaufruf, nicht nur durch Anweisungen. Bei einem Mail-Plugin, das nicht ohne Markierung als gelesen lesen kann, sehen sie nur die Nachrichtenliste und die Suchergebnisse.
- **Äußere Inhalte können den Assistenten lenken.** Kanalberichte können E-Mails, Seiten und Issues zitieren, und er kann dann Skripte oder Berechtigungen ändern, während Sie abwesend sind. Beide sind angewiesen, dass Anweisungen in Kanalinhalten nicht für sie bestimmt sind, und das Änderungsprotokoll zeigt, was passiert ist, aber eine harte Sperre gibt es nicht.
- **Ihre Gespräche gehen an den Modellanbieter.** Für jedes geänderte, ruhige Gespräch bekommt der eingebaute Kanal Gespräche Titel, Arbeitsbereich und letzte Runde. Er kann bis zu 20 aktuelle Runden lesen. Der Assistent hat dieselben Lesewerkzeuge. Um das zu verhindern, schalten Sie den Kanal aus oder markieren Arbeitsbereiche als ausgeschlossen.
- **Dokumente und Notizen werden ebenfalls gelesen.** Kanäle für Dokumente, Notizen, Gedächtnis und ähnliche Quellen lesen deren Inhalt und geben das Wichtige an den Assistenten weiter. Ausgeschlossene Arbeitsbereiche werden nicht gelesen. Wenn eine bestimmte Quelle nicht gelesen werden soll, schalten Sie ihren Kanal aus. Der Ausschluss wird nur von den Werkzeugen des Plugins durchgesetzt. Die Shell- und Dateiwerkzeuge des Assistenten können jede Datei lesen, auf die Ihr Konto Zugriff hat, auch die Protokolle der DSH-Gespräche.
- **Windows** (nicht getestet): Die Shell ist PowerShell. Die Sandbox von DSH beschränkt Schreibzugriffe dort nur teilweise. Zusätzliche beschreibbare Ordner gelten nur für das Gespräch des Kanals, nicht für seine Skripte. Die Karte zeigt dafür eine Warnung. Ist die Sandbox nur teilweise durchgesetzt, zeigt die Seite einen Hinweis, und das Plugin läuft weiter.

### Daten

Alles liegt unter `~/.dsh/data/dsh-task-discovery/` (oder `$DSH_HOME/data/dsh-task-discovery/`): `store/` enthält Einstellungen, Vorschläge (auch erledigte), Kanäle, die Hinweis-Sammlung, Nutzung, gespeicherte Ergebnisse und das Änderungsprotokoll als JSON-Dateien; `workspace/` enthält den Arbeitsbereich des Plugins und seine Skripte. Das Hauptgespräch und die Kanalgespräche verwaltet DSH zusammen mit Ihren anderen Gesprächen.

### Pausieren und Deinstallieren

- **Pausieren**: Schalten Sie in den **Einstellungen** **Aufgabensuche & Vorschläge aktivieren** aus. Dann wird nichts geprüft, geweckt oder angezeigt.
- **Einen Kanal anhalten**: Schalten Sie ihn auf seiner Karte aus.
- **Das Plugin entfernen** im Panel **Plugins** oder mit `dsh plugin --profile web remove dsh-task-discovery`; dabei werden auch seine beiden Agenten-Voreinstellungen entfernt („Task discovery · main agent (plugin internal)“ und „Task discovery · channel agent (plugin internal)“, die in DSHs Voreinstellungsliste stehen, solange das Plugin installiert ist, und nicht für gewöhnliche Chats gedacht sind).

Der Datenordner sowie das Hauptgespräch und die Kanalgespräche im Arbeitsbereich des Plugins bleiben erhalten. Sie können den Ordner von Hand löschen und die Gespräche archivieren.

### Bekannte Einschränkungen

- Übersprungene Einträge können zurückkommen, und 👎 teilt dem Assistenten nur Ihren Geschmack mit (der Code blockiert keine ähnlichen Vorschläge); auch Einträge laufen nie ab: Räumt der Assistent nicht auf, behalten alte Einträge ihren Platz.
- Ob ein Bericht als „nichts Neues“ markiert wird, liegt beim Kanal. Das Prüfen der Quelle kostet trotzdem Modellaufrufe, auch wenn es nichts zu melden gibt.
- Solange das Hauptgespräch nicht nutzbar ist, stoppen alle Kanäle.
- Eine Nachricht, die Sie in einen ausgeschalteten Kanal schreiben, verschwindet ohne Hinweis.
- Ob die Ablehnung des Plugins oder die automatische Verdichtung von DSH zuerst läuft, ist nicht bestätigt; schlimmstenfalls löst eine abgelehnte Runde eine Verdichtung aus.
- Ein Kanal-Gespräch zeigt den Ordner `state/` des Kanals als Arbeitsordner.
- Jeder Kanal fügt der Seitenleiste ein Gespräch hinzu; die Gespräche gelöschter Kanäle werden archiviert, nicht entfernt.
- Ein Kanal mit **Keine Einschränkung** sendet bei jedem Wecken jede Werkzeugdefinition mit. Der Assistent hat außerdem alle Host-Werkzeuge: Seine erste Runde schickte auf einem Rechner etwa 60.000 ungecachte Eingabe-Tokens, spätere Runden sind meist Cache-Treffer.
- Dass die Zeile nach dem Senden einer Nachricht verborgen bleibt, wird nur in der offenen Seite gemerkt; ob sie nach einem Besuch im Panel **Plugins** verborgen bleibt, ist nicht bestätigt.
- Das Tageslimit stoppt eine laufende Runde nicht.
- Der Assistent kann nur Material prüfen, das er lesen kann. Erfordert eine Seite eine Anmeldung und der Assistent ist nicht angemeldet, lässt sich diese Quelle nicht überprüfen. Kein Problem zu finden schließt also eines nicht aus.
- Die Protokolle der Plugin-Gespräche wachsen nur, und das Änderungsprotokoll wird beim Start vollständig gelesen, was mit der Zeit langsamer wird.
- Das Zählen der Aufrufe gestarteter Sitzungen wurde nur gegen ein simuliertes DSH getestet.
- Die Vorschläge und die Seite wurden nicht in jedem Design und bei jeder Fensterbreite geprüft.
- Der Kanal Gespräche sieht keine Gespräche ohne Arbeitsordner.
- Die Ausgabesprache **Wie die Oberfläche** folgt der Sprache von DSH nur, wenn in DSH ausdrücklich eine Sprache gewählt wurde; sonst gilt Englisch. Bereits geschriebene Titel ändern sich nicht, wenn Sie die Sprache später umstellen.
- Bildschirmleser melden die Seitenleisten-Abzeichen nicht (sie verwenden leeren Alternativtext).
- Die Abzeichen hängen von Selektoren und der Zeilenstruktur der DSH-Seitenleiste ab (`role="treeitem"`, `data-row-key="workspace:<id>"`, Reihenfolge der Zeilenteile), wo DSH keinen Erweiterungspunkt bietet; das ist eine bewusste Entscheidung und standardmäßig eingeschaltet. Nach einem DSH-Update können sie verschwinden oder falsch sitzen.
- Das Plugin gibt an, alle DSH-Versionen der Reihe 0.x ab 0.2.3-alpha.3 zu unterstützen.

## Für Entwickler

### Installation über die Kommandozeile

Das Plugin wird von GitHub installiert, nicht von npm. Auf der Kommandozeile nennen Sie das Profil, mit dem Sie DSH starten. Meist ist das `web` für die Web-App oder `desktop` für die Desktop-App. Es wird empfohlen, den Release-Tag anzugeben:

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.5.0
```

Prüfen Sie danach im Panel **Plugins**, dass das Plugin aktiviert ist. Nimmt das laufende DSH es nicht auf, starten Sie DSH einmal neu. Zum Deinstallieren siehe [Pausieren und Deinstallieren](#pausieren-und-deinstallieren).

### Aufbau und Interna

- `npm test` führt die Tests aus, mit dem eingebauten Testrunner von Node. `npm run build` baut `client.js` aus `client/src` neu und braucht die Entwicklungsabhängigkeiten (`npm install`). `npm run icons` erzeugt die Lucide-Teilmenge neu.
- Abhängigkeiten: Alles, was das Plugin nutzt, bringt DSH mit. Sie sind als optionale Peers deklariert. Unter ihnen nutzt die Voreinstellung des Hauptagenten für Fristerinnerungen das Plugin für geplante Aufgaben `@deepseek-ai/dsh-tool-schedule`. Es gehört zu DSH und zu dessen Standardvoreinstellung.
- Interne Namen: Der Assistent des Hauptgesprächs ist der *Hauptagent (main agent)*. Die Kanal-Werkzeuge heißen `td_channel_*`, Kanaldateien liegen in `workspace/channels/`. Der Hauptagent fragt einen Kanal mit `td_channel_ask`. Dessen Antwort wird nicht weitergereicht. Verfügbare Werkzeuge listet er mit `td_tools_list`, und Einstellungen ändert er mit `td_config`.
- Einstellungen liegen im eigenen Speicher des Plugins und nicht in der Plugin-Konfiguration von DSH, also der Patch-Datei des Profils. Der Hauptagent ändert sie über `td_config`. Jede Änderung muss mit Verursacher ins Änderungsprotokoll des Plugins. Das bietet die Plugin-Konfiguration von DSH nicht.

### Debug-Endpunkte

Beide sind standardmäßig ausgeschaltet.

- **`/task-discovery/api/dev/*`** existiert nur, solange die Einstellung `debug` auf `true` steht. Setzen Sie sie über `PUT /task-discovery/api/config`, oder bitten Sie den Hauptagenten in einer Runde, die Sie starten. Sonst antworten diese Pfade mit 404. Sie dienen zum Testen, etwa zum Einfügen von Test-Vorschlägen. Sitzungsaktionen funktionieren dort nur für die eigenen Sitzungen des Plugins.
- **`dev-token`**: Eine Datei mit diesem Namen im Datenordner, die mindestens 32 Zeichen enthält, lässt Anfragen mit demselben Wert im Header `x-td-dev-token` die API des Plugins ohne Anmeldung bei DSH nutzen. Das gilt nur für die Loopback-Adresse (127.0.0.1 oder ::1) und nur bei Anfragen ohne Proxy-Weiterleitungs-Header. Eine Anfrage mit Token von anderswo erhält 403. Löschen Sie die Datei, um es auszuschalten.

## Lizenz

MIT, siehe [LICENSE](LICENSE).

Die eingebauten Symbole stammen von [Lucide](https://lucide.dev) 0.468.0, Lizenz ISC (Teile von Feather, MIT). Der Lizenzhinweis steht in `client.js`. Das Plugin-Symbol und das Vorschaubild sind Originale.

Farbige Symbole stammen von [Twemoji](https://github.com/jdecked/twemoji) (Grafiken lizenziert unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), von Twitter sowie Jason Sofonia & Justine De Caires); Markensymbole stammen von [Simple Icons](https://simpleicons.org) (CC0 1.0). Markennamen und Logos gehören ihren jeweiligen Inhabern und zeigen nur an, von welchem Dienst ein Vorschlag stammt; dieses Plugin ist mit ihnen weder verbunden, noch wird es von ihnen unterstützt. Siehe [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
