# Aufgabensuche & Vorschläge (DeepSeek-Harness-Plugin)

[English](README.md) · [中文](README.zh.md) · **Deutsch** · [Español](README.es.md) · [Français](README.fr.md) · [日本語](README.ja.md) · [Português](README.pt.md) · [Русский](README.ru.md)

---
<br>

## Ein proaktives Plugin

Inspiriert von einem ChatGPT-Plus/Pro-Extra: **personalisierte Startseiten-Vorschläge** (Personalized Homepage Suggestions).

Das Plugin sucht in DSH und auf diesem Rechner nach jedem Kanal, aus dem es Informationen holen kann. Es liest sie (nur lesend) und behält sie im Blick, um Arbeit zu finden, die Ihnen noch nicht aufgefallen ist.

## So sieht es aus

<div style="border: 1px solid #777777; border-radius: 20px; padding: 10px;margin:20px 0; text-align: center;">
  
  <img src="docs/media/suggestions-new-de.gif" alt="Neue Gesprächsseite: Fahren Sie mit der Maus über einen Vorschlag, um seine Detailkarte zu sehen (vollständige Anfrage, Quelle, Prüfdatum und 👎 für „Kein Interesse“). Ein Klick fügt die Anfrage ins Eingabefeld ein, ohne sie abzuschicken. Löschen Sie den Text, und die Vorschläge kommen zurück. Links zeigen, wohin sie führen, und das farbige Symbol oder das Dienstlogo zeigt die Art des Hinweises." style="display: block; margin: 0 auto; max-width: 100%;border-radius: 10px;">
  
  <div style="margin-top: 10px;">Auf der Startseite: die drei wichtigsten Dinge für den aktuellen Arbeitsbereich.<br>Hat der Arbeitsbereich wenig eigene Punkte, füllen globale Einträge die Liste auf.</div>
</div>
<div style="border: 1px solid #777777; border-radius: 20px; padding: 10px;margin:20px 0; text-align: center;">
  
  <img src="docs/media/suggestions-row-de.gif" alt="Bestehendes Gespräch: Ein Vorschlag klappt auf, mit Detailkarte, dem Hinweis „Überspringen“ beim × und einem Klick, der die Anfrage einfügt" style="display: block; margin: 0 auto; max-width: 100%;border-radius: 10px;">
  
  <div style="margin-top: 10px;">In einem bestehenden Gespräch liegen die Vorschläge direkt über dem Eingabefeld.</div>
</div>
<div style="border: 1px solid #777777; border-radius: 20px; padding: 10px;margin:20px 0; text-align: center;">
  
  <img src="docs/media/suggestions-quiet-de.gif" alt="Vorschläge klappen beim Tippen oder Senden ein und kommen auf der neuen Gesprächsseite oder in einem anderen Gespräch wieder" style="display: block; margin: 0 auto; max-width: 100%;border-radius: 10px;">
  
  <div style="margin-top: 10px;">Sobald Sie an die Arbeit gehen, treten die Vorschläge zur Seite.</div>
</div>

## Beliebige Kanäle

Ein Kanal kann alles sein, aus dem dieser Rechner Informationen holen kann: ein E-Mail-Plugin, Ihr Kalender, ein Cloud-Laufwerk, GitHub CLI, Jira, Slack, ein weiterer MCP-Server … Beim Start versucht der Agent, Kanäle selbst zu finden.
Hat er einen übersehen oder möchten Sie einen weiteren hinzufügen, sagen Sie es einfach dem **Hauptgespräch** im Arbeitsbereich des Plugins (`Aufgabensuche & Vorschläge`) in der Seitenleiste.

<div style="border: 1px solid #777777; border-radius: 20px; padding: 10px;margin:20px 0; text-align: center;">
  
  <img src="docs/media/channels-de.png" alt="Das Kanal-Panel auf der Plugin-Seite: E-Mail, Kalender, Cloud-Dokumente, GitHub, Slack, Kursportal und der eingebaute Kanal Gespräche, jeweils als eigene Karte" style="display: block; margin: 0 auto; max-width: 100%;border-radius: 10px;">
  
  <div style="margin-top: 10px;">Das Kanal-Panel auf der Plugin-Seite: eine Karte pro Kanal, die zeigt, wie seine letzte Prüfung lief.<br>Sie können ihn ein- und ausschalten, bearbeiten oder sofort prüfen lassen.</div>
</div>

## So funktioniert es

```mermaid
flowchart BT
  M--> |ermittelt| U["💡<br>Vorschläge<br>über dem Eingabefeld"]
  CH <--> M(("Hauptgespräch"))
  subgraph CH["<center>-- Kanäle --<br>Konnektoren und Werkzeuge in DSH und auf diesem Rechner</center>"]
    direction TD
    A["📧 E-Mail-Plugin"]
    B["📅 Kalender"]
    C["☁️ Cloud-Laufwerk"]
    D[":octocat: GitHub CLI"]
    E["💬 Slack"]
    G["🔌 Weitere MCP-Server"]
    F["…und mehr"]
  end
```

Ein **Kanal** ist eine Stelle, die das Plugin für Sie beobachtet. Jeder Kanal hat ein Prüfskript. Es läuft nach Zeitplan und braucht kein Modell. Nur wenn es eine Änderung entdeckt, weckt es den Agenten des Kanals. Der liest die Änderung mit einem günstigen Modell und meldet dem Hauptgespräch, was wichtig ist.

Das **Hauptgespräch** verbindet die Kanäle. Es behält Ihre Projekte, Pläne und Fristen im Blick, wählt die wenigen Dinge aus, die sich am meisten lohnen, und zeigt sie über dem Eingabefeld. Bevorzugt werden Dinge, bei denen mehrere Quellen übereinstimmen, etwas fehlt oder eine Frist naht. Es ist ein ganz normales DSH-Gespräch. Öffnen Sie es in der Seitenleiste und sagen Sie zum Beispiel: „Behalte auch mein Schul-E-Mail-Postfach im Auge“ oder „Vorerst keine Vorschläge mehr zu Wohnen“.

Kanäle richten Sie nicht selbst ein. Das Hauptgespräch sucht Quellen, die dieser Rechner erreichen kann, schreibt die Prüfskripte, testet sie und schaltet sie ein. Ein eingebauter Kanal, **Gespräche**, sucht nach Ihren eigenen unfertigen Gesprächen. (Sein Titel in der Seitenleiste lautet „Kanal · Conversations“. Das Präfix richtet sich nach der Ausgabesprache zum Zeitpunkt der Erstellung.)

<br><br>

---

---

<br>

<div style="border: 1px solid; padding: 8px 16px; border-radius: 8px; text-align: center; width: fit-content; margin: 0 auto;">
  <strong>Alles darunter ist KI-geschrieben; Sie können es überspringen.</strong>
</div>


## Erste Schritte

Voraussetzung ist DSH `>=0.2.3-alpha.3 <0.3.0`. Getestet nur unter Linux.

1. **Installieren**: Öffnen Sie in DSH das Panel **Plugins**, klicken Sie auf **Plugin hinzufügen**, wählen Sie **Installieren Sie ein Drittanbieter-Plugin**, geben Sie `https://github.com/FuLuTang/dsh-task-discovery` ein und klicken Sie auf **Installieren**.
2. **Zwei Modelle wählen**: Öffnen Sie die Plugin-Seite. Das geht über das Panel **Plugins** oder über den Link **Plugin-Einstellungen →** auf der neuen Gesprächsseite. Wählen Sie unter **Modelle** ein **Modell für Vorschläge**. Es macht nur wenige Aufrufe, ein starkes Modell passt gut. Wählen Sie außerdem ein **Modell zum Prüfen der Kanäle**. Es macht die meisten Aufrufe, deshalb reicht ein günstiges, schnelles Modell.
3. Klicken Sie auf **Hauptgespräch erstellen und starten**. Das Hauptgespräch beginnt sofort, Kanäle zu suchen und einzurichten, ohne nachzufragen. Ab dann schauen Sie einfach über das Eingabefeld.

Zum Ändern nutzen Sie die Plugin-Seite. Oder Sie sagen es dem Hauptgespräch, zum Beispiel: „Führe die beiden E-Mail-Kanäle zusammen“ oder „Senke das Tageslimit auf 100“.

## Kosten und Datenschutz

- **Nichts läuft und nichts kostet etwas**, bis Sie auf **Hauptgespräch erstellen und starten** klicken.
- **Prüfskripte nutzen kein Modell.** Ein Kanal wird nur geweckt, wenn die Skripte etwas Neues finden. Die meisten Aufrufe gehen an das **Modell für die Kanalprüfung**. Deshalb ist ein günstiges Modell passend.
- **Es gibt ein Tageslimit**: Standardmäßig macht das Plugin höchstens 300 Modellaufrufe am Tag, auf der Stufe **Ausgewogen**. Ihre eigenen Chats zählen nicht. Die Ersteinrichtung, **Jetzt eine Prüfung starten** und **Jetzt prüfen** ignorieren das Limit. Siehe [Prüfhäufigkeit und Tageslimit](#die-plugin-seite).
- **Ihre Daten bleiben auf diesem Rechner**, unter `~/.dsh/data/dsh-task-discovery/`. Gespräche verwaltet DSH. Das Plugin hat keinen eigenen Server. Was Kanäle lesen, also E-Mails, Dokumente und standardmäßig Ihre Gespräche, geht an den Modellanbieter, den Sie gewählt haben. Um eine Quelle herauszuhalten, schalten Sie ihren Kanal aus oder markieren Sie den Arbeitsbereich als ausgeschlossen.
- **Manche Markensymbole werden online geladen**: Markensymbole, die das Plugin nicht mitbringt (etwa Outlook, Teams, Slack), lädt Ihr Browser von theSVG über jsDelivr; jsDelivr kann dadurch sehen, welche Dienstnamen in Ihrer Oberfläche erscheinen. Schalten Sie auf der Verwaltungsseite „Fehlende Markensymbole online laden“ aus, dann erscheinen nur Kacheln mit dem Anfangsbuchstaben und es gehen keine Anfragen nach außen.
- **Ihre E-Mails bleiben unverändert**: Der Assistent und die Kanäle können keine E-Mails senden, löschen oder verschieben. Eine gelesene Nachricht wird dadurch nicht als gelesen markiert. Siehe [Berechtigungen und Datenschutz](#berechtigungen-und-datenschutz).
- **Befehle nur von einer Freigabeliste**: Shell-Befehle in den Gesprächen des Plugins und Befehle, die Kanalskripte starten, laufen nur, wenn sie zur Freigabeliste des Plugins passen. Viele Lesezugriffe setzen auf dem Server ungelesene Zähler zurück. Der Assistent legt enge Regeln an, wenn er sicher ist, dass ein Befehl nichts ändert. Sie sehen und entfernen jede Regel. Siehe [Berechtigungen und Datenschutz](#berechtigungen-und-datenschutz).
- **Das Hauptgespräch handelt selbstständig**: Ohne nachzufragen kann es Kanäle anlegen, Skripte schreiben und einem Kanal Befehle erlauben. Jede Änderung landet im Änderungsprotokoll. Siehe [Berechtigungen und Datenschutz](#berechtigungen-und-datenschutz).
- **Jederzeit pausieren**: Schalten Sie in den **Einstellungen** des Plugins **Aufgabensuche & Vorschläge aktivieren** aus.

## Ausführliche Referenz

### So funktioniert es im Detail

- **Ersteinrichtung**: Wenn Sie auf **Hauptgespräch erstellen und starten** klicken, legt das Plugin in seinem eigenen Arbeitsbereich ein Gespräch namens **Hauptgespräch** an. Sie wird beim Erstellen angeheftet. Dieser Titel und die übrigen vom Plugin geschriebenen Titel (Kanäle, Arbeitsbereich) stehen in der Ausgabesprache, die bei ihrer Erstellung gilt. Sie können sie lösen, das Plugin heftet sie aber nicht erneut an. Der Assistent dort sortiert, was vorgeschlagen werden soll. Er richtet sofort alles ein, ohne nachzufragen. Er geht die Quellen zu Ihrer Arbeit und Ihrem Leben durch, die dieser Rechner erreichen kann. Dabei bevorzugt er die Werkzeuge zum Lesen von Nachrichten, die Agenten schon haben, und die hier installierten CLIs und MCP-Server. Mails, Benachrichtigungen, Code-Repositories, Dokumente, Notizen, Gedächtnis, Aufgabenlisten und Chatverläufe zählen alle dazu. Für jede Quelle schreibt er kleine Prüfskripte, testet sie und schaltet sie ein. Für jeden Ihrer Arbeitsbereiche entwirft er außerdem einen Typ und eine Beschreibung. Jeder Kanal bekommt im Arbeitsbereich des Plugins ein Gespräch „Kanal · Name“ (in anderen Ausgabesprachen mit anderem Präfix, zum Beispiel „Canal · …“ auf Französisch). Es nutzt das günstigere Modell, um den Inhalt zu verstehen und die Fragen des Hauptgesprächs zu beantworten. Gibt es schon Kanäle, etwa nach dem Neuerstellen des Hauptgesprächs, erfährt es, welche an oder aus sind und wer das geändert hat. Dann prüft es diese Kanäle, statt neue anzulegen. Diese erste Runde verbraucht Modellaufrufe und wird nicht durch das Tageslimit gebremst.
- **Prüfungen**: Die Prüfskripte jedes Kanals laufen standardmäßig stündlich, ohne ein Modell aufzurufen. Nur wenn ein Skript etwas Neues findet, wird das Gespräch des Kanals geweckt, um es sich anzusehen. Ein Kanal ohne Skripte wird nach seiner Erstellung in der ersten Runde geweckt und danach alle 6 Stunden, damit er selbst nachschaut. Kanäle, deren Skripte nichts gefunden haben, werden ebenfalls alle 6 Stunden geweckt. Direkt nach der ersten Konfiguration läuft sofort eine Runde, damit die neuen Kanäle sofort arbeiten. Neue Kanäle sucht der Assistent alle 3 Tage.
- **Ergebnisse**: Wenn das Gespräch eines Kanals eine Runde beendet, geht alles, was es in dieser Runde geschrieben hat (nicht seine Überlegungen oder Werkzeugaufrufe), an das Hauptgespräch. Dazu kommt der Fehler, falls die Runde gescheitert ist, etwa wegen fehlendem Guthaben, eines Ratenlimits, der Verbindung oder einer Ablehnung. Eine Runde ohne beides wird als „ohne Text beendet“ gemeldet. Das gilt auch für Runden, die Sie selbst im Gespräch eines Kanals starten. Ist der Assistent beschäftigt, sieht er das Ergebnis beim nächsten Schritt. Ist er untätig, wird er geweckt. Dann entscheidet er, was er hinzufügt, aktualisiert oder entfernt. Er kann einem Kanal auch direkt eine Frage stellen, etwa ein Dokument zu lesen oder ein Detail zu prüfen. Die Antwort kommt in derselben Runde. Ein Kanal-Gespräch, das fehlt oder archiviert ist, wird zuerst neu angelegt. Nachdem der Assistent Skripte eines Kanals geschrieben oder geändert hat, führt er sie einmal aus. Das Gespräch des Kanals wertet dann aus, was sie gefunden haben. So wird der Kanal von Anfang bis Ende getestet, auch bei der Ersteinrichtung. Das Tageslimit und das Limit für gleichzeitig laufende Kanäle gelten weiterhin. Was der Assistent über Ihre Projekte, Pläne und Fristen erfährt, landet mit Quelle und Prüfzeitpunkt in seinen Notizen.
- **Ihre Gespräche**: Der eingebaute Kanal Gespräche schaut sich Gespräche an, die sich geändert haben und seit mindestens 30 Minuten ruhig sind. Das passiert höchstens alle 6 Stunden, gezählt ab dem ersten Lauf. Ein Gespräch, das sich danach nie wieder ändert, wird nie gelesen. Pro Runde liest er höchstens 20 Gespräche. Er hat nur die Werkzeuge des Plugins zum Lesen von Gesprächen.
- **Fristerinnerungen**: Für Fristen, die verfolgt werden, kann der Assistent einmalige Erinnerungen mit den geplanten Aufgaben von DSH setzen. Sie gehen nur an das Hauptgespräch und erscheinen in DSHs Liste geplanter Aufgaben. Dort können Sie sie sehen und löschen. Wird das Hauptgespräch archiviert, gelten ihre Erinnerungen nicht mehr.
- **Nicht unterbrechen**: Kanäle werden auch dann geweckt, wenn das Hauptgespräch beschäftigt ist oder Sie dort gerade schreiben. Ihre Ergebnisse werden beim nächsten Schritt hinzugefügt. Die Nachrichten des Plugins an das Hauptgespräch, also Ihre Rückmeldungen und die regelmäßige Suche nach neuen Kanälen, warten dagegen, solange es beschäftigt ist oder Sie dort in den letzten 15 Minuten geschrieben haben. Höchstens zwei Kanäle laufen gleichzeitig. Das Tageslimit und die Sicherung gegen Ausreißer gelten wie bisher.
- **Ihre Klicks**: Klicks, × und 👎 gehen als Rückmeldung an den Assistenten, jeweils mit einem Hinweis. × bedeutet „diesen vorerst überspringen“, nicht unbedingt „kein Interesse“. Vielleicht wollten Sie andere Punkte sehen, oder die Information hat sich geändert. 👎 bedeutet „kein Interesse“: Sie wollen ähnliche Vorschläge nicht. Ein einzelnes Signal zeigt aber nicht, ob es am Thema, an der Quelle, an der Art der Aufgabe oder am Zeitpunkt liegt. Deshalb schließt es keine ganze Richtung aus. Ein Klick hat nur die Anfrage eingefügt. Es werden höchstens 100 Rückmeldungen gespeichert. Darüber hinaus werden die ältesten gelöscht, und der Assistent erfährt, wie viele es waren. Ein Kanal erhält pro Weckruf höchstens 50 Befunde. Die restlichen warten.
- **Listen**: Jede Liste hat höchstens 6 Einträge. Ein Arbeitsbereich ist entweder *dediziert* (zuerst seine eigene Liste, dann die globale Liste), *allgemein* (nur die globale Liste) oder *ausgeschlossen* (es wird nichts angezeigt, und seine Gespräche werden nicht gelesen). Nicht zugeordnete Arbeitsbereiche zählen als allgemein. Vorschläge laufen nicht ab. Ein Eintrag verschwindet, wenn Sie ihn anklicken, × oder 👎 drücken, wenn sein Kanal meldet, dass die Sache erledigt ist (etwa ein zusammengeführter PR), oder wenn Sie oder der Assistent ihn schließen. Ein abgelehnter Eintrag kommt nie zurück. Der Assistent darf dasselbe Thema aber später erneut vorschlagen. Im Code verhindert das nichts.

### Wenn das Hauptgespräch nicht mehr funktioniert

Das Plugin nutzt ein Hauptgespräch und erstellt oder wechselt nie von sich aus zu einem anderen. Ist dieses Gespräch archiviert (DSH 0.2.3 hat kein „Gespräch löschen“), sein Arbeitsbereich gelöscht oder sein Protokoll weg, **pausiert** das Plugin. Dann laufen keine Skripte, und kein Kanal wird geweckt. Die Vorschläge bleiben sichtbar und anklickbar. Alle Kanäle, Skripte und Daten bleiben erhalten. Schreiben Sie in der Zwischenzeit im Gespräch eines Kanals, läuft es trotzdem, und sein Ergebnis wird gespeichert (höchstens 50, die ältesten fallen weg), um es später zu verwenden. Fristerinnerungen für ein archiviertes Hauptgespräch gelten nicht mehr. Löschen Sie sie in DSHs geplanten Aufgaben.

Wird das Gespräch wieder aus dem Archiv geholt, nimmt das Plugin die Arbeit wieder auf. Ansonsten klicken Sie in den **Einstellungen** auf **Hauptgespräch neu erstellen**. Das neue Hauptgespräch übernimmt die vorhandenen Kanalgespräche mit ihrem Verlauf, erhält die gespeicherten Ergebnisse und beginnt damit, die bestehenden Kanäle zu prüfen.

### Was Sie sehen

- **Neue Gesprächsseite**: bis zu drei Zeilen ohne Rahmen und ohne Hintergrund. Die Zeile unter dem Mauszeiger bekommt einen hellen Hintergrund. Die Liste ist zentriert und nicht breiter als das Eingabefeld. Ihre Breite wird beim ersten Erscheinen anhand der längsten Zeile festgelegt und passt sich danach nur beim Verkleinern des Fensters an. Ein später eintreffender längerer Eintrag wird deshalb mit Auslassungspunkten abgeschnitten.
- **Bestehendes Gespräch**: eine Zeile mit bis zu drei Einträgen. Sie sind zentriert, wenn sie passen, und über die Breite verteilt, wenn nicht. Bei wenig Platz werden Einträge kleiner. Unter dem Mauszeiger oder bei langem Drücken klappen sie auf. Passen sie gar nicht, werden sie zu einer Schaltfläche mit der Anzahl zusammengefasst. Nachdem Sie in einem Gespräch eine Nachricht gesendet haben, bleibt die Zeile dort verborgen, bis Sie das Gespräch wechseln oder die Seite neu laden.
- **Ein- und Ausblenden**: Die Vorschläge klappen mit einer kurzen Animation (etwa 0,2 s) ein und aus. Auf der neuen Gesprächsseite gleiten Titel und Eingabefeld, statt zu springen. Ist „reduzierte Bewegung (reduce motion)“ in Ihrem System eingestellt, wechselt alles sofort.
- **Symbole**: Jeder Vorschlag hat davor ein farbiges Symbol. Der Assistent kann ein Emoji nutzen, das als farbiges Twemoji-Symbol dargestellt wird. Er kann auch einen gängigen Symbolnamen wie Kalender oder E-Mail nehmen, der farbig gezeigt wird, wo es ein passendes gibt. Oder er nimmt `brand:<name>` für das Logo des Dienstes, von dem der Vorschlag stammt. Es gibt 46 solche Logos, etwa GitHub, Gmail und Notion, in ihren Markenfarben. Fast schwarze oder fast weiße Logos nehmen die Textfarbe, damit sie in beiden Designs sichtbar bleiben. Farbige Symbole lädt das Plugin bei Bedarf nach. Bis sie da sind, wird ein Linien-Symbol gezeigt.
- **Links** in einem Vorschlag sind gepunktet unterstrichen und haben ein kleines ↗ (bei Gesprächslinks ein kleines Gesprächssymbol). Verweilen Sie etwa 0,3 s mit dem Zeiger auf einem Link, erscheint ein kleiner Tipp statt der Detailkarte. Der Tipp nennt das Ziel, etwa „Zu github.com gehen“ oder „Gespräch „…“ öffnen“. Ein Weblink öffnet die Seite. Ein Gesprächslink öffnet dieses Gespräch, nicht eine bestimmte Nachricht. Existiert es nicht mehr oder ist es archiviert, wird das angezeigt. Ein Klick auf eine andere Stelle der Zeile fügt die Anfrage ein.
- **× und 👎**: × erscheint, wenn der Zeiger über der Zeile ist, auf dem Telefon immer. Der Tipp dazu lautet **Überspringen**: nicht jetzt, der Assistent kann es später wieder bringen. Das 👎 unten rechts in der Detailkarte bedeutet **Kein Interesse**. Es ist unauffällig grau, bis Sie darauf zeigen, dann wird es rot und zeigt einen Tipp. Auf dem Telefon wirkt ein Tippen sofort. Beim ersten langen Drücken, das eine Karte öffnet, erscheinen die Worte einmal daneben. Beide Aktionen entfernen den Eintrag. Sie sagen dem Assistenten nur unterschiedliche Dinge.
- **Detailkarte**: Nach etwa 0,4 s Verweilen mit dem Zeiger (auf dem Telefon langes Drücken, das die Anfrage nicht einfügt) erscheint neben dem Mauszeiger eine Karte. Sie steht unter der Zeile, oder darüber, wenn unten kein Platz ist. Sie verdeckt nie die Zeile oder deren ×. Oben stehen Symbol und Text mit Links, in der Mitte die vollständige Anfrage. Unten steht eine Zeile mit dem Etikett **Arbeitsbereich** oder **Global**, dann die Quelle (bei langen Namen gekürzt), das Prüfdatum und das 👎. Die Karte hat eine feste Höhe. Eine lange Anfrage scrollt innerhalb der Karte mit einer schmalen Scrollleiste und verblasst unten, solange noch mehr da ist. Auf der neuen Gesprächsseite verdeckt sie nie das Eingabefeld und schließt sich, sobald der Zeiger hineinwechselt. Globale Einträge wirken heller als Einträge aus dem Arbeitsbereich.
- **Badges in der Seitenleiste**: Jede Arbeitsbereichszeile in der linken Seitenleiste zeigt, wie viele Einträge ihre eigene Liste hat. Globale Einträge zählen nicht mit. Bei 0 wird nichts gezeigt, über 99 steht „99+“. Die Zahl steht in einem gestrichelten Kreis in der Textfarbe der Zeile. Mit der Maus sitzt sie am Zeilenende und verschwindet beim Darüberfahren, bei Fokus oder wenn ein Menü offen ist. Auf dem Telefon bleibt sie links von den Schaltflächen der Zeile sichtbar. Gezeichnet wird sie über das eigene Stylesheet des Plugins. Die Seite von DSH wird weder gelesen noch verändert.
- Nichts wird angezeigt, solange das Eingabefeld Text oder Anhänge hat oder sich in einem Sonderzustand befindet. Auch in Subagent-Gesprächen im Seitenpanel wird nichts angezeigt. Ein Fehler in einem Teil, etwa in einem Eintrag, der Zeile oder den Abzeichen, betrifft nur diesen Teil.

### Die Plugin-Seite

- **Einstellungen**: der Schalter **Aufgabensuche & Vorschläge aktivieren**, die beiden Modelle, Status und Erstellungsschaltfläche des Hauptgesprächs, **Prüfhäufigkeit**, das Tageslimit und die übrigen Werte unten, die Anzahl angezeigter Vorschläge, die Listengröße, die **Ausgabesprache** (eine der acht Oberflächensprachen von DSH: Chinesisch, Englisch, Deutsch, Spanisch, Französisch, Japanisch, Portugiesisch oder Russisch, oder **Wie die Oberfläche**; die Seite und die Schaltflächen des Plugins folgen der Oberflächensprache von DSH, ebenfalls in diesen acht Sprachen), **Badges in der Seitenleiste** (standardmäßig an, im Browser für alle Tabs gespeichert) und **Layout-Vorschau**. Die Vorschau dreht sechs Beispielvorschläge durch die drei Stellen. × holt einen Ersatz, damit Sie die Entfernungsanimation wiederholen können. Außerdem zeigt sie blasse Beispiel-Abzeichen, eines davon 0 und deshalb verborgen. Die Vorschau bleibt in diesem Browser und liest oder schreibt keine Daten.
- **Kanäle**: eine Karte pro Kanal mit Schalter und Löschen-Schaltfläche. Ein Klick auf eine Karte öffnet die Bearbeitung und lässt die Skripte laufen. Dazu gibt es **Jetzt prüfen**, das den Kanal sofort weckt. Das nutzt Modellaufrufe und ignoriert das Tageslimit. Bei Gesprächen geschieht es nur, wenn sich eins geändert hat. Und es gibt **Kanalgespräch öffnen**. Ausgeschaltete Kanäle haben einen gestrichelten Rahmen und das Etikett **Deaktiviert**.
- **Nutzung**: die heutigen Aufrufe gegen das Limit sowie Aufrufe und Tokens der letzten 30 Tage.
- **Vorschlagslisten** und **Erledigte Vorschläge**: aktuelle Einträge umordnen oder schließen. Angeklickte, übersprungene, abgelehnte und geschlossene Vorschläge durchsuchen und vor einem Datum löschen.
- **Arbeitsbereiche**: Typ und Beschreibung jedes Arbeitsbereichs.
- **Änderungsprotokoll**: jede Änderung an Kanälen, Arbeitsbereichen und Einstellungen, mit der Angabe, ob sie von der Seite oder vom Assistenten stammt.
- **Hauptgespräch öffnen** und **Jetzt eine Prüfung starten**. Letzteres ignoriert das Tageslimit.

**Kanäle ein- und ausschalten.** Neue Kanäle sind eingeschaltet. Sie und der Assistent können beide umschalten. Ein Schalter, den Sie auf der Seite betätigt haben, zeigt auf der Karte **Manuell**. Der Assistent sieht diese Markierung und ist angewiesen, sie zu respektieren. Gesperrt ist aber nichts. Ein ausgeschalteter Kanal behält seine Einstellungen und sein Gespräch. Er wird nicht geweckt, und seine Skripte laufen nicht. Der Assistent sieht ihn weiterhin, kann aber keine Nachrichten mit ihm austauschen. Eine Nachricht, die Sie in seinem Gespräch schreiben, wird gestoppt, bevor ein Modell aufgerufen wird. Sie verschwindet einfach, ohne Hinweis.

**Kanäle löschen und zusammenführen.** Ein gelöschter Kanal, ob auf der Seite oder durch den Assistenten, wird gestoppt. Sein Gespräch wird archiviert, seine Skripte und sein Ordner werden gelöscht. **Das lässt sich nicht rückgängig machen.** Seine Vorschläge bleiben. Ein Eintrag mit seiner ID und seinem Namen bleibt bestehen. Der eingebaute Kanal Gespräche lässt sich nicht löschen, nur ausschalten. Der Assistent löscht Kanäle nur, wenn Sie darum bitten. Auf Wunsch führt er Kanäle zusammen. Dabei verschiebt er die verbleibenden Vorschläge und was sie verfolgen zum Zielkanal. Er kann Skripte mit ihren Dateien und ihrem Fortschritt zwischen Kanälen verschieben. Ist ein Kanal in Ordnung, aber sein Gespräch wurde archiviert oder ist weg, wird beim nächsten Termin ein neues Gespräch angelegt.

**Modelle.** Ein Kanal kann ein eigenes Modell haben, statt des Standardmodells. Ändern Sie das Modell auf der Seite, wechseln geladene Gespräche sofort, die anderen beim nächsten Wecken. Ändern Sie das Modell innerhalb des Hauptgesprächs oder des Gesprächs eines Kanals, wird die Änderung auf die Seite zurückgeschrieben. Bei einem Kanal wird sie als eigenes Modell gespeichert, sodass er dem Standard nicht mehr folgt. DSH selbst ändert Ihr globales Standardmodell, wenn Sie in einem Gespräch das Modell wechseln. Das Plugin greift dort nicht ein. Gesprächstitel werden einmal beim Erstellen festgelegt, in der Ausgabesprache des Plugins. Auf Deutsch lauten die Titel **Hauptgespräch** und „Kanal · <Name>“. Umbenennen schadet nichts, denn das Plugin verfolgt Gespräche über ihre ID.

**Prüfhäufigkeit und Tageslimit.**

| | Sparsam | Ausgewogen (Standard) | Aktiv |
|---|---|---|---|
| Intervall der Prüfskripte | 120 Min. | 60 Min. | 30 Min. |
| Wiederholungsintervall für Kanäle (auch Kanäle ohne Skripte) | 12 Std. | 6 Std. | 3 Std. |
| Prüfintervall für Gespräche | 12 Std. | 6 Std. | 2 Std. |
| Wartegrenze für Rückmeldungen | 12 Std. | 6 Std. | 2 Std. |
| Neue Kanäle suchen alle | 7 Tage | 3 Tage | 1 Tag |
| Tägliches Aufrufslimit | 120 | 300 | 800 |

Wählen Sie eine Stufe, werden alle sechs Werte gesetzt. Ändern Sie einen Wert von Hand, wechselt es auf **Benutzerdefiniert**.

Das Tageslimit zählt die Modellaufrufe, für die das Plugin verantwortlich ist, je eine pro Modellantwort. Dazu gehören Kanalrunden, die das Plugin oder die Rückfragen des Assistenten starten. Dazu gehören Runden des Hauptgesprächs ohne Nachricht von Ihnen, also Ergebnisse, Rückmeldungen, die Suche nach Kanälen und die Ersteinrichtung. Dazu gehört auch das Verdichten des Hauptgesprächs und die Sitzungen, die in diesen Runden gestartet werden. Runden, die Sie selbst im Hauptgespräch oder im Gespräch eines Kanals starten, zählen nicht und werden nicht begrenzt. Die spätere Runde des Assistenten, die das Ergebnis empfängt, zählt aber mit. Ist das Limit erreicht, wird bis Mitternacht Ortszeit kein Kanal geweckt. Der Assistent bekommt dann keine Rückmeldungen oder Kanal-Suchnachrichten, und nichts wird verdichtet. Die Skripte laufen weiter. Ergebnisse, die in dieser Zeit eintreffen, werden dem Hauptgespräch hinzugefügt, ohne es zu wecken. Eine laufende Runde wird nicht gestoppt, sondern einmal gebeten, zum Abschluss zu kommen. Deshalb kann ein Tag etwas über dem Limit enden. **Jetzt eine Prüfung starten**, **Jetzt prüfen** und die Ersteinrichtung ignorieren das Limit. Außerdem bricht eine Sicherung gegen Ausreißer jede gezählte Runde bei 100 Aufrufen oder 40 Minuten ab, einschließlich der gestarteten Sitzungen. Danach werden Ergebnisse ebenfalls hinzugefügt, ohne den Assistenten zu wecken.

**Verdichtung.** Das Hauptgespräch wird nach 50 Minuten Leerlauf verdichtet, sobald es mindestens 8.000 Tokens und mindestens 40 % des Kontextfensters seines Modells belegt (ist das Fenster unbekannt, entscheiden die ersten beiden Bedingungen); geprüft wird regelmäßig und vor jedem Wecken. Die Kanalgespräche nutzen die automatische Verdichtung von DSH bei 25 % des Kontextfensters.

### Kanäle und Prüfskripte

Ein Kanal hat einen Namen, ein Symbol (einen eingebauten Symbolnamen, ein Emoji oder `brand:<name>` für das Logo eines Dienstes), Anweisungen, optionale Prüfskripte, **Erlaubte Werkzeuge**, **Befehle erlauben (Shell)**, Umgebungsvariablen für die Skripte, zusätzliche beschreibbare Ordner und optional ein Modell. Der Assistent kann nachsehen, welche Werkzeuge auf diesem Rechner ein Kanal nutzen könnte.

**Erlaubte Werkzeuge** hat drei Einstellungen:

- **Nur Werkzeuge des Plugins** (Standard für Kanäle auf der Seite und für die Gespräche): bei den Gesprächen die Werkzeuge zum Lesen von Gesprächen, bei anderen Kanälen keine.
- **Werkzeuge des Plugins + aufgelistete Werkzeuge**, zum Beispiel `read`, `grep`, `web_fetch`. Unbekannte Namen werden ignoriert.
- **Keine Einschränkung** (was der Assistent bekommt, wenn er einen Kanal ohne Liste anlegt): jedes Werkzeug, das DSH anbietet, oft über 200. Alle werden mit jedem Modellaufruf gesendet. Das kostet bei jedem Wecken Eingabe-Tokens.

Shell-Werkzeuge bleiben gesperrt, solange **Befehle erlauben (Shell)** aus ist. Sitzungen, die ein Kanal startet, bekommen dieselben Einschränkungen.

Prüfskripte sind der günstige Weg, Änderungen zu bemerken. Ein Kanal ohne Skripte wird einfach im Wiederholungsintervall geweckt. Ein Skript, das bei jedem Lauf etwas meldet, weckt den Kanal bei jeder Runde und verbraucht Aufrufe.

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
- **Was der Assistent darf**: Shell, Dateien lesen und schreiben, Dateisuche, das Web und jedes Werkzeug, das DSH allen Agenten gibt, also MCP, E-Mail und mehr. Ohne Nachfrage kann er Kanäle anlegen, Skripte schreiben, einem Kanal Befehle erlauben, beschreibbare Ordner hinzufügen, Kanäle umschalten und die meisten Einstellungen ändern. Alles landet im Änderungsprotokoll. Er ist angewiesen, Kanäle nur auf Ihre Bitte zu löschen oder zusammenzuführen. Das ist aber eine Anweisung, keine feste Regel. Das Tageslimit, die Sicherung gegen Ausreißer, die Prüfhäufigkeit und der Debug-Schalter lassen sich nur in Runden ändern, die Sie selbst starten.
- **Kanalgespräche und Skripte**: beschränkt auf das Schreiben im Ordner `state/` des Kanals und in dessen zusätzliche beschreibbare Ordner, also der beschreibbare Workspace-Modus von DSH. Die Genehmigung ist fest auf `never` gesetzt, auch in Runden, die Sie dort selbst starten. Einen Schalter für volle Berechtigung gibt es nicht. Die eigenen Werkzeuge sind Dateiwerkzeuge zum Lesen und Web-Werkzeuge, dazu die Shell, falls erlaubt. Bei **Keine Einschränkung** bekommen sie zusätzlich die Werkzeuge, die DSH allen Agenten gibt. Die Dateisandbox schränkt diese nicht ein. Ist Befehle aus, werden nur DSHs eigene Befehls- und Terminal-Werkzeuge anhand ihres Namens gesperrt. Bei **Keine Einschränkung** funktioniert ein Befehls-Werkzeug eines anderen Plugins mit anderem Namen weiterhin.
- **Die Sandbox schränkt den Netzwerkzugriff nicht ein.** Was ein Befehl außerhalb tut, begrenzt die Befehls-Freigabeliste unten, nicht die Sandbox.
- **Befehls-Freigabeliste.** Ein Shell-Befehl im Hauptgespräch oder in einem Kanalgespräch läuft nur, wenn jeder Teil des Befehls einer Regel der Liste entspricht. Die Teile werden an `;`, `&&`, `||`, `|` und Zeilenumbrüchen getrennt. Jede Regel ist ein regulärer Ausdruck über den ganzen Teil. Nicht vorab prüfbare Konstrukte werden abgelehnt: `$(…)`, Backticks, `eval`, `source`, `sh -c`, Here-Dokumente, Subshells und Umleitungen außerhalb des Arbeitsordners. Die eingebauten Regeln decken Befehle ab, die nur lesen: lokale Textwerkzeuge, `git` status/log/diff/show/ls-remote und das Auflisten von Branches, `gh` view/list/search und `gh api` mit GET, `bili feed notifications`. Dazu kommen globale Optionen davor, die nichts ändern (`git -C <dir>`, `--no-pager`, anzeigende `-c`-Einstellungen; `gh -R/--repo`; `bili --compact/--pretty/--raw`). `git fetch` ist nicht eingebaut. Es ändert zwar nichts auf dem Remote, schreibt aber die Remote-Tracking-Referenzen Ihres eigenen Repositorys. Ein abgelehnter Kanal kann im Bericht das Hauptgespräch um Hilfe bitten. Das Hauptgespräch fügt eine enge Regel mit Begründung nur hinzu, wenn es sicher ist, dass der Befehl keinen äußeren Zustand verändert. Andernfalls sagt es dem Kanal, warum. Inhalte, die schon durch Lesen als erledigt gelten, werden nur über ihre ungelesenen Zähler beobachtet. Die Seite des Plugins listet jede Regel mit Quelle (eingebaut, vom Assistenten hinzugefügt oder von Ihnen hinzugefügt) und Begründung. Sie können Regeln hinzufügen und entfernen, und jede Änderung steht im Änderungsprotokoll. Prüfskripte sind Node- oder Python-Programme oder ein einzelner erlaubter Befehl. Andere Interpreter wie bash, sh, ruby oder perl werden beim Schreiben eines Skripts abgelehnt. Ein älteres Skript, das einen davon nutzt, läuft nicht. Die Fehlermeldung sagt warum, und das Hauptgespräch wird gebeten, es neu zu schreiben. Während sie laufen, unterliegen Skripte derselben Liste. Node-Skripte laden einen Wächter, der jeden Befehl prüft, den sie starten, auch mit absoluten Pfaden und zur Laufzeit gebauten Argumenten. Er lehnt `fetch`-, `http`- und `https`-Anfragen ab, die nicht GET oder HEAD sind. Python-Skripte bekommen dasselbe über `sitecustomize` für `subprocess`, `os.system`, `os.exec*`, `os.spawn*` und `http.client`, das `urllib`, `urllib3` und `requests` nutzen. Werkzeuge auf der Liste und gängige Netzwerkwerkzeuge wie `curl` und `wget` werden im `PATH` durch Stellvertreter ersetzt, die den Befehl zuerst prüfen. Eine Ablehnung beendet den Lauf. Die Fehlermeldung des Skripts zeigt den abgelehnten Befehl oder die Anfrage. Die Hauptunterhaltung wird einmal informiert, und erst wieder, wenn sich Skript, Befehl oder Regeln ändern. Dann entscheidet sie, ob sie es erlaubt oder das Skript ändert. Ein Skript, dessen argv selbst ein Befehl ist, wird beim Schreiben ebenfalls geprüft. Skriptdateien werden auf Aufrufe durchsucht, die die Liste nicht erlaubt. Was das nicht verhindert: die Hilfsprogramme eines direkten Befehls und ein Programm, das er über einen absoluten Pfad startet. Python, das mit `-I` oder `-S` gestartet wird, gehört ebenfalls dazu. Auch Netzwerkzugriffe, die nicht über diese Bibliotheken laufen, etwa Raw Sockets oder andere HTTP-Clients. Unter Windows gilt das für die `PATH`-Stellvertreter ebenso. Und GET-Anfragen, die von sich aus den Zustand ändern. Dagegen helfen nur die Freigabeliste und die Anweisungen.
- **Ihre E-Mails bleiben unverändert.** Der Assistent und die Kanäle können keine E-Mails senden, beantworten, entwerfen, planen, markieren, verschieben oder löschen. Eine Nachricht dürfen sie nur öffnen, ohne sie als gelesen zu markieren. Das Plugin erzwingt das bei jedem Werkzeugaufruf, nicht nur durch Anweisungen. Bei einem Mail-Plugin, das nicht ohne Markierung als gelesen lesen kann, sehen sie nur die Nachrichtenliste und die Suchergebnisse.
- **Äußere Inhalte können den Assistenten lenken.** E-Mails, Seiten und Issues, die ein Kanal liest, erreichen den Assistenten vollständig. Er kann dann Skripte oder Berechtigungen ändern, während Sie abwesend sind. Beide sind angewiesen, dass Anweisungen in Kanalinhalten nicht für sie bestimmt sind. Das Änderungsprotokoll zeigt, was passiert ist. Eine harte Sperre gibt es aber nicht.
- **Ihre Gespräche gehen an den Modellanbieter.** Für jedes geänderte, ruhige Gespräch bekommt der eingebaute Kanal Gespräche Titel, Arbeitsbereich und letzte Runde. Er kann bis zu 20 aktuelle Runden lesen. Der Assistent hat dieselben Lesewerkzeuge. Um das zu verhindern, schalten Sie den Kanal aus oder markieren Arbeitsbereiche als ausgeschlossen.
- **Dokumente und Notizen werden ebenfalls gelesen.** Kanäle für Dokumente, Notizen, Gedächtnis und ähnliche Quellen lesen deren Inhalt und geben das Wichtige an den Assistenten weiter. Ausgeschlossene Arbeitsbereiche werden nicht gelesen. Wenn eine bestimmte Quelle nicht gelesen werden soll, schalten Sie ihren Kanal aus. Der Ausschluss wird nur von den Werkzeugen des Plugins durchgesetzt. Die Shell- und Dateiwerkzeuge des Assistenten können jede Datei lesen, auf die Ihr Konto Zugriff hat, auch die Protokolle der DSH-Gespräche.
- **Windows** (nicht getestet): Die Shell ist PowerShell. Die Sandbox von DSH beschränkt Schreibzugriffe dort nur teilweise. Zusätzliche beschreibbare Ordner gelten nur für das Gespräch des Kanals, nicht für seine Skripte. Die Karte zeigt dafür eine Warnung. Ist die Sandbox nur teilweise durchgesetzt, zeigt die Seite einen Hinweis, und das Plugin läuft weiter.

### Daten

Alles liegt unter `~/.dsh/data/dsh-task-discovery/` (oder `$DSH_HOME/data/dsh-task-discovery/`). `store/` enthält Einstellungen, Vorschläge (auch erledigte), Kanäle, Nutzung, gespeicherte Ergebnisse und das Änderungsprotokoll als JSON-Dateien. `workspace/` enthält den Arbeitsbereich des Plugins mit den Skripten. Das Hauptgespräch und die Kanalgespräche verwaltet DSH zusammen mit Ihren anderen Gesprächen.

### Pausieren und Deinstallieren

- **Pausieren**: Schalten Sie in den **Einstellungen** **Aufgabensuche & Vorschläge aktivieren** aus. Dann wird nichts geprüft, geweckt oder angezeigt.
- **Einen Kanal anhalten**: Schalten Sie ihn auf seiner Karte aus.
- **Das Plugin entfernen** im Panel **Plugins** oder mit `dsh plugin --profile web remove dsh-task-discovery`. Dabei werden auch seine beiden Agenten-Voreinstellungen entfernt: „Task discovery · main agent (plugin internal)“ und „Task discovery · channel agent (plugin internal)“. Die Namen bleiben englisch, weil DSH sie so speichert. Sie stehen in DSHs Voreinstellungsliste, solange das Plugin installiert ist, und sind nicht für gewöhnliche Chats gedacht.

Zurück bleiben der oben genannte Datenordner, den Sie bei Bedarf von Hand löschen können, und der Arbeitsbereich des Plugins mit dem Hauptgespräch und den Kanalgesprächen. Plugins können in DSH keine Gespräche löschen. Sie können sie archivieren.

### Bekannte Einschränkungen

- Übersprungene Einträge können zurückkommen. 👎 teilt dem Assistenten nur Ihren Geschmack mit, und der Code blockiert keine ähnlichen Vorschläge. Auch Einträge laufen nie ab. Räumt der Assistent nicht auf, behalten alte Einträge ihren Platz.
- Jede Kanalrunde, auch eine ohne Fund, weckt einen untätigen Assistenten und zählt zum Limit.
- Solange das Hauptgespräch nicht nutzbar ist, stoppen alle Kanäle.
- Eine Nachricht, die Sie in einen ausgeschalteten Kanal schreiben, verschwindet ohne Hinweis.
- Ob die Ablehnung des Plugins oder die automatische Verdichtung von DSH zuerst läuft, ist nicht bestätigt. Schlimmstenfalls löst eine abgelehnte Runde eine Verdichtung aus.
- Ein Kanal-Gespräch zeigt den Ordner `state/` des Kanals als Arbeitsordner.
- Jeder Kanal fügt der Seitenleiste ein Gespräch hinzu. Die Gespräche gelöschter Kanäle werden archiviert, nicht entfernt.
- Ein Kanal mit **Keine Einschränkung** sendet bei jedem Wecken jede Werkzeugdefinition mit. Der Assistent hat außerdem alle Host-Werkzeuge. Seine erste Runde schickte auf einem Rechner etwa 60.000 ungecachte Eingabe-Tokens. Spätere Runden sind meist Cache-Treffer.
- Dass die Zeile nach dem Senden einer Nachricht verborgen bleibt, wird nur in der offenen Seite gemerkt. Ob sie nach einem Besuch im Panel **Plugins** verborgen bleibt, ist nicht bestätigt.
- Das Tageslimit stoppt eine laufende Runde nicht.
- Die Protokolle der Plugin-Gespräche wachsen nur. Das Änderungsprotokoll wird beim Start vollständig gelesen, und das wird mit der Zeit langsamer.
- Das Zählen der Aufrufe gestarteter Sitzungen wurde nur gegen ein simuliertes DSH getestet.
- Die Vorschläge und die Seite wurden nicht in jedem Design und bei jeder Fensterbreite geprüft.
- Der Kanal Gespräche sieht keine Gespräche ohne Arbeitsordner.
- Die Ausgabesprache **Wie die Oberfläche** folgt der Sprache von DSH nur, wenn in DSH ausdrücklich eine Sprache gewählt wurde. Sonst gilt Englisch. Bereits geschriebene Titel ändern sich nicht, wenn Sie die Sprache später umstellen.
- Bildschirmleser melden die Seitenleisten-Abzeichen nicht, weil sie leeren Alternativtext haben.
- Die Abzeichen hängen von Selektoren und der Zeilenstruktur der DSH-Seitenleiste ab (`role="treeitem"`, `data-row-key="workspace:<id>"`, Reihenfolge der Zeilenteile). DSH bietet dafür keinen Erweiterungspunkt. Das ist eine bewusste Entscheidung und standardmäßig eingeschaltet. Nach einem DSH-Update können sie verschwinden oder falsch sitzen.
- DSH 0.2.3 ist eine Alpha-Version. Das Plugin gibt Unterstützung nur bis unter 0.3.0 an.

## Für Entwickler

### Installation über die Kommandozeile

Das Plugin wird von GitHub installiert, nicht von npm. Auf der Kommandozeile nennen Sie das Profil, mit dem Sie DSH starten. Meist ist das `web` für die Web-App oder `desktop` für die Desktop-App. Es wird empfohlen, den Release-Tag anzugeben:

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.1.0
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

Farbsymbole stammen von [Twemoji](https://github.com/jdecked/twemoji) (Grafiken unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), von Twitter sowie Jason Sofonia & Justine De Caires). Markensymbole stammen von [Simple Icons](https://simpleicons.org) (CC0 1.0). Markennamen und Logos gehören ihren jeweiligen Inhabern. Sie zeigen nur an, von welchem Dienst ein Vorschlag stammt. Dieses Plugin ist mit ihnen weder verbunden, noch wird es von ihnen unterstützt. Siehe [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
