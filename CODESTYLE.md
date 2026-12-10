# Verbindliche Vorgaben für Code, Tests und Abnahme

Die fachlichen Anforderungen stehen in [CONCEPT.md](CONCEPT.md). Die folgenden Vorgaben gelten für die Implementierung und jede spätere Änderung des Spiels.

## Code und Architektur

- TypeScript läuft mit aktiviertem Strict-Modus. Explizites `any` ist im Anwendungscode unzulässig. Daten von externen Schnittstellen und aus Spielständen werden als `unknown` eingelesen und vor Verwendung validiert. Modulgrenzen und exportierte Schnittstellen sind typisiert.
- Simulationslogik bleibt unabhängig von Oberfläche, SVG-Rendering und Browserspeicher. Bestandsänderungen, Buchungen und Zeitfortschritt laufen über die zuständigen Fachmodule. Oberfläche und Auswertungen greifen auf dieselben Regeln und Daten zu.
- Die Simulation verwendet eine gemeinsame Spieluhr und einen reproduzierbaren Zufallsgenerator. Wandzeit und unkontrollierter Zufall haben keinen direkten Zugriff auf fachliche Entscheidungen. Derselbe Ausgangszustand mit denselben Eingaben und demselben Zufallszustand ergibt denselben Simulationsverlauf.
- Geldbeträge werden als ganze Cent, Warenmengen als ganze Stückzahlen und Zeitpunkte als ganzzahlige Spielticks mit fester Einheit geführt. Bei Preisberechnungen und Auswertungen wird die Rundung an einer definierten Stelle gekapselt. Prozentwerte, Einheiten und Zeitbezüge sind in Typen oder Namen erkennbar.
- Zusammengehörige Änderungen an Warenbestand, Finanzbuchungen und Auftragsstatus werden als ein fachlicher Vorgang abgeschlossen. Bei einem Fehlschlag bleibt ein konsistenter Zustand erhalten. Wiederholte Ausführung darf eine Lieferung, einen Verkauf oder eine Zahlung nicht doppelt verbuchen.
- Funktionen und Bezeichner verwenden die Begriffe aus dem Spielkonzept. Bestehende Regeln werden wiederverwendet. Kommentare erklären fachliche Gründe, Grenzfälle und Invarianten. Formatierung und Lintregeln werden zentral konfiguriert und automatisch geprüft.

## Beschriftungen und Hilfe

- Eindeutig erkennbare Funktionen brauchen keine zusätzliche sichtbare Textbeschriftung. Bedienelemente, die nur ein Symbol zeigen, erhalten einen zugänglichen Namen für Screenreader.
- Bei Funktionen, deren Zweck oder Auswirkung aus der Oberfläche nicht unmittelbar hervorgeht, steht ein kleines `?`-Symbol direkt am Bedienelement. Beim Überfahren mit der Maus öffnet sich ein Tooltip, der Zweck und Wirkung kurz erklärt. Die Hilfe ist auch per Tastaturfokus und auf Touchgeräten per Antippen erreichbar.

## Automatisierte Tests

- Jede neue oder geänderte Spielregel braucht Tests für den Normalfall und die relevanten Grenzfälle. Jeder behobene Fehler bekommt einen Regressionstest, der den Fehler vor der Korrektur reproduziert.
- **Unit-Tests** prüfen Regeln wie Kaufentscheidung, Preisgrenzen, Wochenvorlagen, Veranstaltungszeiträume und Forschungsfreischaltung. **Integrationstests** prüfen zusammenhängende Abläufe wie Wareneingang bis Verkauf, Auftragswechsel, Buchung und Laden. **Browsertests** prüfen die Bedienung und das Wiederaufnehmen eines lokal gespeicherten Spielstands.
- Tests verwenden feste Spielzeiten, definierte Zufallsseeds und kontrollierte Ausgangsdaten. Sie prüfen beobachtbare Ergebnisse, etwa verfügbare Stückzahlen, Buchungen und sichtbare Statusmeldungen. Zufallsabhängige Verzweigungen werden mit festgelegten Eingaben reproduziert. Echte Wartezeiten und externe Dienste sind keine Voraussetzung für die Tests.
- Die Kernmodule der Simulation erreichen mindestens **90 Prozent Zweigabdeckung je Modul**. Dazu gehören Uhr und Zufall, Kundschaft und Preise, Kalender und Kampagnen, Personal und Wegfindung, Warenfluss und Nachbestellung, Forschung, Marken und Finanzbuchung. Der Testlauf prüft diese Schwelle für die implementierten Kernmodule. Fachliche Abnahmefälle bleiben auch bei erreichter Abdeckung verbindlich.

## Fachliche Abnahme

Jede Spielmechanik erhält mindestens einen dokumentierten Abnahmefall mit Ausgangszustand, Spieleraktion und beobachtbarem Ergebnis. Die folgenden Fälle sind für den jeweiligen Meilenstein Pflicht und werden in den oben vorgesehenen Testebenen nachgewiesen.

| Meilenstein und Bereich | Prüffall und erwartetes Ergebnis |
| --- | --- |
| Prototyp · Spielwoche | Ausgehend vom definierten Spielstart kündigt der Kalender das Fußballspiel an. Bei konstanten Preisen und identischem Nachfrageverlauf bis zum Event verkauft der Durchlauf mit rechtzeitiger Zusatzbestellung und zusätzlicher Samstagsbesetzung während des Events mehr Chips und verliert weniger Verkäufe als der Vergleichslauf. Die Wochenabrechnung weist Erlöse, Wareneinsatz und zusätzliche Löhne aus. |
| Prototyp · Warenfluss und Einstandspreis | Eine verpackte Lieferung wird eingelagert, ausgepackt, ins Regal gefüllt und verkauft. Jede Einheit befindet sich zu jedem Zeitpunkt an genau einem Ort. Ein Nachfüllgang übernimmt am Lager höchstens 20 Packungen Chips oder 8 Paar Sneaker und bestückt das gewählte Regal bis zu seiner Kapazität. Ein Spielstand mit getragenem Karton muss sich ohne Warenverlust fortsetzen lassen. Ein Wareneingang von 10 Stück zu 1,10 € bei 30 vorhandenen Stück zu 0,70 € ergibt einen durchschnittlichen Einstandspreis von 0,80 €. Beim nächsten Verkauf sinkt der Bestand um ein Stück. Zahlung und 0,80 € Wareneinsatz werden genau einmal verbucht. |
| Prototyp · Dienstplan | Eine neue Woche übernimmt die Vorlage. Eine einmalige Abweichung ändert nur die gewählte Woche. Änderungen werden für vergangene Tage und begonnene Schichten abgewiesen. Zukünftige Schichten bleiben bearbeitbar. |
| Prototyp · Pause und Ladenschluss | Ein Regal lässt sich während der Pause platzieren. Die Spieluhr, Kunden, laufenden Aufträge und Liefertermine bleiben währenddessen unverändert. Bei Ladenschluss kann eine anwesende Person ihren Einkauf abschließen. Ein neuer Kunde bleibt draußen. Die für den Abschluss zusätzlich geleistete Arbeitszeit wird verbucht. |
| Prototyp · Aufgaben und Wegfindung | Bei Gegenverkehr warten Figuren kontrolliert, weichen aus oder planen neu. Ein unerreichbarer Auftrag gibt seine Reservierung frei und zeigt den Grund. Bei einem Aufgabenwechsel bleibt getragene Ware nachverfolgbar. |
| Prototyp · Verkauf und Abbruch | Kontrollierte Fälle prüfen Kaufentscheidungen bei Preis und Restbudget sowie bei rechtzeitiger Beratung. Für entgangene Verkäufe erscheinen die im jeweiligen Test ausgelösten Gründe. Ware ausverkauft, Ware nur im Lager, Preis zu hoch und Beratung zu spät sind unterscheidbar. |
| Prototyp · Nachfrage | Das Fußballspiel erhöht die Nachfrage nach Chips von 14 bis 18 Uhr. Vergleichsfälle mit gleicher Ausgangslage prüfen die Nachfrage vor, während und nach dem Zeitfenster sowie die Nachfrage nach Sneakern. |
| Prototyp · Bestellung und Forschung | Die Grundfunktion rundet die tatsächlich in den letzten 24 Spielstunden verkauften Stückzahlen auf ganze Kartons auf und zeigt Ausverkaufszeiten. Die Prognose ist erst nach Abschluss der bezahlten Forschung sichtbar. Sie behält bei gleicher beobachteter Verkaufsrate ihren Bedarf bei, wenn zusätzliche Öffnungszeit ohne Bestand vorliegt. Eine bevorstehende Veranstaltung erhöht den Bedarf. Der erwartete Absatz bis zur Lieferung verringert den dann verfügbaren Bestand. Eine rechtzeitig eintreffende offene Lieferung verringert die vorgeschlagene Bestellmenge. |
| Prototyp · Speichern | Mitten im Spieltag speichern, Seite neu laden und fortsetzen. Uhr, Zufallszustand, Aufträge, Bestände, Buchungen und geplante Ereignisse bleiben konsistent. Dieselben Folgeeingaben ergeben denselben weiteren Simulationsverlauf. Ein zweiter Tab mit einem älteren Stand kann neuere Änderungen nicht überschreiben. |
| Weiterer Ausbau · Wiederbesuche | Nach einem zufriedenen Einkauf wird ein Wiederbesuch geplant. Die Simulation läuft bis zum Besuchstermin weiter. Dieselbe Person betritt dieselbe Filiale und behält ihre gespeicherten Vorlieben und Preisempfindlichkeit. |
| Weiterer Ausbau · Schaufenster und Werbung | Schaufenster und Werbung führen in den jeweiligen Beispielszenarien zu zuordenbaren Eintritten. |
| Weiterer Ausbau · Markenfokus | Der gewählte Startfokus wirkt sofort. Bei einem zufriedenen Kauf mit Artikeln aus zwei Warengruppen erhält jede Gruppe genau einen Punkt, unabhängig von Umsatz und Stückzahl. Der Fokus wechselt erst nach drei qualifizierenden Öffnungstagen. Gleichstand und eine unterbrochene Serie verhindern den Wechsel. |
| Zweite Ausbaustufe · Filialen und Transport | Zwei Filialen laufen auf derselben Uhr weiter, während der CEO 60 Spielminuten reist. Direkte Aufträge sind erst wieder am Ziel möglich. Eine Umlagerung wird jeweils per Spedition und Lkw bis zum Wareneingang mit Bestands- und Kostenprüfung nachvollzogen. |

### Reproduzierbare Testszenarien für den Prototyp

- **Erste Spielwoche.** Beide Durchläufe starten mit dem Spielstart aus [CONCEPT.md](CONCEPT.md), demselben Zufallsseed und einer fest vorgegebenen Folge von Kundenbedarfen. Für Samstag, 14 Uhr, bleibt eine Packung Chips aus dem Anfangsbestand übrig. Von 14 bis 18 Uhr wollen acht Kunden jeweils eine Packung Chips zum festgelegten Preis kaufen. Im geplanten Durchlauf werden am Donnerstag um 12 Uhr 20 Packungen in einem Karton bestellt. Sie kommen am Freitag um 12 Uhr an. Bis zum Event werden sie eingelagert, ausgepackt und zum Verkauf bereitgestellt. Per Wochenplanausnahme besetzt die angestellte Person am Samstag von 14 bis 18 Uhr zusätzlich die Kasse, während der CEO nachfüllt und berät. Im Vergleichslauf bleibt der reguläre Dienstplan bestehen und es gibt keine Zusatzbestellung. Der CEO verkauft dort die letzte Packung. Die Testdaten verteilen die acht Kunden so, dass im geplanten Durchlauf alle acht Käufe abgeschlossen werden. Dessen Wochenabrechnung zeigt 14,00 € Einkaufszahlung, 5,60 € zusätzlichen Rohertrag aus den sieben weiteren Verkäufen und 60 € zusätzliche Löhne. Damit lässt sich in der Auswertung erkennen, dass die zusätzlichen Chipsverkäufe die vier Personalstunden in diesem Szenario nicht decken.
- **Ausverkauf und 24-Stunden-Fenster.** Am Donnerstag um 15 Uhr werden die Verkäufe der letzten 24 Spielstunden abgefragt. Am Mittwoch um 14 Uhr wurde eine Packung verkauft. Am Donnerstag um 11 Uhr wurden zwei Packungen verkauft. Danach ist der Artikel bis zur Abfrage ausverkauft. Der Warenkorb erhält einen Karton und die Bestellansicht zeigt vier Spielstunden Ausverkauf. Ein Vergleich für die erforschte Bestellhilfe hält die Verkäufe und die Zeit mit Ware im Regal konstant und verlängert ausschließlich die Öffnungszeit ohne Bestand. Die geschätzte Bedarfsrate bleibt gleich.
- **Ladenschluss mit laufendem Einkauf.** Eine Person befindet sich um 17:59 Uhr im Laden. Eine bis 18 Uhr eingeteilte Kassenkraft schließt den Verkauf um 18:04 Uhr ab. Eine weitere Person erreicht die Tür zur Schließzeit. Die erste Person bezahlt und verlässt den Laden, die zweite bleibt draußen. Die Lohnbuchung enthält vier Minuten zusätzliche Arbeitszeit. Beim Stundenlohn von 15 € entspricht das 1 €.

## Technische Freigabe

- Formatprüfung, Lint, Typprüfung, Build und alle betroffenen Tests müssen ohne Fehler durchlaufen. Die Browserabnahme umfasst Chromium, Firefox und WebKit. Fehlgeschlagene Prüfungen sperren die Freigabe.
- Jeder Spielstand enthält eine Formatversion. Bei einer Formatänderung ist das Laden eines repräsentativen Spielstands aus der unmittelbar vorherigen Version mit einem Migrationstest nachzuweisen. Bei einem fehlgeschlagenen Schreib- oder Ladevorgang bleibt der letzte gültige Spielstand erhalten. Die Oberfläche zeigt den Fehler an.
- Zur Abnahme gehören die ausgeführten Prüfungen und ihre Ergebnisse. Abweichungen werden mit Reproduktionsschritten, erwartetem Verhalten und tatsächlichem Ergebnis dokumentiert. Ein offener Fehler in einem Pflichtszenario sperrt dessen Abnahme.

## Lokaler Start und Prüfungen

Mit Node.js ab 22.13 installiert `npm ci` die Abhängigkeiten aus der Lockdatei. `npm start` startet das Spiel lokal. Die Adresse steht im Terminal. `npm run build` erzeugt die statisch auslieferbare Version in `dist/`.

`npm run format:check`, `npm run lint` und `npm run typecheck` prüfen Formatierung, Lint und Typen. `npm run test:coverage` führt die Simulationsszenarien aus und prüft die Zweigabdeckung separat für jedes Kernmodul. Die Browserabnahme startet nach der Playwright-Installation (`npx playwright install chromium firefox webkit`) mit `npm run test:browser`.
