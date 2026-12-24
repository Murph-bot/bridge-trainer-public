import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TABLE } from "./i18n.ts";

const walk = (dir: URL): URL[] =>
  readdirSync(dir).flatMap((n) => {
    const u = new URL(n, dir);
    return statSync(u).isDirectory() ? walk(new URL(`${n}/`, dir)) : [u];
  });

const plain = (s: string): string => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const sources = [...walk(new URL("../", import.meta.url)), ...walk(new URL("../../data/", import.meta.url))].filter(
  (u) => /\.(ts|json)$/.test(u.pathname) && !u.pathname.endsWith(".test.ts"),
);

/** Words the club does not use (unaccented, lower case) and what it says instead. */
const NOT_SAID: [RegExp, string][] = [
  [/ευπαθ/, "στην 1η / στην 2η"],
  [/κοντρ εκτελεσης|εκτελεστικες δυναμεις/, "κοντρ ομιλίας"],
  [/αρνητικ/, "κοντρ νέγκατιβ"],
  [/κοντρ ποινης|ειναι ποινης/, "κοντρ τιμωρίας"],
  [/υποχρεω/, "φόρσινγκ / επιτακτικό"],
  [/μειζον/, "μαζέρ"],
  [/ξαναλε/, "επαναδήλωση"],
  [/ανεβασμα|ανοδος|(?<!υπο)στηριξη/, "φιτ / υποστήριξη"],
  [/προσκληση/, "πρόταση"],
  [/(?<![α-ω])αλμα(?![α-ω])/, "πήδημα"],
  [/προληπτικ/, "μπαράζ"],
  [/τεχνητο/, "συμβατικό"],
  [/μεταφορ/, "τράνσφερ"],
  [/ισορροπημεν|ανισορροπ|ισοκατανεμ/, "ομαλό / ανώμαλο"],
  [/σεκανς/, "διαδοχικά ονέρ"],
  [/σημα (ενθ|μετρ|προτ)/, "σινιάλο"],
  [/attitude(?=[^"]*[α-ω])|ενθαρρυν|αποθαρρυν/, "θέλω / δεν θέλω"],
  [/περασμα/, "είσοδος"],
  [/αφημα/, "ντακ"],
  [/διωξ|διωχν|πεταξτε|πεταμα/, "ξεσκαρτάρω"],
  [/χαμεν(α|ο|η|ους|ων)(?![α-ω])/, "χανόμενες"],
  [/παιχνιδι ασφαλειας/, "Safety"],
  [/(?<![α-ω])πτωσης?(?![α-ω])/, "μπαίνω μέσα / πέφτει ξερό"],
  [/(ριξ|ριχν)[α-ω]* (μεσα )?το συμβολαιο|να το ριξ/, "βάζω μέσα το συμβόλαιο"],
  [/κανονα(ς)? του 11/, "κανόνας των 11"],
  [/σλαμ/, "σλεμ"],
  [/(?<!διεθνης )βαθμ(ος|ων) αγωνα/, "matchpoints"],
];

describe("Greek bridge terms", () => {
  it.each(NOT_SAID)("never says %s (the club says %s)", (word) => {
    const hits = sources.flatMap((u) =>
      plain(readFileSync(u, "utf8"))
        .split("\n")
        .flatMap((line, i) => (word.test(line) ? [`${u.pathname.split("/").slice(-2).join("/")}:${i + 1}`] : [])),
    );
    expect(hits).toEqual([]);
  });

  it("says who is στην 2η when both sides are vulnerable", () => {
    expect(TABLE.get("vul.all")!.el).toBe("Όλοι στην 2η");
  });
});
