# Zusammenarbeit ausbauen

Ziel: Gemeinsames Schreiben soll sich wie in Google Docs anfühlen – man sieht, wer da ist und wo, kann am Rand diskutieren und jeden früheren Stand zurückholen.

## Ausgangslage (geprüft)

- Geteilte Projekte gibt es bereits: Einladung per E-Mail-Adresse, Änderungen werden zusammengeführt und kommen ohne Neuladen an.
- Es gibt keine Anzeige, wer gerade im Projekt ist, keine Kommentare und keinen Versionsverlauf.
- "Passwort vergessen" fehlt in der Anmeldung.
- Für dieses Projekt ist keine eigene Absender-Domain eingerichtet. Ohne sie kann die App keine Einladungs-E-Mails verschicken.

## Schritte in Baureihenfolge

### 1. Wer ist gerade da – mit Live-Cursorn
- Oben im Projekt erscheinen die Profilbilder bzw. Initialen aller, die das Projekt gerade geöffnet haben, jeweils in eigener Farbe.
- Im Editor sieht man Cursor und Markierung der anderen mit Namensschild in ihrer Farbe; in der Dateiliste ein Farbpunkt an der Datei, in der jemand arbeitet.
- Ist mindestens eine weitere Person im Projekt, wird schneller gespeichert (ca. 0,4 s statt 1,5 s), damit Text und Cursor zusammenpassen.
- Gäste ohne Konto und nicht geteilte Projekte bleiben unverändert.

### 2. Kommentare am Rand
- Text markieren, "Kommentieren" – der Kommentar hängt an dieser Stelle und wandert mit, wenn darüber Zeilen dazukommen.
- Antworten in einem Gesprächsfaden, "Erledigt" blendet ihn aus, erledigte lassen sich wieder einblenden.
- Kommentierte Stellen sind im Editor markiert; eine Seitenleiste listet alle Kommentare, ein Klick springt zur Stelle.
- Neue Kommentare erscheinen bei den anderen sofort. Lesen und Schreiben dürfen Besitzer und Eingeladene; löschen nur der Verfasser und der Besitzer.

### 3. Versionsverlauf mit Wiederherstellen
- Während gearbeitet wird, entsteht automatisch höchstens alle 10 Minuten ein gespeicherter Stand, dazu jederzeit von Hand "Version sichern" mit eigenem Namen.
- Der Verlauf zeigt Zeitpunkt und Person, einen Vergleich "damals / jetzt" je Datei und "Wiederherstellen" – vorher wird der aktuelle Stand automatisch gesichert, sodass nichts verloren geht.
- Aufbewahrt werden die letzten 50 automatischen Stände je Projekt; benannte Versionen bleiben.

### 4. Passwort vergessen
- Link in der Anmeldung, E-Mail mit Rücksetz-Link, eigene Seite zum Setzen des neuen Passworts. Dafür ist keine eigene Domain nötig.

### 5. Einladungen als automatische E-Mail (wartet auf deine Domain)
- Sobald eine eigene Domain als Absender eingerichtet ist: Beim Einladen geht eine E-Mail mit Projektname, einladender Person und Link raus; "Erneut senden" in der Liste.
- Bis dahin bleibt der heutige Weg (Einladungstext kopieren oder im eigenen Mailprogramm öffnen) bestehen und wird nicht durch ein leeres Versprechen ersetzt.

## Prüfung
- Zwei Testkonten in zwei Browserfenstern: Anwesenheit, Cursor, Kommentar mit Antwort und Erledigen, Version sichern und wiederherstellen; eine entfernte Person verliert Zugriff auf Kommentare und Verlauf.
- Tests für die Regeln: Kommentar bleibt an seiner Stelle, wenn Zeilen verschoben werden; höchstens ein automatischer Stand je 10 Minuten; Wiederherstellen sichert vorher den aktuellen Stand.

## Technische Details
- Anwesenheit und Cursor laufen über den vorhandenen privaten Kanal `project:<id>` (Presence für Name/Farbe/Datei, Broadcast für Cursorposition, gedrosselt). Dafür braucht `realtime.messages` zusätzlich eine INSERT-Policy für Projektmitglieder (nach dem cloud-realtime-Skill). Cursor werden als CodeMirror-Dekorationen gezeichnet; Position = Datei + Zeile + Spalte.
- Der Name kommt aus dem eigenen Profil und reist in der Presence-Nutzlast mit, weil Profile nur für den Besitzer lesbar sind und das so bleibt.
- Neue Tabelle `project_comments` (project_id, author_id, author_name, file, line, quote, body, parent_id, resolved_at). Der Anker ist Zeile plus zitierter Text; beim Laden wird die Stelle über das Zitat wiedergefunden. Ein Trigger klingelt auf dem Projektkanal (Ereignis `comment`), der Browser lädt dann selbst nach.
- Neue Tabelle `project_versions` (project_id, title, files, label, created_by, author_name, created_at). Gespeichert werden nur Textdateien; Bilder (Data-URLs) bleiben aus den Ständen heraus und beim Wiederherstellen unverändert, damit die Datenbank nicht mit Bildkopien wächst. Ein Trigger kürzt unbenannte Stände auf 50.
- Zugriff auf beide Tabellen über die vorhandenen Funktionen `owned_project_ids()` / `shared_project_ids()`; Grants für `authenticated` in derselben Migration.
- Wiederherstellen ist ein normales Speichern gegen die zuletzt gesehene Version, läuft also durch dieselbe Zusammenführung wie jede andere Änderung.
- Neue Module: `src/services/presence.ts`, `src/services/comments.ts`, `src/services/versions.ts`; Oberfläche in `src/components/studio`. Passwort-Rücksetzung als Route `/reset-password`.
- Schritt 5: Server-Funktion mit fester Vorlage, die nur der Besitzer für eine bestehende Einladung auslösen kann.

## Optionale Ideen
- Benachrichtigung per E-Mail bei neuen Kommentaren (braucht ebenfalls die Domain).
- Nur-Lesen-Einladungen für Betreuer.
- Echtes zeichengenaues Live-Tippen (eigenes Dokumentprotokoll) – größerer Umbau, erst sinnvoll, wenn Schritt 1 nicht reicht.
