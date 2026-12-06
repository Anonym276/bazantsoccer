/**
 * ROAD TO VICTORY — generátor více než 1000 fotbalových otázek (pravidla, taktika, historie, kluby, hráči,
 * situace v zápase, ofsajd, tabulky). Vše je deterministické (seedovaný RNG), takže level N má vždy stejnou otázku.
 */
export interface RQ { id: string; cat: string; q: string; opts: string[]; a: number }

let seed = 20261126;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const shuffle = <T,>(a: T[]) => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

const out: RQ[] = [];
const seen = new Set<string>();
function add(cat: string, q: string, correct: string, wrong: string[]) {
  if (seen.has(q)) return;
  const w = Array.from(new Set(wrong.filter(x => x !== correct))).slice(0, 3);
  if (w.length < 2) return;
  const opts = shuffle([correct, ...w]);
  seen.add(q);
  out.push({ id: `${cat}-${out.length}`, cat, q, opts, a: opts.indexOf(correct) });
}
const others = <T,>(all: T[], not: T, n = 3) => shuffle(all.filter(x => x !== not)).slice(0, n);

// ───────── historie turnajů ─────────
const WC: [number, string, string][] = [[1930, 'Uruguay', 'Uruguay'], [1934, 'Itálie', 'Itálie'], [1938, 'Francie', 'Itálie'], [1950, 'Brazílie', 'Uruguay'], [1954, 'Švýcarsko', 'Západní Německo'], [1958, 'Švédsko', 'Brazílie'], [1962, 'Chile', 'Brazílie'], [1966, 'Anglie', 'Anglie'], [1970, 'Mexiko', 'Brazílie'], [1974, 'Západní Německo', 'Západní Německo'], [1978, 'Argentina', 'Argentina'], [1982, 'Španělsko', 'Itálie'], [1986, 'Mexiko', 'Argentina'], [1990, 'Itálie', 'Západní Německo'], [1994, 'USA', 'Brazílie'], [1998, 'Francie', 'Francie'], [2002, 'Jižní Korea a Japonsko', 'Brazílie'], [2006, 'Německo', 'Itálie'], [2010, 'Jižní Afrika', 'Španělsko'], [2014, 'Brazílie', 'Německo'], [2018, 'Rusko', 'Francie'], [2022, 'Katar', 'Argentina']];
const NATS = ['Brazílie', 'Německo', 'Itálie', 'Argentina', 'Francie', 'Uruguay', 'Anglie', 'Španělsko', 'Nizozemsko', 'Portugalsko', 'Belgie', 'Chorvatsko'];
for (const [y, host, win] of WC) {
  add('hist', `Kdo vyhrál mistrovství světa ve fotbale v roce ${y}?`, win, others(NATS, win));
  add('hist', `Která země pořádala mistrovství světa v roce ${y}?`, host, others(['Brazílie', 'Německo', 'Itálie', 'Argentina', 'Francie', 'Mexiko', 'Španělsko', 'USA', 'Rusko', 'Katar', 'Švédsko', 'Anglie'], host));
}
const wcCount: Record<string, number> = {}; WC.forEach(w => { wcCount[w[2]] = (wcCount[w[2]] || 0) + 1; });
for (const [n, c] of Object.entries(wcCount)) add('hist', `Kolikrát vyhrála reprezentace „${n}“ mistrovství světa (do roku 2022)?`, String(c), others(['1', '2', '3', '4', '5', '6'], String(c)));
const EU: [number, string][] = [[1960, 'SSSR'], [1964, 'Španělsko'], [1968, 'Itálie'], [1972, 'Západní Německo'], [1976, 'Československo'], [1980, 'Západní Německo'], [1984, 'Francie'], [1988, 'Nizozemsko'], [1992, 'Dánsko'], [1996, 'Německo'], [2000, 'Francie'], [2004, 'Řecko'], [2008, 'Španělsko'], [2012, 'Španělsko'], [2016, 'Portugalsko'], [2020, 'Itálie'], [2024, 'Španělsko']];
for (const [y, w] of EU) add('hist', `Kdo vyhrál mistrovství Evropy ve fotbale v roce ${y}?`, w, others(['Německo', 'Francie', 'Španělsko', 'Itálie', 'Nizozemsko', 'Anglie', 'Portugalsko', 'Dánsko', 'Řecko', 'Chorvatsko'], w));
const CL: [number, string][] = [[2005, 'Liverpool'], [2006, 'Barcelona'], [2007, 'AC Milán'], [2008, 'Manchester United'], [2009, 'Barcelona'], [2010, 'Inter Milán'], [2011, 'Barcelona'], [2012, 'Chelsea'], [2013, 'Bayern Mnichov'], [2014, 'Real Madrid'], [2015, 'Barcelona'], [2016, 'Real Madrid'], [2017, 'Real Madrid'], [2018, 'Real Madrid'], [2019, 'Liverpool'], [2020, 'Bayern Mnichov'], [2021, 'Chelsea'], [2022, 'Real Madrid'], [2023, 'Manchester City'], [2024, 'Real Madrid']];
for (const [y, w] of CL) add('hist', `Který klub vyhrál Ligu mistrů v sezóně končící v roce ${y}?`, w, others(['Real Madrid', 'Barcelona', 'Bayern Mnichov', 'Liverpool', 'Chelsea', 'Manchester City', 'Juventus', 'Inter Milán', 'AC Milán', 'Atlético Madrid'], w));
const BO: [number, string][] = [[2005, 'Ronaldinho'], [2006, 'Fabio Cannavaro'], [2007, 'Kaká'], [2008, 'Cristiano Ronaldo'], [2009, 'Lionel Messi'], [2010, 'Lionel Messi'], [2011, 'Lionel Messi'], [2012, 'Lionel Messi'], [2013, 'Cristiano Ronaldo'], [2014, 'Cristiano Ronaldo'], [2015, 'Lionel Messi'], [2016, 'Cristiano Ronaldo'], [2017, 'Cristiano Ronaldo'], [2018, 'Luka Modrić'], [2019, 'Lionel Messi'], [2021, 'Lionel Messi'], [2022, 'Karim Benzema'], [2023, 'Lionel Messi'], [2024, 'Rodri']];
const BOP = ['Lionel Messi', 'Cristiano Ronaldo', 'Luka Modrić', 'Karim Benzema', 'Kaká', 'Ronaldinho', 'Rodri', 'Neymar', 'Robert Lewandowski', 'Kylian Mbappé'];
for (const [y, w] of BO) add('hist', `Kdo získal Zlatý míč v roce ${y}?`, w, others(BOP, w));

// ───────── kluby ─────────
const CLUBS: [string, string, string, string][] = [
  ['Real Madrid', 'Santiago Bernabéu', 'Španělsko', 'La Liga'], ['FC Barcelona', 'Camp Nou', 'Španělsko', 'La Liga'], ['Atlético Madrid', 'Metropolitano', 'Španělsko', 'La Liga'], ['Sevilla', 'Ramón Sánchez-Pizjuán', 'Španělsko', 'La Liga'], ['Valencia', 'Mestalla', 'Španělsko', 'La Liga'], ['Athletic Bilbao', 'San Mamés', 'Španělsko', 'La Liga'],
  ['Manchester United', 'Old Trafford', 'Anglie', 'Premier League'], ['Liverpool', 'Anfield', 'Anglie', 'Premier League'], ['Arsenal', 'Emirates Stadium', 'Anglie', 'Premier League'], ['Chelsea', 'Stamford Bridge', 'Anglie', 'Premier League'], ['Manchester City', 'Etihad Stadium', 'Anglie', 'Premier League'], ['Tottenham Hotspur', 'Tottenham Hotspur Stadium', 'Anglie', 'Premier League'], ['Newcastle United', 'St James’ Park', 'Anglie', 'Premier League'], ['Everton', 'Goodison Park', 'Anglie', 'Premier League'], ['West Ham United', 'London Stadium', 'Anglie', 'Premier League'],
  ['Bayern Mnichov', 'Allianz Arena', 'Německo', 'Bundesliga'], ['Borussia Dortmund', 'Signal Iduna Park', 'Německo', 'Bundesliga'], ['RB Lipsko', 'Red Bull Arena', 'Německo', 'Bundesliga'], ['Bayer Leverkusen', 'BayArena', 'Německo', 'Bundesliga'], ['Schalke 04', 'Veltins-Arena', 'Německo', 'Bundesliga'],
  ['Juventus', 'Allianz Stadium', 'Itálie', 'Serie A'], ['AC Milán', 'San Siro', 'Itálie', 'Serie A'], ['Inter Milán', 'San Siro', 'Itálie', 'Serie A'], ['AS Řím', 'Stadio Olimpico', 'Itálie', 'Serie A'], ['SSC Neapol', 'Stadio Diego Armando Maradona', 'Itálie', 'Serie A'],
  ['Paris Saint-Germain', 'Parc des Princes', 'Francie', 'Ligue 1'], ['Olympique Marseille', 'Orange Vélodrome', 'Francie', 'Ligue 1'], ['Olympique Lyon', 'Groupama Stadium', 'Francie', 'Ligue 1'], ['AS Monaco', 'Stade Louis II', 'Monako', 'Ligue 1'],
  ['Ajax Amsterdam', 'Johan Cruijff Arena', 'Nizozemsko', 'Eredivisie'], ['PSV Eindhoven', 'Philips Stadion', 'Nizozemsko', 'Eredivisie'], ['Feyenoord', 'De Kuip', 'Nizozemsko', 'Eredivisie'],
  ['Benfica', 'Estádio da Luz', 'Portugalsko', 'Primeira Liga'], ['FC Porto', 'Estádio do Dragão', 'Portugalsko', 'Primeira Liga'], ['Sporting Lisabon', 'Estádio José Alvalade', 'Portugalsko', 'Primeira Liga'],
  ['Celtic Glasgow', 'Celtic Park', 'Skotsko', 'Scottish Premiership'], ['Rangers', 'Ibrox', 'Skotsko', 'Scottish Premiership'],
  ['Sparta Praha', 'Letná', 'Česko', 'Fortuna liga'], ['Slavia Praha', 'Fortuna Arena (Eden)', 'Česko', 'Fortuna liga'], ['Viktoria Plzeň', 'Doosan Arena', 'Česko', 'Fortuna liga'], ['Baník Ostrava', 'Bazaly', 'Česko', 'Fortuna liga'], ['Slovan Liberec', 'Stadion u Nisy', 'Česko', 'Fortuna liga'], ['Sigma Olomouc', 'Andrův stadion', 'Česko', 'Fortuna liga'],
  ['Boca Juniors', 'La Bombonera', 'Argentina', 'Primera División'], ['River Plate', 'Monumental', 'Argentina', 'Primera División'], ['Flamengo', 'Maracanã', 'Brazílie', 'Brasileirão'], ['Galatasaray', 'Rams Park', 'Turecko', 'Süper Lig'],
];
const STAD = CLUBS.map(c => c[1]); const CTRY = Array.from(new Set(CLUBS.map(c => c[2]))); const LEAG = Array.from(new Set(CLUBS.map(c => c[3])));
for (const [club, st, co, lg] of CLUBS) {
  add('kluby', `Na jakém stadionu hraje své domácí zápasy klub ${club}?`, st, others(STAD, st));
  add('kluby', `V jaké zemi hraje klub ${club}?`, co, others(CTRY, co));
  add('kluby', `Ve které lize hraje klub ${club}?`, lg, others(LEAG, lg));
  add('kluby', `Který klub hraje na stadionu „${st}“?`, club, others(CLUBS.map(c => c[0]).filter(n => !CLUBS.some(c => c[0] === n && c[1] === st)), club));
}

// ───────── hráči ─────────
const PL: [string, string, string][] = [
  ['Lionel Messi', 'Argentina', 'útočník'], ['Cristiano Ronaldo', 'Portugalsko', 'útočník'], ['Neymar', 'Brazílie', 'útočník'], ['Kylian Mbappé', 'Francie', 'útočník'], ['Erling Haaland', 'Norsko', 'útočník'], ['Robert Lewandowski', 'Polsko', 'útočník'], ['Luka Modrić', 'Chorvatsko', 'záložník'], ['Kevin De Bruyne', 'Belgie', 'záložník'], ['Mohamed Salah', 'Egypt', 'útočník'], ['Harry Kane', 'Anglie', 'útočník'], ['Karim Benzema', 'Francie', 'útočník'], ['Manuel Neuer', 'Německo', 'brankář'], ['Thibaut Courtois', 'Belgie', 'brankář'], ['Zlatan Ibrahimović', 'Švédsko', 'útočník'], ['Pelé', 'Brazílie', 'útočník'], ['Diego Maradona', 'Argentina', 'záložník'], ['Johan Cruyff', 'Nizozemsko', 'útočník'], ['Zinedine Zidane', 'Francie', 'záložník'], ['Petr Čech', 'Česko', 'brankář'], ['Pavel Nedvěd', 'Česko', 'záložník'], ['Tomáš Rosický', 'Česko', 'záložník'], ['Patrik Schick', 'Česko', 'útočník'], ['Tomáš Souček', 'Česko', 'záložník'], ['Vladimír Coufal', 'Česko', 'obránce'], ['David Beckham', 'Anglie', 'záložník'], ['Wayne Rooney', 'Anglie', 'útočník'], ['Andrés Iniesta', 'Španělsko', 'záložník'], ['Xavi', 'Španělsko', 'záložník'], ['Iker Casillas', 'Španělsko', 'brankář'], ['Gianluigi Buffon', 'Itálie', 'brankář'], ['Andrea Pirlo', 'Itálie', 'záložník'], ['Paolo Maldini', 'Itálie', 'obránce'], ['Ronaldinho', 'Brazílie', 'záložník'], ['Kaká', 'Brazílie', 'záložník'], ['Luis Suárez', 'Uruguay', 'útočník'], ['Son Heung-min', 'Jižní Korea', 'útočník'], ['Vinícius Júnior', 'Brazílie', 'útočník'], ['Jude Bellingham', 'Anglie', 'záložník'], ['Pedri', 'Španělsko', 'záložník'], ['Lamine Yamal', 'Španělsko', 'útočník'], ['Rodri', 'Španělsko', 'záložník'], ['Sadio Mané', 'Senegal', 'útočník'], ['Didier Drogba', 'Pobřeží slonoviny', 'útočník'], ['Samuel Eto’o', 'Kamerun', 'útočník'], ['George Weah', 'Libérie', 'útočník'], ['Philipp Lahm', 'Německo', 'obránce'], ['Thomas Müller', 'Německo', 'útočník'], ['Toni Kroos', 'Německo', 'záložník'], ['Sergio Ramos', 'Španělsko', 'obránce'], ['Gerard Piqué', 'Španělsko', 'obránce'], ['Virgil van Dijk', 'Nizozemsko', 'obránce'], ['Marco van Basten', 'Nizozemsko', 'útočník'], ['Thierry Henry', 'Francie', 'útočník'], ['Antoine Griezmann', 'Francie', 'útočník'], ['N’Golo Kanté', 'Francie', 'záložník'], ['Paul Pogba', 'Francie', 'záložník'], ['Eden Hazard', 'Belgie', 'útočník'], ['Romelu Lukaku', 'Belgie', 'útočník'], ['Ángel Di María', 'Argentina', 'útočník'], ['Alisson Becker', 'Brazílie', 'brankář'], ['Jan Oblak', 'Slovinsko', 'brankář'], ['Fabio Cannavaro', 'Itálie', 'obránce'], ['Franz Beckenbauer', 'Německo', 'obránce'], ['Gerd Müller', 'Německo', 'útočník'], ['Lev Jašin', 'SSSR', 'brankář'], ['Roberto Carlos', 'Brazílie', 'obránce'], ['Cafu', 'Brazílie', 'obránce'], ['Ronaldo Nazário', 'Brazílie', 'útočník'], ['Alessandro Del Piero', 'Itálie', 'útočník'], ['Francesco Totti', 'Itálie', 'útočník'], ['Michael Ballack', 'Německo', 'záložník'], ['Frank Lampard', 'Anglie', 'záložník'], ['Steven Gerrard', 'Anglie', 'záložník'], ['Joško Gvardiol', 'Chorvatsko', 'obránce'], ['Achraf Hakimi', 'Maroko', 'obránce'], ['Trent Alexander-Arnold', 'Anglie', 'obránce'], ['Dani Alves', 'Brazílie', 'obránce'], ['Lukas Podolski', 'Německo', 'útočník'], ['Jan Koller', 'Česko', 'útočník'], ['Milan Baroš', 'Česko', 'útočník']];
const PNAT = Array.from(new Set(PL.map(p => p[1])));
for (const [n, nat, pos] of PL) {
  add('hráči', `Z jaké země pochází fotbalista ${n}?`, nat, others(PNAT, nat));
  add('hráči', `Na jaké pozici je typicky znám ${n}?`, pos, others(['brankář', 'obránce', 'záložník', 'útočník'], pos));
}
const players = PL.map(p => p[0]);
for (const nat of PNAT) {
  const ps = PL.filter(p => p[1] === nat).map(p => p[0]); if (!ps.length) continue;
  const c = pick(ps); add('hráči', `Který z těchto hráčů je z reprezentace „${nat}“?`, c, shuffle(PL.filter(p => p[1] !== nat).map(p => p[0])).slice(0, 3));
}

// ───────── pravidla (ručně) ─────────
const RULES: [string, string, string[]][] = [
  ['Z jaké vzdálenosti musí stát zeď při přímém kopu?', 'nejméně 9,15 m', ['nejméně 5 m', 'nejméně 11 m', 'nejméně 7 m']],
  ['Z jaké vzdálenosti se kope pokutový kop?', '11 metrů', ['9 metrů', '12 metrů', '16,5 metru']],
  ['Kolik měří brána (šířka × výška)?', '7,32 × 2,44 m', ['7,00 × 2,40 m', '8,00 × 2,50 m', '7,32 × 2,60 m']],
  ['Kolik hráčů má jedno družstvo na hřišti včetně brankáře?', '11', ['10', '12', '9']],
  ['Kolik minut trvá základní hrací doba?', '2 × 45 minut', ['2 × 40 minut', '2 × 50 minut', '3 × 30 minut']],
  ['Kolik hráčů nejméně musí mít družstvo, aby mohlo hrát zápas?', '7', ['8', '9', '6']],
  ['Co následuje po dvou žlutých kartách pro jednoho hráče v jednom zápase?', 'červená karta a vyloučení', ['jen napomenutí', 'pokutový kop', 'střídání']],
  ['Z čeho nelze být v ofsajdu?', 'z vhazování (autu)', ['z přihrávky spoluhráče', 'z přímého kopu', 'z dlouhého míče']],
  ['Z čeho nelze být v ofsajdu?', 'z rohového kopu', ['z přihrávky spoluhráče', 'z přímého kopu soupeře', 'z odraženého míče po střele']],
  ['Kdy je dosažen gól?', 'když celý míč přejde celým objemem přes brankovou čáru', ['když se míč dotkne tyče', 'když se dotkne sítě', 'když překročí čáru jen částí']],
  ['Kolik střídání je v současnosti obvykle povoleno v soutěžních zápasech (počet hráčů)?', 'až 5 hráčů (ve třech oknech)', ['až 3 hráči', 'neomezeně', 'pouze 2 hráči']],
  ['Kdo smí v pokutovém území chytat míč rukama?', 'brankář (s výjimkami, např. vlastní nahrávka nohou)', ['každý obránce', 'jen kapitán', 'každý hráč při souboji']],
  ['Co je přímý volný kop?', 'z něj lze dát gól přímo', ['z něj nelze dát gól přímo', 'kope se vždy jen z autu', 'smí ho kopat jen brankář']],
  ['Kolik času má brankář podle pravidel držet míč v rukou?', 'maximálně 8 sekund (pravidlo o zdržování)', ['neomezeně', '3 sekundy', '20 sekund']],
  ['Co znamená žlutá karta?', 'napomenutí', ['vyloučení', 'pokutový kop', 'odvolání trenéra']],
  ['Kdo rozhoduje o odložení nebo přerušení zápasu?', 'hlavní rozhodčí', ['kapitán hostí', 'delegát klubu', 'trenér domácích']],
  ['Co je to tzv. „výhoda“ (advantage)?', 'rozhodčí nechá hru běžet, i když došlo k přestupku, když výhodu má faulované družstvo', ['zastavení hry při každém faulu', 'dvojnásobek bodů', 'další střídání navíc']],
  ['Jaký je rozměr pokutového území (délka od brankové čáry)?', '16,5 m', ['11 m', '5,5 m', '20 m']],
  ['Jaký je rozměr malého vápna (brankoviště) od brankové čáry?', '5,5 m', ['9,15 m', '11 m', '3 m']],
  ['Kdo kope pokutový kop při rozstřelu?', 'střídavě hráči obou týmů', ['pouze útočníci', 'jen kapitáni', 'vždy stejný hráč']],
  ['Co se stane, když je míč v autu ve vzduchu a dotkne se rozhodčího na hřišti?', 'hra pokračuje (není to gól ani aut)', ['vždy se hraje znovu', 'je to rohový kop', 'zápas se ukončí']],
  ['Kolik gólů se obvykle započítává za gól vstřelený přímo z rohového kopu?', '1 gól', ['2 góly', '0 — je to zakázané', '3 góly']],
  ['Co je to „hattrick“?', 'tři góly jednoho hráče v zápase', ['tři žluté karty', 'tři výhry za sebou', 'tři střídání']],
  ['Kdy se uplatňuje prodloužení?', 'v pohárových zápasech, kdy je třeba rozhodnout vítěze', ['vždy v lize', 'jen při žlutých kartách', 'pouze při rozhodnutí VAR']],
  ['Co je VAR?', 'videorozhodčí (asistence)', ['pozorovatel štábu', 'nový typ míče', 'čtvrtý rozhodčí']],
  ['Za co hrozí přímý volný kop?', 'za nedovolené kopnutí, podražení nebo držení', ['za ofsajd', 'za špatné střídání', 'za zdržování v aut']],
  ['Za co se nařizuje nepřímý volný kop?', 'např. za nebezpečnou hru bez kontaktu nebo za ofsajd', ['za držení soupeře', 'za podražení', 'za zahrání rukou']],
  ['Je možné vstřelit gól přímo z auta?', 'ne, gól přímo z vhazování neplatí', ['ano', 'jen při prodloužení', 'jen v ženských soutěžích']],
  ['Je možné vstřelit gól přímo z výkopu od brány?', 'ano, soupeři', ['ne, nikdy', 'jen do vlastní brány', 'jen po přehození zdi']],
  ['Jaká je hlavní barva rozhodčího dres?', 'obvykle černá nebo jiná odlišná od hráčů', ['vždy červená', 'vždy bílá', 'stejná jako brankář']],
  ['Co se stane, pokud hráč při pokutovém kopu vstoupí do vápna před kopnutím a gól padne?', 'kop se opakuje', ['gól platí vždy', 'zápas končí', 'je to nepřímý kop']],
  ['Kolik asistentů rozhodčího běžně pomáhá hlavnímu?', '2 asistenti a čtvrtý rozhodčí', ['5 asistentů', 'žádný', '1 asistent']],
  ['Kolik hráčů smí být v zápase vyloučeno bez ukončení zápasu (minimum zbylých hráčů)?', 'družstvo musí mít aspoň 7 hráčů', ['aspoň 5', 'aspoň 9', 'aspoň 3']],
  ['Co je to autogól?', 'gól vstřelený do vlastní branky', ['gól z přímého kopu', 'gól z ofsajdu', 'gól brankáře']],
  ['Co se stane při remíze v rozstřelu po pěti sériích?', 'pokračuje se po jednom kopu (náhlá smrt)', ['losování', 'zápas se opakuje', 'vítězí hostující']],
  ['Co říká pravidlo o „záměrném zahrání rukou“?', 'je to přestupek (volný kop / penalta)', ['je to vždy povolené', 'jen žlutá karta bez volného kopu', 'jen v prodloužení']],
  ['Jak velký je míč používaný při zápasech dospělých (velikost)?', '5', ['3', '4', '6']],
];
for (const [q, c, w] of RULES) add('pravidla', q, c, w);

// ───────── taktika / chování (ručně) ─────────
const TAC: [string, string, string[]][] = [
  ['Tvůj tým vede 1:0 v 88. minutě. Co je nejrozumnější?', 'držet míč, hrát bezpečně a zdržovat u praporku', ['vystřelit z půlky na bránu', 'všichni obránci jdou útočit', 'předčasně střídat útočníka za záložníka bez důvodu']],
  ['Prohráváte 0:1 v 85. minutě. Co je nejlepší pokus?', 'poslat víc hráčů dopředu a zvýšit tlak', ['brzy zpomalit hru', 'stáhnout se do vlastního vápna', 'střídat brankáře za obránce']],
  ['Soupeř má rychlé křídlo. Jak ho zastavit?', 'zdvojit ho krytím a stáhnout záložníka na pomoc', ['nechat ho samotného', 'vyhnout se souboji', 'poslat proti němu útočníka']],
  ['Co je protiútok?', 'rychlý přechod do útoku po zisku míče', ['pomalá kombinace v zázemí', 'standardní rozehrávka brankáře', 'zdržování hry']],
  ['Co je presing?', 'aktivní napadání soupeře ve vysoké pozici hřiště', ['stahování celého týmu dozadu', 'střelba z dálky', 'hra jen dlouhými míči']],
  ['Kdy se hodí pasivní obrana (hluboký blok)?', 'když chráníš těsné vedení proti silnějšímu soupeři', ['když prohráváš 0:3', 'když potřebuješ skórovat', 'nikdy']],
  ['Co znamená „přesilovka“?', 'na daném místě máš víc hráčů než soupeř', ['máš víc střídání', 'máš víc minut', 'hraješ doma']],
  ['Jak se nejlépe hraje proti zdi při přímém kopu?', 'ofuknout míč kolem zdi nebo přehodit ji', ['vždy střílet po zemi do zdi', 'kopat co nejslaběji', 'přihrát brankáři']],
  ['Hrajete v oslabení (10 proti 11). Co je rozumné?', 'zhustit střed a držet kompaktní tvar', ['presovat vysoko celým týmem', 'všichni útočí', 'brankář jde do pole']],
  ['Hrajete v přesile (11 proti 10). Co využít?', 'rozšířit hru do šířky a vytvářet přečíslení', ['zůstat všichni v obraně', 'vyhýbat se křídlům', 'střílet jen z dálky']],
  ['Kdy je dobré střídat brankáře za dalšího hráče?', 'na konci zápasu při nutnosti vstřelit gól (v pohárech)', ['na začátku zápasu', 'při vedení 3:0', 'nikdy v životě']],
  ['Jaká formace je 4-4-2?', '4 obránci, 4 záložníci, 2 útočníci', ['4 útočníci', '4 brankáři', '2 obránci, 4 záložníci, 4 útočníci']],
  ['Jaká formace je 4-3-3?', '4 obránci, 3 záložníci, 3 útočníci', ['4 útočníci, 3 záložníci', '3 obránci, 4 záložníci, 3 útočníci', '4 obránci, 4 záložníci, 2 útočníci']],
  ['Jaká formace je 3-5-2?', '3 obránci, 5 záložníků, 2 útočníci', ['5 obránců', '3 útočníci, 5 záložníků', '3 záložníci, 5 obránců']],
  ['Co je „falešná devítka“?', 'útočník, který se stahuje do zálohy a otevírá prostor', ['brankář v útoku', 'obránce na křídle', 'střídající hráč']],
  ['K čemu slouží „pivot“ (defenzivní záložník)?', 'chrání obranu a rozehrává hru', ['bije penalty', 'chytá míče', 'dává góly hlavou']],
  ['Jak využít útočníka s výškou při dlouhém míči?', 'vysoké centry na hlavičku', ['přihrávky po zemi pod nohy', 'jen driblování', 'dlouhé rány z půlky']],
  ['Co udělat, když soupeř hraje s tvým křídlem v přesile?', 'stáhnout záložníka a zdvojit', ['poslat křídlo dopředu a nic neřešit', 'vystřídat brankáře', 'hrát ofsajd bez opory']],
  ['Co je ofsajdová past?', 'obránci vykročí společně dopředu, aby postavili útočníky do ofsajdu', ['vlastní gól', 'faul na brankáře', 'špatná rozehrávka']],
  ['Jaký je smysl krátké rozehrávky od brány?', 'udržet míč a vyvést ho kontrolovaně', ['okamžitě odkopnout do autu', 'pokaždé střílet na bránu', 'zdržovat ze strachu']],
  ['Kdy zkusit střelu z dálky?', 'když není lepší přihrávka a brankář je mimo pozici', ['vždy, když máš míč', 'nikdy', 'jen v 90. minutě']],
  ['Co dělat proti soupeři, který hraje dlouhé míče na vysokého útočníka?', 'zajistit osobní krytí a druhý míč', ['stáhnout útočníky', 'hrát bez obránců', 'hrát jen křídly']],
  ['Jak bránit standardku (roh) soupeře?', 'kombinace zónového a osobního krytí', ['všichni stát na brankové čáře', 'všichni vyběhnout z vápna', 'nechat brankáře bez krytí']],
  ['Co je to „rozehrávka z hloubky“?', 'rozehrávka z obrany krátkými přihrávkami', ['pouze dlouhé míče', 'střelba z půlky', 'zdržování']],
  ['Jak zvýšit šanci na gól při samostatném úniku?', 'zvolit klid, sledovat brankáře, zakončit k tyči', ['kopnout co nejvyšším obloukem', 'zastavit se a čekat', 'přihrát soupeři']],
  ['Co je to „dvojí krytí“?', 'dva hráči spolupracují při bránění jednoho útočníka', ['dva brankáři', 'dvojí žlutá', 'střídání dvou hráčů']],
  ['Jaký je rozdíl mezi pravou a levou „wing-back“ rolí?', 'bočních hráčů s vysokou aktivitou v obraně i útoku', ['jen brankářská role', 'role rozhodčího', 'role trenéra']],
  ['Co zvolit, když soupeř skvěle presuje?', 'rychlé jednoduché přihrávky a překonání presu dlouhým míčem', ['držet míč dlouho na místě', 'driblovat všude', 'hrát jen pozdě']],
  ['Co je to „přetížení strany“ (overload)?', 'soustředit víc hráčů na jednu stranu a pak přehodit hru', ['stahovat všechny hráče do brány', 'střídat dva brankáře', 'hrát jen středem']],
  ['Jak využít rychlého útočníka proti pomalým obráncům?', 'přihrávky za obranu do prostoru', ['jen přihrávky pod nohy', 'odkopnout míč na aut', 'střelba z půlky']],
];
for (const [q, c, w] of TAC) add('taktika', q, c, w);

// ───────── formace ─────────
const FORM: [number, number, number][] = [[4, 4, 2], [4, 3, 3], [3, 5, 2], [4, 5, 1], [5, 3, 2], [3, 4, 3], [4, 2, 4], [5, 4, 1], [4, 1, 4], [3, 6, 1], [5, 2, 3]];
for (const [d, m, f] of FORM) {
  const nm = `${d}-${m}-${f}`;
  add('formace', `Kolik záložníků má formace ${nm}?`, String(m), others(['2', '3', '4', '5', '6'], String(m)));
  add('formace', `Kolik obránců má formace ${nm}?`, String(d), others(['3', '4', '5', '6'], String(d)));
  add('formace', `Kolik útočníků má formace ${nm}?`, String(f), others(['1', '2', '3', '4'], String(f)));
  add('formace', `Kolik hráčů v poli (bez brankáře) zahrnuje formace ${nm}?`, String(d + m + f), ['9', '10', '11', '12'].filter(x => x !== String(d + m + f)));
}

// ───────── situace v zápase (generované) ─────────
const SC = [-3, -2, -1, 0, 1, 2], MIN = [10, 25, 40, 55, 70, 80, 88], MEN = [[11, 11, 'vyrovnané počty'], [10, 11, 'hrajete v oslabení'], [11, 10, 'hrajete v přesile']] as const;
const STRAT = ['zdržovat a držet míč', 'zvýšit tlak a poslat hráče do útoku', 'držet tvar a hrát trpělivě', 'sázet na rychlé protiútoky', 'zhustit obranu a bránit vedení'];
for (const sc of SC) for (const m of MIN) for (const [h, a, desc] of MEN) {
  const late = m >= 70, early = m <= 25;
  let best = STRAT[2];
  if (sc >= 1 && late) best = STRAT[0]; else if (sc <= -1 && late) best = STRAT[1];
  else if (sc >= 1 && !late) best = STRAT[2]; else if (sc <= -2) best = STRAT[1];
  else if (sc === 0 && early) best = STRAT[2]; else if (sc === 0 && late) best = STRAT[3];
  else if (sc < 0) best = STRAT[1];
  if (h < a) best = sc >= 0 ? STRAT[4] : STRAT[3];
  if (h > a && sc <= 0) best = STRAT[1];
  if (rnd() < 0.55) continue; // jen část kombinací → nespamovat
  add('situace', `Skóre je ${sc > 0 ? sc + ':0 pro tebe' : sc < 0 ? '0:' + (-sc) + ' pro soupeře' : 'nerozhodně'}, hraje se ${m}. minuta a ${desc}. Jaký je nejlepší plán?`, best, others(STRAT, best));
}

// ───────── ofsajd (generované) ─────────
const OS: [string, boolean][] = [
  ['Útočník je v momentě přihrávky o metr za posledním obráncem, na soupeřově polovině, a míč mu přihrává spoluhráč.', true],
  ['Útočník je v momentě přihrávky na vlastní polovině hřiště a míč dostane od spoluhráče.', false],
  ['Útočník stojí v momentě přihrávky přesně v úrovni posledního obránce.', false],
  ['Útočník je v ofsajdovém postavení, ale míč dostane po vhazování (aut).', false],
  ['Útočník je v ofsajdovém postavení, míč mu přihraje spoluhráč a on zasáhne do hry.', true],
  ['Útočník je v ofsajdovém postavení, ale míč dostane přímo z rohového kopu.', false],
  ['Útočník je v ofsajdovém postavení, ale do hry nezasáhne a míč zahraje jiný spoluhráč v onside.', false],
  ['Útočník v ofsajdu zablokuje výhled brankáři a ovlivní jeho zákrok.', true],
  ['Útočník stojí před posledním obráncem (blíž k vlastní bráně) v momentě přihrávky.', false],
  ['Útočník je v ofsajdovém postavení, ale míč dostane po záměrné zmaření obráncem (obránce ho zahrál úmyslně).', false],
  ['Útočník je v ofsajdovém postavení a dostane míč po přímém výkopu brankáře.', false],
  ['Útočník je dva metry za druhým obráncem a brankář je mimo bránu; míč mu přihrává spoluhráč.', true],
];
for (const [s, off] of OS) add('ofsajd', `${s} Je to ofsajd?`, off ? 'ano, ofsajd' : 'ne, ofsajd to není', [off ? 'ne, ofsajd to není' : 'ano, ofsajd', 'rozhodčí musí hru nechat pokračovat vždy', 'zápas se musí ukončit']);
for (const m of [0.3, 0.6, 1, 1.5, 2, 3, 5]) for (const own of [true, false]) {
  const off = !own && m > 0;
  add('ofsajd', `V momentě přihrávky od spoluhráče je útočník ${m} m za posledním obráncem a nachází se ${own ? 'na vlastní polovině' : 'na soupeřově polovině'}. Je ofsajd?`, off ? 'ano' : 'ne', [off ? 'ne' : 'ano', 'záleží na barvě dresu', 'musí rozhodnout kapitán']);
}

// ───────── tabulky a počty (generované) ─────────
for (let i = 0; i < 70; i++) {
  const w = 1 + Math.floor(rnd() * 14), d = Math.floor(rnd() * 9), l = Math.floor(rnd() * 9);
  const pts = w * 3 + d;
  add('tabulka', `Tým má ${w} výher, ${d} remíz a ${l} proher. Kolik má bodů (3 za výhru, 1 za remízu)?`, String(pts), [String(pts + 3), String(pts - 2 > 0 ? pts - 2 : pts + 5), String(w * 3), String(pts + 1)]);
}
for (let i = 0; i < 40; i++) {
  const gf = 5 + Math.floor(rnd() * 40), ga = 3 + Math.floor(rnd() * 35);
  add('tabulka', `Tým vstřelil ${gf} gólů a dostal ${ga}. Jaké je jeho skóre rozdílu?`, (gf - ga > 0 ? '+' : '') + (gf - ga), [String(gf + ga), (gf - ga + 3 > 0 ? '+' : '') + (gf - ga + 3), String(ga - gf)]);
}
for (const n of [6, 8, 10, 12, 14, 16, 18, 20, 22, 24]) {
  add('tabulka', `V lize hraje ${n} týmů každý s každým doma i venku. Kolik zápasů se odehraje celkem?`, String(n * (n - 1)), [String(n * (n - 1) / 2), String(n * n), String(n * (n - 1) + n)]);
  add('tabulka', `V lize hraje ${n} týmů a hraje se každý s každým jednou. Kolik zápasů se odehraje?`, String(n * (n - 1) / 2), [String(n * (n - 1)), String(n * n / 2), String(n)]);
}
for (let k = 3; k <= 14; k++) add('tabulka', `Kolik gólů padne celkem v ${k} zápasech, v každém z nich skončí 2:1?`, String(k * 3), [String(k * 2), String(k * 4), String(k * 3 + 1)]);
for (let g = 2; g <= 10; g++) add('tabulka', `Hráč dal ${g} gólů za zápas ve ${g + 3} zápasech po sobě. Kolik gólů to je celkem?`, String(g * (g + 3)), [String(g * (g + 3) + g), String(g * (g + 2)), String(g + g + 3)]);

// ───────── čeština a fotbal ─────────
const CZ: [string, string, string[]][] = [
  ['Ve kterém roce vyhrálo Československo mistrovství Evropy?', '1976', ['1980', '1968', '1984']],
  ['Kdo rozhodl penaltu Panenkou ve finále ME 1976 proti Německu?', 'Antonín Panenka', ['Zdeněk Nehoda', 'Ladislav Vízek', 'Karol Dobiaš']],
  ['Se kterou reprezentací hrálo Česko finále ME 1996?', 'Německo', ['Itálie', 'Francie', 'Anglie']],
  ['Kdo byl trenér české reprezentace na EURO 2004, kde se došlo do semifinále?', 'Karel Brückner', ['Ivan Hašek', 'Jaroslav Šilhavý', 'Pavel Vrba']],
  ['Který český útočník vstřelil na EURO 2020 gól ze vzdálenosti přes 45 metrů proti Skotsku?', 'Patrik Schick', ['Tomáš Souček', 'Vladimír Darida', 'Jan Koller']],
  ['Kolik hráčů nastupuje v 1. české lize za tým na hřišti?', '11', ['9', '12', '10']],
  ['Která liga se v Česku nazývá nejvyšší soutěží?', 'Fortuna liga (nejvyšší soutěž)', ['Fotbalová národní liga', 'Divize A', 'Krajský přebor']],
  ['Z jakého klubu pochází nejvíc mistrovských titulů v české lize?', 'Sparta Praha', ['Slavia Praha', 'Baník Ostrava', 'Slovan Liberec']],
];
for (const [q, c, w] of CZ) add('česko', q, c, w);

// ───────── doplnění: vzdálenosti, čísla dresů, základy ─────────
const NUM: [number, string][] = [[1, 'brankář'], [2, 'pravý obránce'], [3, 'levý obránce'], [4, 'střední obránce'], [5, 'střední obránce'], [6, 'defenzivní záložník'], [7, 'pravé křídlo'], [8, 'středový záložník'], [9, 'útočník'], [10, 'ofenzivní záložník'], [11, 'levé křídlo']];
const NROLES = NUM.map(n => n[1]);
for (const [n, r] of NUM) add('základy', `Jaká role se tradičně pojí s číslem dresu ${n}?`, r, others(Array.from(new Set(NROLES)), r));
const MEAS: [string, string, string[]][] = [
  ['Kolik hráčů mají dohromady dva týmy na hřišti?', '22', ['20', '24', '18']], ['Jaký tvar má středový kruh?', 'kruh o poloměru 9,15 m', ['čtverec', 'trojúhelník', 'ovál o poloměru 5 m']], ['Kolik bodů se dává za remízu v lize?', '1', ['0', '2', '3']], ['Kolik bodů se dává za výhru v lize?', '3', ['2', '1', '4']], ['Jak dlouho trvá obvykle přestávka?', 'asi 15 minut', ['5 minut', '30 minut', '1 hodina']], ['Co je „rohový kop“?', 'kop z rohu hřiště po tom, co míč opustí hřiště přes brankovou čáru po dotyku obránce', ['kop ze středu hřiště', 'přímý volný kop', 'vhazování']], ['Co je „brankový kop“?', 'výkop od brány, když útočník poslal míč za brankovou čáru', ['kop z rohu', 'kop z poloviny', 'pokutový kop']],
];
for (const [q, c, w] of MEAS) add('základy', q, c, w);
add('historie', 'Ve kterém roce byla založena FIFA?', '1904', ['1863', '1930', '1920']);
add('historie', 'Která země vymyslela moderní fotbal a založila první fotbalovou asociaci (1863)?', 'Anglie', ['Brazílie', 'Německo', 'Francie']);
add('historie', 'Kde se konalo první mistrovství světa ve fotbale?', 'Uruguay', ['Itálie', 'Francie', 'Brazílie']);
add('historie', 'Jaká trofej se uděluje vítězi mistrovství světa?', 'Pohár FIFA World Cup', ['Pohár Julesa Rimeta', 'Pohár Henriho Delaunaye', 'Zlatý míč']);
add('historie', 'Který pohár získává vítěz mistrovství Evropy?', 'Pohár Henriho Delaunaye', ['Pohár Julesa Rimeta', 'Copa América', 'Pohár UEFA']);


// ───────── doplňkové reverzní otázky ─────────
for (const [club, st, co] of CLUBS) add('kluby', `V jaké zemi stojí stadion „${st}“?`, co, others(CTRY, co));
for (const [n, , pos] of PL) {
  const same = PL.filter(p => p[2] === pos && p[0] !== n).length;
  if (!same) continue;
  add('hráči', `Který z těchto hráčů se typicky pohybuje na pozici „${pos}“?`, n, shuffle(PL.filter(p => p[2] !== pos).map(p => p[0])).slice(0, 3));
}
const yrs = (all: number[], not: number) => shuffle(all.filter(y => y !== not)).slice(0, 3).map(String);
const wcYears = WC.map(w => w[0]);
for (const [y, host, win] of WC) {
  add('hist', `Ve kterém z těchto let vyhrála reprezentace „${win}“ mistrovství světa?`, String(y), shuffle(WC.filter(w => w[2] !== win).map(w => String(w[0]))).slice(0, 3));
  add('hist', `Ve kterém roce se mistrovství světa konalo v zemi „${host}“?`, String(y), shuffle(wcYears.filter(v => WC.find(w => w[0] === v)![1] !== host).map(String)).slice(0, 3));
}
for (const [y, w] of EU) add('hist', `Ve kterém z těchto let vyhrála reprezentace „${w}“ mistrovství Evropy?`, String(y), shuffle(EU.filter(e => e[1] !== w).map(e => String(e[0]))).slice(0, 3));
for (const [y, w] of CL) add('hist', `Ve kterém z těchto let vyhrál klub „${w}“ Ligu mistrů?`, String(y), shuffle(CL.filter(e => e[1] !== w).map(e => String(e[0]))).slice(0, 3));
for (const [y, w] of BO) add('hist', `Ve kterém z těchto let získal ${w} Zlatý míč?`, String(y), shuffle(BO.filter(e => e[1] !== w).map(e => String(e[0]))).slice(0, 3));
void yrs;

for (const lg of LEAG) { const cs = CLUBS.filter(c => c[3] === lg).map(c => c[0]); if (cs.length) add('kluby', `Který z těchto klubů hraje ligu „${lg}“?`, pick(cs), shuffle(CLUBS.filter(c => c[3] !== lg).map(c => c[0])).slice(0, 3)); }
for (const co of CTRY) { const cs = CLUBS.filter(c => c[2] === co).map(c => c[0]); if (cs.length) add('kluby', `Který z těchto klubů pochází ze země „${co}“?`, pick(cs), shuffle(CLUBS.filter(c => c[2] !== co).map(c => c[0])).slice(0, 3)); }
for (let i = 0; i < 40; i++) { const n = 2 + Math.floor(rnd() * 9), avg = 1 + Math.floor(rnd() * 3), g = n * avg;
  add('tabulka', `Útočník dal ${g} gólů v ${n} zápasech (stejně v každém). Kolik gólů dal v jednom zápase?`, String(avg), [String(avg + 1), String(avg + 2), String(Math.max(0, avg - 1))]); }
for (let i = 0; i < 40; i++) { const tot = 20 * (2 + Math.floor(rnd() * 8)), pc = [50, 60, 70, 75, 80, 90][Math.floor(rnd() * 6)], ok = tot * pc / 100;
  add('tabulka', `Hráč zkusil ${tot} přihrávek a měl úspěšnost ${pc} %. Kolik přihrávek mu vyšlo?`, String(ok), [String(ok + 5), String(ok - 5 > 0 ? ok - 5 : ok + 10), String(tot - ok + 2)]); }
for (let i = 0; i < 30; i++) { const sh = 4 + Math.floor(rnd() * 20), on = Math.floor(sh * (0.3 + rnd() * 0.5));
  add('tabulka', `Tým měl ${sh} střel, z toho ${on} na bránu. Kolik střel šlo mimo bránu?`, String(sh - on), [String(on), String(sh), String(sh - on + 2)]); }

export const ROAD_QUESTIONS: RQ[] = out;
export const ROAD_Q_COUNT = out.length;

/** Levely: každý 10. level je herní výzva, jinak kvíz. */
export type RoadKind = 'quiz' | 'freekick' | 'targets' | 'lob' | 'curve' | 'vsattack' | 'triangle' | 'penalty' | 'match' | 'goalkeeper';
const PLAY_ROT: RoadKind[] = ['freekick', 'targets', 'vsattack', 'lob', 'penalty', 'curve', 'triangle', 'goalkeeper', 'match'];
export function roadKind(level: number): RoadKind {
  if (level % 3 === 0) return PLAY_ROT[(level / 3 - 1) % PLAY_ROT.length];
  return 'quiz';
}
export function roadQuestion(level: number): RQ {
  // deterministicky promíchané pořadí: rozptýlí kategorie
  const idx = (level * 7919 + 13) % ROAD_QUESTIONS.length;
  return ROAD_QUESTIONS[idx];
}
