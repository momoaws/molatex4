/** Starting points in German for theses and term papers; every one is a complete project. */
export type Template = {
  id: string;
  name: string;
  description: string;
  title: string;
  files: Record<string, string>;
};

const BIB = String.raw`@book{eco2020,
  title = {Wie man eine wissenschaftliche Abschlußarbeit schreibt},
  author = {Eco, Umberto},
  year = {2020},
  edition = {14},
  publisher = {facultas},
  address = {Wien}
}
`;

const DECLARATION = String.raw`\chapter*{Eidesstattliche Erklärung}
Hiermit versichere ich, dass ich die vorliegende Arbeit selbstständig verfasst und keine
anderen als die angegebenen Quellen und Hilfsmittel benutzt habe. Alle Stellen, die wörtlich
oder sinngemäß aus Veröffentlichungen entnommen sind, habe ich als solche kenntlich gemacht.
Die Arbeit wurde in gleicher oder ähnlicher Form noch keiner Prüfungsbehörde vorgelegt.

\vspace{2cm}
\noindent Ort, Datum \hfill Unterschrift
`;

const preamble = (cls: string, options: string) => String.raw`\documentclass[${options}]{${cls}}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage[ngerman]{babel}
\usepackage{csquotes}
\usepackage{amsmath,graphicx,booktabs}
\usepackage{setspace}
\usepackage[left=3cm,right=2.5cm,top=2.5cm,bottom=2.5cm]{geometry}
\usepackage{natbib}
\usepackage{hyperref}
\onehalfspacing
`;

const titlePage = (kind: string, degree: string) => String.raw`\begin{titlepage}
  \centering
  {\large Name der Hochschule\par}
  {\large Fakultät · Institut oder Lehrstuhl\par}
  \vspace{3cm}
  {\Large ${kind}\par}
  \vspace{1cm}
  {\huge\bfseries Titel der Arbeit\par}
  \vspace{0.5cm}
  {\Large Untertitel der Arbeit\par}
  \vspace{2cm}
  ${degree}\par
  \vfill
  \begin{tabular}{ll}
    Vorgelegt von: & Vorname Nachname \\
    Matrikelnummer: & 0000000 \\
    Studiengang: & Name des Studiengangs \\
    Erstgutachten: & Prof. Dr. Vorname Nachname \\
    Zweitgutachten: & Prof. Dr. Vorname Nachname \\
    Abgabe: & TT.MM.JJJJ \\
  \end{tabular}
\end{titlepage}
`;

const thesis = (kind: string, degree: string): Record<string, string> => ({
  "main.tex": String.raw`${preamble("scrreprt", "12pt,a4paper,oneside,parskip=half")}
\begin{document}
${titlePage(kind, degree)}
\pagenumbering{roman}
\chapter*{Zusammenfassung}
Fasse hier Fragestellung, Vorgehen und die wichtigsten Ergebnisse in etwa 200 Wörtern zusammen.

\tableofcontents
\clearpage
\pagenumbering{arabic}

\input{kapitel/einleitung}
\input{kapitel/grundlagen}
\input{kapitel/methodik}
\input{kapitel/ergebnisse}
\input{kapitel/fazit}

\bibliographystyle{plainnat}
\bibliography{references}

\appendix
\chapter{Anhang}
Ergänzendes Material, zum Beispiel Fragebögen oder zusätzliche Tabellen.

\input{kapitel/erklaerung}
\end{document}
`,
  "kapitel/einleitung.tex": String.raw`\chapter{Einleitung}
\section{Ausgangslage und Problemstellung}
Beschreibe, warum das Thema wichtig ist und welche Lücke die Arbeit schließt.

\section{Zielsetzung und Forschungsfrage}
Formuliere die Forschungsfrage so genau, dass sie am Ende beantwortet werden kann.

\section{Aufbau der Arbeit}
Gib einen kurzen Überblick über die folgenden Kapitel.
`,
  "kapitel/grundlagen.tex": String.raw`\chapter{Theoretische Grundlagen}
\section{Begriffe}
Kläre die zentralen Begriffe. Hinweise zum wissenschaftlichen Arbeiten gibt \citet{eco2020}.

\section{Stand der Forschung}
Ordne die wichtigsten Arbeiten ein und zeige, woran deine Arbeit anknüpft.
`,
  "kapitel/methodik.tex": String.raw`\chapter{Methodik}
Beschreibe Vorgehen, Daten und Auswertung so, dass andere die Arbeit nachvollziehen können.
`,
  "kapitel/ergebnisse.tex": String.raw`\chapter{Ergebnisse}
Stelle die Ergebnisse dar, zunächst ohne Wertung.

\chapter{Diskussion}
Ordne die Ergebnisse ein, vergleiche sie mit der Literatur und benenne Grenzen der Arbeit.
`,
  "kapitel/fazit.tex": String.raw`\chapter{Fazit und Ausblick}
Beantworte die Forschungsfrage und zeige, welche Fragen offen bleiben.
`,
  "kapitel/erklaerung.tex": DECLARATION,
  "references.bib": BIB,
});

export const TEMPLATES: Template[] = [
  {
    id: "bachelor",
    name: "Bachelorarbeit",
    description: "Titelblatt mit Gutachten, Zusammenfassung, Kapitel in eigenen Dateien, eidesstattliche Erklärung.",
    title: "Bachelorarbeit",
    files: thesis("Bachelorarbeit", "zur Erlangung des akademischen Grades Bachelor of Science (B.\\,Sc.)"),
  },
  {
    id: "master",
    name: "Masterarbeit",
    description: "Wie die Bachelorarbeit, mit Mastergrad auf dem Titelblatt.",
    title: "Masterarbeit",
    files: thesis("Masterarbeit", "zur Erlangung des akademischen Grades Master of Science (M.\\,Sc.)"),
  },
  {
    id: "dissertation",
    name: "Dissertation",
    description: "Monografie mit Titelblatt, Verzeichnissen, Kapiteln und Erklärung.",
    title: "Dissertation",
    files: thesis("Inaugural-Dissertation", "zur Erlangung des Doktorgrades"),
  },
  {
    id: "hausarbeit",
    name: "Haus- oder Seminararbeit",
    description: "Kurze Arbeit in einer Datei: Titelblatt, Gliederung, Literatur, Erklärung.",
    title: "Hausarbeit",
    files: {
      "main.tex": String.raw`${preamble("scrartcl", "12pt,a4paper,parskip=half")}
\begin{document}
\begin{titlepage}
  \centering
  {\large Name der Hochschule\par}
  {\large Institut · Seminar: Titel des Seminars\par}
  {\large Dozent/in: Prof. Dr. Vorname Nachname · Semester\par}
  \vspace{4cm}
  {\huge\bfseries Titel der Hausarbeit\par}
  \vfill
  Vorname Nachname\par
  Matrikelnummer 0000000 · Studiengang, Fachsemester\par
  E-Mail-Adresse · Abgabe: TT.MM.JJJJ\par
\end{titlepage}

\tableofcontents
\clearpage

\section{Einleitung}
Führe zum Thema hin und nenne die Fragestellung der Arbeit.

\section{Hauptteil}
\subsection{Erster Aspekt}
Entwickle das Argument Schritt für Schritt und belege es, zum Beispiel mit \citet{eco2020}.

\subsection{Zweiter Aspekt}
Vergleiche Positionen und wäge sie gegeneinander ab.

\section{Schluss}
Fasse zusammen und beantworte die Fragestellung.

\bibliographystyle{plainnat}
\bibliography{references}

\section*{Eigenständigkeitserklärung}
Hiermit versichere ich, dass ich die vorliegende Arbeit selbstständig verfasst und keine anderen
als die angegebenen Quellen und Hilfsmittel benutzt habe.

\vspace{1.5cm}
\noindent Ort, Datum \hfill Unterschrift
\end{document}
`,
      "references.bib": BIB,
    },
  },
  {
    id: "expose",
    name: "Exposé",
    description: "Vorhaben auf wenigen Seiten: Fragestellung, Forschungsstand, Methode, Zeitplan.",
    title: "Exposé",
    files: {
      "main.tex": String.raw`${preamble("scrartcl", "11pt,a4paper,parskip=half")}
\title{Exposé: Arbeitstitel des Vorhabens}
\author{Vorname Nachname\\ Name der Hochschule · Betreuung: Prof. Dr. Vorname Nachname}
\date{TT.MM.JJJJ}

\begin{document}
\maketitle

\section{Thema und Fragestellung}
Worum geht es, und welche Frage soll die Arbeit beantworten?

\section{Forschungsstand}
Was ist bekannt, und wo liegt die Lücke? Siehe etwa \citet{eco2020}.

\section{Methode und Material}
Wie wird die Frage beantwortet, und welche Daten oder Quellen werden genutzt?

\section{Vorläufige Gliederung}
\begin{enumerate}
  \item Einleitung
  \item Grundlagen
  \item Untersuchung
  \item Fazit
\end{enumerate}

\section{Zeitplan}
\begin{tabular}{ll}
  \toprule
  Zeitraum & Arbeitsschritt \\
  \midrule
  Monat 1 & Literatur und Konzept \\
  Monat 2--3 & Erhebung und Auswertung \\
  Monat 4 & Schreiben und Überarbeiten \\
  \bottomrule
\end{tabular}

\bibliographystyle{plainnat}
\bibliography{references}
\end{document}
`,
      "references.bib": BIB,
    },
  },
];
