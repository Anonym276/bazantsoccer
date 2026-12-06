"use client";

import { useMemo, useState } from 'react';
import { FcScreenHeader } from '@/components/fc-ui';
import { hapticLight } from '@/lib/haptics';
import { uiPick } from '@/lib/ui-sounds';
import { cn } from '@/lib/utils';

interface HelpScreenProps {
    setCurrentScreen: (screen: any) => void;
    startTutorial: () => void;
}

/** NÁPOVĚDA ve stylu FC Mobile: kategorie vlevo, články vpravo, vyhledávání. Obsah odpovídá aktuálním funkcím hry. */
type Article = { q: string; a: string };
const HELP: { cat: string; items: Article[] }[] = [
    { cat: 'ZÁKLADY', items: [
        { q: 'Jak se orientovat v menu?', a: 'Dole najdeš QUESTS, LEAGUES, MINIGAMES, EXCHANGE a STORE. Na levé liště jsou FRIENDS, CUPS, TRAINING, DAILY, STAR PASS a HELP. Velké dlaždice uprostřed otevírají CLUB, PLAY a aktuální eventy (banner se posouvá sám).' },
        { q: 'Co je CLUB?', a: 'Centrum tvého týmu. Najdeš tu FRIEND MATCH (zápas s kamarádem), LOCKER ROOM (kosmetika), PLAYERS (sbírka hráčů) a SHOP. Klepnutím na hřiště vpravo otevřeš MY TEAM.' },
        { q: 'K čemu jsou coiny a OVR?', a: 'Coiny dostáváš z odměn, zápasů a eventů a utrácíš je v shopu a při tréninku hráčů. OVR týmu je souhrn kvality základní sestavy; roste se silnějšími hráči na správných pozicích a tréninkem.' },
    ] },
    { cat: 'MŮJ TÝM', items: [
        { q: 'Jak změním sestavu?', a: 'V MY TEAM přetáhni hráče na jiné místo na hřišti, nebo klepni na hráče a vyber náhradu v pravém panelu (SWAP). Při tažení se ukazuje změna OVR týmu.' },
        { q: 'Kde jsou rezervy a střídačka?', a: 'Tlačítko RESERVES vysune pravý panel se všemi hráči mimo sestavu. Šedá lišta SUBS dole je tvoje střídačka (7 míst): přetáhni sem hráče z rezerv. Právě tihle hráči se střídají v zápasech.' },
        { q: 'Co jsou GAME PLANS, AUTO BUILD a TEAM EDITING?', a: 'GAME PLANS = formace a styl hry (od ultra obrany po ultra útok). AUTO BUILD poskládá nejsilnější sestavu. TEAM EDITING otevře role (kapitán, rohy, kopy, penalty) a záložky SKILL MOVES a LINEUPS; po CONFIRM se vrátíš do menu.' },
        { q: 'Jak funguje trénink hráče?', a: 'Po klepnutí na hráče otevři záložku TRAINING nebo DETAILS a spusť trénink. Vybereš až 5 cvičení najednou, vidíš dobu, spotřebu Síly a o kolik se zlepší které staty. Úroveň tréninku je max. 30. Karta musí být mimo sestavu a lavičku; po dokončení ti přijde oznámení a karta se vrátí mezi rezervy.' },
        { q: 'Co je Síla?', a: 'Síla je energie pro tréninky. Každá karta má svou vlastní: roste, když s ní hraješ cokoliv (zápasy, úkoly, H2H, ligy…). Spotřebovává se jen na tréninky té karty, takže karty, které hraješ víc, mohou trénovat víc.' },
    ] },
    { cat: 'LOCKER ROOM', items: [
        { q: 'Proč vidím jen část věcí?', a: 'V šatně se zobrazují jen věci, které už vlastníš. Míče, kopačky, dresy, barvy, symboly a pozadí odemykáš v odměnách (Star Pass, Road to Victory, eventy, advent).' },
        { q: 'Jak upravím dres?', a: 'V KIT vyber dres a pod mřížkou zvol, co barvíš (SHIRT, PATTERN, TRIM, SHORTS). Základní barvy máš hned, speciální (neon, zlatá, platinová…) se získávají v odměnách.' },
        { q: 'Jak upravím HOME TEAM?', a: 'Záložky NAME (název klubu), BADGE (tvar, vzor, dvě barvy, obrys, herní symbol a jeho barva) a BACKGROUND (pozadí odznaku, i animovaná). Změny potvrď tlačítkem CONFIRM.' },
        { q: 'Jak nastavím čísla dresů?', a: 'V NUMBER vyber hráče ze sestavy a zadej číslo 0–99; můžeš nastavit i text sponzora.' },
    ] },
    { cat: 'ZÁPASY', items: [
        { q: 'Jaké módy hry existují?', a: 'V PLAY najdeš Recommended, Matches (Head to Head, Quick Match, ligy), Live Event, Extra a Administraci. Kamarádské zápasy jsou v CLUB › FRIEND MATCH.' },
        { q: 'Jak se střídá v zápase?', a: 'Hráči ze střídačky (SUBS) nastupují za unavené. Automatické střídání můžeš v zápase vypnout a střídat ručně; počet střídání je omezený.' },
        { q: 'Co je styl hry (Play Style)?', a: 'Nastavuje se v GAME PLANS. Útočnější styl zvyšuje tlak, ale otevírá obranu.' },
    ] },
    { cat: 'LIVE EVENTY', items: [
        { q: 'Derby Night', a: 'Vyber tým a sbírej Team Points. Hraj Daily Rivals (stojí energii), plň Achievements, tipuj výsledky v Derby Predictor a každý den zvol Derby Tactic: ÚTOK (výhra ×1,5, prohra ¼), VYVÁŽENĚ, OBRANA (menší ztráta při prohře). Při 3 000 bodech získáš Token.' },
        { q: 'Golden Boot – Zone Hunter', a: 'Každý den je v bráně schovaná zlatá zóna. Máš 5 střel; po každé dostaneš „teplo/studeno“. Zastav měřič síly v zelené. Brankář si pamatuje, kam střílíš – měň zóny! Zlatý zásah dá střepinu, 6 střepin složí legendární kopačku.' },
        { q: 'Mundial 2026', a: 'Samostatný turnaj (World Cup) – otevřeš ho z banneru nebo z PLAY › Live Event.' },
    ] },
    { cat: 'MINIHRY', items: [
        { q: 'Útočník (přímé kopy)', a: 'Táhni prstem od míče k místu v bráně; oblouk tahu zakřiví střelu kolem zdi. S rostoucím skóre je hra těžší: nejdřív limit času na střelu, pak lepší brankář a nakonec pohyblivá zeď.' },
        { q: 'Road to Victory', a: 'Dlouhá cesta o 1 000 levelech: otázky, zápasy a výzvy (přímé kopy, terče na čas). Výzva se splní dosažením cílového počtu gólů – hra pak končí hned. Odměny: coiny, hráči a kosmetika včetně barev a symbolů.' },
        { q: 'Další minihry', a: 'Penalty, Brankář, Head Soccer, Trénink a Stadium Tycoon. Best score a statistiky vidíš na kartě minihry.' },
    ] },
    { cat: 'ODMĚNY', items: [
        { q: 'Star Pass', a: 'Žebříček 30 levelů. Kredit získáš zápasy a denními odměnami. Odměny: coiny, hráči, míče, dresy, kopačky, pozadí, barvy a symboly odznaku.' },
        { q: 'Daily, Advent, Winter Chronicle, Season Journey', a: 'DAILY = denní přihlášení. Advent calendar se otevírá v prosinci. Winter Chronicle a Season Journey sbírají kredit za zápasy, tréninky a mise a dávají kosmetiku a coiny.' },
        { q: 'Exchange a Store', a: 'V EXCHANGE směníš věci a hráče, ve STORE (SHOP) kupuješ balíčky a předměty za coiny.' },
    ] },
];

export default function HelpScreen({ setCurrentScreen, startTutorial }: HelpScreenProps) {
    const [cat, setCat] = useState(0);
    const [open, setOpen] = useState<number | null>(0);
    const [query, setQuery] = useState('');
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return HELP[cat].items.map(i => ({ ...i, cat: HELP[cat].cat }));
        return HELP.flatMap(c => c.items.map(i => ({ ...i, cat: c.cat }))).filter(i => (i.q + ' ' + i.a).toLowerCase().includes(q));
    }, [cat, query]);

    return (
        <div className="screen flex flex-col fc-skin">
            <FcScreenHeader title="HELP" subtitle="NÁPOVĚDA" onBack={() => setCurrentScreen('menu')} />
            <div className="flex-1 min-h-0 flex gap-3 px-3 pb-3 text-white" style={{ paddingLeft: 'max(0.75rem,env(safe-area-inset-left))', paddingRight: 'max(0.75rem,env(safe-area-inset-right))' }}>
                <div className="w-[26vw] shrink-0 flex flex-col gap-1.5 overflow-y-auto">
                    <input value={query} onChange={e => { setQuery(e.target.value); setOpen(0); }} placeholder="Hledat…" className="bg-black/50 border border-white/25 px-3 py-2 text-[2vh]" />
                    {HELP.map((c, i) => (
                        <button key={c.cat} onClick={() => { hapticLight(); uiPick(); setCat(i); setOpen(0); setQuery(''); }} className={cn('text-left px-3 py-[1.3vh] border fc-head text-[2.1vh]', !query && cat === i ? 'bg-[#19e08a] text-black border-[#19e08a]' : 'bg-black/45 border-white/20 text-white/80')}>{c.cat}</button>
                    ))}
                    <button onClick={() => { setCurrentScreen('menu'); setTimeout(startTutorial, 100); }} className="mt-1 px-3 py-[1.3vh] border border-[#ffc83d]/70 bg-[#ffc83d]/10 text-[#ffc83d] fc-head text-[2vh] text-left">SPUSTIT TUTORIÁL</button>
                </div>
                <div className="flex-1 min-w-0 overflow-y-auto space-y-2">
                    {query && <div className="text-white/60 text-[1.8vh]">Nalezeno: {shown.length}</div>}
                    {shown.length === 0 && <div className="text-white/60 text-[2vh]">Nic jsme nenašli. Zkus jiné slovo.</div>}
                    {shown.map((it, i) => (
                        <div key={it.cat + it.q} className="bg-black/45 border border-white/20">
                            <button onClick={() => setOpen(open === i ? null : i)} className="w-full flex items-center justify-between px-4 py-[1.6vh] text-left">
                                <span className="fc-head text-[2.3vh]">{it.q}</span>
                                <span className="text-[#19d9d0] text-[2.6vh]">{open === i ? '−' : '+'}</span>
                            </button>
                            {open === i && <div className="px-4 pb-3 text-[2vh] text-white/85 leading-snug">{query && <div className="text-[#19d9d0] text-[1.5vh] mb-1">{it.cat}</div>}{it.a}</div>}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
